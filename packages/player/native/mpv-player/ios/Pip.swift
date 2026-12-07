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
  private let core: () -> MpvCore?
  private let paused: () -> Bool
  private let picture: () -> CGSize
  private let position: () -> (at: Double, duration: Double, live: Bool)
  /// From willStart to didStop: the stream must stay open while the app is in the background.
  private(set) var on = false
  private var restored = false
  private var answer: ((Bool) -> Void)?
  private var frames: Frames?
  private var timebase: CMTimebase?
  /// The window's size in pixels (AVKit says it), for the frames.
  private var target = CGSize(width: 960, height: 540)

  init(core: @escaping () -> MpvCore?, paused: @escaping () -> Bool, picture: @escaping () -> CGSize,
       position: @escaping () -> (at: Double, duration: Double, live: Bool)) {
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
    apply()
  }

  /// Floats only while a stream plays (not paused): as other players, leaving the app floats it by itself.
  func apply() {
    controller?.canStartPictureInPictureAutomaticallyFromInline = Self.now.auto
    invalidate()
  }

  /// The window's own state (playing or paused, where the title is): after every change.
  func invalidate() {
    if let tb = timebase {
      let p = position()
      if !p.live { CMTimebaseSetTime(tb, time: CMTime(seconds: p.at, preferredTimescale: 1000)) }
      CMTimebaseSetRate(tb, rate: paused() ? 0 : 1)
    }
    controller?.invalidatePlaybackState()
  }

  /// The player's button. Resolves whether it floats now.
  func set(_ want: Bool, _ done: @escaping (Bool) -> Void) {
    guard let c = controller else { return done(false) }
    if want == on { return done(on) }
    if want {
      guard c.isPictureInPicturePossible else { return done(false) }
      answer = done
      c.startPictureInPicture()
    } else {
      c.stopPictureInPicture()
      done(false)
    }
  }

  /// The view goes: the window closes with it.
  func end() {
    controller?.stopPictureInPicture()
    stopFrames(back: false)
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
    startFrames()
    Self.emit?("pip", ["on": true])
  }

  func pictureInPictureControllerDidStartPictureInPicture(_ c: AVPictureInPictureController) {
    answer?(true)
    answer = nil
  }

  func pictureInPictureController(_ c: AVPictureInPictureController, failedToStartPictureInPictureWithError error: Error) {
    on = false
    stopFrames(back: UIApplication.shared.applicationState != .background)
    answer?(false)
    answer = nil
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

  private func enqueue(_ buffer: CVPixelBuffer) {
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
}
