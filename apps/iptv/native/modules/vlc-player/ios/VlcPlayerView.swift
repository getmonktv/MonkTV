import ExpoModulesCore
import UIKit
import VLCKit

struct VlcSource: Record {
  @Field var uri: String = ""
  /// HLS: VLC opens the playlist and its segments itself. Everything else goes through OneRequestStream.
  @Field var hls: Bool = false
  @Field var live: Bool = false
  @Field var headers: [String: String] = [:]
  @Field var options: [String] = []
}

/// One source per view, as on Android: a view never changes it.
final class VlcPlayerView: ExpoView {
  let onState = EventDispatcher()
  let onFailure = EventDispatcher()
  let onTime = EventDispatcher()
  let onLength = EventDispatcher()
  let onTracks = EventDispatcher()

  var source: VlcSource?
  var muted = false { didSet { player?.audio?.isMuted = muted } }

  private let video = UIView()
  private var player: VLCMediaPlayer?
  private var stream: OneRequestStream?
  private var stopping: [(Bool) -> Void]?
  private var stopped = false

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    backgroundColor = .black
    video.frame = bounds
    video.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    addSubview(video)
  }

  deinit {
    // Nobody is left to wait: the request is cancelled at once. The app stops the view before it removes it.
    stream?.end { _ in }
    player?.delegate = nil
    player?.stop()
  }

  func start() {
    guard player == nil, !stopped, let s = source, let url = URL(string: s.uri) else { return }
    let p = VLCMediaPlayer(library: VLCLibrary.shared())
    let media: VLCMedia?
    if s.hls { media = VLCMedia(url: url) } else {
      let input = OneRequestStream(url: url, headers: s.headers, live: s.live) { [weak self] f in
        DispatchQueue.main.async { self?.report(f) }
      }
      stream = input
      media = VLCMedia(stream: input)
    }
    s.options.forEach { media?.addOption($0) }
    p.delegate = self
    p.drawable = video
    p.media = media
    player = p
    p.play()
  }

  func play() { player?.play() }
  func pause() { player?.pause() }
  func seek(_ ms: Int) { player?.time = VLCTime(int: Int32(clamping: ms)) }

  /// True once VLC has stopped and the request of its source has ended. Every caller gets the same answer.
  func stop(_ done: @escaping (Bool) -> Void) {
    if stopping != nil { stopping?.append(done); return }
    guard let p = player, !stopped else { stopped = true; return done(true) }
    stopping = [done]
    guard let s = stream else { return p.stop() }
    closed = false
    s.end { [weak self] ok in DispatchQueue.main.async { self?.requestEnded(ok) } }
    p.stop()
  }

  private var closed = true
  private var closedInTime = true
  private func requestEnded(_ ok: Bool) { closed = true; closedInTime = ok; finishStop() }
  private func finishStop() {
    guard stopped, closed, let all = stopping else { return }
    stopping = nil
    all.forEach { $0(closedInTime) }
  }

  private func report(_ f: StreamFailure) {
    if stopping != nil || stopped { return }
    switch f {
    case .http(let status): onFailure(["kind": "http", "status": status])
    case .network(let code): onFailure(["kind": "network", "code": code])
    case .noRange: onFailure(["kind": "noRange"])
    case .stillOpen: onFailure(["kind": "stillOpen"])
    }
  }

  fileprivate func changed(_ state: VLCMediaPlayerState) {
    switch state {
    case .opening: onState(["state": "opening"])
    case .playing: player?.audio?.isMuted = muted; onState(["state": "playing"])
    case .paused: onState(["state": "paused"])
    case .error: onState(["state": "error"])
    case .stopped:
      stopped = true
      onState(["state": "stopped"])
      finishStop()
    default: break
    }
  }

  fileprivate func timeChanged() { if let p = player { onTime(["ms": Int(p.time.intValue)]) } }

  fileprivate func tracksChanged() {
    guard let p = player else { return }
    let list = { (t: [VLCMediaPlayer.Track]) in t.enumerated().map { i, x in ["index": i, "name": x.trackName, "selected": x.isSelected] as [String: Any] } }
    onTracks(["audio": list(p.audioTracks), "text": list(p.textTracks)])
  }
}

extension VlcPlayerView: VLCMediaPlayerDelegate {
  func mediaPlayerStateChanged(_ s: VLCMediaPlayerState) { DispatchQueue.main.async { self.changed(s) } }
  func mediaPlayerTimeChanged(_: Notification) { DispatchQueue.main.async { self.timeChanged() } }
  func mediaPlayerLengthChanged(_ length: Int64) { DispatchQueue.main.async { self.onLength(["ms": Int(length)]) } }
  func mediaPlayerTrackAdded(_: String, with _: VLCMedia.TrackType) { DispatchQueue.main.async { self.tracksChanged() } }
}
