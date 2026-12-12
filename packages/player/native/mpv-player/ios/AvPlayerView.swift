import AVFoundation
import AVKit
import ExpoModulesCore
import UIKit

/// The device's own player, AVPlayer, for one MP4 file (video.ios.ts engineFor picks it; mpv plays the rest, HLS too:
/// AVFoundation fetches HLS segments itself, and their end after a close cannot be confirmed). It speaks MpvPlayerView's
/// props, events and functions, so mpv.ts drives both. Every byte goes through AvLoader: one request at a time, the HTTP
/// status, the redirect rule and a confirmed close. One source per view.
final class AvPlayerView: ExpoView, OpenStream {
  let onState = EventDispatcher()
  let onFailure = EventDispatcher()
  let onTime = EventDispatcher()
  let onDuration = EventDispatcher()
  let onTracks = EventDispatcher()

  var source: MpvSource?
  var paused = false { didSet { if paused != oldValue { playOrPause() } } }
  var muted = false { didSet { player.isMuted = muted } }
  /// The video's own volume, 0–100.
  var volume = 100.0 { didSet { player.volume = Float(max(0, min(100, volume)) / 100) } }
  var fit = "contain" {
    didSet {
      shown.videoGravity = fit == "cover" ? .resizeAspectFill : fit == "fill" ? .resize : .resizeAspect
      setNeedsLayout()
    }
  }

  /// AVFoundation errors of media it cannot read or decode: before the first picture, mpv gets the same stream.
  private static let undecodable: Set<Int> = [-11821, -11828, -11829, -11833, -11853, -11855, -11864]
  /// The only options JavaScript may change (mpv.ts tuning()). sub-delay moves a subtitle file's cues; the stream's own
  /// subtitles and the audio have no AVPlayer counterpart.
  private static let tunable: Set<String> = [
    "speed", "sub-delay", "audio-delay", "sub-scale", "sub-pos", "sub-color", "sub-border-style", "sub-back-color",
    "sub-border-size",
  ]

  private let player = AVPlayer()
  private let shown = AVPlayerLayer()
  private var item: AVPlayerItem?
  private var asset: AVURLAsset?
  private var loader: AvLoader?
  private var watches: [NSKeyValueObservation] = []
  private var ticker: Any?
  private var tuned: [String: String] = [:]
  private var started = false
  /// The first picture was reported ('playing').
  private var loaded = false
  /// The start position was reached (a film that starts later).
  private var placed = false
  private var reported = false
  private var fellBack = false
  private var ended = false
  private var waited = false
  private var stopping: [(Bool) -> Void]?
  private var stopped = false
  /// JavaScript asked to stop: a fallback under way is not reported any more (another stream may be opening).
  private var askedToStop = false
  private var closing: [() -> Void]?
  private var closed = false
  private var inBackground = false
  private var resumeAfterInterruption = false
  private var lastTime: CFTimeInterval = 0
  private var sentDuration: Double?
  private var audible: AVMediaSelectionGroup?
  private var legible: AVMediaSelectionGroup?
  /// The subtitle files the app fetched (WebVTT), drawn over the picture: AVPlayer takes no file of its own. Each stays
  /// known under its name (x0, x1…), as mpv keeps every file it was given.
  private let text = CATextLayer()
  private var files: [(name: String, title: String, lang: String, cues: [(start: Double, end: Double, text: String)])] = []
  private var fileOn: String?
  #if os(iOS)
  private var pip: AvPip?
  #endif

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    backgroundColor = .black
    shown.player = player
    shown.videoGravity = .resizeAspect
    shown.backgroundColor = UIColor.black.cgColor
    layer.addSublayer(shown)
    text.isWrapped = true
    text.alignmentMode = .center
    text.contentsScale = UIScreen.main.scale
    text.isHidden = true
    layer.addSublayer(text)
    // An AirPlay receiver would fetch the media itself: a second connection.
    player.allowsExternalPlayback = false
    player.appliesMediaSelectionCriteriaAutomatically = false
    player.automaticallyWaitsToMinimizeStalling = true
    NotificationCenter.default.addObserver(self, selector: #selector(wentToBackground), name: UIApplication.didEnterBackgroundNotification, object: nil)
    NotificationCenter.default.addObserver(self, selector: #selector(audioInterrupted(_:)),
                                           name: AVAudioSession.interruptionNotification, object: AVAudioSession.sharedInstance())
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    shown.frame = bounds
    CATransaction.commit()
    drawCue()
  }

