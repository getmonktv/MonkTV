import Accelerate
import AVFoundation
import AVKit
import CoreMedia
import CoreVideo
import Libmpv
import UIKit

#if os(iOS)
/// What the player says (gate.ts SystemNow), for the whole app: one stream plays at a time.
struct PipNow {
  var auto = false
  var paused = false
  var seekable = false
}

/// Picture in picture on iPhone and iPad (iOS 15+). AVKit floats only an AVPlayerLayer or an AVSampleBufferDisplayLayer,
/// and mpv draws through MoltenVK on its own CAMetalLayer, which a background app may not use (iOS refuses GPU work from
/// the background). So while the picture floats, mpv's video output becomes its software renderer (`vo=libmpv` with
/// MPV_RENDER_API_TYPE_SW: the CPU scales and converts, decoding is VideoToolbox's with a copy back, or FFmpeg's): each
/// frame is drawn into a pixel buffer of the window's size and enqueued, shown at once, on the view's
/// AVSampleBufferDisplayLayer. mpv keeps the same file and the same requests: the switch is mpv's own runtime `vo`
/// change (it seeks to where it is, inside what it holds). Back in the app the Metal output returns.
///
/// The system floats only a layer that shows a picture: the window takes its size from the picture the layer displays,
/// and a start without one is refused (PGPegasusErrorDomain -1003, "invalid preferredContentSize {0, 0}" in
/// SpringBoard's log), by the button or by leaving the app. AVKit's `isPictureInPicturePossible` does not wait for one
/// (it says yes before the first picture). So while the stream plays in the app the layer (under the Metal one, unseen)
/// gets mpv's picture once a second (`screenshot-raw`, at most 960 wide), and once more at every pause and seek; the
/// button asks AVKit only once the layer displays a picture (`shown`).
///
/// No picture from the past, both ways. mpv's `vo` change rebuilds the decoder and seeks exactly to where it is (it
/// decodes from the keyframe before, unseen): the first frame of the new output comes after that. So the window opens
/// on the frame of that moment, taken just before the switch (the button takes one before asking, as AVKit animates
/// the layer out at once), never on the once-a-second one. Back in the app, the Metal layer still holds its last
/// picture from before the window: `still` (over it) shows the frames' last one, up to the switch back, until Metal has
/// drawn again. Not the frames' layer itself: AVKit draws its "playing in picture in picture" placeholder on it, and
/// fades it out only after the window has gone. While the window floats the Metal layer is hidden: back in the app
/// from its icon, the player shows that placeholder (as AVKit's own players), not the picture from before.
/// AVKit's window of the view that plays now, mpv's (Pip) or AVPlayer's (AvPip).
protocol Floater: AnyObject {
  /// From willStart to didStop.
  var on: Bool { get }
  /// The player's button: true (it floats), false, or why AVKit did not float it.
  func set(_ want: Bool, _ done: @escaping (Any) -> Void)
  /// What JavaScript said changed (Pip.now).
  func apply()
}

final class Pip: NSObject, AVPictureInPictureControllerDelegate, AVPictureInPictureSampleBufferPlaybackDelegate, Floater {
  /// The view that plays now (main thread), and what JavaScript last said.
  static weak var current: Floater?
  static var now = PipNow()
  /// The module's events ("pip", "command").
  static var emit: ((String, [String: Any]) -> Void)?
  /// JavaScript's 'pip' event, and the views (.monktvFloat): while the picture floats the player draws the subtitles,
  /// as the app's own drawing is not in the floating window.
  static func tell(_ e: [String: Any]) {
    NotificationCenter.default.post(name: .monktvFloat, object: nil, userInfo: e)
    emit?("pip", e)
  }
  /// Read from JavaScript's thread (MpvPlayerModule.floating): set on the main thread at the start and the end.
  static var floating: Bool { current?.on ?? false }

