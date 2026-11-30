import Foundation
import Libmpv
import QuartzCore

enum MpvEvent {
  case loaded, playing
  case ended(error: Bool)
  case httpError(Int)
  case certificateError
  case time(Double), duration(Double), paused(Bool), buffering(Bool)
  case tracks
}

/// One libmpv player for one source (its documented client API and stream_cb API). It outlives its view until mpv has gone.
final class MpvCore {
  private var mpv: OpaquePointer?
  private let source: HttpSource?
  private let onEvent: (MpvEvent) -> Void
  private let queue = DispatchQueue(label: "dev.tuo.mpv")
  /// Both only on `queue`.
  private var over = false
  private var whenOver: [() -> Void] = []

  /// `source` nil: mpv opens `url` itself (HLS).
  init?(layer: CAMetalLayer, source: HttpSource?, options: [(String, String)], onEvent: @escaping (MpvEvent) -> Void) {
    guard let m = mpv_create() else { return nil }
    mpv = m
    self.source = source
    self.onEvent = onEvent
    mpv_request_log_messages(m, "warn") // only to find the HTTP status or a certificate that was refused: the text has URLs and is never passed on
    var wid = Int64(Int(bitPattern: Unmanaged.passUnretained(layer).toOpaque()))
    mpv_set_option(m, "wid", MPV_FORMAT_INT64, &wid)
    let fixed = [
      ("config", "no"), ("terminal", "no"), ("ytdl", "no"), ("load-scripts", "no"), ("input-default-bindings", "no"),
      ("vo", "gpu-next"), ("gpu-api", "vulkan"), ("gpu-context", "moltenvk"), ("hwdec", "videotoolbox"),
      ("idle", "yes"), ("keep-open", "no"), ("cache", "yes"), ("demuxer-max-bytes", "48MiB"), ("demuxer-max-back-bytes", "16MiB"),
      ("network-timeout", "15"),
      // Reconnects belong to the app, and HLS never fetches two segments at once.
      ("stream-lavf-o", "reconnect=0"), ("demuxer-lavf-o", "http_multiple=0"),
      ("autoload-files", "no"),
      // Off, mpv would not open what a playlist points to: only HLS needs it.
      ("access-references", source == nil ? "yes" : "no"),
      ("tls-verify", "yes"), ("tls-ca-file", Certificates.file),
    ]
    for (k, v) in fixed + options { mpv_set_option_string(m, k, v) }
    guard mpv_initialize(m) >= 0 else { mpv_terminate_destroy(m); mpv = nil; return nil }
    if let s = source {
      mpv_stream_cb_add_ro(m, "tuo", Unmanaged.passUnretained(s).toOpaque(), openSource)
    }
    for (name, format) in [("time-pos", MPV_FORMAT_DOUBLE), ("duration", MPV_FORMAT_DOUBLE), ("pause", MPV_FORMAT_FLAG),
                           ("paused-for-cache", MPV_FORMAT_FLAG), ("track-list", MPV_FORMAT_NONE)] {
      mpv_observe_property(m, 0, name, format)
    }
    mpv_set_wakeup_callback(m, { me in
      let core = Unmanaged<MpvCore>.fromOpaque(me!).takeUnretainedValue()
      core.queue.async { core.drain() }
    }, Unmanaged.passUnretained(self).toOpaque())
  }

  func load(_ url: String) { command("loadfile", source == nil ? url : "tuo://source") }
  func seek(_ seconds: Double) { command("seek", String(seconds), "absolute") }
  func set(_ name: String, _ value: String) { if let m = mpv { mpv_set_property_string(m, name, value) } }
  func get(_ name: String) -> String? {
    guard let m = mpv, let s = mpv_get_property_string(m, name) else { return nil }
    defer { mpv_free(s) }
    return String(cString: s)
  }

  /// For HLS, as a list: a comma inside a value must not split it. Before load().
  func setHeaders(_ headers: [String: String]) {
    guard let m = mpv, !headers.isEmpty else { return }
    let clean = { (s: String) in String(s.unicodeScalars.filter { $0 != "\r" && $0 != "\n" }) }
    let lines = headers.map { strdup("\(clean($0.key)): \(clean($0.value))") }
    var values = lines.map { line -> mpv_node in
      var n = mpv_node()
      n.format = MPV_FORMAT_STRING
      n.u.string = line
      return n
    }
    values.withUnsafeMutableBufferPointer { buffer in
      var list = mpv_node_list(num: Int32(buffer.count), values: buffer.baseAddress, keys: nil)
      withUnsafeMutablePointer(to: &list) { l in
        var node = mpv_node()
        node.format = MPV_FORMAT_NODE_ARRAY
        node.u.list = l
        mpv_set_property(m, "http-header-fields", MPV_FORMAT_NODE, &node)
      }
    }
    lines.forEach { free($0) }
  }

