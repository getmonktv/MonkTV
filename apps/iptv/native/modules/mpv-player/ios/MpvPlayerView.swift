import ExpoModulesCore
import QuartzCore
import UIKit

struct MpvSource: Record {
  @Field var uri: String = ""
  /// mpv opens the playlist and its segments itself. Everything else is read through HttpSource.
  @Field var hls: Bool = false
  @Field var live: Bool = false
  @Field var headers: [String: String] = [:]
  /// Seconds.
  @Field var start: Double = 0
  /// Extra mpv options (tests: no sound).
  @Field var options: [String: String] = [:]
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

  private let metal = CAMetalLayer()
  private var core: MpvCore?
  private var started = false
  private var stopping: [(Bool) -> Void]?
  private var stopped = false
  private var status: Int?
  private var badCertificate = false
  private var inBackground = false
  private var lastTime: CFTimeInterval = 0
  private var lastDuration: CFTimeInterval = 0

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    backgroundColor = .black
    metal.framebufferOnly = true
    metal.backgroundColor = UIColor.black.cgColor
    layer.addSublayer(metal)
    NotificationCenter.default.addObserver(self, selector: #selector(wentToBackground), name: UIApplication.didEnterBackgroundNotification, object: nil)
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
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
    let scale = window?.screen.nativeScale ?? UIScreen.main.nativeScale
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    metal.frame = bounds
    metal.contentsScale = scale
    metal.drawableSize = CGSize(width: max(1, bounds.width * scale), height: max(1, bounds.height * scale))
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
    var options = [("mute", muted ? "yes" : "no"), ("pause", paused ? "yes" : "no"), ("sid", "no")]
    if s.start > 0, !s.live { options.append(("start", String(s.start))) }
    var input: HttpSource?
    if s.hls {
      for (k, v) in s.headers where k.lowercased() == "user-agent" { options.append(("user-agent", v)) }
    } else {
      input = HttpSource(url: s.uri, headers: s.headers, live: s.live)
    }
    options += s.options.map { ($0.key, $0.value) }
    guard let c = MpvCore(layer: metal, source: input, options: options, onEvent: { [weak self] e in
      DispatchQueue.main.async { self?.handle(e) }
    }) else { return onFailure(["kind": "player"]) }
    core = c
    if s.hls { c.setHeaders(s.headers.filter { $0.key.lowercased() != "user-agent" }) }
    c.load(s.uri)
    onState(["state": "started"])
  }

  func setPaused(_ v: Bool) { paused = v }
  func seek(_ seconds: Double) { core?.seek(seconds) }
  func select(_ type: String, _ id: String) { if type == "aid" || type == "sid" { core?.set(type, id) } }

  /// True once mpv has ended the file and its requests are closed; false when that takes over 3 s (then nothing else may
  /// be opened). Every caller gets the same answer.
  func stop(_ done: @escaping (Bool) -> Void) {
    if stopping != nil { stopping?.append(done); return }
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

  private func handle(_ e: MpvEvent) {
    switch e {
    case .loaded: onState(["state": "loaded"])
    case .playing: onState(["state": "playing"])
    case .paused(let v): onState(["state": v ? "paused" : "resumed"])
    case .buffering(let v): onState(["state": v ? "buffering" : "buffered"])
    case .httpError(let code): status = code
    case .certificateError: badCertificate = true
    case .ended(let error):
      // After stop() or in the background the end is not the source's.
      if stopping != nil || stopped || inBackground { break }
      if let code = error {
        if let s = status { onFailure(["kind": "http", "status": s, "code": code]) } else { onFailure(["kind": badCertificate ? "tls" : "media", "code": code]) }
      } else { onState(["state": "ended"]) }
    // At most 4 a second: the duration of a live channel changes with every frame.
    case .time(let t): if due(&lastTime) { onTime(["seconds": t]) }
    case .duration(let d): if due(&lastDuration) { onDuration(["seconds": d]) }
    case .tracks(let json): onTracks(["json": json])
    }
  }
}