  let layer = AVSampleBufferDisplayLayer()
  /// Over the Metal layer, back from the window: the frames' last picture (MpvPlayerView places it).
  let still = CALayer()
  /// The frames' last picture (kept: the pool must not draw into it while it shows), and whether `still` shows it.
  private var last: CVPixelBuffer?
  private var covering = false
  /// Back from the window, once mpv's output switched back: whether its playback restarted, whether its first picture
  /// is on screen.
  private var backSwitched = false
  private var backRestarted = false
  private var backShown = false
  /// Which return the Metal layer's callbacks belong to (one may still wait from the one before).
  private var backs = 0
  private var controller: AVPictureInPictureController?
  private weak var view: UIView?
  private let core: () -> MpvCore?
  private let paused: () -> Bool
  private let picture: () -> CGSize
  private let position: () -> (at: Double, duration: Double, live: Bool)
  /// Calls back once the nth picture mpv draws on its Metal layer from now is on screen.
  private let drawn: (Int, @escaping () -> Void) -> Void
  /// mpv's Metal layer: hidden while the picture floats, as it holds the picture from before the window.
  private weak var canvas: CALayer?
  /// From willStart to didStop: the stream must stay open while the app is in the background.
  private(set) var on = false
  private var restored = false
  /// The button's request: true, false, or why AVKit did not float it (`refusal`).
  private var answer: ((Any) -> Void)?
  /// The button's request waits for AVKit (possible, then started) at most `patience`.
  private var waiting: DispatchWorkItem?
  /// startPictureInPicture was called for it.
  private var asked = false
  private var possible: NSKeyValueObservation?
  /// The layer's readyForDisplay changes (iOS 17.4+).
  private var ready: NSObjectProtocol?
  private var frames: Frames?
  private var timebase: CMTimebase?
  /// The window's size in pixels (AVKit says it), for the frames.
  private var target = CGSize(width: 960, height: 540)
  /// The once-a-second picture while the stream plays in the app, and whether one is being taken.
  private var ticker: Timer?
  private var shooting = false
  /// Waiting for the picture being taken.
  private var afterShot: [() -> Void] = []
  /// Pictures the layer got from the app, and why the last one failed (the refusal says it).
  private var shots = 0
  private var shotFailed: String?
  /// A picture takes a frame or two; the stream may be buffering: past this the request is refused, with its reason.
  private static let patience: TimeInterval = 2

