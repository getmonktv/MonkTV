// Test only. The app as a person uses it, by touch: nothing here reaches into the app. See ui.sh.
import XCTest

final class TapTests: XCTestCase {
  private let app = XCUIApplication(bundleIdentifier: "dev.tuo.iptv")
  private let env = ProcessInfo.processInfo.environment
  private let base = "http://localhost:8096"
  private var real: Bool { env["REAL"] == "1" }

  override func setUp() { continueAfterFailure = false; XCUIDevice.shared.orientation = .portrait; app.launch() }
  override func tearDown() { app.terminate() }

  private func el(_ id: String) -> XCUIElement { app.descendants(matching: .any).matching(identifier: id).firstMatch }
  private func tap(_ id: String, _ wait: TimeInterval = 15) {
    let e = el(id)
    if !e.waitForExistence(timeout: wait) { shot("missing"); XCTFail("not on screen: \(id)") }
    for _ in 0..<6 where !e.isHittable { app.swipeUp(velocity: .slow) }
    e.tap()
  }
  private func log(_ s: String) { print("TAP \(s)") }
  private func get(_ path: String) -> Data {
    var out = Data()
    let done = expectation(description: path)
    URLSession.shared.dataTask(with: URLRequest(url: URL(string: base + path)!, timeoutInterval: 95)) { d, _, _ in out = d ?? Data(); done.fulfill() }.resume()
    wait(for: [done], timeout: 100)
    return out
  }
  private func pause(_ s: TimeInterval) { RunLoop.current.run(until: Date(timeIntervalSinceNow: s)) }

