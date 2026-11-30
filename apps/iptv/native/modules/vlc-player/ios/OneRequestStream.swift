import Foundation

/// How long the end of a cancelled request is waited for. Only a safety bound: without that end nothing new is opened.
private let closeMax: TimeInterval = 1

enum StreamFailure {
  case http(Int)
  case network(Int)
  /// The server ignored the Range header, so a seek cannot work.
  case noRange
  /// The previous request did not end in time: the next one is not opened.
  case stillOpen
}

/// What VLC reads a progressive source from, through VLCKit's documented `initWithStream:` (a seekable NSInputStream
/// subclass). VLC's own HTTP input sends the new request of a seek before it lets go of the old one (vlc_http_file_seek).
/// Here a request starts only after URLSession reported the end of the one before it.
final class OneRequestStream: InputStream, URLSessionDataDelegate {
  private static let high = 4 * 1024 * 1024
  private static let low = 1024 * 1024

  private let url: URL
  private let headers: [String: String]
  private let live: Bool
  private let onFailure: (StreamFailure) -> Void

  /// Guards everything below. VLC's input thread reads and seeks; the delegate queue fills the buffer.
  private let cond = NSCondition()
  private var session: URLSession?
  /// The request that runs or is being cancelled: nil only after didComplete.
  private var task: URLSessionDataTask?
  /// The bytes of `task` are not wanted any more.
  private var dropping = false
  private var paused = false
  private var buffer = Data()
  private var position: Int64 = 0
  private var requestedAt: Int64 = 0
  private var atEnd = false
  private var failed = false
  private var closed = false
  private var opened = false
  private weak var streamDelegate: StreamDelegate?

  init(url: URL, headers: [String: String], live: Bool, onFailure: @escaping (StreamFailure) -> Void) {
    self.url = url
    self.headers = headers
    self.live = live
    self.onFailure = onFailure
    super.init(data: Data())
  }

  // MARK: NSInputStream (VLC's input thread)

  override func open() { cond.lock(); opened = true; cond.unlock() } // the request waits for the first read: VLC may seek first
  override func close() { end { _ in } }
  override var hasBytesAvailable: Bool { true }
  override var streamError: Error? { nil }
  override var delegate: StreamDelegate? { get { streamDelegate } set { streamDelegate = newValue } }
  override func schedule(in _: RunLoop, forMode _: RunLoop.Mode) {}
  override func remove(from _: RunLoop, forMode _: RunLoop.Mode) {}
  override func getBuffer(_: UnsafeMutablePointer<UnsafeMutablePointer<UInt8>?>, length _: UnsafeMutablePointer<Int>) -> Bool { false }

  override var streamStatus: Stream.Status {
    cond.lock(); defer { cond.unlock() }
    return closed ? .closed : !opened ? .notOpen : failed ? .error : atEnd && buffer.isEmpty ? .atEnd : .open
  }

  override func property(forKey key: Stream.PropertyKey) -> Any? {
    guard key == .fileCurrentOffsetKey else { return nil }
    cond.lock(); defer { cond.unlock() }
    return NSNumber(value: position)
  }

  override func setProperty(_ value: Any?, forKey key: Stream.PropertyKey) -> Bool {
    guard key == .fileCurrentOffsetKey, let to = (value as? NSNumber)?.int64Value, to >= 0 else { return false }
    cond.lock(); defer { cond.unlock() }
    if closed || failed { return false }
    if to == position { return true }
    if live { return false }
    if to > position, to - position <= Int64(buffer.count) {
      buffer = Data(buffer.dropFirst(Int(to - position)))
      position = to
      return true
    }
    guard endRequest() else { fail(.stillOpen); return false }
    position = to
    atEnd = false
    return true
  }

  override func read(_ out: UnsafeMutablePointer<UInt8>, maxLength: Int) -> Int {
    cond.lock(); defer { cond.unlock() }
    while true {
      if closed || failed { return -1 }
      if !buffer.isEmpty { break }
      if atEnd { return 0 }
      if task == nil { start() }
      cond.wait()
    }
    let n = min(maxLength, buffer.count)
    buffer.copyBytes(to: out, count: n)
    buffer = n == buffer.count ? Data() : Data(buffer.dropFirst(n))
    position += Int64(n)
    if paused, buffer.count < Self.low { paused = false; task?.resume() }
    return n
  }

  // MARK: the one request (all with the lock held)

  private func start() {
    if session == nil {
      let c = URLSessionConfiguration.ephemeral
      c.urlCache = nil
      c.requestCachePolicy = .reloadIgnoringLocalCacheData
      c.httpMaximumConnectionsPerHost = 1
      c.timeoutIntervalForRequest = 15
      let q = OperationQueue()
      q.maxConcurrentOperationCount = 1
      session = URLSession(configuration: c, delegate: self, delegateQueue: q)
    }
    var r = URLRequest(url: url)
    for (k, v) in headers { r.setValue(v, forHTTPHeaderField: k) }
    r.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
    if position > 0 { r.setValue("bytes=\(position)-", forHTTPHeaderField: "Range") }
    requestedAt = position
    dropping = false
    paused = false
    task = session?.dataTask(with: r)
    task?.resume()
  }

  /// Cancels the request and waits until URLSession says it has ended. False: it has not.
  private func endRequest() -> Bool {
    buffer = Data()
    guard let t = task else { return true }
    dropping = true
    t.cancel()
    let limit = Date(timeIntervalSinceNow: closeMax)
    while task != nil { if !cond.wait(until: limit) { return task == nil } }
    return true
  }

  private func fail(_ f: StreamFailure) {
    if failed || closed { return }
    failed = true
    cond.broadcast()
    onFailure(f)
  }

  /// Nothing is ever requested after this. `done(true)` once the request has ended. Never blocks the caller.
  func end(_ done: @escaping (Bool) -> Void) {
    cond.lock()
    closed = true
    cond.broadcast() // a blocked read returns: VLC can stop
    cond.unlock()
    DispatchQueue.global(qos: .userInitiated).async { [self] in
      cond.lock()
      let ok = endRequest()
      let s = session
      session = nil
      cond.unlock()
      s?.invalidateAndCancel() // it keeps its delegate (this) until then
      done(ok)
    }
  }

  // MARK: URLSession (its delegate queue)

  func urlSession(_: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
                  completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
    cond.lock(); defer { cond.unlock() }
    guard dataTask === task, !dropping, !closed else { return completionHandler(.cancel) }
    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
    switch status {
    case 206, 200 where requestedAt == 0:
      return completionHandler(.allow)
    case 416: // a seek to the end of the file, whose size VLC does not know
      dropping = true
      atEnd = true
      cond.broadcast()
    case 200: fail(.noRange)
    default: fail(.http(status))
    }
    completionHandler(.cancel)
  }

  func urlSession(_: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
    cond.lock(); defer { cond.unlock() }
    guard dataTask === task, !dropping, !closed, !failed else { return }
    buffer.append(data)
    if !paused, buffer.count > Self.high { paused = true; dataTask.suspend() }
    cond.broadcast()
  }

  func urlSession(_: URLSession, task ended: URLSessionTask, didCompleteWithError error: Error?) {
    cond.lock(); defer { cond.unlock() }
    guard ended === task else { return }
    task = nil
    if !dropping, !closed, !failed {
      if let e = error { fail(.network((e as NSError).code)) } else { atEnd = true }
    }
    cond.broadcast()
  }
}