  init(view: UIView, core: @escaping () -> MpvCore?, paused: @escaping () -> Bool, picture: @escaping () -> CGSize,
       position: @escaping () -> (at: Double, duration: Double, live: Bool),
       canvas: CALayer, drawn: @escaping (Int, @escaping () -> Void) -> Void) {
    self.view = view
    self.core = core
    self.paused = paused
    self.picture = picture
    self.position = position
    self.drawn = drawn
    self.canvas = canvas
    super.init()
    layer.videoGravity = .resizeAspect
    layer.backgroundColor = UIColor.black.cgColor
    still.isHidden = true
    still.contentsGravity = .resizeAspect
    var tb: CMTimebase?
    CMTimebaseCreateWithSourceClock(allocator: kCFAllocatorDefault, sourceClock: CMClockGetHostTimeClock(), timebaseOut: &tb)
    if let tb = tb { layer.controlTimebase = tb; timebase = tb }
    guard AVPictureInPictureController.isPictureInPictureSupported() else { return }
    let c = AVPictureInPictureController(contentSource: .init(sampleBufferDisplayLayer: layer, playbackDelegate: self))
    c.delegate = self
    controller = c
    possible = c.observe(\.isPictureInPicturePossible, options: [.new]) { [weak self] _, _ in
      DispatchQueue.main.async { self?.possibleChanged() }
    }
    if #available(iOS 17.4, *) {
      ready = NotificationCenter.default.addObserver(forName: .AVSampleBufferDisplayLayerReadyForDisplayDidChange,
                                                     object: layer, queue: .main) { [weak self] _ in self?.possibleChanged() }
    }
    apply()
  }

  /// The layer displays a picture, so the window has a size. Before iOS 17.4 (no readyForDisplay): one was enqueued.
  private var shown: Bool {
    if #available(iOS 17.4, *) { return layer.isReadyForDisplay }
    return shots > 0
  }

  /// Floats only while a stream plays (not paused): as other players, leaving the app floats it by itself.
  func apply() {
    if let c = controller, Self.now.auto != c.canStartPictureInPictureAutomaticallyFromInline {
      if Self.now.auto { _ = Self.session() } // leaving the app floats it only with the right audio session
      c.canStartPictureInPictureAutomaticallyFromInline = Self.now.auto
    }
    trickle()
    invalidate()
  }

  /// The window's own state (playing or paused, where the title is): after every change. A new picture for the layer
  /// too (the first one, a pause, a seek that landed).
  func invalidate() {
    if let tb = timebase {
      let p = position()
      if !p.live { CMTimebaseSetTime(tb, time: CMTime(seconds: p.at, preferredTimescale: 1000)) }
      CMTimebaseSetRate(tb, rate: paused() ? 0 : 1)
    }
    controller?.invalidatePlaybackState()
    snapshot()
  }

  /// The player's button. Answers true (it floats), false, or why it did not float (`refusal`).
  func set(_ want: Bool, _ done: @escaping (Any) -> Void) {
    guard let c = controller else { return done(want ? Self.refusal("unsupported") : false) }
    if want == on { return done(on) }
    guard want else {
      reply(false)
      c.stopPictureInPicture()
      return done(false)
    }
    if let why = blocker() { return done(why) }
    reply(false) // an older press still waiting
    answer = done
    let limit = DispatchWorkItem { [weak self] in self?.gaveUp() }
    waiting = limit
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.patience, execute: limit)
    // The window flies out of the layer at once: it gets the picture of now first. Then AVKit is asked once it says
    // possible and the layer displays a picture (possibleChanged, from either signal).
    snapshot { [weak self] in self?.possibleChanged() }
  }

  /// The view goes: the window closes with it. AVKit's delegate (this) goes too, so its didStop never comes: the window's
  /// end is said here, and a press still waiting gets its answer.
  func end() {
    reply(false)
    ticker?.invalidate()
    ticker = nil
    possible = nil
    if let r = ready { NotificationCenter.default.removeObserver(r) }
    ready = nil
    if on {
      on = false
      Pip.tell(["on": false])
    }
    controller?.stopPictureInPicture()
    stopFrames(back: false)
    cover(false)
  }

  private func reply(_ v: Any) {
    waiting?.cancel()
    waiting = nil
    asked = false
    let a = answer
    answer = nil
    a?(v)
  }

  private func possibleChanged() {
    guard let c = controller, answer != nil, !asked, c.isPictureInPicturePossible, shown else { return }
    asked = true
    c.startPictureInPicture()
  }

  /// AVKit was never asked, or never answered: why, as precisely as can be told (the toast shows it).
  private func gaveUp() {
    waiting = nil
    if on { return } // under way: didStart answers
    if asked { return reply(Self.refusal("failed", "no answer")) }
    if let e = layerError { return reply(Self.refusal("noPicture", "layer \(e)")) }
    if !shown { return reply(Self.refusal("noPicture", shotFailed ?? (shots == 0 ? "none yet" : "not displayed"))) }
    // The layer shows a picture and everything else is right: another app's window (FaceTime), or AVKit's own reason.
    reply(Self.refusal("notPossible"))
  }

  private var layerError: String? {
    let failed: Bool, error: Error?
    if #available(iOS 17.0, *) { failed = layer.sampleBufferRenderer.status == .failed; error = layer.sampleBufferRenderer.error }
    else { failed = layer.status == .failed; error = layer.error }
    guard failed else { return nil }
    return error.map { "\(($0 as NSError).domain) \(($0 as NSError).code)" } ?? "failed"
  }

  /// What AVKit needs that can be checked before asking it: the background mode, the audio session, a layer on screen.
  private func blocker() -> [String: Any]? {
    let modes = Bundle.main.object(forInfoDictionaryKey: "UIBackgroundModes") as? [String] ?? []
    guard modes.contains("audio") else { return Self.refusal("backgroundMode") }
    if let why = Self.session() { return why }
    guard let v = view, v.window != nil else { return Self.refusal("notShown", "no window") }
    var up: UIView? = v
    while let x = up {
      if x.isHidden || x.alpha < 0.01 { return Self.refusal("notShown", "hidden \(type(of: x))") }
      up = x.superview
    }
    let f = layer.frame
    if layer.isHidden || f.width < 2 || f.height < 2 { return Self.refusal("notShown", "\(Int(f.width))x\(Int(f.height))") }
    return nil
  }

  /// AVKit floats only an app whose sound plays: `.playback`, not mixed with others, active. mpv sets it so when its
  /// sound starts (ao_audiounit: `.playback`, `.moviePlayback`, no options), but expo-video (the trailers) sets
  /// `.mixWithOthers` again whenever none of its players is heard. So it is set back to mpv's own here.
  static func session() -> [String: Any]? {
    let s = AVAudioSession.sharedInstance()
    if s.category != .playback || s.categoryOptions.contains(.mixWithOthers) {
      do { try s.setCategory(.playback, mode: .moviePlayback, options: []) }
      catch { return refusal("audioSession", "\(s.category.rawValue) \((error as NSError).code)") }
    }
    do { try s.setActive(true) } catch { return refusal("audioSession", "inactive \((error as NSError).code)") }
    return nil
  }

  /// What JavaScript gets for a refusal (pip.ts): `why` and, for a bug report, `detail` (codes, never a link).
  static func refusal(_ why: String, _ detail: String? = nil) -> [String: Any] {
    var r: [String: Any] = ["why": why]
    if let d = detail { r["detail"] = d }
    return r
  }

  // MARK: pictures while in the app

  /// Once a second while a stream plays in the app (`auto`: leaving the app floats it, so the layer must have a recent
  /// picture before). Paused, the picture taken at the pause stays.
  private func trickle() {
    let want = controller != nil && Self.now.auto && !on
    guard want != (ticker != nil) else { return }
    if want {
      ticker = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.snapshot() }
    } else {
      ticker?.invalidate()
      ticker = nil
    }
  }

  /// mpv's picture now, onto the layer, then `then` (also when there is none). Never while the window shows mpv's own
  /// frames. In the foreground mpv's renderer draws it (the GPU), as it draws the video: the CPU cannot read a frame
  /// VideoToolbox decoded (mpv: "Input image format videotoolbox not supported by libswscale"), and an iPhone decodes
  /// nearly every video so. In the background (iOS refuses GPU work there) and on the Simulator (its Metal driver crashes
  /// on the read back) only the CPU: a frame decoded by FFmpeg itself.
  private func snapshot(then: (() -> Void)? = nil) {
    if let t = then { afterShot.append(t) }
    guard !shooting else { return }
    guard controller != nil, frames == nil, let c = core() else { return shot() }
    shooting = true
    #if targetEnvironment(simulator)
    let gpu = false
    #else
    let gpu = UIApplication.shared.applicationState == .active
    #endif
    c.snapshot(width: 960, gpu: gpu) { [weak self] result in
      DispatchQueue.main.async {
        guard let self = self else { return }
        self.shooting = false
        switch result {
        case .success(let buffer):
          guard self.frames == nil else { break }
          var format: CMVideoFormatDescription?
          Frames.show(buffer, on: self.layer, format: &format)
          self.shots += 1
          self.shotFailed = nil
        case .failure(let e):
          self.shotFailed = e.detail
        }
        self.shot()
      }
    }
  }

  private func shot() {
    let all = afterShot
    afterShot = []
    all.forEach { $0() }
  }

  /// `still` over the Metal layer, on the frames' last picture (`true`), or gone.
  private func cover(_ on: Bool) {
    covering = on
    if !on { last = nil; backSwitched = false; backRestarted = false; backShown = false }
    show(on ? last : nil)
  }

  private func show(_ picture: CVPixelBuffer?) {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    still.contents = picture.flatMap { CVPixelBufferGetIOSurface($0)?.takeUnretainedValue() }
    still.isHidden = picture == nil
    CATransaction.commit()
  }

  /// Every frame of the window, on the main thread (also the last ones, drawn while the output switches back).
  private func framed(_ picture: CVPixelBuffer) {
    guard frames != nil || covering else { return }
    last = picture
    if covering { show(picture) }
  }

