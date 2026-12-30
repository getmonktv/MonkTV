import BackgroundTasks
import ExpoModulesCore

/// Films kept on an iPhone or iPad (src/native/downloads.ts), one at a time in a background session of the system's: it
/// goes on while the app is suspended or the screen is locked, and tries again by itself after a lost connection. There
/// are two, one that uses mobile data and one that does not. A stopped file goes on where it was in one of two ways:
/// - The system's own: the file is one request, and a stop gives back resume data. It needs a server that names the
///   file's version (an ETag or a date).
/// - In pieces, from a server that does not (most panels), over http: one request per PIECE, all handed to the system at
///   once so it goes through them without the app; a stop loses only the piece that was coming. One connection per host
///   in the session's settings, and HTTP/1.1 (http never has another), make them follow each other.
/// Whole files are in Application Support, out of iCloud's backup. Main thread only, but for joining the pieces.
///
/// Between two files the app has to run, to ask for the next one's link. Woken by the system for that, it gets the next
/// file put off: a minute at least, more each time, and until there is Wi-Fi and power. So from iOS 26 the app asks to run
/// on until the queue ends (`awake`), and what it starts in the background goes in a session of its own (`own`).
final class Downloads: NSObject, URLSessionDownloadDelegate, OpenStream {
  static let shared = Downloads()

  struct Job: Record {
    @Field var id: String = ""
    @Field var url: String = ""
    @Field var headers: [String: String] = [:]
    @Field var format: String = "other"
    @Field var name: String = ""
    @Field var mobileData: Bool = false
  }

  private static let piece: Int64 = 64 << 20
  /// The first piece asked for goes through the panel's redirect, the others where it landed (a panel counts a
  /// connection per redirect).
  private static let first: Int64 = 1 << 20

  var emit: (([String: Any]) -> Void)?
  /// The system started or woke the app for a session's events: to be called when they were handled, by its identifier.
  private var handled: [String: () -> Void] = [:]

  private static let names = ["tv.monk.downloads", "tv.monk.downloads.wifi"]
  private lazy var sessions = Self.names.map(session)
  private func session(_ name: String) -> URLSession {
    let c = URLSessionConfiguration.background(withIdentifier: name)
    c.allowsCellularAccess = name == Self.names[0]
    c.httpMaximumConnectionsPerHost = 1
    c.sessionSendsLaunchEvents = true
    c.isDiscretionary = false
    c.httpCookieStorage = nil
    c.urlCredentialStorage = nil
    // A server that sends nothing for a minute has gone: the system asks again from where it was, for a day at most.
    c.timeoutIntervalForRequest = 60
    c.timeoutIntervalForResource = 24 * 3600
    return URLSession(configuration: c, delegate: self, delegateQueue: .main)
  }
  /// In the app itself: only while the system lets it run (`awake`).
  private lazy var own: URLSession = {
    let c = URLSessionConfiguration.ephemeral
    c.httpMaximumConnectionsPerHost = 1
    c.httpCookieStorage = nil
    c.urlCredentialStorage = nil
    c.timeoutIntervalForRequest = 60
    return URLSession(configuration: c, delegate: self, delegateQueue: .main)
  }()
  private var job: Job?
  /// The file's tasks that have not ended: one, or its pieces.
  private var tasks: [URLSessionDownloadTask] = [] {
    didSet { Streams.download = tasks.isEmpty ? nil : self }
  }
  /// They ask an address given before (resume data, or where a redirect led): when it refuses, the new one is asked.
  private var old = false
  /// A piece from that address came: it serves pieces.
  private var gave = false
  /// They are in the app's own session.
  private var local = false
  /// Changes with every start and stop: what was put off is dropped.
  private var turn = 0
  /// What the task that ends brought.
  private var outcome: Outcome?
  /// To run once every task has ended.
  private var stopping: [() -> Void]?
  private var joining: String?
  private var told: CFTimeInterval = 0
  private enum Outcome { case whole(Int64), piece, failed(String), noPieces }

  // MARK: files