  /// `done` once mpv has ended the file and no request of its source is open. Never blocks.
  func stop(_ done: @escaping () -> Void) {
    let both = DispatchGroup()
    both.enter()
    queue.async { if self.over { both.leave() } else { self.whenOver.append { both.leave() } } }
    if let s = source { both.enter(); s.whenClosed { both.leave() }; s.cancel() }
    both.notify(queue: .main, execute: done)
    command("stop")
  }

  /// Ends mpv off the main thread (it waits for its own threads).
  func destroy() {
    source?.cancel()
    queue.async {
      guard let m = self.mpv else { return }
      mpv_set_wakeup_callback(m, nil, nil)
      self.mpv = nil
      mpv_terminate_destroy(m)
      self.finish()
    }
  }

  private func command(_ args: String...) {
    guard let m = mpv else { return }
    var c: [UnsafePointer<CChar>?] = args.map { UnsafePointer(strdup($0)) }
    c.append(nil)
    mpv_command_async(m, 0, &c)
    c.forEach { free(UnsafeMutablePointer(mutating: $0)) }
  }

  private func finish() {
    over = true
    let all = whenOver
    whenOver = []
    all.forEach { $0() }
  }

  /// mpv returns its log messages only after the other events, so END_FILE can come before the error that explains it: the
  /// end is reported once everything that waits was read.
  private func drain() {
    var ended: Bool?
    while let m = mpv, let e = mpv_wait_event(m, 0)?.pointee, e.event_id != MPV_EVENT_NONE {
      switch e.event_id {
      case MPV_EVENT_FILE_LOADED: onEvent(.loaded)
      case MPV_EVENT_PLAYBACK_RESTART: onEvent(.playing)
      case MPV_EVENT_END_FILE:
        let end = e.data.assumingMemoryBound(to: mpv_event_end_file.self).pointee
        if end.reason == MPV_END_FILE_REASON_REDIRECT { break } // a playlist entry follows
        finish()
        ended = end.reason == MPV_END_FILE_REASON_ERROR
      case MPV_EVENT_LOG_MESSAGE:
        let text = String(cString: e.data.assumingMemoryBound(to: mpv_event_log_message.self).pointee.text)
        if let r = text.range(of: "HTTP error "), let status = Int(text[r.upperBound...].prefix(3)) { onEvent(.httpError(status)) }
        else if text.range(of: "certificate", options: .caseInsensitive) != nil { onEvent(.certificateError) }
      case MPV_EVENT_PROPERTY_CHANGE:
        let p = e.data.assumingMemoryBound(to: mpv_event_property.self).pointee
        changed(String(cString: p.name), p)
      default: break
      }
    }
    if let error = ended { onEvent(.ended(error: error)) }
  }

  private func changed(_ name: String, _ p: mpv_event_property) {
    if name == "track-list" { onEvent(.tracks); return }
    guard let data = p.data else { return }
    switch (name, p.format) {
    case ("time-pos", MPV_FORMAT_DOUBLE): onEvent(.time(data.assumingMemoryBound(to: Double.self).pointee))
    case ("duration", MPV_FORMAT_DOUBLE): onEvent(.duration(data.assumingMemoryBound(to: Double.self).pointee))
    case ("pause", MPV_FORMAT_FLAG): onEvent(.paused(data.assumingMemoryBound(to: Int32.self).pointee != 0))
    case ("paused-for-cache", MPV_FORMAT_FLAG): onEvent(.buffering(data.assumingMemoryBound(to: Int32.self).pointee != 0))
    default: break
    }
  }
}

private func of(_ cookie: UnsafeMutableRawPointer?) -> HttpSource { Unmanaged<HttpSource>.fromOpaque(cookie!).takeUnretainedValue() }

private let openSource: mpv_stream_cb_open_ro_fn = { user, _, info in
  let s = of(user)
  guard let info = info, s.open() else { return Int32(MPV_ERROR_LOADING_FAILED.rawValue) }
  info.pointee.cookie = Unmanaged.passRetained(s).toOpaque()
  info.pointee.read_fn = { of($0).read($1!, $2) }
  info.pointee.seek_fn = { of($0).seek($1) ? $1 : Int64(MPV_ERROR_UNSUPPORTED.rawValue) }
  info.pointee.size_fn = { of($0).length ?? Int64(MPV_ERROR_UNSUPPORTED.rawValue) }
  info.pointee.cancel_fn = { of($0).cancel() }
  info.pointee.close_fn = { let s = Unmanaged<HttpSource>.fromOpaque($0!).takeRetainedValue(); s.close() }
  return 0
}
