// The window: mpv's picture under the page, in the box the page names; the page fills the window, transparent where the
// picture shows (packages/player/src/desktop paints the app's ink around it).
import QtQuick
import QtQuick.Window
import QtWebChannel
import QtWebEngine
import MonkTV

Window {
    id: win
    width: 1280
    height: 720
    // The app's wide layout (rail, lists, preview) needs this much.
    minimumWidth: 960
    minimumHeight: 540
    visible: true
    title: "MonkTV"
    color: "#0a1326"
    // A minimized window is a hidden page: the player closes its stream, as for a hidden tab or a backgrounded app.
    readonly property bool shown: visibility !== Window.Minimized && visibility !== Window.Hidden

    MpvItem {
        player: shell
        x: shell.box.x
        y: shell.box.y
        width: Math.max(1, shell.box.width)
        height: Math.max(1, shell.box.height)
        visible: shell.box.width > 1
    }

    WebChannel {
        id: channel
        Component.onCompleted: channel.registerObjects({ mpv: shell })
    }

    WebEngineView {
        id: web
        anchors.fill: parent
        visible: win.shown
        focus: true
        backgroundColor: "transparent"
        webChannel: channel
        profile: store
        // A file: page reads the panels, playlists and catalogs without CORS, as the TV apps do.
        settings.localContentCanAccessRemoteUrls: true
        settings.localContentCanAccessFileUrls: true
        settings.playbackRequiresUserGesture: false
        settings.showScrollBars: false
        settings.pluginsEnabled: false
        Component.onCompleted: {
            const lib = WebEngine.script();
            lib.name = "qwebchannel";
            lib.sourceCode = channelScript;
            lib.injectionPoint = WebEngineScript.DocumentCreation;
            lib.worldId = WebEngineScript.MainWorld;
            const boot = WebEngine.script();
            boot.name = "monktv-shell";
            boot.sourceCode = "window.__monktvShell = new Promise(function (r) { new QWebChannel(qt.webChannelTransport, function (c) { r(c.objects.mpv); }); });";
            boot.injectionPoint = WebEngineScript.DocumentCreation;
            boot.worldId = WebEngineScript.MainWorld;
            web.userScripts.collection = [lib, boot];
            web.url = page;
        }
        onFullScreenRequested: (request) => {
            request.accept();
            win.visibility = request.toggleOn ? Window.FullScreen : Window.Windowed;
        }
        onWindowCloseRequested: Qt.quit()
        onContextMenuRequested: (request) => { request.accepted = true; }
        // Only the app's own page; a link it opens (an account's sign-in page) goes to the system's browser.
        onNavigationRequested: (request) => {
            const own = (u) => u.toString().split("#")[0].split("?")[0];
            if (own(request.url) !== own(page)) request.reject();
        }
        onNewWindowRequested: (request) => {
            const u = request.requestedUrl.toString();
            if (u.indexOf("https://") === 0 || u.indexOf("http://") === 0) Qt.openUrlExternally(request.requestedUrl);
        }
    }
}