  // MARK: open

  func start() {
    guard !started, !stopped, let s = source else { return }
    started = true
    // The last guard of the one-connection rule, whatever the app does: nothing opens before everything else is closed.
    Streams.closeAll { [weak self] ok in
      guard let self = self, !self.stopped, self.stopping == nil else { return }
      if ok { self.open(s) } else { self.onFailure(["kind": "stillOpen"]) }
    }
  }

  private func open(_ s: MpvSource) {
    guard let url = URL(string: s.uri), ["http", "https"].contains(url.scheme?.lowercased() ?? ""),
          let address = AvLoader.asset(url) else { return onFailure(["kind": "source"]) }
    let l = AvLoader(url: url, headers: s.headers, live: s.live)
    l.onFailure = { [weak self] f in self?.report(f) }
    var options: [String: Any] = [:]
    if let ua = s.headers.first(where: { $0.key.lowercased() == "user-agent" })?.value { options[AVURLAssetHTTPUserAgentKey] = ua }
    let a = AVURLAsset(url: address, options: options)
    a.resourceLoader.setDelegate(l, queue: l.queue)
    let it = AVPlayerItem(asset: a)
    it.preferredForwardBufferDuration = s.live ? 30 : 0
    it.canUseNetworkResourcesForLiveStreamingWhilePaused = false
    loader = l
    asset = a
    item = it
    tuned = s.options.merging(tuned) { _, new in new }
    applyStyle()
    rate = Float(tuned["speed"] ?? "1") ?? 1
    Streams.add(self)
    // The sound is a film's: the silent switch does not mute it, and picture in picture may float it.
    try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback, options: [])
    try? AVAudioSession.sharedInstance().setActive(true)
    watches = [
      it.observe(\.status, options: [.new]) { [weak self] _, _ in DispatchQueue.main.async { self?.statusChanged() } },
      shown.observe(\.isReadyForDisplay, options: [.new]) { [weak self] _, _ in DispatchQueue.main.async { self?.maybeLoaded() } },
      player.observe(\.timeControlStatus, options: [.new]) { [weak self] _, _ in DispatchQueue.main.async { self?.controlChanged() } },
    ]
    NotificationCenter.default.addObserver(self, selector: #selector(reachedEnd), name: .AVPlayerItemDidPlayToEndTime, object: it)
    ticker = player.addPeriodicTimeObserver(forInterval: CMTime(value: 1, timescale: 10), queue: .main) { [weak self] t in
      self?.tick(t.seconds)
    }
    player.isMuted = muted
    player.volume = Float(volume / 100)
    player.replaceCurrentItem(with: it)
    playOrPause()
    onState(["state": "started"])
    #if os(iOS)
    let p = AvPip(layer: shown)
    p.onClosedInBackground = { [weak self] in self?.wentToBackground() }
    pip = p
    Pip.current = p
    #endif
  }

  private var rate: Float = 1

  private func playOrPause() {
    guard item != nil, !closed else { return }
    if #available(iOS 16.0, tvOS 16.0, *) { player.defaultRate = rate }
    if paused { player.pause() } else { player.rate = rate }
  }

  // MARK: what AVPlayer says

  private func statusChanged() {
    guard let it = item, !closed else { return }
    switch it.status {
    case .readyToPlay: ready()
    case .failed: failed(it.error)
    default: break
    }
  }

