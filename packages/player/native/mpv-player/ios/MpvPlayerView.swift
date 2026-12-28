import AVFoundation
import ExpoModulesCore
import Libmpv
import Metal
import QuartzCore
import UIKit

struct MpvSource: Record {
  @Field var uri: String = ""
  /// mpv opens the playlist and its segments itself. Everything else is read through HttpSource.
  @Field var hls: Bool = false
  /// A server that limits no connections (types.ts Stream.unlimited): AVPlayer reads it itself, HLS included.
  @Field var unlimited: Bool = false
  @Field var live: Bool = false
  /// "hls", "ts", "mp4", "mkv" or "other".
  @Field var format: String = "other"
  @Field var headers: [String: String] = [:]
  /// Seconds.
  @Field var start: Double = 0
  /// Extra mpv options (tests: no sound).
  @Field var options: [String: String] = [:]

  /// A file on the device (Downloads.swift).
  var local: Bool { uri.hasPrefix("file://") }
}

/// What mpv draws on. It reads the layer's size only when it sets up the video (MPVKit's issue 3), and the box of the player
/// changes after that: hidden (1x1) to full screen, preview, a turned phone. So its size is the whole screen's and never
/// changes; the view scales the layer. Both setters as in MPVKit's own example (MetalLayer.swift): MoltenVK may set 1x1
/// to end a frame, and the screen's HDR mode can only be changed on the main thread.
private final class Canvas: CAMetalLayer {
  override var drawableSize: CGSize {
    get { super.drawableSize }
    set { if newValue.width > 1, newValue.height > 1 { super.drawableSize = newValue } }
  }
  private let lock = NSLock()
  private var waits: [(left: Int, done: () -> Void)] = []
  /// `done` once, on the main thread, when the `n`th picture mpv draws here from now is on screen (Pip.swift, back from
  /// picture in picture). MoltenVK takes one drawable per picture; the drawable's presented handler says when it shows.
  /// The Simulator's SDK has no presented handler: there, when MoltenVK asks for the third picture after it.
  func whenDrawn(_ n: Int, _ done: @escaping () -> Void) {
    lock.lock()
    #if targetEnvironment(simulator)
    waits.append((n + 3, done))
    #else
    waits.append((n, done))
    #endif
    lock.unlock()
  }
  override func nextDrawable() -> CAMetalDrawable? {
    let d = super.nextDrawable()
    lock.lock()
    var due: [() -> Void] = []
    waits = waits.compactMap { w in
      if w.left > 1 { return (w.left - 1, w.done) }
      due.append(w.done)
      return nil
    }
    lock.unlock()
    for done in due {
      #if !targetEnvironment(simulator)
      if let d = d { d.addPresentedHandler { _ in DispatchQueue.main.async(execute: done) }; continue }
      #endif
      DispatchQueue.main.async(execute: done)
    }
    return d
  }
  // tvOS has no EDR on a layer: the Apple TV switches the TV's mode itself (Match Content).
  #if !os(tvOS)
  override var wantsExtendedDynamicRangeContent: Bool {
    get { super.wantsExtendedDynamicRangeContent }
    set {
      if Thread.isMainThread { super.wantsExtendedDynamicRangeContent = newValue }
      else { DispatchQueue.main.sync { super.wantsExtendedDynamicRangeContent = newValue } }
    }
  }
  #endif
}

/// One source per view, as on Android: a view never changes it.
final class MpvPlayerView: ExpoView {
  let onState = EventDispatcher()
  let onFailure = EventDispatcher()
  let onTime = EventDispatcher()
  let onDuration = EventDispatcher()
  let onTracks = EventDispatcher()
  let onText = EventDispatcher()
  let onCache = EventDispatcher()
  private var lastCache: CFTimeInterval = 0

