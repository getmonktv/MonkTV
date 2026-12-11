import AVFoundation
import Foundation

/// The network of one AVPlayer source (AvPlayerView): its asset's URL is the stream's own with `monk+` before it, so
/// AVFoundation asks this delegate for every byte of a file and every playlist of HLS, and this class fetches them with
/// one URLSession of its own, one request at a time. That gives what AVPlayer alone cannot: the HTTP status, a check
/// that the answer is media, the stream's headers, the redirect rule (types.ts Stream) and a close that is confirmed.
/// HLS segments are not ours: a segment's loading request accepts only a redirect, so the playlists point to them
/// directly and AVFoundation fetches them itself (with the stream's User-Agent).
final class AvLoader: NSObject, AVAssetResourceLoaderDelegate, URLSessionDataDelegate {
  static let prefix = "monk+"

  /// Every delegate call, of the resource loader and of the session, runs here.
  let queue = DispatchQueue(label: "tv.monk.av.loader")
  private let url: URL
  private let headers: [String: String]
  private let live: Bool
  private let hls: Bool
  private var session: URLSession!

  /// All below only on `queue`.
  /// Not live: where the first request was redirected to. Later requests go there, not through the panel again.
  private var target: URL?
  /// The target failed once and the panel was asked again: one chance per source, never more.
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
  /// A playlist's body, and where each playlist's last answer came from (its reloads go there).
  private var body = Data()
  private var finals: [String: URL] = [:]
  /// Bytes of a 200 answer to skip, when the server ignored the Range header.
  private var skip: Int64 = 0
  /// The first bytes of the file are checked once.
  private var sniffed = false
  private var closed = false
  private var invalid = false
  private var whenClosed: [() -> Void] = []

  /// A 2xx answer that is media (for HLS: a playlist): only then may AvPlayerView fall back to mpv.
  private var sawMedia = false
  /// The first refusal or failure, as AvPlayerView reports it (mpv.ts failure()). Set once.
  private var failure: [String: Any]?
  /// On the main thread, once: the source cannot go on.
  var onFailure: (([String: Any]) -> Void)?

  init(url: URL, headers: [String: String], live: Bool, hls: Bool) {
    self.url = url
    self.headers = headers
    self.live = live
    self.hls = hls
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
    // A file: the newest request is the one AVPlayer waits for (a seek), so the one on the network gives way and goes on
    // from where it got to afterwards. Never two at once.
    if !hls, task != nil, !preempted { preempted = true; task?.cancel() }
    pump()
    return true
  }

  func resourceLoader(_ loader: AVAssetResourceLoader, didCancel r: AVAssetResourceLoadingRequest) {
    pending.removeAll { $0 === r }
    if serving === r { serving = nil; task?.cancel() }
  }

  // MARK: the one request