  private static let files = FileManager.default
  private static let root: URL = {
    let support = files.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    var dir = support.appendingPathComponent("downloads", isDirectory: true)
    try? files.createDirectory(at: dir, withIntermediateDirectories: true)
    var v = URLResourceValues()
    v.isExcludedFromBackup = true
    try? dir.setResourceValues(v)
    return dir
  }()
  private static func folder(_ id: String) -> URL { root.appendingPathComponent(id, isDirectory: true) }
  private static func file(_ id: String, _ name: String) -> URL { folder(id).appendingPathComponent(name) }
  private static func names(_ id: String) -> [String] { (try? files.contentsOfDirectory(atPath: folder(id).path)) ?? [] }
  /// The whole file: `file.<format>`, since AVPlayer goes by the extension.
  private static func whole(_ id: String) -> URL? { names(id).first { $0.hasPrefix("file.") }.map { file(id, $0) } }
  private static func size(_ url: URL) -> Int64 {
    ((try? files.attributesOfItem(atPath: url.path))?[.size] as? NSNumber)?.int64Value ?? 0
  }
  private static func number(_ id: String, _ name: String) -> Int64? {
    (try? String(contentsOf: file(id, name), encoding: .utf8)).flatMap { Int64($0) }
  }
  private static func write(_ id: String, _ name: String, _ n: Int64) {
    try? Data(String(n).utf8).write(to: file(id, name), options: .atomic)
  }
  private static func delete(_ id: String, _ list: [String]) { list.forEach { try? files.removeItem(at: file(id, $0)) } }

  /// The resume data, and beside it how much it stands for.
  private static func keep(_ id: String, _ data: Data?, _ received: Int64) {
    guard let d = data, files.fileExists(atPath: folder(id).path) else {
      dropPart(id)
      return delete(id, ["resume", "received"])
    }
    try? d.write(to: file(id, "resume"), options: .atomic)
    write(id, "received", received)
  }
  /// The bytes themselves are the system's, in a file of the temporary folder that the resume data names: nobody deletes
  /// it when that data is no longer used.
  private static func dropPart(_ id: String) {
    guard let data = try? Data(contentsOf: file(id, "resume")) else { return }
    let temp = files.temporaryDirectory
    for name in (try? files.contentsOfDirectory(atPath: temp.path)) ?? []
    where name.hasPrefix("CFNetworkDownload") && data.range(of: Data(name.utf8)) != nil {
      try? files.removeItem(at: temp.appendingPathComponent(name))
    }
  }

  // Pieces: `total`, each piece as `piece.<its first byte>`, and `joined`, the file that takes them at the end.

  private static func pieces(_ id: String) -> [(from: Int64, size: Int64)] {
    var all: [(from: Int64, size: Int64)] = []
    for n in names(id) where n.hasPrefix("piece.") {
      if let from = Int64(n.dropFirst(6)) { all.append((from, size(file(id, n)))) }
    }
    all.sort { $0.from < $1.from }
    // What was joined before the app ended: up to the first piece still there, whose copy may be cut short.
    let joined = min(size(file(id, "joined")), all.first?.from ?? .max)
    if joined > 0 { all.insert((0, joined), at: 0) }
    return all
  }
  private static func missing(_ id: String, _ total: Int64) -> [Range<Int64>] {
    var at: Int64 = 0, out: [Range<Int64>] = []
    for p in pieces(id) {
      if p.from > at { out.append(at..<p.from) }
      at = max(at, p.from + p.size)
    }
    if at < total { out.append(at..<total) }
    return out
  }
  private static func received(_ id: String) -> Int64 {
    number(id, "total") == nil ? number(id, "received") ?? 0 : pieces(id).reduce(0) { $0 + $1.size }
  }
  /// The pieces as one file, each deleted once in it: only one more piece's room is needed.
  private static func join(_ id: String, _ format: String) throws {
    let to = file(id, "joined")
    let list = pieces(id)
    if !files.fileExists(atPath: to.path) { files.createFile(atPath: to.path, contents: nil) }
    let out = try FileHandle(forWritingTo: to)
    defer { try? out.close() }
    for p in list where files.fileExists(atPath: file(id, "piece.\(p.from)").path) {
      let from = file(id, "piece.\(p.from)")
      try out.truncate(atOffset: UInt64(p.from))
      try out.seek(toOffset: UInt64(p.from))
      let input = try FileHandle(forReadingFrom: from)
      defer { try? input.close() }
      while try autoreleasepool(invoking: {
        guard let d = try input.read(upToCount: 4 << 20), !d.isEmpty else { return false }
        try out.write(contentsOf: d)
        return true
      }) {}
      try files.removeItem(at: from)
    }
    try files.moveItem(at: to, to: file(id, "file.\(format)"))
    delete(id, ["total"])
  }

