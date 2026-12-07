import ExpoModulesCore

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
    // Picture in picture (Pip.swift, src/native/pip.ts): the view that plays now owns AVKit's window.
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
      Events("onState", "onFailure", "onTime", "onDuration", "onTracks")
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
  }
}