  private func ready() {
    guard let it = item, let a = asset, let s = source else { return }
    sendDuration()
    guard !checking else { return }
    checking = true
    if !s.live, s.start > 0 {
      it.seek(to: CMTime(seconds: s.start, preferredTimescale: 1000), toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
        DispatchQueue.main.async { self?.placed = true; self?.maybeLoaded() }
      }
    } else { placed = true }
    Task { @MainActor [weak self] in
      // A file whose video AVPlayer cannot decode plays black, and one whose audio it cannot decode plays silent,
      // without an error: mpv gets it.
      for type in [AVMediaType.video, .audio] {
        guard let tracks = try? await a.loadTracks(withMediaType: type), !tracks.isEmpty else { continue }
        var playable = 0
        for t in tracks where (try? await t.load(.isPlayable)) ?? true { playable += 1 }
        // Every video track must play; of the audio tracks one is enough (the others can be picked as unplayable).
        if type == .video ? playable < tracks.count : playable == 0 {
          self?.failed(NSError(domain: AVFoundationErrorDomain, code: AVError.Code.decoderNotFound.rawValue))
          return
        }
      }
      self?.audible = try? await a.loadMediaSelectionGroup(for: .audible)
      self?.legible = try? await a.loadMediaSelectionGroup(for: .legible)
      guard let self = self, let it = self.item else { return }
      // As mpv (sid=no): no subtitle before the app picks one.
      if let g = self.legible { it.select(nil, in: g) }
      self.checked = true
      self.maybeLoaded()
      self.sendTracks()
    }
    #if os(tvOS)
    // The TV switches to the video's frame rate and dynamic range (when the user allows it in Settings).
    Task { @MainActor [weak self] in
      guard let c = try? await a.load(.preferredDisplayCriteria) else { return }
      if let w = self?.window, self?.closed == false { w.avDisplayManager.preferredDisplayCriteria = c }
    }
    #endif
  }

  /// The tracks were checked and listed.
  private var checking = false
  private var checked = false

  /// The first picture is on screen (or the stream has no picture): ready, once.
  private func maybeLoaded() {
    guard !loaded, !closed, checked, item?.status == .readyToPlay, placed else { return }
    let video = item?.tracks.contains { $0.assetTrack?.mediaType == .video } ?? false
    guard shown.isReadyForDisplay || (!video && player.timeControlStatus == .playing) else { return }
    loaded = true
    onState(["state": "playing"])
  }

  private func controlChanged() {
    guard item != nil, !closed, !ended else { return }
    switch player.timeControlStatus {
    case .waitingToPlayAtSpecifiedRate:
      waited = true
      onState(["state": "buffering"])
    case .playing:
      if waited { waited = false; onState(["state": "buffered"]) }
      onState(["state": "resumed"])
      maybeLoaded()
    case .paused:
      if waited { waited = false; onState(["state": "buffered"]) }
      onState(["state": "paused"])
    @unknown default: break
    }
    #if os(iOS)
    pip?.apply()
    #endif
  }

  /// AVPlayerItem may post it on another thread.
  @objc private func reachedEnd() {
    DispatchQueue.main.async { [weak self] in
      guard let self = self, !self.closed, !self.ended, self.stopping == nil, !self.stopped else { return }
      self.ended = true
      self.onState(["state": "ended"])
    }
  }

  private func failed(_ error: Error?) {
    guard !closed, !reported, stopping == nil, !stopped, !inBackground else { return }
    let seen: (failure: [String: Any]?, media: Bool) = loader?.outcome ?? (nil, false)
    if let f = seen.failure { return report(f) }
    let e = error as NSError?
    if !loaded, !fellBack, seen.media, let e = e, e.domain == AVFoundationErrorDomain, Self.undecodable.contains(e.code) {
      return fallBack()
    }
    let under = e?.userInfo[NSUnderlyingErrorKey] as? NSError
    report(["kind": e?.domain == NSURLErrorDomain || under?.domain == NSURLErrorDomain ? "network" : loaded ? "network" : "player"])
  }

  /// Once, before the first picture: this view closes its source and confirms it, then video.ios.ts mounts mpv's view
  /// with the same stream. Never after a refusal, nor once JavaScript asked to stop or the app went to the background
  /// meanwhile (mpv would open the old stream while another opens, or in the background).
  private func fallBack() {
    fellBack = true
    reported = true
    halt { [weak self] ok in
      guard let self = self, !self.askedToStop, !self.inBackground else { return }
      self.onFailure(["kind": ok ? "fallback" : "stillOpen"])
    }
  }

  /// The stream cannot go on: told once, and closed at once (AVFoundation would try again by itself).
  private func report(_ f: [String: Any]) {
    guard !reported, stopping == nil, !stopped, !inBackground else { return }
    reported = true
    onFailure(f)
    halt { _ in }
  }

  private func tick(_ t: Double) {
    guard !closed, t.isFinite else { return }
    drawCue(at: t)
    let now = CACurrentMediaTime()
    guard now - lastTime >= 0.25 else { return }
    lastTime = now
    onTime(["seconds": t])
    sendDuration()
  }

