import CoreVideo
import Foundation
import Libmpv
import QuartzCore

enum MpvEvent {
  case loaded, playing, seekFailed
  /// `error` is mpv's code when it could not play the file.
  case ended(error: Int?)
  case httpError(Int)
  case certificateError
  case time(Double), duration(Double), paused(Bool), buffering(Bool)
  /// The shape of the picture, with its aspect ratio and rotation applied.
  case picture(Double, Double)
  /// mpv's track-list, as JSON.
  case tracks(String)
  /// The text of a subtitle line (0: sub-text, 1: secondary-sub-text), '' when none: the app draws it.
  case text(Int, String)
  /// demuxer-cache-state as JSON: what a live stream's seeks can reach without a request.
  case cache(String)
}

extension Notification.Name {
  /// The picture floats (userInfo "on"), or no longer: Pip.tell.
  static let monktvFloat = Notification.Name("MonkTVFloat")
}

/// A source of either engine (MpvCore, AvPlayerView) whose requests may still be open.
protocol OpenStream: AnyObject {
  /// `done` on the main thread once no request of it is open (or can be).
  func close(_ done: @escaping () -> Void)
}

/// Every open source of the app, of both engines (main thread only): a view opens nothing before all of them closed.
enum Streams {
  private static var open: [OpenStream] = []
  /// The file being saved (Downloads.swift): a source as the others, but one a file on the device plays beside.
  static weak var download: OpenStream?
  private static let closeMax: TimeInterval = 3

  static func add(_ s: OpenStream) { open.append(s) }
  static func remove(_ s: OpenStream) { open.removeAll { $0 === s } }

  /// Closes every source there still is. False when one does not close in time: then nothing new may be opened.
  /// `local`: for a file on the device, which leaves the download going.
  static func closeAll(local: Bool, _ done: @escaping (Bool) -> Void) {
    let open = self.open + (local ? [] : [download].compactMap { $0 })
    guard !open.isEmpty else { return done(true) }
    let all = DispatchGroup()
    var answered = false
    let answer = { (ok: Bool) in if !answered { answered = true; done(ok) } }
    for s in open { all.enter(); s.close { all.leave() } }
    all.notify(queue: .main) { answer(true) }
    DispatchQueue.main.asyncAfter(deadline: .now() + closeMax) { answer(false) }
  }
}

/// One libmpv player for one source (its documented client API and stream_cb API). It outlives its view until mpv has gone.
final class MpvCore: OpenStream {
  private var mpv: OpaquePointer?
  /// mpv draws on it until it has gone, also when its view is gone.
  private let layer: CAMetalLayer
  private let source: HttpSource?
  private let onEvent: (MpvEvent) -> Void
  private let queue = DispatchQueue(label: "tv.monk.mpv")
  /// All only on `queue`.
  private var over = false
  private var whenOver: [() -> Void] = []
  private var width = 0.0, height = 0.0
  /// The software renderer while the picture floats (Pip.swift): freed before mpv goes.
  weak var frames: Frames?
  /// For the software renderer, until mpv goes (read on its queue).
  var handle: OpaquePointer? { mpv }

  private func closed() { Streams.remove(self) }

