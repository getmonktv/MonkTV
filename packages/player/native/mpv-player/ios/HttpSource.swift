import Foundation
import Libavformat
import Libavutil

/// One progressive source, read with FFmpeg's HTTP client (the one mpv uses) through its public API. FFmpeg's own seek
/// sends the new request while the old one is still open. Here the old one is closed first: avio_closep returns once its
/// socket is closed. Nothing is read ahead of mpv, so a fast server waits. mpv's demuxer threads call it, one at a time.
/// XC_VM / Xtream Codes panels count a connection for every redirect they hand out (a film's URL answers 302 to a
/// streaming server with a token): a file's later requests (index, seeks, resume) go where its first one landed.
/// Servers close a film's connection halfway (a time limit, a pause, a full buffer that reads nothing for a while): the
/// read goes on from the same byte on a new request, once the old one is closed.
final class HttpSource {
  private static let endOfFile: Int32 = -0x2046_4F45 // AVERROR_EOF, a macro that Swift does not import

  private let url: String
  private let headers: [String: String]
  private let live: Bool
  /// The format the app expects ("hls" for a playlist, "ts", "mp4", "mkv", "other").
  private let format: String
  /// The server answered with something that is not media of `format` (a page, a placeholder video).
  private(set) var notMedia = false
  /// The server answered with an HTTP error: its status, or 0 when FFmpeg does not tell it (a 4xx other than 400-404
  /// and 429, 410 included).
  private(set) var httpStatus: Int?
  /// No answer at all: DNS, a refused connection, a timeout.
  private(set) var unreachable = false
  /// The last read failed or stopped short of the file's size. mpv takes that for the end of the file. A read that works
  /// clears it: a refused look at the file's end does not count for a film that then plays through.
  private(set) var cut = false
  /// Where the answer came from, after redirects.
  private(set) var location: String?
  /// The answer's Content-Type.
  private(set) var contentType = ""
  /// The first bytes sniff() read, served before the rest of the same request; `headAt` of them already were.
  private(set) var head = Data()
  private var headAt = 0
  /// sniff() opened the request: the next open() takes it over instead of asking again.
  private var sniffed = false
  /// Not live: where the first request was redirected to. Later requests go there, not through the panel again.
  private var target: String?
  /// The target failed and the panel was asked again: one chance, and another after each drop resumed (resumes).
  private var refreshed = false
  /// The server gives a part of the file when asked.
  private var ranges = false
  /// What the open request gave so far. One that gave less than `enough` before it broke is not followed by another.
  private var given: Int64 = 0
  private static let enough: Int64 = 65536
  private var io: UnsafeMutablePointer<AVIOContext>?
  private var position: Int64 = 0
  private var size: Int64 = -1
  /// Read by FFmpeg while it connects or waits for data.
  private let cancelled = UnsafeMutablePointer<Int32>.allocate(capacity: 1)

  private let lock = NSLock()
  private var opened = false
  private var closed = false
  private var waiting: [() -> Void] = []

  init(url: String, headers: [String: String], live: Bool, format: String) {
    self.url = url
    self.headers = headers
    self.live = live
    self.format = format
    cancelled.initialize(to: 0)
  }

  deinit {
    disconnect()
    cancelled.deallocate()
  }

  /// Ends a connect or a read that waits. Nothing can be opened after it. Never blocks: a request sniff() opened that
  /// nobody took over closes on a queue of its own.
  func cancel() {
    cancelled.pointee = 1
    lock.lock()
    if !opened { closed = true } // mpv has not opened it, and now cannot
    let untaken = sniffed
    sniffed = false
    lock.unlock()
    if untaken { DispatchQueue.global(qos: .userInitiated).async { self.close() } } // no reader will close it now
    settle()
  }

  /// Runs `done` once no request of this source is open (or can be).
  func whenClosed(_ done: @escaping () -> Void) {
    lock.lock()
    waiting.append(done)
    lock.unlock()
    settle()
  }

  private func settle() {
    lock.lock()
    let all = closed ? waiting : []
    if closed { waiting = [] }
    lock.unlock()
    all.forEach { $0() }
  }

  // MARK: mpv's stream callbacks

  /// False when it was cancelled, was already opened once, or the server refuses it.
  func open() -> Bool {
    lock.lock()
    let taken = sniffed
    sniffed = false // the request sniff() opened, taken over once
    if taken, !closed, cancelled.pointee == 0 { lock.unlock(); return true }
    let first = !taken && !opened && !closed && cancelled.pointee == 0
    if first { opened = true }
    lock.unlock()
    guard first || taken else { return false }
    if first, connect() { return true }
    close() // also a sniffed request whose source was closed or cancelled meanwhile
    return false
  }