  // MARK: what JavaScript asks

  func start(_ j: Job, _ done: @escaping () -> Void) {
    stop { [self] _ in
      done()
      guard joining != j.id else { return }
      guard let url = URL(string: j.url), ["http", "https"].contains(url.scheme?.lowercased() ?? "") else {
        return tell(j.id, failed: "not-found")
      }
      // The system finished it while the app was away.
      if let f = Self.whole(j.id) { return tell(j.id, done: Self.size(f)) }
      try? Self.files.createDirectory(at: Self.folder(j.id), withIntermediateDirectories: true)
      job = j
      gave = false
      if let total = Self.number(j.id, "total") { ask(j, total) } else { run(j, try? Data(contentsOf: Self.file(j.id, "resume"))) }
    }
  }

  private func request(_ j: Job) -> URLRequest {
    var r = URLRequest(url: URL(string: j.url)!)
    r.cachePolicy = .reloadIgnoringLocalCacheData
    r.allowsCellularAccess = j.mobileData
    for (k, v) in j.headers { r.setValue(v, forHTTPHeaderField: k) }
    return r
  }
  private func session(_ j: Job) -> URLSession {
    awake != nil && UIApplication.shared.applicationState == .background ? own : sessions[j.mobileData ? 0 : 1]
  }

  /// The whole file in one request.
  private func run(_ j: Job, _ resume: Data?) {
    let t = resume.map { session(j).downloadTask(withResumeData: $0) } ?? session(j).downloadTask(with: request(j))
    t.taskDescription = "\(j.id) \(j.format)"
    old = resume != nil
    local = session(j) === own
    tasks = [t]
    t.resume()
  }

  /// The first missing piece, from the address just given.
  private func ask(_ j: Job, _ total: Int64) {
    guard let next = Self.missing(j.id, total).first else { return whole(j.id, j.format) }
    old = false
    send(j.id, j.format, [next.lowerBound..<min(next.lowerBound + Self.first, next.upperBound)], request(j), session(j))
  }

  /// Every missing piece, where the request of `t` landed; in the app's own session only the next one, as those that wait
  /// there would run out of time.
  private func askRest(_ id: String, _ format: String, _ total: Int64, _ t: URLSessionTask, _ last: URLSession) {
    let missing = Self.missing(id, total)
    let s = job.flatMap { $0.id == id ? session($0) : nil } ?? last
    if missing.isEmpty { return whole(id, format) }
    guard var r = t.originalRequest, let landed = t.currentRequest?.url else { return tell(id, failed: "network") }
    if landed.host != r.url?.host || landed.port != r.url?.port || landed.scheme != r.url?.scheme {
      r.setValue(nil, forHTTPHeaderField: "Authorization")
    }
    r.url = landed
    old = true
    let ranges = missing.flatMap { m in
      stride(from: m.lowerBound, to: m.upperBound, by: Int(Self.piece)).map { $0..<min($0 + Self.piece, m.upperBound) }
    }
    send(id, format, s === own ? Array(ranges.prefix(1)) : ranges, r, s)
  }
  private func send(_ id: String, _ format: String, _ ranges: [Range<Int64>], _ request: URLRequest, _ s: URLSession) {
    var r = request
    local = s === own
    tasks = ranges.map { p in
      r.setValue("bytes=\(p.lowerBound)-\(p.upperBound - 1)", forHTTPHeaderField: "Range")
      let t = s.downloadTask(with: r)
      t.taskDescription = "\(id) \(format) \(p.lowerBound) \(p.upperBound)"
      return t
    }
    tasks.forEach { $0.resume() }
  }

