// MonkTV for Windows, macOS and Linux: the web app (apps/web, `vite build --mode desktop`) in Qt WebEngine over libmpv.
// mpv draws into an OpenGL item under the transparent page, in the box the page names (Player::place). The page talks
// to the one player over Qt WebChannel (`window.__monktvShell`).
#include "Downloads.h"
#include "Frame.h"
#include "Links.h"
#include "Player.h"

#include <QDir>
#include <clocale>
#include <QFile>
#include <QLockFile>
#include <QLoggingCategory>
#include <QStandardPaths>
#include <QGuiApplication>
#include <QOpenGLContext>
#include <QOpenGLFramebufferObject>
#include <QQmlApplicationEngine>
#include <QQmlContext>
#include <QQuickFramebufferObject>
#include <QQuickOpenGLUtils>
#include <QQuickWindow>
#include <QSurfaceFormat>
#include <QtWebEngineQuick/QQuickWebEngineProfile>
#include <QtWebEngineQuick/QtWebEngineQuick>
#include <mpv/render_gl.h>

class MpvItem : public QQuickFramebufferObject {
  Q_OBJECT
  Q_PROPERTY(Player *player MEMBER player)

public:
  Player *player = nullptr;
  Renderer *createRenderer() const override;
};

class MpvRenderer : public QQuickFramebufferObject::Renderer {
public:
  explicit MpvRenderer(MpvItem *item) : item_(item) {}
  ~MpvRenderer() override {
    if (ctx_) mpv_render_context_free(ctx_);
  }

  QOpenGLFramebufferObject *createFramebufferObject(const QSize &size) override {
    if (!ctx_ && item_->player && item_->player->handle()) {
      mpv_opengl_init_params gl{
          [](void *, const char *name) -> void * {
            QOpenGLContext *c = QOpenGLContext::currentContext();
            return c ? reinterpret_cast<void *>(c->getProcAddress(QByteArray(name))) : nullptr;
          },
          nullptr};
      int advanced = 1;
      mpv_render_param params[] = {{MPV_RENDER_PARAM_API_TYPE, const_cast<char *>(MPV_RENDER_API_TYPE_OPENGL)},
                                   {MPV_RENDER_PARAM_OPENGL_INIT_PARAMS, &gl},
                                   {MPV_RENDER_PARAM_ADVANCED_CONTROL, &advanced},
                                   {MPV_RENDER_PARAM_INVALID, nullptr}};
      if (mpv_render_context_create(&ctx_, item_->player->handle(), params) >= 0)
        mpv_render_context_set_update_callback(
            ctx_, [](void *me) { QMetaObject::invokeMethod(static_cast<MpvItem *>(me), "update", Qt::QueuedConnection); },
            item_);
    }
    return QQuickFramebufferObject::Renderer::createFramebufferObject(size);
  }

  void render() override {
    if (!ctx_) return;
    QOpenGLFramebufferObject *fbo = framebufferObject();
    mpv_opengl_fbo target{int(fbo->handle()), fbo->width(), fbo->height(), 0};
    int flip = 0; // the framebuffer is already the right way up for the scene graph
    mpv_render_param params[] = {{MPV_RENDER_PARAM_OPENGL_FBO, &target},
                                 {MPV_RENDER_PARAM_FLIP_Y, &flip},
                                 {MPV_RENDER_PARAM_INVALID, nullptr}};
    mpv_render_context_render(ctx_, params);
    QQuickOpenGLUtils::resetOpenGLState();
  }

private:
  MpvItem *item_;
  mpv_render_context *ctx_ = nullptr;
};

QQuickFramebufferObject::Renderer *MpvItem::createRenderer() const {
  return new MpvRenderer(const_cast<MpvItem *>(this));
}

/// The built page: MONKTV_DESKTOP_PAGE (a dev server or another build), else the one in the app.
static QUrl page() {
  const QByteArray env = qgetenv("MONKTV_DESKTOP_PAGE");
  if (!env.isEmpty()) return QUrl::fromUserInput(QString::fromUtf8(env), QDir::currentPath());
#ifdef Q_OS_MACOS
  const QString dir = QCoreApplication::applicationDirPath() + QStringLiteral("/../Resources/web");
#else
  const QString dir = QCoreApplication::applicationDirPath() + QStringLiteral("/web");
#endif
  return QUrl::fromLocalFile(QDir(dir).absoluteFilePath(QStringLiteral("index.html")));
}