  func read(_ out: UnsafeMutablePointer<CChar>, _ most: UInt64) -> Int64 {
    if cancelled.pointee != 0 { return -1 }
    if headAt < head.count {
      let n = min(Int(min(most, UInt64(Int.max))), head.count - headAt)
      head.withUnsafeBytes { b in out.withMemoryRebound(to: UInt8.self, capacity: n) { $0.update(from: b.baseAddress!.assumingMemoryBound(to: UInt8.self) + headAt, count: n) } }
      headAt += n
      return Int64(n)
    }
    if size >= 0, position >= size { return 0 }
    if io == nil, !connect() { return broken() }
    let want = Int32(min(most, UInt64(Int32.max)))
    var n: Int32
    repeat { n = out.withMemoryRebound(to: UInt8.self, capacity: Int(want)) { avio_read_partial(io, $0, want) } } while n <= 0 && resumes()
    if io == nil { return broken() }
    if n == 0 || n == Self.endOfFile {
      if size >= 0 { cut = true } // position < size, above
      return 0
    }
    if n < 0 { return broken() }
    position += Int64(n)
    given += Int64(n)
    cut = false
    return Int64(n)
  }

  /// The request broke off before the end of the file: true once a new one goes on from the same byte.
  private func resumes() -> Bool {
    guard cancelled.pointee == 0, ranges, size >= 0, given >= Self.enough else { return false }
    refreshed = false
    return connect()
  }

  private func broken() -> Int64 {
    cut = cancelled.pointee == 0
    return -1
  }

  /// The next read opens the new request: several seeks in a row cost one.
  func seek(_ to: Int64) -> Bool {
    if live || to < 0 || cancelled.pointee != 0 { return false }
    if to == position - Int64(head.count - headAt) { return true }
    head = Data()
    headAt = 0
    disconnect()
    position = to
    return true
  }

  /// Opens and reads the answer's first `most` bytes (fewer if it ends), for a link that does not say its format. They
  /// stay the first bytes of the next open() (mpv's), which reuses this request, or of readAll(). False as open().
  /// Blocks: never on the main thread.
  func sniff(_ most: Int) -> Bool {
    guard open() else { return false }
    var buffer = [CChar](repeating: 0, count: most)
    var got = 0
    while got < most {
      let n = buffer.withUnsafeMutableBufferPointer { read($0.baseAddress! + got, UInt64(most - got)) }
      if n < 0 { close(); return false }
      if n == 0 { break }
      got += Int(n)
    }
    head = buffer.withUnsafeBytes { Data($0.prefix(got)) }
    headAt = 0
    // cancel() sets `cancelled` before it looks at `sniffed`: one of the two closes the request.
    lock.lock()
    let ok = cancelled.pointee == 0
    if ok { sniffed = true }
    lock.unlock()
    if !ok { close() }
    return ok
  }

  var length: Int64? { live || size < 0 ? nil : size }

  /// The whole answer (a playlist), up to `limit` bytes; nil when it could not be read. Blocks: never on the main thread.
  func readAll(limit: Int) -> Data? {
    guard open() else { return nil }
    defer { close() }
    var data = Data()
    var buffer = [CChar](repeating: 0, count: 65536)
    while data.count <= limit {
      let n = buffer.withUnsafeMutableBufferPointer { read($0.baseAddress!, UInt64($0.count)) }
      if n < 0 { return nil }
      if n == 0 { return data }
      buffer.withUnsafeBytes { data.append(contentsOf: $0.prefix(Int(n))) }
    }
    return nil
  }

  func close() {
    disconnect()
    lock.lock()
    closed = true
    lock.unlock()
    settle()
  }

  // MARK: the one request

  /// An option the http protocol exports: "mime_type" (the Content-Type), "location". 1 = AV_OPT_SEARCH_CHILDREN.
  private func option(_ name: String) -> String? {
    var value: UnsafeMutablePointer<UInt8>?
    guard let io = io, av_opt_get(UnsafeMutableRawPointer(io), name, 1, &value) >= 0, let v = value else { return nil }
    defer { av_free(v) }
    return String(cString: v)
  }