  /// `done(true)` once the system confirmed that every task ended, so its connection is closed.
  func stop(_ done: @escaping (Bool) -> Void) {
    turn += 1
    if tasks.isEmpty { return done(true) }
    var answered = false
    let answer = { (ok: Bool) in if !answered { answered = true; done(ok) } }
    DispatchQueue.main.asyncAfter(deadline: .now() + 5) { answer(false) }
    endAll { answer(true) }
  }
  private func endAll(_ then: @escaping () -> Void) {
    if tasks.isEmpty { return then() }
    if stopping != nil { stopping!.append(then); return }
    stopping = [then]
    // The last first: none starts in place of one that ended. The resume data comes with the task's end.
    tasks.reversed().forEach { $0.cancel(byProducingResumeData: { _ in }) }
  }
  func close(_ done: @escaping () -> Void) { stop { _ in done() } }

  /// The tasks of an earlier run of the app are taken back first; those that ended meanwhile tell it now.
  func files(_ done: @escaping ([[String: Any]]) -> Void) {
    let asked = DispatchGroup()
    var found: [URLSessionDownloadTask] = []
    for s in sessions {
      asked.enter()
      s.getTasksWithCompletionHandler { _, _, t in DispatchQueue.main.async { found += t; asked.leave() } }
    }
    asked.notify(queue: .main) {
      // After the callbacks the sessions already had for us.
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { [self] in
        found.removeAll { $0.state != .running && $0.state != .suspended }
        if tasks.isEmpty, let one = found.first {
          tasks = found.filter { Self.id($0) == Self.id(one) }
          old = true
        }
        let running = tasks.first.map(Self.id) ?? joining
        done(((try? Self.files.contentsOfDirectory(atPath: Self.root.path)) ?? []).map { id in
          if let f = Self.whole(id) { return ["id": id, "state": "done", "size": Self.size(f)] }
          let now = id == running ? tasks.reduce(0) { $0 + $1.countOfBytesReceived } : 0
          return ["id": id, "state": id == running ? "running" : "part", "size": max(Self.received(id), now)]
        })
      }
    }
  }

  func remove(_ ids: [String], _ done: @escaping () -> Void) {
    let go = {
      ids.forEach { Self.dropPart($0); try? Self.files.removeItem(at: Self.folder($0)) }
      done()
    }
    if let t = tasks.first, ids.contains(Self.id(t)) { stop { _ in go() } } else { go() }
  }

  func url(_ id: String) -> String? { Self.whole(id)?.absoluteString }