// MARK: frames

  private func startFrames() {
    guard frames == nil, let c = core() else { return }
    cover(false) // a window again before Metal drew
    // Back in the app while it floats (its icon), the player shows AVKit's "playing in picture in picture" on the
    // frames' layer, as AVKit's own players, not Metal's picture from before the window.
    showCanvas(false)
    let shape = picture()
    let f = Frames(core: c, layer: layer, size: Self.fit(shape.width > 0 ? shape : CGSize(width: 16, height: 9), target)) {
      [weak self] picture in DispatchQueue.main.async { self?.framed(picture) }
    }
    frames = f
    f.start()
  }

  /// `back`: the Metal output returns (the app shows), and `still`, on the frames' last picture, covers the Metal layer
  /// until mpv has drawn there again; else the frames just stop (the stream closes anyway).
  private func stopFrames(back: Bool) {
    guard let f = frames else { return }
    frames = nil
    guard back else { return f.stop(back: false) }
    cover(true)
    showCanvas(true) // under `still` until it has drawn
    f.stop(back: true) { [weak self] in
      // mpv's `vo` change ends with an exact seek to where it is: its restart comes with the first frame after it, as
      // that frame is being drawn, before it is on screen (seen: uncovered then, the Metal layer showed black for a
      // frame). So both: the restart, and the new output's first picture on screen.
      guard let self = self, self.frames == nil, self.covering else { return }
      self.backSwitched = true
      self.backs += 1
      let back = self.backs
      self.drawn(1) { [weak self] in
        guard let self = self, self.backSwitched, self.backs == back else { return }
        self.backShown = true
        if self.backRestarted { self.uncover() }
      }
      // A seek mpv could not do restarts nothing: four pictures on screen then.
      self.drawn(4) { [weak self] in if self?.backs == back { self?.uncover() } }
    }
  }

  private func showCanvas(_ on: Bool) {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    canvas?.isHidden = !on
    CATransaction.commit()
  }

  /// mpv's playback restarted (MpvPlayerView: a seek landed, its first frame drawn).
  func restarted() {
    guard backSwitched else { return }
    backRestarted = true
    if backShown { uncover() }
  }

  private func uncover() {
    guard frames == nil, covering else { return }
    backSwitched = false
    cover(false)
  }

  /// The picture's shape in the window's size, even sides, at most 1280 wide: the CPU draws every pixel.
  private static func fit(_ picture: CGSize, _ window: CGSize) -> CGSize {
    let scale = min(1, max(window.width, 320) / picture.width, max(window.height, 180) / picture.height, 1280 / picture.width)
    let even = { (v: CGFloat) in max(2, (v * scale / 2).rounded() * 2) }
    return CGSize(width: even(picture.width), height: even(picture.height))
  }

  // MARK: AVPictureInPictureControllerDelegate

  func pictureInPictureControllerWillStartPictureInPicture(_ c: AVPictureInPictureController) {
    on = true
    restored = false
    trickle()
    // The window shows the frame of the moment mpv switches its output, then the new output's frames from there.
    snapshot { [weak self] in if self?.on == true { self?.startFrames() } }
    Pip.tell(["on": true])
  }

  func pictureInPictureControllerWillStopPictureInPicture(_ c: AVPictureInPictureController) {
    // The window may fly back into the app: the Metal layer must not show its picture from before.
    if frames != nil { cover(true) }
  }

  func pictureInPictureControllerDidStartPictureInPicture(_ c: AVPictureInPictureController) {
    reply(true)
  }

  func pictureInPictureController(_ c: AVPictureInPictureController, failedToStartPictureInPictureWithError error: Error) {
    on = false
    stopFrames(back: UIApplication.shared.applicationState != .background)
    let e = error as NSError
    // -1003: the system got no picture size from the layer (it displayed none).
    let noPicture = e.domain == "PGPegasusErrorDomain" && e.code == -1003
    reply(Self.refusal(noPicture ? "noPicture" : "failed", "\(e.domain) \(e.code)"))
    trickle()
    Pip.tell(["on": false])
    if UIApplication.shared.applicationState == .background { onClosedInBackground?() }
  }

  func pictureInPictureController(_ c: AVPictureInPictureController,
                                  restoreUserInterfaceForPictureInPictureStopWithCompletionHandler done: @escaping (Bool) -> Void) {
    restored = true
    if frames != nil { cover(true) }
    done(true)
  }

  func pictureInPictureControllerDidStopPictureInPicture(_ c: AVPictureInPictureController) {
    on = false
    let background = UIApplication.shared.applicationState == .background && !restored
    stopFrames(back: !background)
    trickle()
    Pip.tell(["on": false, "restored": restored])
    // Its ✕ while the app is in the background: JavaScript may be suspended at any moment, so the stream closes here.
    if background { onClosedInBackground?() }
  }

  /// Closes the stream (MpvPlayerView), as when the app goes to the background.
  var onClosedInBackground: (() -> Void)?

  // MARK: AVPictureInPictureSampleBufferPlaybackDelegate

  func pictureInPictureController(_ c: AVPictureInPictureController, setPlaying playing: Bool) {
    Self.emit?("command", ["kind": playing ? "play" : "pause"])
  }

  /// A title: from 0 to its length (the window shows the bar and its 10 s buttons). Live: endless, without them.
  func pictureInPictureControllerTimeRangeForPlayback(_ c: AVPictureInPictureController) -> CMTimeRange {
    let p = position()
    if p.live || !Self.now.seekable || !(p.duration > 0) {
      return CMTimeRange(start: .negativeInfinity, duration: .positiveInfinity)
    }
    return CMTimeRange(start: .zero, duration: CMTime(seconds: p.duration, preferredTimescale: 1000))
  }

  func pictureInPictureControllerIsPlaybackPaused(_ c: AVPictureInPictureController) -> Bool { paused() }

  func pictureInPictureController(_ c: AVPictureInPictureController, didTransitionToRenderSize size: CMVideoDimensions) {
    target = CGSize(width: CGFloat(size.width), height: CGFloat(size.height))
    let shape = picture()
    if shape.width > 0 { frames?.resize(Self.fit(shape, target)) }
  }

  func pictureInPictureController(_ c: AVPictureInPictureController, skipByInterval interval: CMTime,
                                  completion done: @escaping () -> Void) {
    Self.emit?("command", ["kind": "skip", "by": interval.seconds])
    done()
  }
}