  /// Starts the next request when none is on the network: HLS in order, a file the newest.
  private func pump() {
    guard !closed, failure == nil, task == nil, let r = hls ? pending.first : pending.last else { return }
    let s = r.request.url!.absoluteString
    let real = URL(string: String(s.dropFirst(Self.prefix.count)))
    guard let given = real else { return fail(["kind": "source"]) }
    var to: URL
    var request: URLRequest
    if hls {
      to = finals[s] ?? given
      request = URLRequest(url: to)
    } else {
      to = target ?? url
      request = URLRequest(url: to)
      if r.dataRequest == nil, !live {
        request.setValue("bytes=0-1", forHTTPHeaderField: "Range") // what the file is, not its bytes
      } else if let d = r.dataRequest, !live {
        let from = d.currentOffset
        if d.requestsAllDataToEndOfResource || d.requestedLength <= 0 {
          request.setValue("bytes=\(from)-", forHTTPHeaderField: "Range")
        } else {
          let end = d.requestedOffset + Int64(d.requestedLength) - 1
          if from > end { return done(r) }
          request.setValue("bytes=\(from)-\(end)", forHTTPHeaderField: "Range")
        }
      }
    }
    // Credentials meant for the panel never go to the target's origin.
    let elsewhere = Self.origin(to) != Self.origin(url)
    for (name, value) in headers where !(elsewhere && name.lowercased() == "authorization") {
      request.setValue(value.filter { $0 != "\r" && $0 != "\n" }, forHTTPHeaderField: name)
    }
    request.cachePolicy = .reloadIgnoringLocalCacheData
    serving = r
    body = Data()
    skip = 0
    preempted = false
    again = false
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
    guard dataTask === task, let r = serving, let http = response as? HTTPURLResponse else { return completionHandler(.cancel) }
    let status = http.statusCode
    guard (200..<300).contains(status) else {
      // The target's token may have run out: the panel gets one chance to hand out a fresh one.
      if !hls, target != nil, !refreshed, Self.stale(status) { again = true }
      else { fail(["kind": "http", "status": status]) }
      return completionHandler(.cancel)
    }
    if !Self.accepts(http.value(forHTTPHeaderField: "Content-Type") ?? "", hls: hls) {
      fail(["kind": "notMedia"])
      return completionHandler(.cancel)
    }
    if hls {
      if let u = http.url { finals[r.request.url!.absoluteString] = u }
      return completionHandler(.allow)
    }
    if !live, target == nil, let u = http.url, u != url { target = u }
    let from = r.dataRequest?.currentOffset ?? 0
    if status == 200, from > 0 { skip = from }
    if let info = r.contentInformationRequest {
      info.contentType = AVFileType.mp4.rawValue
      info.isByteRangeAccessSupported = status == 206
      if let range = http.value(forHTTPHeaderField: "Content-Range"), let total = range.split(separator: "/").last,
         let n = Int64(total) { info.contentLength = n }
      else if status == 200, http.expectedContentLength > 0 { info.contentLength = http.expectedContentLength }
    }
    completionHandler(.allow)
  }

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
    guard dataTask === task, let r = serving, !closed else { return }
    if hls {
      body.append(data)
      if body.count > 4 << 20 { fail(["kind": "notMedia"]); dataTask.cancel() }
      return
    }
    var chunk = data
    if skip > 0 {
      let n = Int(min(skip, Int64(chunk.count)))
      chunk = chunk.dropFirst(n)
      skip -= Int64(n)
      if chunk.isEmpty { return }
    }
    // The first box of the file: an MP4 starts with one of these, never a page or another container.
    if !sniffed, r.dataRequest?.currentOffset == 0 {
      sniffed = true
      if chunk.count >= 8, !Self.boxes.contains(String(decoding: chunk[chunk.startIndex + 4..<chunk.startIndex + 8], as: UTF8.self)) {
        fail(["kind": "notMedia"])
        dataTask.cancel()
        return
      }
    }
    sawMedia = true
    r.dataRequest?.respond(with: chunk)
    if let d = r.dataRequest, !d.requestsAllDataToEndOfResource, d.requestedLength > 0,
       d.currentOffset >= d.requestedOffset + Int64(d.requestedLength) {
      done(r) // all it asked for: the next request may start once this one has ended
    }
  }

  func urlSession(_ session: URLSession, task t: URLSessionTask, didCompleteWithError error: Error?) {
    guard t === task else { return }
    task = nil
    let r = serving
    serving = nil
    if closed || failure != nil { return }
    if again {
      // The panel's URL once more, for a fresh redirect (the same loading request).
      target = nil
      refreshed = true
      return pump()
    }
    if preempted { return pump() }
    if let e = error as NSError? {
      if e.code == NSURLErrorCancelled, e.domain == NSURLErrorDomain { return pump() } // AVPlayer cancelled it
      if !hls, target != nil, !refreshed { again = true; target = nil; refreshed = true; return pump() }
      return fail(["kind": Self.tls(e) ? "tls" : "network"])
    }
    guard let r = r else { return pump() }
    if hls {
      guard let text = String(data: body, encoding: .utf8),
            text.trimmingCharacters(in: CharacterSet(charactersIn: "\u{FEFF}").union(.whitespacesAndNewlines)).hasPrefix("#EXTM3U"),
            let base = t.response?.url ?? t.originalRequest?.url else { return fail(["kind": "notMedia"]) }
      sawMedia = true
      r.dataRequest?.respond(with: Data(Self.rewrite(text, base: base).utf8))
    }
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

  /// Same rule as the app's (gate.ts notMedia): no page, JSON or image; no text but a playlist.
  static func accepts(_ contentType: String, hls: Bool) -> Bool {
    let ct = contentType.lowercased().split(separator: ";").first.map { $0.trimmingCharacters(in: .whitespaces) } ?? ""
    if ct.hasPrefix("text/html") || ct.hasPrefix("application/json") || ct.hasPrefix("image/") { return false }
    return !(ct.hasPrefix("text/") && !hls)
  }

  /// The boxes an MP4 or QuickTime file may start with.
  private static let boxes: Set<String> = ["ftyp", "moov", "mdat", "free", "skip", "wide", "pdin", "styp", "sidx", "uuid", "moof"]

  private static func origin(_ u: URL) -> String {
    "\(u.scheme?.lowercased() ?? "")://\(u.host?.lowercased() ?? ""):\(u.port.map { String($0) } ?? "")"
  }

  /// A playlist for AVFoundation: the playlists it points to come back here (`monk+`), segments, keys and init sections
  /// go straight to their absolute http(s) URL. Text only: nothing of the media changes.
  static func rewrite(_ text: String, base: URL) -> String {
    let master = text.contains("#EXT-X-STREAM-INF")
    let abs = { (s: String) -> String in URL(string: s, relativeTo: base)?.absoluteURL.absoluteString ?? s }
    let ours = { (s: String) -> String in
      let a = abs(s)
      return a.lowercased().hasPrefix("http") ? prefix + a : a
    }
    return text.components(separatedBy: .newlines).map { raw -> String in
      let line = raw.trimmingCharacters(in: .whitespaces)
      if line.isEmpty { return raw }
      if !line.hasPrefix("#") { return master ? ours(line) : abs(line) }
      guard let r = line.range(of: "URI=\"[^\"]*\"", options: .regularExpression) else { return raw }
      let uri = String(line[r].dropFirst(5).dropLast())
      let playlist = ["#EXT-X-MEDIA:", "#EXT-X-I-FRAME-STREAM-INF:", "#EXT-X-RENDITION-REPORT:"].contains { line.hasPrefix($0) }
      let to = playlist ? ours(uri) : abs(uri)
      return line.replacingCharacters(in: r, with: "URI=\"\(to)\"")
    }.joined(separator: "\n")
  }
}