  static func free() -> Int64? {
    #if os(iOS)
    // What the system would make room for, as Settings shows it.
    return (try? root.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]))?.volumeAvailableCapacityForImportantUsage
    #else
    return (try? root.resourceValues(forKeys: [.volumeAvailableCapacityKey]))?.volumeAvailableCapacity.map(Int64.init)
    #endif
  }

  // MARK: running on in the background

  /// The system lets the app run until this ends (iOS 26), and shows how far it is.
  private var awake: BGTask?
  /// The files still to save, and those saved since there were none.
  private var left = 0
  private var saved = 0

  /// `n` files are to be saved, this one among them.
  func left(_ n: Int, _ name: String) {
    let more = n > left
    saved = n == 0 ? 0 : saved + max(0, left - n)
    left = n
    #if os(iOS)
    guard #available(iOS 26, *) else { return }
    if n == 0 { rest(true) } else if more { stayAwake(name) }
    #endif
  }

  private func rest(_ success: Bool) {
    awake?.setTaskCompleted(success: success)
    awake = nil
  }

  #if os(iOS)
  /// From Info.plist (app.config.ts): whoever signs the app may rename its bundle.
  private static let task = (Bundle.main.object(forInfoDictionaryKey: "BGTaskSchedulerPermittedIdentifiers") as? [String])?.first

  /// The system takes one identifier's handler once.
  @available(iOS 26, *)
  private static let registered: Bool = {
    guard let task else { return false }
    NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
      // It may have ended the one before.
      if shared.left > 0 { shared.stayAwake(shared.job?.name ?? "") }
    }
    return BGTaskScheduler.shared.register(forTaskWithIdentifier: task, using: .main) { t in
      guard let t = t as? BGContinuedProcessingTask, shared.left > 0, shared.awake == nil else { return t.setTaskCompleted(success: true) }
      shared.awake = t
      t.expirationHandler = { DispatchQueue.main.async { shared.expire(t) } }
      shared.show(0, 0)
    }
  }()

  /// Only from the screen: the system refuses it in the background.
  @available(iOS 26, *)
  private func stayAwake(_ name: String) {
    guard Self.registered, let task = Self.task, awake == nil, UIApplication.shared.applicationState != .background else { return }
    let r = BGContinuedProcessingTaskRequest(identifier: task, title: name.isEmpty ? "MonkTV" : name, subtitle: "")
    // Refused, the files go on as they did before iOS 26.
    DispatchQueue.global().async { try? BGTaskScheduler.shared.submit(r) }
  }

  /// The user or the system ended it: what the app was saving itself goes on in the system's session.
  private func expire(_ t: BGTask) {
    guard awake === t else { return }
    awake = nil
    let end = { DispatchQueue.main.async { t.setTaskCompleted(success: false) } }
    guard let j = job, tasks.contains(where: { $0.taskDescription?.hasPrefix(j.id) == true }), local else { return end() }
    start(j, end)
  }
  #endif

  /// How far the queue is, each file counting the same.
  private func show(_ received: Int64, _ size: Int64) {
    #if os(iOS)
    guard #available(iOS 26, *), let t = awake as? BGContinuedProcessingTask else { return }
    let all = saved + left, part = size > 0 ? min(999, received * 1000 / size) : 0
    t.progress.totalUnitCount = Int64(all) * 1000
    t.progress.completedUnitCount = Int64(saved) * 1000 + part
    let bytes = { (n: Int64) in ByteCountFormatter.string(fromByteCount: n, countStyle: .file) }
    let far = [all > 1 ? "\(saved + 1)/\(all)" : "", size > 0 ? "\(bytes(received)) / \(bytes(size))" : ""]
    t.updateTitle(job?.name ?? t.title, subtitle: far.filter { !$0.isEmpty }.joined(separator: " · "))
    #endif
  }

  // MARK: what the session says

  /// A task's file, and its bytes when it is a piece.
  private static func words(_ t: URLSessionTask) -> [String] { (t.taskDescription ?? "").split(separator: " ").map(String.init) }
  private static func id(_ t: URLSessionTask) -> String { words(t).first ?? "" }
  private static func format(_ t: URLSessionTask) -> String { words(t).count > 1 ? words(t)[1] : "other" }
  private static func piece(_ t: URLSessionTask) -> Range<Int64>? {
    let w = words(t)
    guard w.count > 3, let from = Int64(w[2]), let to = Int64(w[3]), from < to else { return nil }
    return from..<to
  }

  func urlSession(_ s: URLSession, downloadTask t: URLSessionDownloadTask, didWriteData _: Int64, totalBytesWritten n: Int64,
                  totalBytesExpectedToWrite length: Int64) {
    let id = Self.id(t), now = CACurrentMediaTime()
    guard stopping == nil else { return }
    if Self.piece(t) == nil, !old, split(id, t, length) {
      Self.write(id, "total", length)
      return endAll { [self] in askRest(id, Self.format(t), length, t, s) }
    }
    // The whole file in answer to a piece.
    if Self.piece(t) != nil, (t.response as? HTTPURLResponse)?.statusCode == 200 { return endAll { [self] in single(id) } }
    guard now - told >= 1 else { return }
    told = now
    let piece = Self.piece(t) != nil, total = piece ? Self.number(id, "total") ?? 0 : length
    var e: [String: Any] = ["id": id, "type": "progress", "received": piece ? Self.received(id) + n : n]
    if total > 0 { e["total"] = total }
    emit?(e)
    show(e["received"] as? Int64 ?? 0, total)
  }

  /// The server would give nothing to resume with: better in pieces, unless it was seen not to give any.
  private func split(_ id: String, _ t: URLSessionTask, _ length: Int64) -> Bool {
    guard length > Self.piece, let r = t.response as? HTTPURLResponse, r.statusCode == 200, t.currentRequest?.url?.scheme == "http",
          Self.refusal(r) == nil else { return false }
    return r.value(forHTTPHeaderField: "ETag") == nil && r.value(forHTTPHeaderField: "Last-Modified") == nil
      && !Self.files.fileExists(atPath: Self.file(id, "single").path)
  }

  func urlSession(_ s: URLSession, downloadTask t: URLSessionDownloadTask, didFinishDownloadingTo temp: URL) {
    outcome = Self.take(t, temp)
  }

  /// Why an answer is not the file. The system calls any answer a success, an error's page too.
  private static func refusal(_ r: HTTPURLResponse?) -> String? {
    let status = r?.statusCode ?? 0
    if status == 404 || status == 410 { return "not-found" }
    if status >= 500 || status == 416 { return "network" }
    if status >= 400 { return "refused" }
    // As gate.ts notMedia: no page, JSON, image or text, nor a playlist.
    let ct = (r?.value(forHTTPHeaderField: "Content-Type") ?? "").lowercased()
    let page = ["text/", "application/json", "image/"].contains(where: ct.hasPrefix) || ct.contains("mpegurl") || ct.contains("dash+xml")
    return page ? "not-a-file" : nil
  }

  /// The answer, if it is the file or its piece: moved to its folder.
  private static func take(_ t: URLSessionTask, _ temp: URL) -> Outcome {
    let r = t.response as? HTTPURLResponse
    if let why = refusal(r) { return .failed(why) }
    let id = id(t), n = size(temp)
    guard !id.isEmpty, n > 0 else { return .failed("not-a-file") }
    do {
      try files.createDirectory(at: folder(id), withIntermediateDirectories: true)
      guard let p = piece(t) else {
        let to = file(id, "file.\(format(t) == "other" ? "bin" : format(t))")
        try? files.removeItem(at: to)
        try files.moveItem(at: temp, to: to)
        keep(id, nil, 0)
        return .whole(n)
      }
      // "bytes 0-1048575/2948719384": another length is another file.
      let total = r?.value(forHTTPHeaderField: "Content-Range")?.split(separator: "/").last.flatMap { Int64($0) }
      guard r?.statusCode == 206, n == p.upperBound - p.lowerBound, total == nil || total == number(id, "total") else { return .noPieces }
      let to = file(id, "piece.\(p.lowerBound)")
      try? files.removeItem(at: to)
      try files.moveItem(at: temp, to: to)
      return .piece
    } catch { return .failed("no-space") }
  }

  func urlSession(_ s: URLSession, task t: URLSessionTask, didCompleteWithError error: Error?) {
    let id = Self.id(t), format = Self.format(t), result = outcome
    outcome = nil
    // One the app does not know: of its earlier run, whose others may still come.
    let known = tasks.contains { $0 === t }
    guard known || tasks.isEmpty else { return }
    tasks.removeAll { $0 === t }
    let e = error as NSError?
    if Self.piece(t) == nil, e != nil {
      Self.keep(id, e?.userInfo[NSURLSessionDownloadTaskResumeData] as? Data, t.countOfBytesReceived)
    }
    if case .whole(let n) = result { tell(id, done: n) }
    if let then = stopping {
      guard tasks.isEmpty else { return }
      stopping = nil
      return then.forEach { $0() }
    }
    switch result {
    case .whole: return
    case .piece:
      if known, old { gave = true }
      guard tasks.isEmpty else { return }
      let mine = turn
      // Those that ended while the app was away each tell it, one after the other: only then is it known what misses.
      DispatchQueue.main.asyncAfter(deadline: .now() + (known ? 0 : 1)) { [self] in
        guard turn == mine, tasks.isEmpty, joining == nil, let total = Self.number(id, "total") else { return }
        s.getAllTasks { all in
          DispatchQueue.main.async { [self] in
            let others = all.contains { $0 !== t && Self.id($0) == id && $0.state == .running }
            if turn == mine, tasks.isEmpty, joining == nil, !others { askRest(id, format, total, t, s) }
          }
        }
      }
    case .noPieces, .failed, nil:
      var why = e.map(Self.reason) ?? "network"
      if case .failed(let r) = result { why = r }
      let again = known && old && job?.id == id && why != "not-a-file" && why != "no-space" && Self.retried(e)
      let served = gave
      gave = false
      endAll { [self] in
        if case .noPieces = result { return single(id) }
        guard again, let j = job else { return tell(id, failed: why) }
        guard let total = Self.number(id, "total") else {
          // The resume data was of no use, or its address ran out: from the start, once.
          Self.keep(id, nil, 0)
          return run(j, nil)
        }
        if served { ask(j, total) } else { tell(id, failed: why) }
      }
    }
  }

  /// It gives no pieces after all: the whole file in one request.
  private func single(_ id: String) {
    Self.delete(id, Self.names(id))
    Self.write(id, "single", 1)
    if let j = job, j.id == id { run(j, nil) } else { tell(id, failed: "network") }
  }

  /// A failure another address may cure: an answer, or resume data the system could not use; not a lost connection.
  private static func retried(_ e: NSError?) -> Bool { e == nil || e?.userInfo[NSURLSessionDownloadTaskResumeData] == nil }

  /// Every piece is here.
  private func whole(_ id: String, _ format: String) {
    joining = id
    DispatchQueue.global(qos: .utility).async { [self] in
      let failure: Error?
      do { try Self.join(id, format == "other" ? "bin" : format); failure = nil } catch { failure = error }
      DispatchQueue.main.async { [self] in
        joining = nil
        if failure == nil, let f = Self.whole(id) { tell(id, done: Self.size(f)) } else { tell(id, failed: "no-space") }
      }
    }
  }

  private static func reason(_ e: NSError) -> String {
    let under = e.userInfo[NSUnderlyingErrorKey] as? NSError
    let full = { (x: NSError?) in x?.domain == NSPOSIXErrorDomain && x?.code == Int(ENOSPC) || x?.domain == NSCocoaErrorDomain && x?.code == NSFileWriteOutOfSpaceError }
    if full(e) || full(under) { return "no-space" }
    guard e.domain == NSURLErrorDomain else { return "network" }
    switch e.code {
    case NSURLErrorCannotWriteToFile, NSURLErrorCannotCreateFile, NSURLErrorCannotMoveFile: return "no-space"
    case NSURLErrorUserAuthenticationRequired, NSURLErrorUserCancelledAuthentication: return "refused"
    case NSURLErrorFileDoesNotExist: return "not-found"
    default: return "network"
    }
  }

  private func tell(_ id: String, done size: Int64) { emit?(["id": id, "type": "done", "size": size]) }
  private func tell(_ id: String, failed reason: String) { emit?(["id": id, "type": "failed", "reason": reason]) }

  /// The app was woken for these events: it gets the time to start the next file before it is suspended again.
  func urlSessionDidFinishEvents(forBackgroundURLSession s: URLSession) {
    guard let h = handled.removeValue(forKey: s.configuration.identifier ?? "") else { return }
    DispatchQueue.main.asyncAfter(deadline: .now() + 20) { h() }
  }
  /// False when the session is not one of these.
  func wake(_ name: String, _ done: @escaping () -> Void) -> Bool {
    guard Self.names.contains(name) else { return false }
    handled[name] = done
    _ = sessions
    return true
  }
}