  /// Same rule as the app's (gate.ts notMedia): no page, JSON or image, no text but a playlist, and no other video in
  /// place of a TS stream.
  private func accepts(_ contentType: String) -> Bool {
    let ct = contentType.lowercased().split(separator: ";").first.map { $0.trimmingCharacters(in: .whitespaces) } ?? ""
    if ct.hasPrefix("text/html") || ct.hasPrefix("application/json") || ct.hasPrefix("image/") { return false }
    // A link that does not say its format may answer with a playlist as text/plain: MpvPlayerView reads it (sniff).
    if ct.hasPrefix("text/") && format != "hls" && format != "other" { return false }
    return !(format == "ts" && ["video/mp4", "video/webm", "video/x-matroska"].contains(ct))
  }

  /// FFmpeg's HTTP errors are FFERRTAG(0xF8, '4' or '5', digit or 'X', digit or 'X'). Returns the status (0 for a 4xx it
  /// does not name, 500 for any 5xx), or nil for any other error.
  private static func httpStatus(of error: Int32) -> Int? {
    let v = UInt32(bitPattern: -error)
    let bytes = [(v >> 8) & 0xFF, (v >> 16) & 0xFF, (v >> 24) & 0xFF].map { UInt8($0) }
    guard v & 0xFF == 0xF8, bytes[0] == 0x34 || bytes[0] == 0x35 else { return nil }
    return Int(String(decoding: bytes, as: UTF8.self)) ?? (bytes[0] == 0x35 ? 500 : 0)
  }

  private func disconnect() { if io != nil { avio_closep(&io) } }

  private func connect() -> Bool {
    disconnect()
    given = 0
    let to = target ?? url
    var options: OpaquePointer?
    defer { av_dict_free(&options) }
    var lines = ""
    // Credentials meant for the panel never go to the target's origin on the later requests. The first request's own
    // redirects are FFmpeg's, which sends every header there too: its public API cannot stop at a redirect and say
    // where it led, and asking the panel first would cost one more connection.
    let elsewhere = target.map { Self.origin(of: $0) != Self.origin(of: url) } ?? false
    for (name, value) in headers {
      let clean = { (s: String) in String(s.unicodeScalars.filter { $0 != "\r" && $0 != "\n" }) }
      if name.lowercased() == "user-agent" { av_dict_set(&options, "user_agent", clean(value), 0) }
      else if !(elsewhere && name.lowercased() == "authorization") { lines += "\(clean(name)): \(clean(value))\r\n" }
    }
    if !lines.isEmpty { av_dict_set(&options, "headers", lines, 0) }
    if live { av_dict_set(&options, "seekable", "0", 0) } // no Range header
    else if position > 0 { av_dict_set_int(&options, "offset", position, 0) }
    av_dict_set(&options, "rw_timeout", "15000000", 0) // microseconds
    av_dict_set(&options, "reconnect", "0", 0) // reconnects belong to the app
    av_dict_set(&options, "tls_verify", "1", 0)
    av_dict_set(&options, "ca_file", Certificates.file, 0)
    // A redirect never leads to a local file or another protocol.
    av_dict_set(&options, "protocol_whitelist", "http,https,tls,tcp,httpproxy", 0)
    var stop = AVIOInterruptCB(callback: { $0!.assumingMemoryBound(to: Int32.self).pointee }, opaque: cancelled)
    let result = avio_open2(&io, to, AVIO_FLAG_READ, &stop, &options)
    guard result >= 0 else {
      io = nil
      guard cancelled.pointee == 0 else { return false }
      let status = Self.httpStatus(of: result)
      // The target's token may have run out: the panel gets one chance to hand out a fresh one.
      if target != nil, !refreshed, status.map(Self.stale) ?? true {
        target = nil
        refreshed = true
        return connect()
      }
      httpStatus = status
      unreachable = status == nil
      return false
    }
    location = option("location")
    if !live, target == nil, let l = location, l != url { target = l }
    contentType = option("mime_type") ?? ""
    if !accepts(contentType) { notMedia = true; disconnect(); return false }
    if !live, size < 0 {
      size = avio_size(io)
      ranges = io!.pointee.seekable != 0
    }
    return true
  }

  /// A redirect target that no longer serves this file. 0 (a 4xx FFmpeg does not name, 410 among them) may be a limit:
  /// not stale, so a 410 ends the film here.
  private static func stale(_ status: Int) -> Bool { [401, 403, 404].contains(status) || status >= 500 }

  private static func origin(of url: String) -> String {
    guard let u = URLComponents(string: url) else { return url }
    return "\(u.scheme?.lowercased() ?? "")://\(u.host?.lowercased() ?? ""):\(u.port.map { String($0) } ?? "")"
  }
}