#endif

/// mpv's software renderer into pixel buffers while the picture floats. Its context is made before `vo=libmpv` (mpv
/// needs it to start that output), every frame is drawn on `queue` (mpv's render API is used from one thread), and it is
/// freed only after mpv went back to `gpu-next` (freeing a context in use disables video).
final class Frames {
  private let core: MpvCore
  private let layer: AVSampleBufferDisplayLayer
  private let queue = DispatchQueue(label: "tv.monk.mpv.frames", qos: .userInteractive)
  /// Only on `queue`.
  private var context: OpaquePointer?
  private var size: CGSize
  private var pool: CVPixelBufferPool?
  private var format: CMVideoFormatDescription?
  /// Every picture drawn, on `queue`.
  private let drawn: (CVPixelBuffer) -> Void

  init(core: MpvCore, layer: AVSampleBufferDisplayLayer, size: CGSize, drawn: @escaping (CVPixelBuffer) -> Void) {
    self.core = core
    self.layer = layer
    self.size = size
    self.drawn = drawn
  }

  func start() {
    queue.async { [self] in
      guard let mpv = core.handle else { return }
      let api = strdup(MPV_RENDER_API_TYPE_SW)
      defer { free(api) }
      var params = [mpv_render_param(type: MPV_RENDER_PARAM_API_TYPE, data: UnsafeMutableRawPointer(api)), mpv_render_param()]
      var ctx: OpaquePointer?
      guard mpv_render_context_create(&ctx, mpv, &params) >= 0, let c = ctx else { return }
      context = c
      core.frames = self
      mpv_render_context_set_update_callback(c, { me in
        let f = Unmanaged<Frames>.fromOpaque(me!).takeUnretainedValue()
        f.queue.async { f.draw() }
      }, Unmanaged.passUnretained(self).toOpaque())
      // mpv's own option change: it reinitialises the video output and the decoder, and seeks to where it is. It waits
      // for mpv's core, which may wait for a frame drawn on `queue`: not on `queue`.
      DispatchQueue.global(qos: .userInitiated).async { [self] in
        core.setNow("sw-fast", "yes")
        core.setNow("vo", "libmpv")
      }
    }
  }

