import ExpoModulesCore
import Libmpv
import QuartzCore
import UIKit

struct MpvSource: Record {
  @Field var uri: String = ""
  /// mpv opens the playlist and its segments itself. Everything else is read through HttpSource.
  @Field var hls: Bool = false
  @Field var live: Bool = false
  /// "hls", "ts", "mp4", "mkv" or "other".
  @Field var format: String = "other"
  @Field var headers: [String: String] = [:]
  /// Seconds.
  @Field var start: Double = 0
  /// Extra mpv options (tests: no sound).
  @Field var options: [String: String] = [:]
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
  override var wantsExtendedDynamicRangeContent: Bool {
    get { super.wantsExtendedDynamicRangeContent }
    set {
      if Thread.isMainThread { super.wantsExtendedDynamicRangeContent = newValue }
      else { DispatchQueue.main.sync { super.wantsExtendedDynamicRangeContent = newValue } }
    }
  }
}

/// One source per view, as on Android: a view never changes it.
final class MpvPlayerView: ExpoView {
  let onState = EventDispatcher()
  let onFailure = EventDispatcher()
  let onTime = EventDispatcher()
  let onDuration = EventDispatcher()
  let onTracks = EventDispatcher()

  var source: MpvSource?
  var paused = false { didSet { if paused != oldValue { core?.set("pause", paused ? "yes" : "no") } } }
  var muted = false { didSet { if muted != oldValue { core?.set("mute", muted ? "yes" : "no") } } }

