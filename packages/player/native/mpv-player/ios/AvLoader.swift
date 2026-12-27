import AVFoundation
import Foundation

/// The network of one AVPlayer file (AvPlayerView): its asset's URL is the stream's own with `monk+` before it, so
/// AVFoundation asks this delegate for every byte, and this class fetches them with one URLSession of its own, one
/// request at a time. That gives what AVPlayer alone cannot: the HTTP status, a check that the answer is media, the
/// stream's headers, the redirect rule (types.ts Stream) and a close that is confirmed.
final class AvLoader: NSObject, AVAssetResourceLoaderDelegate, URLSessionDataDelegate {
  static let prefix = "monk+"

  /// Every delegate call, of the resource loader and of the session, runs here.
  let queue = DispatchQueue(label: "tv.monk.av.loader")
  private let url: URL
  private let headers: [String: String]
  private let live: Bool
  private var session: URLSession!

  /// All below only on `queue`.
  /// Not live: where the first request was redirected to. Later requests go there, not through the panel again.
  private var target: URL?
  /// The target failed and the panel was asked again: one chance, and another after each drop resumed (as HttpSource).
  private var refreshed = false
  /// Every loading request not answered yet, oldest first.
  private var pending: [AVAssetResourceLoadingRequest] = []
  /// The one request on the network, and for which loading request.
  private var task: URLSessionDataTask?
  private var serving: AVAssetResourceLoadingRequest?
  /// The task was cancelled to serve a newer request (a seek): its loading request waits for its turn again.
  private var preempted = false
  /// The task's answer was a stale target: the same loading request goes to the given URL once more.
  private var again = false
  /// The loading request had all it asked for while the server was still sending (a 200 to a range): the task was
  /// cancelled so that the next request may start.
  private var satisfied = false
  /// The file offsets of the task's first byte and of its next one, and the last one the server said it sends (nil: to the end).
  private var began: Int64 = 0
  private var pos: Int64 = 0
  private var last: Int64?
  /// Bytes of a 200 answer to skip, when the server ignored the Range header.
  private var skip: Int64 = 0
  /// An MP4's index (moov) may carry a cover of many MB in its last box (udta). AVPlayer reads the index whole, and past
  /// about 16 MB it plays two seconds and never asks for more. So in a large index the loader looks for that box, one
  /// small request per box, and gives AVPlayer an index that ends before it, followed by a box to skip (`changes`).
  /// The offset of the next box header to read (nil: nothing more to look for).
  private var box: Int64? = 0
  /// Where the large index starts and ends.
  private var index: Range<Int64>?
  /// The header at `box` needs a request of its own, before any loading request goes on.
  private var looking = false
  /// What that request received so far (nil: the request on the network is a loading request's).
  private var header: Data?
  /// The bytes AVPlayer receives in place of the file's, by offset.
  private var changes: [Int64: UInt8] = [:]
  private static let largeIndex: Int64 = 4 << 20
  /// The file's first bytes, until they say whether it is media.
  private var head = Data()
  private var judged = false
  private var closed = false
  private var invalid = false
  private var whenClosed: [() -> Void] = []

  /// A 2xx answer whose first bytes are media: only then may AvPlayerView fall back to mpv.
  private var sawMedia = false
  /// The first refusal or failure, as AvPlayerView reports it (mpv.ts failure()). Set once.
  private var failure: [String: Any]?
  /// On the main thread, once: the source cannot go on.
  var onFailure: (([String: Any]) -> Void)?

  init(url: URL, headers: [String: String], live: Bool) {
    self.url = url
    self.headers = headers
    self.live = live
    super.init()
    let config = URLSessionConfiguration.ephemeral
    config.httpMaximumConnectionsPerHost = 1
    config.requestCachePolicy = .reloadIgnoringLocalCacheData
    config.urlCache = nil
    config.timeoutIntervalForRequest = 15
    let delegates = OperationQueue()
    delegates.maxConcurrentOperationCount = 1
    delegates.underlyingQueue = queue
    session = URLSession(configuration: config, delegate: self, delegateQueue: delegates)
  }

  /// What the loader saw so far (any thread but `queue`).
  var outcome: (failure: [String: Any]?, media: Bool) { queue.sync { (failure, sawMedia) } }

  /// The asset's URL for a stream URL.
  static func asset(_ url: URL) -> URL? { URL(string: prefix + url.absoluteString) }