  /// Saves the screen and returns how much of its middle (where the picture is) is not dark, 0...1.
  @discardableResult private func shot(_ name: String) -> Double {
    let image = XCUIScreen.main.screenshot()
    if let dir = env["OUT"] { try? image.pngRepresentation.write(to: URL(fileURLWithPath: "\(dir)/tap-\(name).png")) }
    let cg = image.image.cgImage!, w = 60, h = 60
    var px = [UInt8](repeating: 0, count: w * h * 4)
    let c = CGContext(data: &px, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    c.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
    var lit = 0, all = 0
    for y in 25..<35 { for x in 10..<50 { let i = (y * w + x) * 4; all += 1; if Int(px[i]) + Int(px[i + 1]) + Int(px[i + 2]) > 120 { lit += 1 } } }
    return Double(lit) / Double(all)
  }

  private func firstRun() {
    guard el("screen-onboarding").waitForExistence(timeout: 8) else { return }
    tap("onboarding-lang-it"); tap("onboarding-continue")
    // A made-up address in both cases: real.mjs puts a real account behind it.
    let link = real ? "\(base)/get.php?username=u1&password=p1&type=m3u_plus&output=ts"
      : "\(base)/x/maxcons=1;maxconn=1;scale=small/get.php?username=u1&password=p%40ss%2F1&type=m3u_plus&output=ts"
    tap("field-paste")
    for _ in 0..<4 { // the simulator's keyboard sometimes loses a letter
      let now = (el("field-paste").value as? String) ?? ""
      if now == link { break }
      if now.hasPrefix("h") { app.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: now.count)) }
      app.typeText(link)
    }
    app.typeText("\n")
    tap("action-done", real ? 180 : 40)
    if el("onboarding-finish").waitForExistence(timeout: 5) { tap("onboarding-finish") }
  }

  /// The position that the player shows, as "m:ss / m:ss".
  private func clock() -> String {
    let t = app.staticTexts.matching(NSPredicate(format: "label CONTAINS ' / '")).firstMatch
    return (try? t.snapshot())?.label ?? "none" // one read: the controls can hide between "exists" and "label"
  }
  private func seconds(_ s: String) -> Int? {
    let text = s.components(separatedBy: " / ")[0].components(separatedBy: " ").last ?? ""
    let p = text.split(separator: ":").map { Int($0) }
    return p.contains(nil) || p.isEmpty ? nil : p.reduce(0) { $0 * 60 + $1! }
  }
  private func showControls() { if !el("player-hud").exists { el("player-tap").tap(); _ = el("player-hud").waitForExistence(timeout: 3) } }

  private func film(_ n: Int, _ name: String) {
    firstRun()
    _ = get("/_film/\(n)")
    tap("nav-movies", 30); tap("poster-\(n)", 30)
    let again = el("movie-start-over"), play = el("movie-play")
    XCTAssertTrue(play.waitForExistence(timeout: 10) || again.exists, "no Watch button")
    let t0 = Date(), since = { String(format: "%.1f s", Date().timeIntervalSince(t0)) }
    (again.exists ? again : play).tap()
    let opened = el("screen-player").waitForExistence(timeout: 40)
    log("\(name): the player screen opened after \(since())"); shot("\(name)-1-opened")
    XCTAssertTrue(opened)
    // The controls go away by themselves; then only the picture is left.
    var lit = 0.0
    while Date().timeIntervalSince(t0) < 45 { lit = shot("\(name)-2-picture"); if lit > 0.3 { break }; pause(0.5) }
    log("\(name): picture \(lit > 0.3 ? "seen" : "NEVER SEEN (black)") after \(since()), lit \(lit)")
    pause(7); lit = shot("\(name)-3-later"); showControls()
    let before = clock(); log("\(name): 7 s later lit \(lit), clock \(before)"); shot("\(name)-4-controls")

    // The bar, with a finger: from where it is to 60 %.
    let bar = el("player-position")
    if bar.exists {
      let f = bar.frame, scr = app.windows.firstMatch
      let at = { (x: CGFloat) in scr.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: f.minX + f.width * x, dy: f.minY + 12)) }
      at(0.05).press(forDuration: 0.15, thenDragTo: at(0.6), withVelocity: .slow, thenHoldForDuration: 0.3)
      pause(9); let p2 = shot("\(name)-5-after-drag"); showControls()
      log("\(name): dragged to 60 %: clock \(before) -> \(clock()), lit \(p2)"); shot("\(name)-6-after-drag-controls")
      let to = seconds(clock()) ?? -1
      let last = clock().components(separatedBy: " / ").last ?? "", total = seconds(last) ?? 0
      XCTAssertTrue(total > 0 && abs(Double(to) - Double(total) * 0.6) < Double(total) * 0.1 + 12, "the bar did not move the film: \(clock())")
      // Four quick touches on "forward 10 s" are 40 s: each one counts, also while the film is still on its way.
      if total > 300 {
        showControls(); let was = seconds(clock()) ?? -1
        let ff = el("player-ff").coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)), t1 = Date()
        for _ in 0..<4 { ff.tap() }
        let quick = Date().timeIntervalSince(t1)
        pause(8); let p3 = shot("\(name)-6b-after-forward"); showControls()
        let now = seconds(clock()) ?? -1, went = Date().timeIntervalSince(t1)
        log("\(name): forward 4 times in \(String(format: "%.1f s", quick)): \(was) s -> \(now) s, \(String(format: "%.1f s", went)) later, lit \(p3)")
        XCTAssertTrue(was > 0 && now >= was + 40, "a touch on forward was lost")
        XCTAssertGreaterThan(p3, 0.3, "black after forward")
      }
    } else { log("\(name): no bar on screen"); XCTFail("no bar") }

    XCUIDevice.shared.orientation = .landscapeLeft; pause(7)
    let wide = shot("\(name)-7-landscape"); log("\(name): landscape lit \(wide)")
    XCUIDevice.shared.orientation = .portrait; pause(3)
    let tall = shot("\(name)-8-portrait"); log("\(name): portrait again lit \(tall)")
    showControls(); tap("player-back"); pause(2)
    log("\(name): requests \(String(data: get("/_report"), encoding: .utf8) ?? "")")
    XCTAssertGreaterThan(lit, 0.3, "the film is black"); XCTAssertGreaterThan(wide, 0.3, "black after turning"); XCTAssertGreaterThan(tall, 0.3, "black after turning back")
  }

  /// A film of the real account: what is seen, how long it takes, the bar. Real films start dark: judged by the pictures.
  private func realFilm(_ n: Int) {
    firstRun()
    tap("nav-movies", 60)
    XCTAssertTrue(el("poster-\(n)").waitForExistence(timeout: 90), "no film \(n)")
    XCTAssertEqual(String(data: get("/_ready"), encoding: .utf8), "true", "the account has a connection open: nothing was played")
    tap("poster-\(n)", 30)
    let again = el("movie-start-over"), play = el("movie-play")
    XCTAssertTrue(play.waitForExistence(timeout: 20) || again.exists, "no Watch button")
    let t0 = Date(), since = { String(format: "%.1f s", Date().timeIntervalSince(t0)) }
    (again.exists ? again : play).tap()
    XCTAssertTrue(el("screen-player").waitForExistence(timeout: 40))
    log("real \(n): the player screen opened after \(since())"); shot("real\(n)-1-opened")
    while Date().timeIntervalSince(t0) < 60, (seconds(clock()) ?? 0) < 1, !el("player-error").exists { showControls(); pause(0.3) }
    showControls(); let at = clock(), runs = (seconds(at) ?? 0) >= 1
    log("real \(n): \(el("player-error").exists ? "ERROR" : runs ? "playing" : "NOT SEEN PLAYING") after \(since()), clock \(at)")
    if !runs { shot("real\(n)-not-playing"); XCTFail("the clock did not reach 1 s") }
    if el("player-error").exists { shot("real\(n)-error"); tap("player-back"); log("real \(n): \(String(data: get("/_report"), encoding: .utf8) ?? "")"); XCTFail("it did not play"); return }
    pause(8); log("real \(n): 8 s later lit \(shot("real\(n)-2-start"))"); showControls()
    let bar = el("player-seekbar"), before = clock()
    XCTAssertTrue(bar.waitForExistence(timeout: 3), "no bar to drag")
    bar.coordinate(withNormalizedOffset: CGVector(dx: 0.05, dy: 0.5)).press(forDuration: 0.15, thenDragTo: bar.coordinate(withNormalizedOffset: CGVector(dx: 0.4, dy: 0.5)), withVelocity: .slow, thenHoldForDuration: 0.3)
    let t1 = Date()
    pause(12); let lit = shot("real\(n)-3-after-drag"); showControls(); shot("real\(n)-4-controls")
    log("real \(n): dragged to 40 %: \(before) -> \(clock()) after \(Int(Date().timeIntervalSince(t1))) s, lit \(lit)")
    XCUIDevice.shared.orientation = .landscapeLeft; pause(7); log("real \(n): landscape lit \(shot("real\(n)-5-landscape"))")
    XCUIDevice.shared.orientation = .portrait; pause(2)
    showControls(); tap("player-back"); pause(3)
    log("real \(n): \(String(data: get("/_report"), encoding: .utf8) ?? "")")
  }

  func testR0_RealFilm() throws { try XCTSkipUnless(real); realFilm(0) }
  func testR1_RealFilm() throws { try XCTSkipUnless(real); realFilm(1) }
  func testR2_RealFilm() throws { try XCTSkipUnless(real); realFilm(2) }

  func testD_Live() {
    firstRun()
    tap("nav-live", 30); tap("live-row-2", 30)
    let t0 = Date(), opened = el("screen-player").waitForExistence(timeout: 20)
    log("live: the player screen \(opened ? "opened" : "did not open") after \(String(format: "%.1f s", Date().timeIntervalSince(t0)))")
    var lit = 0.0
    while Date().timeIntervalSince(t0) < 25 { lit = shot("live-1"); if lit > 0.3 { break }; pause(0.5) }
    log("live: lit \(lit) after \(String(format: "%.1f s", Date().timeIntervalSince(t0)))")
    pause(6); lit = shot("live-2-later")
    XCUIDevice.shared.orientation = .landscapeLeft; pause(5); let wide = shot("live-3-landscape")
    log("live: later \(lit), landscape \(wide)")
    XCTAssertTrue(opened); XCTAssertGreaterThan(lit, 0.3); XCTAssertGreaterThan(wide, 0.3)
  }

  func testA_Mkv() { film(0, "mkv") }
  func testB_Mp4IndexAtTheEnd() { film(1, "mp4end") }
  func testC_4K() { film(2, "4k") }
}