  /// Main thread. `source` nil: mpv opens `url` itself (HLS, a file on the device).
  init?(layer: CAMetalLayer, source: HttpSource?, options: [(String, String)], onEvent: @escaping (MpvEvent) -> Void) {
    guard let m = mpv_create() else { return nil }
    mpv = m
    self.layer = layer
    self.source = source
    self.onEvent = onEvent
    mpv_request_log_messages(m, "warn") // only to find the HTTP status or a certificate that was refused: the text has URLs and is never passed on
    var wid = Int64(Int(bitPattern: Unmanaged.passUnretained(layer).toOpaque()))
    mpv_set_option(m, "wid", MPV_FORMAT_INT64, &wid)
    let fixed = [
      ("config", "no"), ("terminal", "no"), ("ytdl", "no"), ("load-scripts", "no"), ("input-default-bindings", "no"),
      ("vo", "gpu-next"), ("gpu-api", "vulkan"), ("gpu-context", "moltenvk"), ("hwdec", "videotoolbox,videotoolbox-copy"),
      ("idle", "yes"), ("keep-open", "no"), ("cache", "yes"), ("demuxer-max-bytes", "48MiB"), ("demuxer-max-back-bytes", "16MiB"),
      ("network-timeout", "15"),
      // Reconnects belong to the app. HLS never fetches two segments at once, never reconnects after a failed keep-alive
      // request (http_persistent) and never loads a segment again. FFmpeg still moves on to the next segment after a
      // refused one: MpvPlayerView stops at the first HTTP error. (max_reload counts reloads per read, not retries: 0
      // would end every live stream.)
      ("stream-lavf-o", "reconnect=0"), ("demuxer-lavf-o", "http_multiple=0,http_persistent=0,seg_max_retry=0,reconnect=0"),
      ("autoload-files", "no"),
      // Subtitles stay on the picture: the view may cut off the black edges of the canvas (MpvPlayerView).
      ("sub-use-margins", "no"),
      // Off, mpv would not open what a playlist points to: only HLS needs it.
      ("access-references", source == nil ? "yes" : "no"),
      ("tls-verify", "yes"), ("tls-ca-file", Certificates.file),
      // snapshot() sets it each time: the CPU, or mpv's renderer (Pip.swift).
      ("screenshot-sw", "yes"),
    ]
    for (k, v) in fixed + options { mpv_set_option_string(m, k, v) }
    guard mpv_initialize(m) >= 0 else { mpv_terminate_destroy(m); mpv = nil; return nil }
    if let s = source {
      mpv_stream_cb_add_ro(m, "tuo", Unmanaged.passUnretained(s).toOpaque(), openSource)
    }
    for (name, format) in [("time-pos", MPV_FORMAT_DOUBLE), ("duration", MPV_FORMAT_DOUBLE), ("pause", MPV_FORMAT_FLAG),
                           ("paused-for-cache", MPV_FORMAT_FLAG), ("track-list", MPV_FORMAT_STRING),
                           ("dwidth", MPV_FORMAT_DOUBLE), ("dheight", MPV_FORMAT_DOUBLE),
                           ("sub-text", MPV_FORMAT_STRING), ("secondary-sub-text", MPV_FORMAT_STRING),
                           ("demuxer-cache-state", MPV_FORMAT_STRING)] {
      mpv_observe_property(m, 0, name, format)
    }
    mpv_set_wakeup_callback(m, { me in
      let core = Unmanaged<MpvCore>.fromOpaque(me!).takeUnretainedValue()
      core.queue.async { core.drain() }
    }, Unmanaged.passUnretained(self).toOpaque())
    Streams.add(self)
  }

  func load(_ url: String) { command("loadfile", source == nil ? url : "tuo://source") }
  func seek(_ seconds: Double) { command("seek", String(seconds), "absolute", reply: Self.seekReply) }
  func set(_ name: String, _ value: String) { command("set", name, value) } // asynchronous, as all that the main thread calls
  /// Waits for mpv's core: never on the main thread (Pip.swift's video output switch).
  func setNow(_ name: String, _ value: String) {
    guard let m = mpv else { return }
    mpv_set_property_string(m, name, value)
  }

  struct SnapshotFailure: Error { let detail: String }

  /// The picture shown now, without subtitles (mpv's `screenshot-raw video bgra`), scaled to at most `width` pixels wide
  /// (Pip.swift: the system floats only a layer that displays a picture, and the window opens on the picture of that
  /// moment). `gpu`: mpv's renderer draws it (mpv falls back to the CPU by itself); else the CPU copies and converts the
  /// decoded frame (`screenshot-sw`), which it cannot do for a VideoToolbox frame. On mpv's queue, where mpv is never
  /// destroyed meanwhile.
  func snapshot(width: Int, gpu: Bool, _ done: @escaping (Result<CVPixelBuffer, SnapshotFailure>) -> Void) {
    queue.async { [self] in
      guard let m = mpv else { return done(.failure(.init(detail: "no player"))) }
      mpv_set_property_string(m, "screenshot-sw", gpu ? "no" : "yes")
      let words = ["screenshot-raw", "video", "bgra"]
      var args: [UnsafePointer<CChar>?] = words.map { UnsafePointer(strdup($0)) }
      args.append(nil)
      defer { args.forEach { free(UnsafeMutablePointer(mutating: $0)) } }
      var node = mpv_node()
      let r = mpv_command_ret(m, &args, &node)
      guard r >= 0 else { return done(.failure(.init(detail: "mpv \(String(cString: mpv_error_string(r)))"))) }
      defer { mpv_free_node_contents(&node) }
      var w = 0, h = 0, stride = 0
      var data: UnsafeRawPointer?
      if node.format == MPV_FORMAT_NODE_MAP, let list = node.u.list?.pointee {
        for i in 0..<Int(list.num) {
          guard let key = list.keys?[i], let v = list.values?[i] else { continue }
          switch String(cString: key) {
          case "w": w = Int(v.u.int64)
          case "h": h = Int(v.u.int64)
          case "stride": stride = Int(v.u.int64)
          case "data": if v.format == MPV_FORMAT_BYTE_ARRAY { data = UnsafeRawPointer(v.u.ba?.pointee.data) }
          default: break
          }
        }
      }
      guard let d = data, let b = Frames.scaled(d, w: w, h: h, stride: stride, width: width) else {
        return done(.failure(.init(detail: "picture \(w)x\(h)")))
      }
      done(.success(b))
    }
  }