  var source: MpvSource?
  var paused = false { didSet { if paused != oldValue { core?.set("pause", paused ? "yes" : "no") } } }
  var muted = false { didSet { if muted != oldValue { core?.set("mute", muted ? "yes" : "no") } } }
  /// The video's own volume (mpv's, 0–100): the player's right-side slide.
  var volume = 100.0 { didSet { if volume != oldValue { core?.set("volume", String(volume)) } } }
  /// "contain" (the whole picture), "cover" (zoomed to fill, edges cut) or "fill" (stretched): the canvas is scaled.
  var fit = "contain" { didSet { if fit != oldValue { place() } } }
  /// The options JavaScript changed while this view plays (speed, delays, the subtitles' look), also before mpv starts.
  private var tuned: [String: String] = [:]
  /// The only options JavaScript may change (video.ios.ts tuning()): none of them opens anything.
  private static let tunable: Set<String> = [
    "speed", "sub-delay", "audio-delay", "sub-scale", "sub-pos", "sub-color", "sub-border-style", "sub-back-color",
    "sub-border-size", "sub-shadow-offset", "sub-visibility", "secondary-sub-delay",
  ]

  private let metal = Canvas()
  /// The size of `metal` in points, lying down: most videos are wide. Fixed before mpv starts.
  private let canvas: CGSize
  /// The shape of the picture (width by height), once mpv knows it.
  private var picture = CGSize.zero
  private var core: MpvCore?
  private var input: HttpSource?
  /// mpv reads an HLS playlist itself: the source's, or a link of unknown format whose first answer was one.
  private var playsHls = false
  /// HLS: the playlist being read before mpv starts (see open).
  private var playlist: HttpSource?
  private var started = false
  private var stopping: [(Bool) -> Void]?
  private var stopped = false
  private var status: Int?
  private var badCertificate = false
  private var inBackground = false
  private var lastTime: CFTimeInterval = 0
  private var lastDuration: CFTimeInterval = 0
  private var duration: Double?
  private var sentDuration: Double?
  /// Subtitle files the app fetched (an add-on's, a server's): a folder of this view, removed with it.
  private var subtitles: URL?
  /// The playback paused for an interruption, to go on when it ends (if iOS says so).
  private var resumeAfterInterruption = false
  /// What mpv reports, for picture in picture's window: paused, where it is.
  private var mpvPaused = false
  private var at = 0.0
  #if os(iOS)
  /// Picture in picture (Pip.swift): its layer lies under the Metal one, which covers it while the app shows; its `still`
  /// lies over it, shown only back from the window until Metal has drawn again.
  private var pip: Pip?
  #endif

