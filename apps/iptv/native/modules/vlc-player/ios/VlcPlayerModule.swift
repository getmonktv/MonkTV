import ExpoModulesCore

public class VlcPlayerModule: Module {
  public func definition() -> ModuleDefinition {
    Name("VlcPlayer")

    View(VlcPlayerView.self) {
      Events("onState", "onFailure", "onTime", "onLength", "onTracks")
      Prop("source") { (v: VlcPlayerView, s: VlcSource) in if v.source == nil { v.source = s } }
      Prop("muted", false) { (v: VlcPlayerView, m: Bool) in v.muted = m }
      OnViewDidUpdateProps { (v: VlcPlayerView) in v.start() }

      AsyncFunction("play") { (v: VlcPlayerView) in v.play() }
      AsyncFunction("pause") { (v: VlcPlayerView) in v.pause() }
      AsyncFunction("seek") { (v: VlcPlayerView, ms: Int) in v.seek(ms) }
      AsyncFunction("stop") { (v: VlcPlayerView, promise: Promise) in v.stop { promise.resolve($0) } }
    }
  }
}