  /// A subtitle file on this device, added and selected (mpv's sub-add). Needs a loaded file.
  func addSubtitle(_ path: String, _ title: String, _ lang: String) {
    if lang.isEmpty { command("sub-add", path, "select", title) } else { command("sub-add", path, "select", title, lang) }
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

  func close(_ done: @escaping () -> Void) { stop(done) }

  /// `done` once mpv has ended the file and no request of its source is open. Never blocks.
  func stop(_ done: @escaping () -> Void) {
    let both = DispatchGroup()
    both.enter()
    queue.async { if self.over { both.leave() } else { self.whenOver.append { both.leave() } } }
    if let s = source { both.enter(); s.whenClosed { both.leave() }; s.cancel() }
    both.notify(queue: .main) { self.closed(); done() }
    command("stop")
  }

  /// `done` on mpv's queue once every event mpv has sent so far went to `onEvent` (Pip.swift: what follows the video
  /// output switch).
  func afterEvents(_ done: @escaping () -> Void) {
    queue.async { [self] in
      drain()
      done()
    }
  }

  /// Ends mpv off the main thread (it waits for its own threads).
  func destroy() {
    source?.cancel()
    queue.async {
      guard let m = self.mpv else { return }
      self.frames?.release() // a render context must go before its core
      mpv_set_wakeup_callback(m, nil, nil)
      self.mpv = nil
      mpv_terminate_destroy(m) // returns once its threads have ended, so its streams are closed
      self.finish()
      DispatchQueue.main.async { self.closed() }
    }
  }

  private static let seekReply: UInt64 = 1

  private func command(_ args: String..., reply: UInt64 = 0) {
    guard let m = mpv else { return }
    var c: [UnsafePointer<CChar>?] = args.map { UnsafePointer(strdup($0)) }
    c.append(nil)
    mpv_command_async(m, reply, &c)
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
    var ended: MpvEvent?
    while let m = mpv, let e = mpv_wait_event(m, 0)?.pointee, e.event_id != MPV_EVENT_NONE {
      switch e.event_id {
      case MPV_EVENT_FILE_LOADED: onEvent(.loaded)
      case MPV_EVENT_PLAYBACK_RESTART: onEvent(.playing)
      // A seek mpv refused restarts nothing: it is answered all the same.
      case MPV_EVENT_COMMAND_REPLY: if e.reply_userdata == Self.seekReply, e.error < 0 { onEvent(.seekFailed) }
      case MPV_EVENT_END_FILE:
        let end = e.data.assumingMemoryBound(to: mpv_event_end_file.self).pointee
        if end.reason == MPV_END_FILE_REASON_REDIRECT { break } // a playlist entry follows
        finish()
        ended = .ended(error: end.reason == MPV_END_FILE_REASON_ERROR ? Int(end.error) : nil)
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
    if let e = ended { onEvent(e) }
  }

  private func changed(_ name: String, _ p: mpv_event_property) {
    // No line (no track, or none at this time): mpv sends the property without a value.
    if name == "sub-text" || name == "secondary-sub-text" {
      let s = p.format == MPV_FORMAT_STRING ? p.data?.assumingMemoryBound(to: UnsafeMutablePointer<CChar>?.self).pointee : nil
      onEvent(.text(name == "sub-text" ? 0 : 1, s.map { String(cString: $0) } ?? ""))
      return
    }
    guard let data = p.data else { return }
    switch (name, p.format) {
    case ("time-pos", MPV_FORMAT_DOUBLE): onEvent(.time(data.assumingMemoryBound(to: Double.self).pointee))
    case ("duration", MPV_FORMAT_DOUBLE): onEvent(.duration(data.assumingMemoryBound(to: Double.self).pointee))
    case ("dwidth", MPV_FORMAT_DOUBLE):
      width = data.assumingMemoryBound(to: Double.self).pointee
      if width > 0, height > 0 { onEvent(.picture(width, height)) }
    case ("dheight", MPV_FORMAT_DOUBLE):
      height = data.assumingMemoryBound(to: Double.self).pointee
      if width > 0, height > 0 { onEvent(.picture(width, height)) }
    case ("pause", MPV_FORMAT_FLAG): onEvent(.paused(data.assumingMemoryBound(to: Int32.self).pointee != 0))
    case ("paused-for-cache", MPV_FORMAT_FLAG): onEvent(.buffering(data.assumingMemoryBound(to: Int32.self).pointee != 0))
    case ("demuxer-cache-state", MPV_FORMAT_STRING):
      if let s = data.assumingMemoryBound(to: UnsafeMutablePointer<CChar>?.self).pointee { onEvent(.cache(String(cString: s))) }
    case ("track-list", MPV_FORMAT_STRING):
      if let s = data.assumingMemoryBound(to: UnsafeMutablePointer<CChar>?.self).pointee { onEvent(.tracks(String(cString: s))) }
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