  required init(appContext: AppContext? = nil) {
    let screen = UIScreen.main, size = screen.nativeBounds.size, scale = screen.nativeScale
    canvas = CGSize(width: max(size.width, size.height) / scale, height: min(size.width, size.height) / scale)
    super.init(appContext: appContext)
    clipsToBounds = true
    backgroundColor = .black
    metal.framebufferOnly = true
    metal.backgroundColor = UIColor.black.cgColor
    metal.contentsScale = scale
    metal.bounds = CGRect(origin: .zero, size: canvas)
    metal.drawableSize = CGSize(width: (canvas.width * scale).rounded(), height: (canvas.height * scale).rounded())
    layer.addSublayer(metal)
    NotificationCenter.default.addObserver(self, selector: #selector(wentToBackground), name: UIApplication.didEnterBackgroundNotification, object: nil)
    NotificationCenter.default.addObserver(self, selector: #selector(floatChanged(_:)), name: .monktvFloat, object: nil)
    NotificationCenter.default.addObserver(self, selector: #selector(audioInterrupted(_:)),
                                           name: AVAudioSession.interruptionNotification,
                                           object: AVAudioSession.sharedInstance())
  }

  deinit {
    NotificationCenter.default.removeObserver(self) // first: pip.end() posts one that this view observes
    #if os(iOS)
    pip?.end()
    #endif
    playlist?.cancel()
    core?.destroy()
    if let d = subtitles { try? FileManager.default.removeItem(at: d) }
  }

  /// iOS suspends the app before JavaScript hears of it, and the stream would stay open: it is closed here, in the time
  /// that a background task gives.
  @objc private func wentToBackground() {
    guard started, !stopped else { return }
    #if os(iOS)
    // The picture floats (AVKit says so before the app goes to the background): the same stream plays on, and closes
    // when the window does (Pip.onClosedInBackground).
    if pip?.on == true { return }
    #endif
    inBackground = true
    onState(["state": "hidden"])
    let app = UIApplication.shared
    var task = UIBackgroundTaskIdentifier.invalid
    let end = { if task != .invalid { app.endBackgroundTask(task); task = .invalid } }
    task = app.beginBackgroundTask(withName: "close the stream", expirationHandler: end)
    stop { _ in end() }
  }

  /// A call, Siri or an alarm takes the audio: iOS stops mpv's audio unit without mpv knowing, and starting it while
  /// interrupted fails. So mpv pauses; when it ends the session is made active again, and playback goes on only if iOS
  /// says so and nobody paused it meanwhile.
  @objc private func audioInterrupted(_ n: Notification) {
    guard started, !stopped, let raw = n.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
          let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
    switch type {
    case .began:
      resumeAfterInterruption = !paused
      setPaused(true)
    case .ended:
      let options = (n.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt).map(AVAudioSession.InterruptionOptions.init(rawValue:)) ?? []
      try? AVAudioSession.sharedInstance().setActive(true)
      if resumeAfterInterruption, options.contains(.shouldResume) { setPaused(false) }
      resumeAfterInterruption = false
    @unknown default:
      break
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    place()
    #if os(iOS)
    if let p = pip {
      CATransaction.begin()
      CATransaction.setDisableActions(true)
      p.layer.frame = bounds
      p.still.frame = bounds
      CATransaction.commit()
    }
    #endif
  }

  /// Scales the canvas so that the picture that mpv centred in it fits this view (contain), covers it (cover, the view
  /// clips the rest) or fills it (fill, each side on its own).
  private func place() {
    let shape = picture.width > 0 && picture.height > 0 ? picture : canvas
    let inCanvas = min(canvas.width / shape.width, canvas.height / shape.height) // mpv's own fit
    let x = bounds.width / shape.width / inCanvas, y = bounds.height / shape.height / inCanvas
    let sx: CGFloat, sy: CGFloat
    switch fit {
    case "cover": sx = max(x, y); sy = sx
    case "fill": sx = x; sy = y
    default: sx = min(x, y); sy = sx
    }
    // mpv draws subtitles inside the picture: when the bottom of a zoomed picture is cut, they go up as much.
    let shown = shape.height * inCanvas * sy
    cut = fit == "cover" && shown > bounds.height ? Double((shown - bounds.height) / 2 / shown * 100) : 0
    setSubPos()
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    metal.position = CGPoint(x: bounds.midX, y: bounds.midY)
    // A transform of 0 cannot be inverted.
    metal.setAffineTransform(CGAffineTransform(scaleX: max(sx, 0.001), y: max(sy, 0.001)))
    #if os(iOS)
    pip?.still.contentsGravity = fit == "cover" ? .resizeAspectFill : fit == "fill" ? .resize : .resizeAspect
    #endif
    CATransaction.commit()
  }

  func start() {
    guard !started, !stopped, let s = source else { return }
    started = true
    // The last guard of the one-connection rule, whatever the app does: nothing opens before everything else is closed.
    Streams.closeAll(local: s.local) { [weak self] ok in
      guard let self = self, !self.stopped, self.stopping == nil else { return }
      if ok { self.open(s) } else { self.onFailure(["kind": "stillOpen"]) }
    }
  }

  private func open(_ s: MpvSource) {
    if s.local { return play(s, s.uri) }
    let scheme = URL(string: s.uri)?.scheme?.lowercased()
    guard scheme == "http" || scheme == "https" else { return onFailure(["kind": "source"]) }
    // A link that does not say its format: its first answer says (a playlist, media, or a DASH manifest).
    let sniffing = !s.hls && s.format == "other"
    guard s.hls || sniffing else { return play(s, s.uri) }
    // FFmpeg's HLS demuxer reads every variant of a master playlist and the first segment of each, and plays another
    // variant when one is refused. So the playlist is read here first and mpv gets one variant.
    let p = HttpSource(url: s.uri, headers: s.headers, live: sniffing ? s.live : true, format: sniffing ? "other" : "hls")
    playlist = p // closed and waited for as a playlist is, until mpv takes it over
    DispatchQueue.global(qos: .userInitiated).async { [weak self] in
      var kind = Answer.hls
      if sniffing { kind = p.sniff(Self.sniffBytes) ? Self.answerKind(p.contentType, p.head) : .failed }
      let text = kind == .hls ? p.readAll(limit: 4 << 20).map { String(decoding: $0, as: UTF8.self) } : nil
      if kind == .dash { p.close() }
      DispatchQueue.main.async {
        // Media it read stays open until mpv takes it: closed here when nobody will.
        let drop = { DispatchQueue.global(qos: .userInitiated).async { p.close() } }
        guard let self = self, self.playlist === p else { return drop() }
        self.playlist = nil
        guard self.stopping == nil, !self.stopped, !self.inBackground else { return drop() }
        switch kind {
        case .failed: return self.onFailure(self.failure(p, nil))
        case .dash: return self.onFailure(["kind": "dash"])
        case .media:
          // Text that is no playlist, a page, JSON or nothing: a message in place of the stream (gate.ts notMedia).
          if Self.notMedia(p.contentType, p.head) {
            drop()
            return self.onFailure(["kind": "notMedia"])
          }
          return self.play(s, s.uri, given: p) // mpv reads the same request, its first bytes first
        case .hls: break
        }
        guard let text = text else { return self.onFailure(self.failure(p, nil)) }
        guard text.trimmingCharacters(in: CharacterSet(charactersIn: "\u{FEFF}").union(.whitespacesAndNewlines)).hasPrefix("#EXTM3U") else {
          return self.onFailure(["kind": "notMedia"])
        }
        let base = p.location ?? s.uri
        switch Self.pick(text, base: base) {
        case .media: self.play(s, base, hls: true)
        case .variant(let url): self.play(s, url, hls: true)
        case .separateAudio: self.onFailure(["kind": "separateAudio"])
        }
      }
    }
  }

  /// What mpv gets for an HLS playlist.
  private enum Pick: Equatable { case media, variant(String), separateAudio }

  /// What the first answer to a link that does not say its format is (`failed`: no answer to read).
  private enum Answer { case hls, dash, media, failed }
  private static let sniffBytes = 512

  /// The rule of the app's gate.ts answerKind: TS, FLV and the rest are all media here, as FFmpeg reads them.
  private static func answerKind(_ contentType: String, _ head: Data) -> Answer {
    let ct = contentType.lowercased().split(separator: ";").first.map { $0.trimmingCharacters(in: .whitespaces) } ?? ""
    if ct.hasSuffix("mpegurl") { return .hls }
    if ct == "application/dash+xml" { return .dash }
    var bytes = [UInt8](head)
    if bytes.starts(with: [0xEF, 0xBB, 0xBF]) { bytes.removeFirst(3) }
    let text = String(decoding: bytes.drop { $0 <= 0x20 }, as: UTF8.self)
    if text.hasPrefix("#EXTM3U") { return .hls }
    if text.hasPrefix("<"), text.contains("<MPD") { return .dash }
    return .media
  }

  /// Media that is none: text that is no playlist, a page or JSON, or nothing at all.
  private static func notMedia(_ contentType: String, _ head: Data) -> Bool {
    if contentType.trimmingCharacters(in: .whitespaces).lowercased().hasPrefix("text/") { return true }
    guard let first = head.first(where: { $0 > 0x20 }) else { return true }
    return first == 0x3C || first == 0x7B // '<' or '{'
  }

  /// An attribute of a playlist tag, without its quotes.
  private static func attr(_ line: String, _ name: String) -> String? {
    guard let r = line.range(of: "[:,]\(name)=(\"[^\"]*\"|[^,]*)", options: .regularExpression) else { return nil }
    let v = line[r].dropFirst(name.count + 2) // the separator, the name and "="
    return v.hasPrefix("\"") ? String(v.dropFirst().dropLast()) : String(v)
  }

  /// A media playlist as it is. A master: its variant with the highest bandwidth, alone (subtitle renditions and other
  /// languages are left out: FFmpeg's demuxer would read every rendition and the first segment of each, a probe). A
  /// variant whose sound is a playlist of its own cannot be given alone: refused.
  private static func pick(_ text: String, base: String) -> Pick {
    var best: (bandwidth: Int, uri: String, audio: String?)?
    var pending: (bandwidth: Int, audio: String?)?
    var separate: [String: Bool] = [:] // AUDIO group → the rendition that plays (DEFAULT=YES, else the first) has a URI
    var hasDefault = Set<String>()
    for raw in text.components(separatedBy: .newlines) {
      let line = raw.trimmingCharacters(in: .whitespaces)
      if line.hasPrefix("#EXT-X-MEDIA:") {
        guard attr(line, "TYPE") == "AUDIO", let g = attr(line, "GROUP-ID") else { continue }
        if attr(line, "DEFAULT") == "YES", !hasDefault.contains(g) {
          hasDefault.insert(g)
          separate[g] = attr(line, "URI") != nil
        } else if separate[g] == nil {
          separate[g] = attr(line, "URI") != nil
        }
      } else if line.hasPrefix("#EXT-X-STREAM-INF:") {
        pending = (attr(line, "BANDWIDTH").flatMap { Int($0) } ?? 0, attr(line, "AUDIO"))
      } else if let p = pending, !line.isEmpty, !line.hasPrefix("#") {
        if best == nil || p.bandwidth > best!.bandwidth { best = (p.bandwidth, line, p.audio) }
        pending = nil
      }
    }
    guard let b = best else { return .media }
    if let g = b.audio, separate[g] == true { return .separateAudio }
    guard let url = URL(string: b.uri, relativeTo: URL(string: base))?.absoluteString else { return .media }
    return .variant(url)
  }

  /// `given`: the request a link of unknown format already opened (open's sniff), else a new one for a file. `hls`: mpv
  /// reads a playlist (the source's, or one a link of unknown format answered with).
  private func play(_ s: MpvSource, _ url: String, given: HttpSource? = nil, hls: Bool? = nil) {
    let hls = hls ?? s.hls
    playsHls = hls
    var options = [
      ("mute", muted ? "yes" : "no"), ("pause", paused ? "yes" : "no"), ("sid", "no"), ("volume", String(volume)),
    ]
    if s.start > 0, !s.live { options.append(("start", String(s.start))) }
    var input: HttpSource?
    if hls {
      for (k, v) in s.headers where k.lowercased() == "user-agent" { options.append(("user-agent", v)) }
    } else if s.local {
      // Nothing it names is opened (a playlist inside it, another file).
      options.append(("access-references", "no"))
    } else {
      input = given ?? HttpSource(url: s.uri, headers: s.headers, live: s.live, format: s.format)
    }
    options += s.options.map { ($0.key, $0.value) }
    options += tuned.map { ($0.key, $0.value) }
    sentSubPos = subPos()
    options.append(("sub-pos", sentSubPos!))
    guard let c = MpvCore(layer: metal, source: input, options: options, onEvent: { [weak self] e in
      DispatchQueue.main.async { self?.handle(e) }
    }) else { return onFailure(["kind": "player"]) }
    core = c
    self.input = input
    if hls { c.setHeaders(s.headers.filter { $0.key.lowercased() != "user-agent" }) }
    c.load(url)
    onState(["state": "started"])
    #if os(iOS)
    let p = Pip(view: self, core: { [weak self] in self?.core }, paused: { [weak self] in self?.mpvPaused ?? true },
                picture: { [weak self] in self?.picture ?? .zero },
                position: { [weak self] in (self?.at ?? 0, self?.duration ?? 0, self?.source?.live ?? true) },
                canvas: metal, drawn: { [weak self] n, done in self?.metal.whenDrawn(n, done) })
    p.onClosedInBackground = { [weak self] in self?.wentToBackground() }
    p.layer.frame = bounds
    p.still.frame = bounds
    layer.insertSublayer(p.layer, below: metal)
    layer.insertSublayer(p.still, above: metal)
    pip = p
    place()
    Pip.current = p
    #endif
  }

  /// What JavaScript is told (video.ios.ts failure()). `error` is mpv's code for a file it could not play.
  private func failure(_ source: HttpSource?, _ error: Int?) -> [String: Any] {
    if source?.notMedia == true { return ["kind": "notMedia"] }
    if let s = status ?? source?.httpStatus { return s > 0 ? ["kind": "http", "status": s] : ["kind": "http"] }
    if badCertificate { return ["kind": "tls"] }
    if source?.unreachable == true { return ["kind": "network"] }
    if error == Int(MPV_ERROR_UNKNOWN_FORMAT.rawValue) { return ["kind": "media"] }
    if error == Int(MPV_ERROR_NOTHING_TO_PLAY.rawValue) || error == Int(MPV_ERROR_UNSUPPORTED.rawValue) { return ["kind": "player"] }
    return ["kind": "network"] // mpv could not load it and nothing answered with an error: DNS, connection, timeout
  }

  /// mpv ends without an error when its input breaks off: HttpSource knows; for HLS, which FFmpeg reads itself (passing
  /// over the segments it cannot get), a film that ends well before its length.
  private var brokeOff: Bool {
    if let i = input { return i.cut }
    return playsHls && source?.live == false && (duration ?? 0) - at > 30
  }

  func setPaused(_ v: Bool) { paused = v }
  func option(_ name: String, _ value: String) {
    guard Self.tunable.contains(name) else { return }
    tuned[name] = value
    if name == "sub-pos" { setSubPos() } else if name == "sub-visibility" { showSubs() } else { core?.set(name, value) }
  }

  /// The app draws the lines (onText), mpv only an image subtitle (JavaScript's sub-visibility) and, while the picture
  /// floats, the first line: the app's own drawing is not in the floating window.
  private var floating = false
  private func showSubs() {
    core?.set("sub-visibility", floating ? "yes" : tuned["sub-visibility"] ?? source?.options["sub-visibility"] ?? "no")
  }
  @objc private func floatChanged(_ n: Notification) {
    floating = n.userInfo?["on"] as? Bool ?? false
    showSubs()
  }

  /// Percent of the picture's height cut at its bottom (cover).
  private var cut = 0.0
  private var sentSubPos: String?
  private func subPos() -> String {
    let user = Double(tuned["sub-pos"] ?? source?.options["sub-pos"] ?? "100") ?? 100
    return String(Int(max(0, min(150, user - cut)).rounded()))
  }
  private func setSubPos() {
    let v = subPos()
    guard let c = core, v != sentSubPos else { return }
    sentSubPos = v
    c.set("sub-pos", v)
  }
  func seek(_ seconds: Double) { core?.seek(seconds) }
  func select(_ type: String, _ id: String) {
    if type == "aid" || type == "sid" || type == "secondary-sid" { core?.set(type, id) }
  }

  /// Writes a WebVTT text that JavaScript fetched and gives it to mpv, which reads the local file (no request) and
  /// selects it. `name` (x0, x1…) names the file: mpv's track-list shows it as external-filename.
  func addSubtitle(_ text: String, _ name: String, _ title: String, _ lang: String) throws {
    guard let c = core, !stopped, stopping == nil,
          name.range(of: "^x[0-9]{1,3}$", options: .regularExpression) != nil else { return }
    let dir = subtitles ?? FileManager.default.temporaryDirectory
      .appendingPathComponent("subtitles-\(UUID().uuidString)", isDirectory: true)
    subtitles = dir
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    let file = dir.appendingPathComponent("\(name).vtt")
    try text.write(to: file, atomically: true, encoding: .utf8)
    c.addSubtitle(file.path, title, lang)
  }

  /// True once mpv has ended the file and its requests are closed; false when that takes over 3 s (then nothing else may
  /// be opened). Every caller gets the same answer.
  func stop(_ done: @escaping (Bool) -> Void) {
    if stopping != nil { stopping?.append(done); return }
    if let p = playlist, !stopped { // mpv has not started: only the playlist request is open
      stopping = [done]
      p.whenClosed {
        DispatchQueue.main.async { [self] in
          let all = stopping ?? []
          stopping = nil
          stopped = true
          all.forEach { $0(true) }
        }
      }
      p.cancel()
      return
    }
    guard let c = core, !stopped else { stopped = true; return done(true) }
    stopping = [done]
    let answer = { [self] (ok: Bool) in
      guard let all = stopping else { return }
      stopping = nil
      stopped = ok
      all.forEach { $0(ok) }
    }
    c.stop { answer(true) }
    DispatchQueue.main.asyncAfter(deadline: .now() + 3) { answer(false) }
  }

  private func due(_ last: inout CFTimeInterval) -> Bool {
    let t = CACurrentMediaTime()
    guard t - last >= 0.25 else { return false }
    last = t
    return true
  }

  private func sendDuration() {
    guard let d = duration, d != sentDuration, due(&lastDuration) else { return }
    sentDuration = d
    onDuration(["seconds": d])
  }

  private func pipChanged() {
    #if os(iOS)
    pip?.invalidate()
    #endif
  }

  private func handle(_ e: MpvEvent) {
    switch e {
    case .loaded: onState(["state": "loaded"])
    case .playing:
      onState(["state": "playing"])
      #if os(iOS)
      pip?.restarted()
      #endif
      pipChanged() // the first picture, or a seek that landed
    case .paused(let v):
      mpvPaused = v
      onState(["state": v ? "paused" : "resumed"])
      pipChanged()
    case .buffering(let v): onState(["state": v ? "buffering" : "buffered"])
    case .httpError(let code):
      status = code
      // FFmpeg's HLS demuxer goes on to the next segment after a refused one: the stream ends at the first refusal.
      if playsHls, code >= 400, core != nil, stopping == nil, !stopped, !inBackground {
        onFailure(failure(nil, nil))
        stop { _ in }
      }
    case .seekFailed: onState(["state": "seekFailed"])
    case .certificateError: badCertificate = true
    case .ended(let error):
      // After stop() or in the background the end is not the source's.
      if stopping != nil || stopped || inBackground { break }
      if error != nil || brokeOff { onFailure(failure(input, error)) } else { onState(["state": "ended"]) }
    case .picture(let w, let h):
      picture = CGSize(width: w, height: h)
      place()
    // At most 4 a second: the duration of a live channel changes with every frame. The last one is never lost: without
    // it a film has no bar.
    case .time(let t):
      at = t
      if due(&lastTime) { onTime(["seconds": t]) }
      sendDuration()
    case .duration(let d):
      duration = d
      sendDuration()
    case .tracks(let json): onTracks(["json": json])
    case .text(let line, let text): onText(["line": line, "text": text])
    // Live only, at most twice a second: it changes with every packet read.
    case .cache(let json):
      let now = CACurrentMediaTime()
      if source?.live == true, now - lastCache >= 0.5 {
        lastCache = now
        onCache(["json": json])
      }
    }
  }
}