  private func sendDuration() {
    guard let d = item?.duration.seconds, d.isFinite, d > 0, d != sentDuration, source?.live != true else { return }
    sentDuration = d
    onDuration(["seconds": d])
  }

  // MARK: functions

  func setPaused(_ v: Bool) {
    paused = v
    playOrPause()
  }

  func seek(_ seconds: Double) {
    guard let it = item, it.status == .readyToPlay, !closed else { return onState(["state": "seekFailed"]) }
    var to = CMTime(seconds: max(0, seconds), preferredTimescale: 1000)
    // Live: only inside the playlist's window, never a new request.
    if source?.live == true, let w = it.seekableTimeRanges.last?.timeRangeValue {
      to = CMTimeClampToRange(to, range: w)
    }
    ended = false
    it.seek(to: to, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] done in
      DispatchQueue.main.async { self?.onState(["state": done ? "playing" : "seekFailed"]) }
    }
  }

  func option(_ name: String, _ value: String) {
    guard Self.tunable.contains(name) else { return }
    tuned[name] = value
    if name == "speed" {
      rate = Float(value) ?? 1
      if !paused, item != nil { player.rate = rate }
      if #available(iOS 16.0, tvOS 16.0, *) { player.defaultRate = rate }
    } else { applyStyle() }
  }

  /// The subtitles' look for the stream's own (AVPlayer draws them, also in picture in picture) and for a file.
  private func applyStyle() {
    let scale = Double(tuned["sub-scale"] ?? "1") ?? 1
    let pos = Double(tuned["sub-pos"] ?? "100") ?? 100
    let argb = Self.argb(tuned["sub-color"] ?? "#FFFFFF")
    var attrs: [String: Any] = [
      kCMTextMarkupAttribute_RelativeFontSize as String: scale * 100,
      kCMTextMarkupAttribute_ForegroundColorARGB as String: argb,
    ]
    if tuned["sub-border-style"] == "background-box" {
      attrs[kCMTextMarkupAttribute_BackgroundColorARGB as String] = [0.75, 0, 0, 0]
    } else if tuned["sub-border-size"] != "0" {
      attrs[kCMTextMarkupAttribute_CharacterEdgeStyle as String] = kCMTextMarkupCharacterEdgeStyle_DropShadow
    }
    // mpv's sub-pos: 100 is the bottom, as AVPlayer's own place; raised, the line's place in percent of the height.
    if pos < 100 {
      attrs[kCMTextMarkupAttribute_OrthogonalLinePositionPercentageRelativeToWritingDirection as String] = max(5, pos - 10)
    }
    item?.textStyleRules = AVTextStyleRule(textMarkupAttributes: attrs).map { [$0] }
    drawCue()
  }

  private static func argb(_ hex: String) -> [Double] {
    let v = Int(hex.dropFirst(), radix: 16) ?? 0xFFFFFF
    return [1, Double((v >> 16) & 0xFF) / 255, Double((v >> 8) & 0xFF) / 255, Double(v & 0xFF) / 255]
  }

  // MARK: tracks

  /// mpv's track-list shape (mpv.ts): a<i> audio, t<i> the stream's subtitles, x<n> a file of the app.
  private func sendTracks() {
    guard let it = item else { return }
    var list: [[String: Any]] = []
    let add = { (g: AVMediaSelectionGroup?, type: String, p: String) in
      guard let g = g else { return }
      let on = it.currentMediaSelection.selectedMediaOption(in: g)
      for (i, o) in g.options.enumerated() {
        var t: [String: Any] = ["id": "\(p)\(i)", "type": type, "selected": o == on && !(type == "sub" && self.fileOn != nil)]
        let title = AVMetadataItem.metadataItems(from: o.commonMetadata, filteredByIdentifier: .commonIdentifierTitle)
          .first?.stringValue
        t["title"] = title ?? ""
        if let l = o.extendedLanguageTag ?? o.locale?.identifier { t["lang"] = l }
        if o.hasMediaCharacteristic(.containsOnlyForcedSubtitles) { t["forced"] = true }
        if o.hasMediaCharacteristic(.describesMusicAndSoundForAccessibility)
            || o.hasMediaCharacteristic(.transcribesSpokenDialogForAccessibility) { t["hearing-impaired"] = true }
        if o.hasMediaCharacteristic(.describesVideoForAccessibility) { t["visual-impaired"] = true }
        if type == "audio", let c = (o.mediaSubTypes.first?.uint32Value).map(Self.fourcc) { t["codec"] = c }
        list.append(t)
      }
    }
    add(audible, "audio", "a")
    add(legible, "sub", "t")
    for f in files {
      list.append(["id": f.name, "type": "sub", "title": f.title, "lang": f.lang, "external": true,
                   "external-filename": "/\(f.name).vtt", "selected": fileOn == f.name])
    }
    guard let data = try? JSONSerialization.data(withJSONObject: list) else { return }
    onTracks(["json": String(decoding: data, as: UTF8.self)])
  }

  private static func fourcc(_ v: UInt32) -> String {
    let s = String(decoding: [24, 16, 8, 0].map { UInt8((v >> $0) & 0xFF) }, as: UTF8.self).lowercased()
    return ["ec-3": "eac3", "ac-3": "ac3", "mp4a": "aac", "aac ": "aac"][s] ?? s.trimmingCharacters(in: .whitespaces)
  }

  func select(_ type: String, _ id: String) {
    guard let it = item else { return }
    if type == "aid", id.hasPrefix("a"), let g = audible, let i = Int(id.dropFirst()), i < g.options.count {
      it.select(g.options[i], in: g)
    } else if type == "sid" {
      if id.hasPrefix("x"), files.contains(where: { $0.name == id }) {
        fileOn = id
        if let g = legible { it.select(nil, in: g) }
      } else {
        fileOn = nil
        if let g = legible {
          if id.hasPrefix("t"), let i = Int(id.dropFirst()), i < g.options.count { it.select(g.options[i], in: g) }
          else { it.select(nil, in: g) }
        }
      }
      drawCue()
    } else { return }
    sendTracks()
  }

  /// A WebVTT text that JavaScript fetched (mpv.ts showText), drawn over the picture and selected. `name` (x0, x1…)
  /// is its id; each file stays known, and mpv.ts selects it again by that id.
  func addSubtitle(_ vtt: String, _ name: String, _ title: String, _ lang: String) {
    guard item != nil, !closed, name.range(of: "^x[0-9]{1,3}$", options: .regularExpression) != nil else { return }
    files.removeAll { $0.name == name }
    files.append((name, title, lang, Self.parse(vtt)))
    select("sid", name)
  }

  static func parse(_ vtt: String) -> [(start: Double, end: Double, text: String)] {
    func seconds(_ s: Substring) -> Double? {
      let parts = s.trimmingCharacters(in: .whitespaces).split(separator: " ").first?.split(separator: ":") ?? []
      guard (2...3).contains(parts.count) else { return nil }
      var t = 0.0
      for p in parts { guard let v = Double(p.replacingOccurrences(of: ",", with: ".")) else { return nil }; t = t * 60 + v }
      return t
    }
    var out: [(Double, Double, String)] = []
    let lines = vtt.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n")
    var i = 0
    while i < lines.count {
      let l = lines[i]
      i += 1
      guard let arrow = l.range(of: "-->"), let a = seconds(l[..<arrow.lowerBound]), let b = seconds(l[arrow.upperBound...]) else { continue }
      var body: [String] = []
      while i < lines.count, !lines[i].trimmingCharacters(in: .whitespaces).isEmpty { body.append(lines[i]); i += 1 }
      let plain = body.joined(separator: "\n").replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression)
      out.append((a, b, plain))
    }
    return out
  }

  private var cueAt = -1.0

  /// The file's cue of this moment, in the subtitles' look, over the picture's own rect. mpv's sub-delay: a positive
  /// delay shows each cue later.
  private func drawCue(at t: Double? = nil) {
    if let t = t { cueAt = t }
    let at = cueAt - (Double(tuned["sub-delay"] ?? "0") ?? 0)
    let cues = files.first { $0.name == fileOn }?.cues ?? []
    let words = cues.first { $0.start <= at && at < $0.end }?.text
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    defer { CATransaction.commit() }
    guard let w = words, !w.isEmpty else { text.isHidden = true; return }
    let rect = shown.videoRect.width > 0 ? shown.videoRect.intersection(bounds) : bounds
    let scale = Double(tuned["sub-scale"] ?? "1") ?? 1
    let pos = Double(tuned["sub-pos"] ?? "100") ?? 100
    let argb = Self.argb(tuned["sub-color"] ?? "#FFFFFF")
    let size = max(10, rect.height * 0.055 * scale)
    let font = UIFont.systemFont(ofSize: size, weight: .semibold)
    let box = tuned["sub-border-style"] == "background-box"
    let shadow = NSShadow()
    shadow.shadowColor = UIColor.black
    shadow.shadowBlurRadius = size / 8
    shadow.shadowOffset = .zero
    var attrs: [NSAttributedString.Key: Any] = [
      .font: font,
      .foregroundColor: UIColor(red: argb[1], green: argb[2], blue: argb[3], alpha: 1),
      .strokeColor: UIColor.black,
    ]
    if box { attrs[.backgroundColor] = UIColor(white: 0, alpha: 0.75) }
    else if tuned["sub-border-size"] != "0" { attrs[.shadow] = shadow; attrs[.strokeWidth] = -2 }
    let str = NSAttributedString(string: w, attributes: attrs)
    let width = rect.width * 0.9
    let need = str.boundingRect(with: CGSize(width: width, height: .greatestFiniteMagnitude), options: [.usesLineFragmentOrigin], context: nil)
    let bottom = rect.minY + rect.height * CGFloat(min(100, pos)) / 100 - rect.height * 0.04
    text.string = str
    text.frame = CGRect(x: rect.midX - width / 2, y: max(rect.minY, bottom - ceil(need.height)), width: width, height: ceil(need.height))
    text.isHidden = false
  }

  // MARK: close

  /// `done` once AVPlayer has let go of the item and AvLoader confirmed that no request of it is open (OpenStream).
  func close(_ done: @escaping () -> Void) {
    if closed, closing == nil { return done() }
    if closing != nil { closing?.append(done); return }
    closing = [done]
    closed = true
    player.pause()
    watches.forEach { $0.invalidate() }
    watches = []
    if let t = ticker { player.removeTimeObserver(t); ticker = nil }
    if let it = item {
      NotificationCenter.default.removeObserver(self, name: .AVPlayerItemDidPlayToEndTime, object: it)
    }
    asset?.cancelLoading()
    player.replaceCurrentItem(with: nil)
    text.isHidden = true
    #if os(tvOS)
    window?.avDisplayManager.preferredDisplayCriteria = nil
    #endif
    #if os(iOS)
    if Pip.current === pip { Pip.current = nil }
    pip?.end()
    #endif
    let finished = { [self] in
      let all = closing ?? []
      closing = nil
      Streams.remove(self)
      all.forEach { $0() }
    }
    guard let l = loader else { return finished() }
    l.close(finished)
  }

  /// JavaScript's stop (mpv.ts): true once the source is closed and confirmed; false when that takes over 3 s (then
  /// nothing else may be opened).
  func stop(_ done: @escaping (Bool) -> Void) {
    askedToStop = true
    halt(done)
  }

  /// Closes the source and confirms it. Every caller gets the same answer.
  private func halt(_ done: @escaping (Bool) -> Void) {
    if stopped { return done(true) }
    if stopping != nil { stopping?.append(done); return }
    stopping = [done]
    let answer = { [self] (ok: Bool) in
      guard let all = stopping else { return }
      stopping = nil
      stopped = ok
      all.forEach { $0(ok) }
    }
    close { answer(true) }
    DispatchQueue.main.asyncAfter(deadline: .now() + 3) { answer(false) }
  }

  /// iOS suspends the app before JavaScript hears of it: the stream closes here, in the time a background task gives,
  /// unless the picture floats (then it closes with the window).
  @objc private func wentToBackground() {
    guard started, !stopped, !inBackground else { return }
    #if os(iOS)
    if pip?.on == true { return }
    #endif
    inBackground = true
    onState(["state": "hidden"])
    let app = UIApplication.shared
    var task = UIBackgroundTaskIdentifier.invalid
    let end = { if task != .invalid { app.endBackgroundTask(task); task = .invalid } }
    task = app.beginBackgroundTask(withName: "close the stream", expirationHandler: end)
    halt { _ in end() }
  }

  /// A call or an alarm takes the audio and AVPlayer pauses; when it ends playback goes on only if iOS says so and
  /// nobody paused it meanwhile.
  @objc private func audioInterrupted(_ n: Notification) {
    guard started, !closed, let raw = n.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
          let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
    switch type {
    case .began:
      resumeAfterInterruption = !paused
    case .ended:
      let options = (n.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt).map(AVAudioSession.InterruptionOptions.init(rawValue:)) ?? []
      try? AVAudioSession.sharedInstance().setActive(true)
      if resumeAfterInterruption, options.contains(.shouldResume), !paused { playOrPause() }
      resumeAfterInterruption = false
    @unknown default:
      break
    }
  }
}