  private let metal = Canvas()
  /// The size of `metal` in points, lying down: most videos are wide. Fixed before mpv starts.
  private let canvas: CGSize
  /// The shape of the picture (width by height), once mpv knows it.
  private var picture = CGSize.zero
  private var core: MpvCore?
  private var input: HttpSource?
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
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
    playlist?.cancel()
    core?.destroy()
  }

  /// iOS suspends the app before JavaScript hears of it, and the stream would stay open: it is closed here, in the time
  /// that a background task gives.
  @objc private func wentToBackground() {
    guard started, !stopped else { return }
    inBackground = true
    onState(["state": "hidden"])
    let app = UIApplication.shared
    var task = UIBackgroundTaskIdentifier.invalid
    let end = { if task != .invalid { app.endBackgroundTask(task); task = .invalid } }
    task = app.beginBackgroundTask(withName: "close the stream", expirationHandler: end)
    stop { _ in end() }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    place()
  }

  /// Scales the canvas so that the picture that mpv centred in it fits this view.
  private func place() {
    let shape = picture.width > 0 && picture.height > 0 ? picture : canvas
    let fit = { (box: CGSize) in min(box.width / shape.width, box.height / shape.height) }
    let scale = max(fit(bounds.size) / fit(canvas), 0.001) // a transform of 0 cannot be inverted
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    metal.position = CGPoint(x: bounds.midX, y: bounds.midY)
    metal.setAffineTransform(CGAffineTransform(scaleX: scale, y: scale))
    CATransaction.commit()
  }

  func start() {
    guard !started, !stopped, let s = source else { return }
    started = true
    // The last guard of the one-connection rule, whatever the app does: nothing opens before everything else is closed.
    MpvCore.closeAll { [weak self] ok in
      guard let self = self, !self.stopped, self.stopping == nil else { return }
      if ok { self.open(s) } else { self.onFailure(["kind": "stillOpen"]) }
    }
  }

  private func open(_ s: MpvSource) {
    let scheme = URL(string: s.uri)?.scheme?.lowercased()
    guard scheme == "http" || scheme == "https" else { return onFailure(["kind": "source"]) }
    guard s.hls else { return play(s, s.uri) }
    // FFmpeg's HLS demuxer reads every variant of a master playlist and the first segment of each, and plays another
    // variant when one is refused. So the playlist is read here first and mpv gets one variant.
    let p = HttpSource(url: s.uri, headers: s.headers, live: true, format: "hls")
    playlist = p
    DispatchQueue.global(qos: .userInitiated).async { [weak self] in
      let text = p.readAll(limit: 4 << 20).map { String(decoding: $0, as: UTF8.self) }
      DispatchQueue.main.async {
        guard let self = self, self.playlist === p else { return }
        self.playlist = nil
        guard self.stopping == nil, !self.stopped, !self.inBackground else { return }
        guard let text = text else { return self.onFailure(self.failure(p, nil)) }
        guard text.trimmingCharacters(in: CharacterSet(charactersIn: "\u{FEFF}").union(.whitespacesAndNewlines)).hasPrefix("#EXTM3U") else {
          return self.onFailure(["kind": "notMedia"])
        }
        let base = p.location ?? s.uri
        self.play(s, Self.variant(text, base: base) ?? base)
      }
    }
  }

  /// The variant of a master playlist with the highest bandwidth; nil for a media playlist, or for a master with
  /// separate audio or subtitle playlists (only FFmpeg's demuxer joins them, so it gets the master).
  private static func variant(_ text: String, base: String) -> String? {
    var best: (bandwidth: Int, uri: String)?
    var pending: Int?
    for raw in text.components(separatedBy: .newlines) {
      let line = raw.trimmingCharacters(in: .whitespaces)
      if line.hasPrefix("#EXT-X-MEDIA:"), line.contains("URI=") { return nil }
      if line.hasPrefix("#EXT-X-STREAM-INF:") {
        let bw = line.range(of: "[:,]BANDWIDTH=[0-9]+", options: .regularExpression).map { line[$0].split(separator: "=")[1] }
        pending = bw.flatMap { Int($0) } ?? 0
      } else if let b = pending, !line.isEmpty, !line.hasPrefix("#") {
        if best == nil || b > best!.bandwidth { best = (b, line) }
        pending = nil
      }
    }
    guard let uri = best?.uri else { return nil }
    return URL(string: uri, relativeTo: URL(string: base))?.absoluteString
  }

  private func play(_ s: MpvSource, _ url: String) {
    var options = [("mute", muted ? "yes" : "no"), ("pause", paused ? "yes" : "no"), ("sid", "no")]
    if s.start > 0, !s.live { options.append(("start", String(s.start))) }
    var input: HttpSource?
    if s.hls {
      for (k, v) in s.headers where k.lowercased() == "user-agent" { options.append(("user-agent", v)) }
    } else {
      input = HttpSource(url: s.uri, headers: s.headers, live: s.live, format: s.format)
    }
    options += s.options.map { ($0.key, $0.value) }
    guard let c = MpvCore(layer: metal, source: input, options: options, onEvent: { [weak self] e in
      DispatchQueue.main.async { self?.handle(e) }
    }) else { return onFailure(["kind": "player"]) }
    core = c
    self.input = input
    if s.hls { c.setHeaders(s.headers.filter { $0.key.lowercased() != "user-agent" }) }
    c.load(url)
    onState(["state": "started"])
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

  func setPaused(_ v: Bool) { paused = v }
  func seek(_ seconds: Double) { core?.seek(seconds) }
  func select(_ type: String, _ id: String) { if type == "aid" || type == "sid" { core?.set(type, id) } }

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

  private func handle(_ e: MpvEvent) {
    switch e {
    case .loaded: onState(["state": "loaded"])
    case .playing: onState(["state": "playing"])
    case .paused(let v): onState(["state": v ? "paused" : "resumed"])
    case .buffering(let v): onState(["state": v ? "buffering" : "buffered"])
    case .httpError(let code):
      status = code
      // FFmpeg's HLS demuxer goes on to the next segment after a refused one: the stream ends at the first refusal.
      if source?.hls == true, code >= 400, core != nil, stopping == nil, !stopped, !inBackground {
        onFailure(failure(nil, nil))
        stop { _ in }
      }
    case .seekFailed: onState(["state": "seekFailed"])
    case .certificateError: badCertificate = true
    case .ended(let error):
      // After stop() or in the background the end is not the source's.
      if stopping != nil || stopped || inBackground { break }
      if let code = error { onFailure(failure(input, code)) } else { onState(["state": "ended"]) }
    case .picture(let w, let h):
      picture = CGSize(width: w, height: h)
      place()
    // At most 4 a second: the duration of a live channel changes with every frame. The last one is never lost: without
    // it a film has no bar.
    case .time(let t):
      if due(&lastTime) { onTime(["seconds": t]) }
      sendDuration()
    case .duration(let d):
      duration = d
      sendDuration()
    case .tracks(let json): onTracks(["json": json])
    }
  }
}
