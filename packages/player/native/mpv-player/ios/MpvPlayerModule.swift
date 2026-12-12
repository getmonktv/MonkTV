import ExpoModulesCore
import VideoToolbox

/// What the player says (gate.ts PipNow).
struct PipState: Record {
  @Field var auto: Bool = false
  @Field var paused: Bool = false
  @Field var seekable: Bool = false
  @Field var next: Bool = false
}

public class MpvPlayerModule: Module {
  public func definition() -> ModuleDefinition {
    Name("MpvPlayer")
    // Whether this device decodes AV1 in hardware (video.ios.ts engineFor: AVPlayer plays it, else mpv). A fixed fact.
    Constant("av1") { () -> Bool in VTIsHardwareDecodeSupported(kCMVideoCodecType_AV1) }
    // Picture in picture (Pip.swift for mpv, AvPip for AVPlayer; src/native/pip.ts): the view that plays now owns AVKit's
    // window.
    Events("pip", "command")
    OnCreate {
      #if os(iOS)
      Pip.emit = { [weak self] name, body in self?.sendEvent(name, body) }
      #endif
    }
    Function("floating") { () -> Bool in
      #if os(iOS)
      return Pip.floating
      #else
      return false
      #endif
    }
    // True, false, or why AVKit did not float it ({ why, detail }: Pip.swift).
    AsyncFunction("setPip") { (on: Bool, promise: Promise) in
      #if os(iOS)
      guard let p = Pip.current else { return promise.resolve(on ? ["why": "noPicture", "detail": "no player"] : false) }
      p.set(on) { promise.resolve($0) }
      #else
      promise.resolve(false)
      #endif
    }.runOnQueue(.main)
    AsyncFunction("update") { (now: PipState) in
      #if os(iOS)
      Pip.now = PipNow(auto: now.auto, paused: now.paused, seekable: now.seekable)
      Pip.current?.apply()
      #endif
    }.runOnQueue(.main)

    View(MpvPlayerView.self) {
      Events("onState", "onFailure", "onTime", "onDuration", "onTracks", "onText")
      Prop("source") { (v: MpvPlayerView, s: MpvSource) in if v.source == nil { v.source = s } }
      Prop("paused", false) { (v: MpvPlayerView, p: Bool) in v.paused = p }
      Prop("muted", false) { (v: MpvPlayerView, m: Bool) in v.muted = m }
      Prop("volume", 100.0) { (v: MpvPlayerView, x: Double) in v.volume = x }
      Prop("fit", "contain") { (v: MpvPlayerView, f: String) in v.fit = f }
      OnViewDidUpdateProps { (v: MpvPlayerView) in v.start() }

      AsyncFunction("setPaused") { (v: MpvPlayerView, paused: Bool) in v.setPaused(paused) }
      AsyncFunction("seek") { (v: MpvPlayerView, seconds: Double) in v.seek(seconds) }
      AsyncFunction("select") { (v: MpvPlayerView, type: String, id: String) in v.select(type, id) }
      AsyncFunction("addSubtitle") { (v: MpvPlayerView, text: String, name: String, title: String, lang: String) in
        try v.addSubtitle(text, name, title, lang)
      }
      AsyncFunction("option") { (v: MpvPlayerView, name: String, value: String) in v.option(name, value) }
      AsyncFunction("stop") { (v: MpvPlayerView, promise: Promise) in v.stop { promise.resolve($0) } }
    }

    // AVPlayer (AvPlayerView.swift): the same props, events and functions, so mpv.ts drives both. After mpv's view, which
    // stays the module's default one (requireNativeView('MpvPlayer')).
    View(AvPlayerView.self) {
      Events("onState", "onFailure", "onTime", "onDuration", "onTracks", "onText")
      Prop("source") { (v: AvPlayerView, s: MpvSource) in if v.source == nil { v.source = s } }
      Prop("paused", false) { (v: AvPlayerView, p: Bool) in v.paused = p }
      Prop("muted", false) { (v: AvPlayerView, m: Bool) in v.muted = m }
      Prop("volume", 100.0) { (v: AvPlayerView, x: Double) in v.volume = x }
      Prop("fit", "contain") { (v: AvPlayerView, f: String) in v.fit = f }
      OnViewDidUpdateProps { (v: AvPlayerView) in v.start() }

      AsyncFunction("setPaused") { (v: AvPlayerView, paused: Bool) in v.setPaused(paused) }
      AsyncFunction("seek") { (v: AvPlayerView, seconds: Double) in v.seek(seconds) }
      AsyncFunction("select") { (v: AvPlayerView, type: String, id: String) in v.select(type, id) }
      AsyncFunction("addSubtitle") { (v: AvPlayerView, text: String, name: String, title: String, lang: String) in
        v.addSubtitle(text, name, title, lang)
      }
      AsyncFunction("option") { (v: AvPlayerView, name: String, value: String) in v.option(name, value) }
      AsyncFunction("stop") { (v: AvPlayerView, promise: Promise) in v.stop { promise.resolve($0) } }
    }
  }
}