int main(int argc, char *argv[]) {
  QCoreApplication::setOrganizationName(QStringLiteral("MonkTV"));
  QCoreApplication::setApplicationName(QStringLiteral("MonkTV"));
  // mpv renders with OpenGL into the scene graph (QQuickFramebufferObject), so the scene graph runs on OpenGL.
  QQuickWindow::setGraphicsApi(QSGRendererInterface::OpenGL);
#ifdef Q_OS_MACOS
  QSurfaceFormat format = QSurfaceFormat::defaultFormat();
  format.setVersion(3, 2);
  format.setProfile(QSurfaceFormat::CoreProfile);
  QSurfaceFormat::setDefaultFormat(format);
#endif
  // The page is the app's own (main.qml keeps navigation on it), so its requests are the app's, as a native app's are:
  // Chromium would otherwise apply CORS to a file: page (localContentCanAccessRemoteUrls does not lift it), and
  // IntroDB, MDBList and panels that send no CORS headers would not answer it.
  const QByteArray flags = qgetenv("QTWEBENGINE_CHROMIUM_FLAGS");
  qputenv("QTWEBENGINE_CHROMIUM_FLAGS", flags + (flags.isEmpty() ? "" : " ") + "--disable-web-security");
  QtWebEngineQuick::initialize();
  QGuiApplication app(argc, argv);
  // One app, one player: a second copy would open a second stream, so it does not start.
  const QString data = QStandardPaths::writableLocation(QStandardPaths::AppDataLocation);
  QDir().mkpath(data);
  QLockFile instance(data + QStringLiteral("/instance.lock"));
  if (!instance.tryLock(100)) {
    // A link opened while the app runs starts a second copy (Windows, Linux): it goes to the first one.
    Links::forward(QCoreApplication::arguments());
    return 0;
  }
  // The page's console stays in the page: nothing it logs reaches the system's log.
  QLoggingCategory::setFilterRules(QStringLiteral("js=false"));
  // mpv parses numbers with the C locale.
  std::setlocale(LC_NUMERIC, "C");

  qmlRegisterType<MpvItem>("MonkTV", 1, 0, "MpvItem");
  auto *player = new Player();
  auto *frame = new Frame(&app);
  auto *links = new Links(QCoreApplication::arguments(), &app);
  auto *downloads = new Downloads(&app);
  // Kept on this device: the app's storage (sources, settings) and its HTTP cache.
  auto *store = new QQuickWebEngineProfile(QStringLiteral("MonkTV"), &app);
  store->setHttpCacheType(QQuickWebEngineProfile::DiskHttpCache);
  QFile lib(QStringLiteral(":/qtwebchannel/qwebchannel.js"));
  if (!lib.open(QIODevice::ReadOnly)) qFatal("qwebchannel.js is missing");
  int result = 0;
  {
    QQmlApplicationEngine engine;
    engine.rootContext()->setContextProperty(QStringLiteral("shell"), player);
    engine.rootContext()->setContextProperty(QStringLiteral("frame"), frame);
    engine.rootContext()->setContextProperty(QStringLiteral("links"), links);
    engine.rootContext()->setContextProperty(QStringLiteral("downloads"), downloads);
    engine.rootContext()->setContextProperty(QStringLiteral("page"), page());
    engine.rootContext()->setContextProperty(QStringLiteral("store"), store);
    engine.rootContext()->setContextProperty(QStringLiteral("channelScript"), QString::fromUtf8(lib.readAll()));
    engine.load(QUrl(QStringLiteral("qrc:/main.qml")));
    if (engine.rootObjects().isEmpty()) return 1;
    auto *window = qobject_cast<QWindow *>(engine.rootObjects().constFirst());
    frame->attach(window);
    // A link opens the add form: the window comes to the front for it.
    QObject::connect(links, &Links::added, window, [window] {
      if (window->visibility() == QWindow::Minimized) window->showNormal();
      window->raise();
      window->requestActivate();
    });
    result = QGuiApplication::exec();
    // The window and its renderer (the render context) go before mpv.
  }
  // mpv ends its file and threads; the player object stays until the process ends (a playlist read may still answer).
  player->shutdown();
  return result;
}

#include "main.moc"