  func resize(_ s: CGSize) {
    queue.async { [self] in
      guard s != size else { return }
      size = s
      pool = nil
      format = nil
    }
  }

  /// `back`: mpv draws on its Metal layer again (only in the foreground: the background may not use the GPU), and
  /// `switched` runs on the main thread after every event mpv sent before its output changed.
  func stop(back: Bool, switched: (() -> Void)? = nil) {
    // The switch waits for mpv's core, which may wait for a frame to be drawn: it runs on another queue while `queue`
    // goes on drawing, and the context is freed after it.
    DispatchQueue.global(qos: .userInitiated).async { [self] in
      if back {
        core.setNow("vo", "gpu-next")
        if let s = switched { core.afterEvents { DispatchQueue.main.async(execute: s) } }
      }
      release() // with `back` false and mpv still on it, video stops: the stream is closing
      if #available(iOS 17.0, tvOS 17.0, *) { layer.sampleBufferRenderer.flush(removingDisplayedImage: !back, completionHandler: nil) }
      else { layer.flushAndRemoveImage() }
    }
  }

  /// Frees the render context (once). Not on `queue`.
  func release() {
    queue.sync {
      guard let c = context else { return }
      context = nil
      mpv_render_context_set_update_callback(c, nil, nil)
      mpv_render_context_free(c)
    }
  }