  /// Refuses every pending and later loading request, cancels the request on the network and ends the session. `done`
  /// on the main thread once the session says its last task ended (finishTasksAndInvalidate: didBecomeInvalidWithError
  /// comes after the last task's last delegate call).
  func close(_ done: @escaping () -> Void) {
    queue.async { [self] in
      whenClosed.append(done)
      if invalid { return settle() }
      guard !closed else { return }
      closed = true
      let all = pending
      pending = []
      serving = nil
      all.forEach { finish($0, NSError(domain: NSURLErrorDomain, code: NSURLErrorCancelled)) }
      task?.cancel()
      session.finishTasksAndInvalidate()
    }
  }

  private func settle() {
    let all = whenClosed
    whenClosed = []
    DispatchQueue.main.async { all.forEach { $0() } }
  }

  // MARK: AVAssetResourceLoaderDelegate

  func resourceLoader(_ loader: AVAssetResourceLoader,
                      shouldWaitForLoadingOfRequestedResource r: AVAssetResourceLoadingRequest) -> Bool {
    guard let s = r.request.url?.absoluteString, s.hasPrefix(Self.prefix) else { return false }
    if closed || failure != nil {
      finish(r, NSError(domain: NSURLErrorDomain, code: NSURLErrorCancelled))
      return true
    }
    pending.append(r)
    // The newest request is the one AVPlayer waits for (a seek), so the one on the network gives way and goes on from
    // where it got to afterwards. Never two at once. One with little left ends first: AVPlayer waits for that piece of
    // the index too, and it would come after all the video of the new one.
    if task != nil, header == nil, !short, !preempted, !satisfied { preempted = true; task?.cancel() }
    pump()
    return true
  }

  func resourceLoader(_ loader: AVAssetResourceLoader, didCancel r: AVAssetResourceLoadingRequest) {
    pending.removeAll { $0 === r }
    if serving === r { serving = nil; task?.cancel() }
  }

  /// The request on the network ends within 64 KB.
  private var short: Bool {
    guard let d = serving?.dataRequest, !d.requestsAllDataToEndOfResource else { return false }
    return d.requestedOffset + Int64(d.requestedLength) - pos <= 65536
  }

  // MARK: the one request

  /// Starts the newest request when none is on the network.
  private func pump() {
    guard !closed, failure == nil, task == nil, let r = pending.last else { return }
    if looking, let at = box {
      header = Data()
      return send("bytes=\(at)-\(at + 15)")
    }
    var range: String?
    let from = live ? 0 : r.dataRequest?.currentOffset ?? 0
    if !live {
      var end: Int64? // inclusive; nil: to the end of the file
      if let d = r.dataRequest, !d.requestsAllDataToEndOfResource, d.requestedLength > 0 {
        end = d.requestedOffset + Int64(d.requestedLength) - 1
        if from > end! { return done(r) }
      } else if r.dataRequest == nil {
        end = 1 // what the file is, not its bytes
      }
      // The first bytes say whether the answer is media, and the first box: a shorter first request asks for them all.
      if !judged, from == 0, let e = end, e < 15 { end = 15 }
      range = end.map { "bytes=\(from)-\($0)" } ?? "bytes=\(from)-"
    }
    serving = r
    began = from
    pos = from
    last = nil
    skip = 0
    preempted = false
    again = false
    satisfied = false
    send(range)
  }

