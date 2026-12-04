import ExpoModulesCore

public class MpvPlayerModule: Module {
  public func definition() -> ModuleDefinition {
    Name("MpvPlayer")

    View(MpvPlayerView.self) {
      Events("onState", "onFailure", "onTime", "onDuration", "onTracks")
      Prop("source") { (v: MpvPlayerView, s: MpvSource) in if v.source == nil { v.source = s } }
      Prop("paused", false) { (v: MpvPlayerView, p: Bool) in v.paused = p }
      Prop("muted", false) { (v: MpvPlayerView, m: Bool) in v.muted = m }
      Prop("speed", 1.0) { (v: MpvPlayerView, s: Double) in v.speed = s }
      Prop("volume", 100.0) { (v: MpvPlayerView, x: Double) in v.volume = x }
      OnViewDidUpdateProps { (v: MpvPlayerView) in v.start() }

      AsyncFunction("setPaused") { (v: MpvPlayerView, paused: Bool) in v.setPaused(paused) }
      AsyncFunction("seek") { (v: MpvPlayerView, seconds: Double) in v.seek(seconds) }
      AsyncFunction("select") { (v: MpvPlayerView, type: String, id: String) in v.select(type, id) }
      AsyncFunction("addSubtitle") { (v: MpvPlayerView, text: String, name: String, title: String, lang: String) in
        try v.addSubtitle(text, name, title, lang)
      }
      AsyncFunction("stop") { (v: MpvPlayerView, promise: Promise) in v.stop { promise.resolve($0) } }
    }
  }
}