  private func draw() {
    guard let c = context, mpv_render_context_update(c) & UInt64(MPV_RENDER_UPDATE_FRAME.rawValue) != 0 else { return }
    if pool == nil {
      let attrs: [String: Any] = [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
        kCVPixelBufferWidthKey as String: Int(size.width),
        kCVPixelBufferHeightKey as String: Int(size.height),
        kCVPixelBufferIOSurfacePropertiesKey as String: [:] as [String: Any],
        kCVPixelBufferBytesPerRowAlignmentKey as String: 64,
      ]
      CVPixelBufferPoolCreate(kCFAllocatorDefault, nil, attrs as CFDictionary, &pool)
    }
    var out: CVPixelBuffer?
    guard let p = pool, CVPixelBufferPoolCreatePixelBuffer(kCFAllocatorDefault, p, &out) == kCVReturnSuccess,
          let buffer = out else { return }
    CVPixelBufferLockBaseAddress(buffer, [])
    var dims: [Int32] = [Int32(CVPixelBufferGetWidth(buffer)), Int32(CVPixelBufferGetHeight(buffer))]
    var stride = CVPixelBufferGetBytesPerRow(buffer)
    let fmt = strdup("bgr0")
    defer { free(fmt) }
    dims.withUnsafeMutableBufferPointer { d in
      withUnsafeMutablePointer(to: &stride) { st in
        var params = [
          mpv_render_param(type: MPV_RENDER_PARAM_SW_SIZE, data: UnsafeMutableRawPointer(d.baseAddress)),
          mpv_render_param(type: MPV_RENDER_PARAM_SW_FORMAT, data: UnsafeMutableRawPointer(fmt)),
          mpv_render_param(type: MPV_RENDER_PARAM_SW_STRIDE, data: UnsafeMutableRawPointer(st)),
          mpv_render_param(type: MPV_RENDER_PARAM_SW_POINTER, data: CVPixelBufferGetBaseAddress(buffer)),
          mpv_render_param(),
        ]
        _ = mpv_render_context_render(c, &params)
      }
    }
    CVPixelBufferUnlockBaseAddress(buffer, [])
    enqueue(buffer)
    drawn(buffer)
  }