public class DownloadsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("Downloads")
    Events("download")
    OnCreate { Downloads.shared.emit = { [weak self] e in self?.sendEvent("download", e) } }
    AsyncFunction("start") { (j: Downloads.Job, promise: Promise) in Downloads.shared.start(j) { promise.resolve(nil) } }.runOnQueue(.main)
    AsyncFunction("stop") { (promise: Promise) in Downloads.shared.stop { promise.resolve($0) } }.runOnQueue(.main)
    AsyncFunction("left") { (n: Int, name: String) in Downloads.shared.left(n, name) }.runOnQueue(.main)
    AsyncFunction("files") { (promise: Promise) in Downloads.shared.files { promise.resolve($0) } }.runOnQueue(.main)
    AsyncFunction("remove") { (ids: [String], promise: Promise) in Downloads.shared.remove(ids) { promise.resolve(nil) } }.runOnQueue(.main)
    AsyncFunction("url") { (id: String) -> String? in Downloads.shared.url(id) }.runOnQueue(.main)
    AsyncFunction("free") { () -> Int64? in Downloads.free() }
  }
}

/// iOS starts or wakes the app when the session has something to tell while it was away.
public class DownloadsDelegate: ExpoAppDelegateSubscriber {
  public func application(_ application: UIApplication, handleEventsForBackgroundURLSession identifier: String,
                          completionHandler: @escaping () -> Void) {
    if !Downloads.shared.wake(identifier, completionHandler) { completionHandler() }
  }
}