#if os(iOS)
/// Picture in picture for AVPlayer: AVKit's own window over the view's AVPlayerLayer. Its buttons act on AVPlayer
/// directly (AvPlayerView reports the change); AVKit sets its own skip interval.
final class AvPip: NSObject, AVPictureInPictureControllerDelegate, Floater {
  private var controller: AVPictureInPictureController?
  private weak var shown: AVPlayerLayer?
  private(set) var on = false
  private var restored = false
  private var asked = false
  private var answer: ((Any) -> Void)?
  private var waiting: DispatchWorkItem?
  private var possible: NSKeyValueObservation?
  /// Closes the stream, as when the app goes to the background.
  var onClosedInBackground: (() -> Void)?

  init(layer: AVPlayerLayer) {
    shown = layer
    super.init()
    guard AVPictureInPictureController.isPictureInPictureSupported(), let c = AVPictureInPictureController(playerLayer: layer) else { return }
    c.delegate = self
    controller = c
    possible = c.observe(\.isPictureInPicturePossible, options: [.new]) { [weak self] _, _ in
      DispatchQueue.main.async { self?.possibleChanged() }
    }
    apply()
  }

  /// Floats by itself when the user leaves the app only while a stream plays; no skip over live.
  func apply() {
    guard let c = controller else { return }
    if Pip.now.auto != c.canStartPictureInPictureAutomaticallyFromInline {
      if Pip.now.auto { _ = Pip.session() }
      c.canStartPictureInPictureAutomaticallyFromInline = Pip.now.auto
    }
    c.requiresLinearPlayback = !Pip.now.seekable
  }

