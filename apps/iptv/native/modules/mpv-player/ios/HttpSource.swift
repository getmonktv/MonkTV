import Foundation
import Libavformat
import Libavutil

/// One progressive source, read with FFmpeg's HTTP client (the one mpv uses) through its public API. FFmpeg's own seek
/// sends the new request while the old one is still open. Here the old one is closed first: avio_closep returns once its
/// socket is closed. Nothing is read ahead of mpv, so a fast server waits. mpv's demuxer threads call it, one at a time.
final class HttpSource {
  private static let endOfFile: Int32 = -0x2046_4F45 // AVERROR_EOF, a macro that Swift does not import

  private let url: String
  private let headers: [String: String]
  private let live: Bool
  private var io: UnsafeMutablePointer<AVIOContext>?
  private var position: Int64 = 0
  private var size: Int64 = -1
  /// Read by FFmpeg while it connects or waits for data.
  private let cancelled = UnsafeMutablePointer<Int32>.allocate(capacity: 1)

  private let lock = NSLock()
  private var opened = false
  private var closed = false
  private var waiting: [() -> Void] = []

  init(url: String, headers: [String: String], live: Bool) {
    self.url = url
    self.headers = headers
    self.live = live
    cancelled.initialize(to: 0)
  }

  deinit { cancelled.deallocate() }

  /// Ends a connect or a read that waits. Nothing can be opened after it. Never blocks.
  func cancel() {
    cancelled.pointee = 1
    lock.lock()
    if !opened { closed = true } // mpv has not opened it, and now cannot
    lock.unlock()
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
    let first = !opened && !closed && cancelled.pointee == 0
    if first { opened = true }
    lock.unlock()
    guard first else { return false }
    if connect() { return true }
    close()
    return false
  }

  func read(_ out: UnsafeMutablePointer<CChar>, _ most: UInt64) -> Int64 {
    if cancelled.pointee != 0 { return -1 }
    if size >= 0, position >= size { return 0 }
    if io == nil, !connect() { return -1 }
    let want = Int32(min(most, UInt64(Int32.max)))
    let n = out.withMemoryRebound(to: UInt8.self, capacity: Int(want)) { avio_read_partial(io, $0, want) }
    if n == 0 || n == Self.endOfFile { return 0 }
    if n < 0 { return -1 }
    position += Int64(n)
    return Int64(n)
  }

  /// The next read opens the new request: several seeks in a row cost one.
  func seek(_ to: Int64) -> Bool {
    if live || to < 0 || cancelled.pointee != 0 { return false }
    if to == position { return true }
    disconnect()
    position = to
    return true
  }

  var length: Int64? { live || size < 0 ? nil : size }

  func close() {
    disconnect()
    lock.lock()
    closed = true
    lock.unlock()
    settle()
  }

  // MARK: the one request

  private func disconnect() { if io != nil { avio_closep(&io) } }

  private func connect() -> Bool {
    disconnect()
    var options: OpaquePointer?
    defer { av_dict_free(&options) }
    var lines = ""
    for (name, value) in headers {
      let clean = { (s: String) in String(s.unicodeScalars.filter { $0 != "\r" && $0 != "\n" }) }
      if name.lowercased() == "user-agent" { av_dict_set(&options, "user_agent", clean(value), 0) }
      else { lines += "\(clean(name)): \(clean(value))\r\n" }
    }
    if !lines.isEmpty { av_dict_set(&options, "headers", lines, 0) }
    if live { av_dict_set(&options, "seekable", "0", 0) } // no Range header
    else if position > 0 { av_dict_set_int(&options, "offset", position, 0) }
    av_dict_set(&options, "rw_timeout", "15000000", 0) // microseconds
    av_dict_set(&options, "tls_verify", "1", 0)
    av_dict_set(&options, "ca_file", Certificates.file, 0)
    // A redirect never leads to a local file or another protocol.
    av_dict_set(&options, "protocol_whitelist", "http,https,tls,tcp,httpproxy", 0)
    var stop = AVIOInterruptCB(callback: { $0!.assumingMemoryBound(to: Int32.self).pointee }, opaque: cancelled)
    guard avio_open2(&io, url, AVIO_FLAG_READ, &stop, &options) >= 0 else { io = nil; return false }
    if !live, size < 0 { size = avio_size(io) }
    return true
  }
}