  private func send(_ range: String?) {
    let to = target ?? url
    var request = URLRequest(url: to)
    request.setValue(range, forHTTPHeaderField: "Range")
    // Credentials meant for the panel never go to the target's origin.
    let elsewhere = Self.origin(to) != Self.origin(url)
    for (name, value) in headers where !(elsewhere && name.lowercased() == "authorization") {
      request.setValue(value.filter { $0 != "\r" && $0 != "\n" }, forHTTPHeaderField: name)
    }
    request.cachePolicy = .reloadIgnoringLocalCacheData
    let t = session.dataTask(with: request)
    task = t
    t.resume()
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                  newRequest: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
    var next = newRequest
    if let u = next.url, Self.origin(u) != Self.origin(url) { next.setValue(nil, forHTTPHeaderField: "Authorization") }
    // A redirect never leads to another protocol.
    let scheme = next.url?.scheme?.lowercased()
    completionHandler(scheme == "http" || scheme == "https" ? next : nil)
  }

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
                  completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
    guard dataTask === task, let http = response as? HTTPURLResponse else { return completionHandler(.cancel) }
    if header != nil { return completionHandler(http.statusCode == 206 ? .allow : .cancel) }
    guard let r = serving else { return completionHandler(.cancel) }
    let status = http.statusCode
    guard (200..<300).contains(status) else {
      // The target's token may have run out: the panel gets one chance to hand out a fresh one.
      if !live, target != nil, !refreshed, Self.stale(status) { again = true }
      else { fail(["kind": "http", "status": status]) }
      return completionHandler(.cancel)
    }
    if !Self.accepts(http.value(forHTTPHeaderField: "Content-Type") ?? "") {
      fail(["kind": "notMedia"])
      return completionHandler(.cancel)
    }
    if !live, target == nil, let u = http.url, u != url { target = u }
    let range = http.value(forHTTPHeaderField: "Content-Range").flatMap(Self.range)
    if status == 206, let range = range { last = range.last } else if status == 200 {
      if pos > 0 { skip = pos }
      last = http.expectedContentLength > 0 ? http.expectedContentLength - 1 : nil
    }
    if let info = r.contentInformationRequest {
      info.contentType = AVFileType.mp4.rawValue
      info.isByteRangeAccessSupported = status == 206
      if let total = range?.total { info.contentLength = total }
      else if status == 200, http.expectedContentLength > 0 { info.contentLength = http.expectedContentLength }
    }
    completionHandler(.allow)
  }

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
    guard dataTask === task, !closed, failure == nil else { return }
    if header != nil { header?.append(data); return }
    guard let r = serving, !satisfied, !looking else { return }
    var chunk = data
    if skip > 0 {
      let n = Int(min(skip, Int64(chunk.count)))
      chunk = chunk.dropFirst(n)
      skip -= Int64(n)
      if chunk.isEmpty { return }
    }
    let at = pos
    pos += Int64(chunk.count)
    if !judged, at == Int64(head.count) {
      head.append(chunk.prefix(8 - head.count))
      if head.count >= 8 {
        judged = true
        // A page, JSON, a playlist or a message where the file should start: a refusal, never media to try elsewhere.
        if Self.text(head) {
          fail(["kind": "notMedia"])
          return
        }
        sawMedia = true
      }
    }
    if !live {
      chunk = look(chunk, at)
      for (offset, byte) in changes where offset >= at && offset < at + Int64(chunk.count) {
        chunk[chunk.startIndex + Int(offset - at)] = byte
      }
    }
    guard let d = r.dataRequest, !r.isFinished, !r.isCancelled else { return wanted(r) }
    // Only the bytes it asked for: a server that ignored the range sends more.
    var give = chunk
    let bounded = !d.requestsAllDataToEndOfResource && d.requestedLength > 0
    if bounded {
      let left = d.requestedOffset + Int64(d.requestedLength) - d.currentOffset
      give = chunk.prefix(Int(max(0, min(left, Int64(chunk.count)))))
    }
    if !give.isEmpty { d.respond(with: give) }
    if looking { // the loading request goes on from here once the boxes are known
      preempted = true
      task?.cancel()
      return
    }
    if bounded, d.currentOffset >= d.requestedOffset + Int64(d.requestedLength) { done(r) }
    wanted(r)
  }

  /// Reads the box headers in `chunk`, whose first byte is the file's `at`. When one is cut, or a large index starts,
  /// what comes before it, and `looking`.
  private func look(_ chunk: Data, _ at: Int64) -> Data {
    while let b = box, b >= at, b < at + Int64(chunk.count) {
      let bytes = chunk.dropFirst(Int(b - at)).prefix(16)
      if bytes.count == 16 { read(bytes) } else { looking = true }
      if looking { return chunk.prefix(Int(b - at)) }
    }
    return chunk
  }

  /// The header at `box`: goes on to the next one, or ends the search.
  private func read(_ bytes: Data) {
    guard let at = box else { return }
    let b = [UInt8](bytes)
    let number = { (r: Range<Int>) in b[r].reduce(Int64(0)) { $0 << 8 | Int64($1) } }
    box = nil
    looking = false
    guard b.count == 16 else { return }
    let long = number(0..<4) == 1, size = long ? number(8..<16) : number(0..<4)
    guard size >= 8, size < Int64.max - at else { return }
    let type = String(decoding: b[4..<8], as: UTF8.self), end = at + size
    if let i = index {
      if type == "udta", end == i.upperBound {
        // The index's new size, and the box after it one to skip.
        let shorter = UInt32(at - i.lowerBound)
        for n in 0..<4 {
          changes[i.lowerBound + Int64(n)] = UInt8(truncatingIfNeeded: shorter >> (24 - 8 * n))
          changes[at + 4 + Int64(n)] = [UInt8]("free".utf8)[n]
        }
      } else if end < i.upperBound {
        box = end
        looking = true
      }
    } else if type == "moov" {
      guard !long, size > Self.largeIndex else { return }
      index = at..<end
      box = at + 8
      looking = true
    } else if Self.boxes.contains(type) {
      box = end
    }
  }

  /// The loading request has all it asked for (and the head is judged): if the server would go on sending, the task
  /// is cancelled so that the next request does not wait behind the rest of the file.
  private func wanted(_ r: AVAssetResourceLoadingRequest) {
    guard r.isFinished || r.isCancelled, judged || pos >= 8 else { return }
    if last.map({ pos <= $0 }) ?? true {
      satisfied = true
      task?.cancel()
    }
  }

  func urlSession(_ session: URLSession, task t: URLSessionTask, didCompleteWithError error: Error?) {
    guard t === task else { return }
    task = nil
    let r = serving
    serving = nil
    if closed || failure != nil { return }
    if let h = header {
      // Whatever went wrong, the loading request's own answer will tell.
      header = nil
      looking = false
      read(h)
      return pump()
    }
    if again {
      // The panel's URL once more, for a fresh redirect (the same loading request).
      target = nil
      refreshed = true
      return pump()
    }
    if preempted || satisfied { return pump() }
    if let e = error as NSError? {
      if e.code == NSURLErrorCancelled, e.domain == NSURLErrorDomain { return pump() } // AVPlayer cancelled it
      // The server closed it halfway: the same loading request goes on from the same byte on a new request.
      if !live, skip == 0, pos - began >= 65536, !Self.tls(e) { refreshed = false; return pump() }
      if !live, target != nil, !refreshed { again = true; target = nil; refreshed = true; return pump() }
      return fail(["kind": Self.tls(e) ? "tls" : "network"])
    }
    guard let r = r else { return pump() }
    done(r)
  }

  func urlSession(_ session: URLSession, didBecomeInvalidWithError error: Error?) {
    invalid = true
    settle()
  }

  // MARK: helpers

  private func done(_ r: AVAssetResourceLoadingRequest) {
    pending.removeAll { $0 === r }
    if !r.isFinished, !r.isCancelled { r.finishLoading() }
    if task == nil { pump() }
  }

  private func finish(_ r: AVAssetResourceLoadingRequest, _ e: Error) {
    if !r.isFinished, !r.isCancelled { r.finishLoading(with: e) }
  }

  /// The source cannot go on: every loading request fails, nothing more is asked.
  private func fail(_ f: [String: Any]) {
    guard failure == nil else { return }
    failure = f
    let all = pending
    pending = []
    let code = f["status"] as? Int ?? NSURLErrorCannotLoadFromNetwork
    all.forEach { finish($0, NSError(domain: "monk", code: code)) }
    task?.cancel()
    let tell = onFailure
    DispatchQueue.main.async { tell?(f) }
  }

  private static func tls(_ e: NSError) -> Bool {
    e.domain == NSURLErrorDomain && (e.code <= NSURLErrorSecureConnectionFailed && e.code >= NSURLErrorClientCertificateRequired)
  }

  /// A redirect target that no longer serves this file (as HttpSource).
  private static func stale(_ status: Int) -> Bool { [401, 403, 404, 410].contains(status) || status >= 500 }

  /// "bytes 0-7/1234": the last byte sent and the file's length.
  private static func range(_ v: String) -> (last: Int64, total: Int64?)? {
    let parts = v.split(separator: " ").last?.split(separator: "/") ?? []
    guard parts.count == 2, let end = parts[0].split(separator: "-").last, let last = Int64(end) else { return nil }
    return (last, Int64(parts[1]))
  }

  /// Same rule as the app's (gate.ts notMedia): no page, JSON, image or other text.
  static func accepts(_ contentType: String) -> Bool {
    let ct = contentType.lowercased().split(separator: ";").first.map { $0.trimmingCharacters(in: .whitespaces) } ?? ""
    return !(ct.hasPrefix("text/") || ct.hasPrefix("application/json") || ct.hasPrefix("image/"))
  }

  /// The boxes an MP4 or QuickTime file may start with (their size may happen to read as text).
  private static let boxes: Set<String> = ["ftyp", "moov", "mdat", "free", "skip", "wide", "pdin", "styp", "sidx", "uuid", "moof"]

  /// The first 8 bytes are text (a BOM, or printable ASCII and line breaks only) and no MP4 box: not media. Anything
  /// else may be media one of the players reads (an MP4 box, Matroska's EBML, TS), so AVPlayer may try it.
  static func text(_ b: Data) -> Bool {
    let bytes = [UInt8](b.prefix(8))
    if bytes.starts(with: [0xEF, 0xBB, 0xBF]) { return true }
    if bytes.count == 8, boxes.contains(String(decoding: bytes[4..<8], as: UTF8.self)) { return false }
    return bytes.allSatisfy { (0x20...0x7E).contains($0) || $0 == 0x09 || $0 == 0x0A || $0 == 0x0D }
  }

  private static func origin(_ u: URL) -> String {
    "\(u.scheme?.lowercased() ?? "")://\(u.host?.lowercased() ?? ""):\(u.port.map { String($0) } ?? "")"
  }
}