  func set(_ want: Bool, _ done: @escaping (Any) -> Void) {
    guard let c = controller else { return done(want ? Pip.refusal("unsupported") : false) }
    if want == on { return done(on) }
    guard want else {
      reply(false)
      c.stopPictureInPicture()
      return done(false)
    }
    let modes = Bundle.main.object(forInfoDictionaryKey: "UIBackgroundModes") as? [String] ?? []
    guard modes.contains("audio") else { return done(Pip.refusal("backgroundMode")) }
    if let why = Pip.session() { return done(why) }
    guard shown?.isReadyForDisplay == true else { return done(Pip.refusal("noPicture")) }
    reply(false)
    answer = done
    let limit = DispatchWorkItem { [weak self] in
      guard let self = self, !self.on else { return }
      self.reply(self.asked ? Pip.refusal("failed", "no answer") : Pip.refusal("notPossible"))
    }
    waiting = limit
    DispatchQueue.main.asyncAfter(deadline: .now() + 2, execute: limit)
    possibleChanged()
  }

  /// The stream closed. The delegate goes with the controller, so AVKit's didStop never comes: the window's end is said
  /// here, and a press still waiting gets its answer.
  func end() {
    reply(false)
    possible = nil
    if on {
      on = false
      Pip.emit?("pip", ["on": false])
    }
    controller?.stopPictureInPicture()
    controller?.delegate = nil
    controller = nil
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

  func pictureInPictureControllerWillStartPictureInPicture(_ c: AVPictureInPictureController) {
    on = true
    restored = false
    Pip.emit?("pip", ["on": true])
  }

  func pictureInPictureControllerDidStartPictureInPicture(_ c: AVPictureInPictureController) { reply(true) }

  func pictureInPictureController(_ c: AVPictureInPictureController, failedToStartPictureInPictureWithError error: Error) {
    on = false
    let e = error as NSError
    reply(Pip.refusal("failed", "\(e.domain) \(e.code)"))
    Pip.emit?("pip", ["on": false])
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
    Pip.emit?("pip", ["on": false, "restored": restored])
    // Its ✕ while the app is in the background: JavaScript may be suspended at any moment, so the stream closes here.
    if background { onClosedInBackground?() }
  }
}
#endif
