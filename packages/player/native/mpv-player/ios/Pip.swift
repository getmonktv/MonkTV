import Accelerate
import AVFoundation
import AVKit
import CoreMedia
import CoreVideo
import Libmpv
import UIKit

#if os(iOS)
/// What the player says (gate.ts PipNow), for the whole app: one stream plays at a time.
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
/// AVKit says the window is possible (`isPictureInPicturePossible`) only once that layer holds a frame: a layer that
/// never got one is never floated, by the button or by leaving the app. So while the stream plays in the app the layer
/// (under the Metal one, unseen) gets mpv's picture once a second (`screenshot-raw`, at most 960 wide), and once more at
/// every pause and seek; the window opens on that picture while mpv switches its output.
final class Pip: NSObject, AVPictureInPictureControllerDelegate, AVPictureInPictureSampleBufferPlaybackDelegate {
  /// The view that plays now (main thread), and what JavaScript last said.
  static weak var current: Pip?
  static var now = PipNow()
  /// The module's events ("pip", "command").
  static var emit: ((String, [String: Any]) -> Void)?
  /// Read from JavaScript's thread (MpvPlayerModule.floating): set on the main thread at the start and the end.
  static var floating: Bool { current?.on ?? false }

  let layer = AVSampleBufferDisplayLayer()
  private var controller: AVPictureInPictureController?
  private weak var view: UIView?
  private let core: () -> MpvCore?
  private let paused: () -> Bool
  private let picture: () -> CGSize
  private let position: () -> (at: Double, duration: Double, live: Bool)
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
  private var frames: Frames?
  private var timebase: CMTimebase?
  /// The window's size in pixels (AVKit says it), for the frames.
  private var target = CGSize(width: 960, height: 540)
  /// The once-a-second picture while the stream plays in the app, and whether one is being taken.
  private var ticker: Timer?
  private var shooting = false
  /// Pictures the layer got from the app, and why the last one failed (the refusal says it).
  private var shots = 0
  private var shotFailed: String?
  /// A picture takes a frame or two; the stream may be buffering: past this the request is refused, with its reason.
  private static let patience: TimeInterval = 2

  init(view: UIView, core: @escaping () -> MpvCore?, paused: @escaping () -> Bool, picture: @escaping () -> CGSize,
       position: @escaping () -> (at: Double, duration: Double, live: Bool)) {
    self.view = view
    self.core = core
    self.paused = paused
    self.picture = picture
    self.position = position
    super.init()
    layer.videoGravity = .resizeAspect
    layer.backgroundColor = UIColor.black.cgColor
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
    apply()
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
    // Possible once the layer holds a frame: else one now, and AVKit says when (possibleChanged).
    if c.isPictureInPicturePossible { possibleChanged() } else { snapshot() }
  }

  /// The view goes: the window closes with it.
  func end() {
    ticker?.invalidate()
    ticker = nil
    waiting?.cancel()
    waiting = nil
    possible = nil
    controller?.stopPictureInPicture()
    stopFrames(back: false)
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
    guard let c = controller, answer != nil, !asked, c.isPictureInPicturePossible else { return }
    asked = true
    c.startPictureInPicture()
  }

  /// AVKit never said it was possible: why, as precisely as can be told (the toast shows it).
  private func gaveUp() {
    waiting = nil
    if on { return } // under way: didStart answers
    if asked { return reply(Self.refusal("failed", "no answer")) }
    if let e = layerError { return reply(Self.refusal("noPicture", "layer \(e)")) }
    if shots == 0 { return reply(Self.refusal("noPicture", shotFailed ?? "none yet")) }
    // The layer has a picture and everything else is right: another app's window (FaceTime), or AVKit's own reason.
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
  private static func session() -> [String: Any]? {
    let s = AVAudioSession.sharedInstance()
    if s.category != .playback || s.categoryOptions.contains(.mixWithOthers) {
      do { try s.setCategory(.playback, mode: .moviePlayback, options: []) }
      catch { return refusal("audioSession", "\(s.category.rawValue) \((error as NSError).code)") }
    }
    do { try s.setActive(true) } catch { return refusal("audioSession", "inactive \((error as NSError).code)") }
    return nil
  }

  /// What JavaScript gets for a refusal (pip.ts): `why` and, for the owner's report, `detail` (codes, never a link).
  private static func refusal(_ why: String, _ detail: String? = nil) -> [String: Any] {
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

  /// mpv's picture now, onto the layer. Only in the foreground (the picture is read back from the GPU) and not while the
  /// window shows mpv's own frames.
  private func snapshot() {
    guard controller != nil, !shooting, !on, frames == nil, UIApplication.shared.applicationState == .active,
          let c = core() else { return }
    shooting = true
    c.snapshot(width: 960) { [weak self] shot in
      DispatchQueue.main.async {
        guard let self = self else { return }
        self.shooting = false
        switch shot {
        case .success(let buffer):
          guard !self.on, self.frames == nil else { return }
          var format: CMVideoFormatDescription?
          Frames.show(buffer, on: self.layer, format: &format)
          self.shots += 1
          self.shotFailed = nil
        case .failure(let e):
          self.shotFailed = e.detail
        }
      }
    }
  }

// MARK: frames

  private func startFrames() {
    guard frames == nil, let c = core() else { return }
    let shape = picture()
    let f = Frames(core: c, layer: layer, size: Self.fit(shape.width > 0 ? shape : CGSize(width: 16, height: 9), target))
    frames = f
    f.start()
  }

  /// `back`: the Metal output returns (the app shows); else the frames just stop (the stream closes anyway).
  private func stopFrames(back: Bool) {
    guard let f = frames else { return }
    frames = nil
    f.stop(back: back)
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
    startFrames()
    Self.emit?("pip", ["on": true])
  }

  func pictureInPictureControllerDidStartPictureInPicture(_ c: AVPictureInPictureController) {
    reply(true)
  }

  func pictureInPictureController(_ c: AVPictureInPictureController, failedToStartPictureInPictureWithError error: Error) {
    on = false
    stopFrames(back: UIApplication.shared.applicationState != .background)
    let e = error as NSError
    reply(Self.refusal("failed", "\(e.domain) \(e.code)"))
    trickle()
    Self.emit?("pip", ["on": false])
    if UIApplication.shared.applicationState == .background { onClosedInBackground?() }
  }

  func pictureInPictureController(_ c: AVPictureInPictureController,
                                  restoreUserInterfaceForPictureInPictureStopWithCompletionHandler done: @escaping (Bool) -> Void) {
    restored = true
    done(true)
  }

  func pictureInPictureControllerDidStopPictureInPicture(_ c: AVPictureInPictureController) {
    on = false
    let background = UIApplication.shared.applicationState == .background && !restored
    stopFrames(back: !background)
    trickle()
    Self.emit?("pip", ["on": false, "restored": restored])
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
  private var due = false

  init(core: MpvCore, layer: AVSampleBufferDisplayLayer, size: CGSize) {
    self.core = core
    self.layer = layer
    self.size = size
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

  /// `back`: mpv draws on its Metal layer again (only in the foreground: the background may not use the GPU).
  func stop(back: Bool) {
    // The switch waits for mpv's core, which may wait for a frame to be drawn: it runs on another queue while `queue`
    // goes on drawing, and the context is freed after it.
    DispatchQueue.global(qos: .userInitiated).async { [self] in
      if back { core.setNow("vo", "gpu-next") }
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
