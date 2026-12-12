import ExpoModulesCore
import MediaPlayer
import VideoToolbox

/// What the player says (gate.ts SystemNow).
struct PipState: Record {
  @Field var auto: Bool = false
  @Field var paused: Bool = false
  @Field var seekable: Bool = false
  @Field var next: Bool = false
  @Field var previous: Bool = false
  @Field var title: String = ""
  @Field var subtitle: String = ""
  @Field var artwork: String = ""
  @Field var position: Double = 0
  @Field var duration: Double = 0
  @Field var rate: Double = 0
}

/// What plays, on the lock screen and in Control Center (iPhone, iPad; Apple TV's Now Playing), and their buttons, which
/// come back as the module's "command" events, as the floating window's do (gate.ts SystemCommand).
enum NowPlaying {
  static var emit: ((String, [String: Any]) -> Void)?
  private static var state = PipState()
  private static var picture: (url: String, image: MPMediaItemArtwork?) = ("", nil)
  private static var commands = false

  static func apply(_ s: PipState) {
    state = s
    if !commands { listen() }
    let c = MPRemoteCommandCenter.shared()
    let on = !s.title.isEmpty
    c.playCommand.isEnabled = on
    c.pauseCommand.isEnabled = on
    c.togglePlayPauseCommand.isEnabled = on
    for k in [c.skipForwardCommand, c.skipBackwardCommand, c.changePlaybackPositionCommand] { k.isEnabled = on && s.seekable }
    c.nextTrackCommand.isEnabled = on && s.next
    c.previousTrackCommand.isEnabled = on && s.previous
    guard on else { MPNowPlayingInfoCenter.default().nowPlayingInfo = nil; return }
    var info: [String: Any] = [
      MPMediaItemPropertyTitle: s.title,
      MPNowPlayingInfoPropertyElapsedPlaybackTime: s.position,
      MPNowPlayingInfoPropertyPlaybackRate: s.rate,
      MPNowPlayingInfoPropertyIsLiveStream: s.duration <= 0,
    ]
    if !s.subtitle.isEmpty { info[MPMediaItemPropertyArtist] = s.subtitle }
    if s.duration > 0 { info[MPMediaItemPropertyPlaybackDuration] = s.duration }
    if s.artwork == picture.url, let a = picture.image { info[MPMediaItemPropertyArtwork] = a }
    MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    if s.artwork != picture.url { load(s.artwork) }
  }

  /// The poster, fetched once per title (a catalogue's image, never the stream's server).
  private static func load(_ url: String) {
    picture = (url, nil)
    guard let u = URL(string: url), ["http", "https"].contains(u.scheme ?? "") else { return }
    URLSession.shared.dataTask(with: u) { data, _, _ in
      guard let d = data, let image = UIImage(data: d) else { return }
      DispatchQueue.main.async {
        guard picture.url == url else { return }
        picture.image = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
        apply(state)
      }
    }.resume()
  }

  private static func listen() {
    commands = true
    let c = MPRemoteCommandCenter.shared()
    let send = { (body: [String: Any]) -> MPRemoteCommandHandlerStatus in emit?("command", body); return .success }
    c.playCommand.addTarget { _ in send(["kind": "play"]) }
    c.pauseCommand.addTarget { _ in send(["kind": "pause"]) }
    c.togglePlayPauseCommand.addTarget { _ in send(["kind": state.rate > 0 ? "pause" : "play"]) }
    c.skipForwardCommand.preferredIntervals = [10]
    c.skipBackwardCommand.preferredIntervals = [10]
    c.skipForwardCommand.addTarget { _ in send(["kind": "skip", "by": 10]) }
    c.skipBackwardCommand.addTarget { _ in send(["kind": "skip", "by": -10]) }
    c.nextTrackCommand.addTarget { _ in send(["kind": "next"]) }
    c.previousTrackCommand.addTarget { _ in send(["kind": "previous"]) }
    // The bar dragged to a time: a skip from where it is now (the position moves on at its rate since it was sent).
    c.changePlaybackPositionCommand.addTarget { e in
      guard let to = (e as? MPChangePlaybackPositionCommandEvent)?.positionTime else { return .commandFailed }
      let now = MPNowPlayingInfoCenter.default().nowPlayingInfo?[MPNowPlayingInfoPropertyElapsedPlaybackTime] as? Double
      return send(["kind": "skip", "by": to - (now ?? state.position)])
    }
  }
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
      NowPlaying.emit = { [weak self] name, body in self?.sendEvent(name, body) }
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
      NowPlaying.apply(now)
    }.runOnQueue(.main)

    View(MpvPlayerView.self) {
      Events("onState", "onFailure", "onTime", "onDuration", "onTracks", "onText", "onCache")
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
      AsyncFunction("option") { (v: AvPlayerView, name: String, value: String) in v.option(name, value) }
      AsyncFunction("stop") { (v: AvPlayerView, promise: Promise) in v.stop { promise.resolve($0) } }
    }
  }
}