  private func enqueue(_ buffer: CVPixelBuffer) { Self.show(buffer, on: layer, format: &format) }

  /// Shows a picture at once on the layer. `format` is kept for the next picture of the same size.
  static func show(_ buffer: CVPixelBuffer, on layer: AVSampleBufferDisplayLayer, format: inout CMVideoFormatDescription?) {
    if format == nil {
      CMVideoFormatDescriptionCreateForImageBuffer(allocator: kCFAllocatorDefault, imageBuffer: buffer, formatDescriptionOut: &format)
    }
    guard let f = format else { return }
    var timing = CMSampleTimingInfo(duration: .invalid, presentationTimeStamp: CMClockGetTime(CMClockGetHostTimeClock()),
                                    decodeTimeStamp: .invalid)
    var sample: CMSampleBuffer?
    guard CMSampleBufferCreateReadyWithImageBuffer(allocator: kCFAllocatorDefault, imageBuffer: buffer, formatDescription: f,
                                                   sampleTiming: &timing, sampleBufferOut: &sample) == noErr,
          let s = sample else { return }
    if let a = CMSampleBufferGetSampleAttachmentsArray(s, createIfNecessary: true), CFArrayGetCount(a) > 0 {
      let d = unsafeBitCast(CFArrayGetValueAtIndex(a, 0), to: CFMutableDictionary.self)
      CFDictionarySetValue(d, Unmanaged.passUnretained(kCMSampleAttachmentKey_DisplayImmediately).toOpaque(),
                           Unmanaged.passUnretained(kCFBooleanTrue).toOpaque())
    }
    if #available(iOS 17.0, tvOS 17.0, *) {
      let r = layer.sampleBufferRenderer
      if r.status == .failed { r.flush() }
      if r.isReadyForMoreMediaData { r.enqueue(s) }
    } else {
      if layer.status == .failed { layer.flush() }
      if layer.isReadyForMoreMediaData { layer.enqueue(s) }
    }
  }

  /// A BGRA picture (mpv's screenshot) scaled into a new pixel buffer at most `width` wide, even sides.
  static func scaled(_ data: UnsafeRawPointer, w: Int, h: Int, stride: Int, width: Int) -> CVPixelBuffer? {
    guard w > 1, h > 1, stride >= w * 4 else { return nil }
    let k = min(1, Double(width) / Double(w))
    let even = { (v: Int) in max(2, Int((Double(v) * k / 2).rounded()) * 2) }
    let attrs: [String: Any] = [kCVPixelBufferIOSurfacePropertiesKey as String: [:] as [String: Any]]
    var out: CVPixelBuffer?
    guard CVPixelBufferCreate(kCFAllocatorDefault, even(w), even(h), kCVPixelFormatType_32BGRA, attrs as CFDictionary, &out)
            == kCVReturnSuccess, let b = out else { return nil }
    CVPixelBufferLockBaseAddress(b, [])
    defer { CVPixelBufferUnlockBaseAddress(b, []) }
    var src = vImage_Buffer(data: UnsafeMutableRawPointer(mutating: data), height: vImagePixelCount(h),
                            width: vImagePixelCount(w), rowBytes: stride)
    var dst = vImage_Buffer(data: CVPixelBufferGetBaseAddress(b), height: vImagePixelCount(CVPixelBufferGetHeight(b)),
                            width: vImagePixelCount(CVPixelBufferGetWidth(b)), rowBytes: CVPixelBufferGetBytesPerRow(b))
    return vImageScale_ARGB8888(&src, &dst, nil, vImage_Flags(kvImageNoFlags)) == kvImageNoError ? b : nil
  }
}
