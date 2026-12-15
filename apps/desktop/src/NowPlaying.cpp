// Frame.h systemNowPlaying on Windows (the system's media controls: SystemMediaTransportControls, the media keys and the
// volume flyout) and Linux (MPRIS on the session bus, which desktops show and media keys drive). macOS: FrameMac.mm.
// Each shows what plays (gate.ts SystemNow) and sends each press to `command` (gate.ts SystemCommand) on Qt's thread.
#include "Frame.h"

#include <QCoreApplication>
#include <QWindow>

#if defined(Q_OS_WIN)
#include <windows.h>
#include <systemmediatransportcontrolsinterop.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Media.h>
#include <winrt/Windows.Storage.Streams.h>

using namespace winrt::Windows::Media;

namespace {
SystemMediaTransportControls controls{nullptr};
std::function<void(const QString &, double)> pressed;

void send(const QString &kind, double by = 0) {
  // SMTC calls back on its own thread: nothing here reads what the main thread writes.
  QMetaObject::invokeMethod(qApp, [kind, by] {
    if (pressed) pressed(kind, by);
  });
}

winrt::Windows::Foundation::TimeSpan span(double seconds) {
  return std::chrono::duration_cast<winrt::Windows::Foundation::TimeSpan>(std::chrono::duration<double>(seconds));
}
} // namespace

void systemNowPlaying(QWindow *window, const QVariantMap &now, std::function<void(const QString &, double)> command) {
  pressed = std::move(command);
  try {
    if (!controls) {
      if (!window) return;
      auto interop = winrt::get_activation_factory<SystemMediaTransportControls, ISystemMediaTransportControlsInterop>();
      winrt::check_hresult(interop->GetForWindow(reinterpret_cast<HWND>(window->winId()),
                                                 winrt::guid_of<SystemMediaTransportControls>(),
                                                 winrt::put_abi(controls)));
      controls.ButtonPressed([](auto &&, SystemMediaTransportControlsButtonPressedEventArgs const &e) {
        switch (e.Button()) {
        case SystemMediaTransportControlsButton::Play: send(QStringLiteral("play")); break;
        case SystemMediaTransportControlsButton::Pause: send(QStringLiteral("pause")); break;
        case SystemMediaTransportControlsButton::Next: send(QStringLiteral("next")); break;
        case SystemMediaTransportControlsButton::Previous: send(QStringLiteral("previous")); break;
        case SystemMediaTransportControlsButton::FastForward: send(QStringLiteral("skip"), 10); break;
        case SystemMediaTransportControlsButton::Rewind: send(QStringLiteral("skip"), -10); break;
        default: break;
        }
      });
      // The bar dragged to a time: that time (gate.ts SystemCommand).
      controls.PlaybackPositionChangeRequested([](auto &&, PlaybackPositionChangeRequestedEventArgs const &e) {
        send(QStringLiteral("seek"), std::chrono::duration<double>(e.RequestedPlaybackPosition()).count());
      });
    }
    const QString title = now.value(QStringLiteral("title")).toString();
    const bool on = !title.isEmpty(), seekable = on && now.value(QStringLiteral("seekable")).toBool();
    controls.IsEnabled(on);
    controls.IsPlayEnabled(on);
    controls.IsPauseEnabled(on);
    controls.IsNextEnabled(on && now.value(QStringLiteral("next")).toBool());
    controls.IsPreviousEnabled(on && now.value(QStringLiteral("previous")).toBool());
    controls.IsFastForwardEnabled(seekable);
    controls.IsRewindEnabled(seekable);
    if (!on) {
      controls.PlaybackStatus(MediaPlaybackStatus::Closed);
      controls.DisplayUpdater().ClearAll();
      return;
    }
    controls.PlaybackStatus(now.value(QStringLiteral("rate")).toDouble() > 0 ? MediaPlaybackStatus::Playing
                                                                            : MediaPlaybackStatus::Paused);
    auto display = controls.DisplayUpdater();
    display.Type(MediaPlaybackType::Video);
    display.VideoProperties().Title(winrt::hstring(title.toStdWString()));
    display.VideoProperties().Subtitle(winrt::hstring(now.value(QStringLiteral("subtitle")).toString().toStdWString()));
    const QString art = now.value(QStringLiteral("artwork")).toString();
    if (art.startsWith(QLatin1String("http")))
      display.Thumbnail(winrt::Windows::Storage::Streams::RandomAccessStreamReference::CreateFromUri(
          winrt::Windows::Foundation::Uri(winrt::hstring(art.toStdWString()))));
    else
      display.Thumbnail(nullptr);
    display.Update();
    SystemMediaTransportControlsTimelineProperties timeline;
    const double duration = now.value(QStringLiteral("duration")).toDouble();
    timeline.StartTime(span(0));
    timeline.EndTime(span(duration > 0 ? duration : 0));
    timeline.MinSeekTime(span(0));
    timeline.MaxSeekTime(span(seekable ? duration : 0));
    timeline.Position(span(now.value(QStringLiteral("position")).toDouble()));
    controls.UpdateTimelineProperties(timeline);
  } catch (...) {
    // No media controls on this Windows (Server editions, a window not made yet): nothing shows.
  }
}

#elif defined(Q_OS_LINUX)
#include <QDBusAbstractAdaptor>
#include <QDBusConnection>
#include <QDBusMessage>
#include <QDBusObjectPath>
#include <QElapsedTimer>

namespace {
const QString PATH = QStringLiteral("/org/mpris/MediaPlayer2");
const QString PLAYER = QStringLiteral("org.mpris.MediaPlayer2.Player");
std::function<void(const QString &, double)> pressed;
QVariantMap shown;
/// Since `shown` came: the page sends it again only when the position jumps, so it moves on at its rate meanwhile.
QElapsedTimer told;

void send(const QString &kind, double by = 0) {
  if (pressed) pressed(kind, by);
}
bool on() { return !shown.value(QStringLiteral("title")).toString().isEmpty(); }
bool seekable() { return on() && shown.value(QStringLiteral("seekable")).toBool(); }
qlonglong us(const char *key) { return qlonglong(shown.value(QLatin1String(key)).toDouble() * 1e6); }
} // namespace

/// org.mpris.MediaPlayer2: who plays.
class MprisRoot : public QDBusAbstractAdaptor {
  Q_OBJECT
  Q_CLASSINFO("D-Bus Interface", "org.mpris.MediaPlayer2")
  Q_PROPERTY(QString Identity READ identity)
  Q_PROPERTY(QString DesktopEntry READ desktopEntry)
  Q_PROPERTY(bool CanQuit READ no)
  Q_PROPERTY(bool CanRaise READ no)
  Q_PROPERTY(bool HasTrackList READ no)
  Q_PROPERTY(QStringList SupportedUriSchemes READ none)
  Q_PROPERTY(QStringList SupportedMimeTypes READ none)

public:
  explicit MprisRoot(QObject *parent) : QDBusAbstractAdaptor(parent) {}
  QString identity() const { return QStringLiteral("MonkTV"); }
  QString desktopEntry() const { return QStringLiteral("monktv"); }
  bool no() const { return false; }
  QStringList none() const { return {}; }

public slots:
  void Raise() {}
  void Quit() {}
};

/// org.mpris.MediaPlayer2.Player: what plays, and its buttons.
class MprisPlayer : public QDBusAbstractAdaptor {
  Q_OBJECT
  Q_CLASSINFO("D-Bus Interface", "org.mpris.MediaPlayer2.Player")
  Q_PROPERTY(QString PlaybackStatus READ status)
  Q_PROPERTY(QVariantMap Metadata READ metadata)
  Q_PROPERTY(qlonglong Position READ position)
  Q_PROPERTY(double Rate READ rate)
  Q_PROPERTY(double MinimumRate READ minimumRate)
  Q_PROPERTY(double MaximumRate READ maximumRate)
  Q_PROPERTY(double Volume READ volume)
  Q_PROPERTY(bool CanGoNext READ canNext)
  Q_PROPERTY(bool CanGoPrevious READ canPrevious)
  Q_PROPERTY(bool CanPlay READ canPlay)
  Q_PROPERTY(bool CanPause READ canPlay)
  Q_PROPERTY(bool CanSeek READ canSeek)
  Q_PROPERTY(bool CanControl READ canControl)

public:
  explicit MprisPlayer(QObject *parent) : QDBusAbstractAdaptor(parent) {}
  QString status() const {
    if (!on()) return QStringLiteral("Stopped");
    return shown.value(QStringLiteral("rate")).toDouble() > 0 ? QStringLiteral("Playing") : QStringLiteral("Paused");
  }
  QVariantMap metadata() const {
    if (!on()) return {};
    QVariantMap m{{QStringLiteral("mpris:trackid"), QVariant::fromValue(QDBusObjectPath(QStringLiteral("/tv/monk/now")))},
                  {QStringLiteral("xesam:title"), shown.value(QStringLiteral("title"))}};
    const QString sub = shown.value(QStringLiteral("subtitle")).toString(), art = shown.value(QStringLiteral("artwork")).toString();
    if (!sub.isEmpty()) m.insert(QStringLiteral("xesam:artist"), QStringList{sub});
    if (!art.isEmpty()) m.insert(QStringLiteral("mpris:artUrl"), art);
    if (us("duration") > 0) m.insert(QStringLiteral("mpris:length"), us("duration"));
    return m;
  }
  /// Desktops read it when they please and move it on at Rate themselves.
  qlonglong position() const {
    const double rate = shown.value(QStringLiteral("rate")).toDouble();
    return us("position") + (rate > 0 && told.isValid() ? qlonglong(told.elapsed() * 1000 * rate) : 0);
  }
  /// The speed it plays at; paused, the status says so.
  double rate() const {
    const double r = shown.value(QStringLiteral("rate")).toDouble();
    return r > 0 ? r : 1.0;
  }
  /// The player's speeds (packages/app/src/screens/player/model.ts SPEEDS).
  double minimumRate() const { return 0.5; }
  double maximumRate() const { return 2.0; }
  double volume() const { return 1.0; }
  bool canNext() const { return on() && shown.value(QStringLiteral("next")).toBool(); }
  bool canPrevious() const { return on() && shown.value(QStringLiteral("previous")).toBool(); }
  bool canPlay() const { return on(); }
  bool canSeek() const { return seekable(); }
  bool canControl() const { return true; }

public slots:
  void Play() { send(QStringLiteral("play")); }
  void Pause() { send(QStringLiteral("pause")); }
  void PlayPause() { send(status() == QLatin1String("Playing") ? QStringLiteral("pause") : QStringLiteral("play")); }
  void Stop() { send(QStringLiteral("pause")); }
  void Next() { send(QStringLiteral("next")); }
  void Previous() { send(QStringLiteral("previous")); }
  void Seek(qlonglong offset) {
    if (seekable()) send(QStringLiteral("skip"), offset / 1e6);
  }
  void SetPosition(const QDBusObjectPath &, qlonglong to) {
    if (seekable() && to >= 0) send(QStringLiteral("seek"), to / 1e6);
  }
};

void systemNowPlaying(QWindow *, const QVariantMap &now, std::function<void(const QString &, double)> command) {
  static QObject *holder = nullptr;
  static MprisPlayer *player = nullptr;
  pressed = std::move(command);
  shown = now;
  told.start();
  QDBusConnection bus = QDBusConnection::sessionBus();
  if (!holder) {
    if (!bus.isConnected()) return;
    holder = new QObject(qApp);
    new MprisRoot(holder);
    player = new MprisPlayer(holder);
    bus.registerObject(PATH, holder);
    bus.registerService(QStringLiteral("org.mpris.MediaPlayer2.monktv"));
  }
  // Desktops read the properties again only when told they changed.
  QDBusMessage changed = QDBusMessage::createSignal(PATH, QStringLiteral("org.freedesktop.DBus.Properties"),
                                                    QStringLiteral("PropertiesChanged"));
  changed << PLAYER
          << QVariantMap{{QStringLiteral("PlaybackStatus"), player->status()},
                         {QStringLiteral("Metadata"), player->metadata()},
                         {QStringLiteral("Rate"), player->rate()},
                         {QStringLiteral("CanGoNext"), player->canNext()},
                         {QStringLiteral("CanGoPrevious"), player->canPrevious()},
                         {QStringLiteral("CanPlay"), player->canPlay()},
                         {QStringLiteral("CanPause"), player->canPlay()},
                         {QStringLiteral("CanSeek"), player->canSeek()}}
          << QStringList();
  bus.send(changed);
  // The position jumped (or was told again): MPRIS has its own signal for it.
  bus.send(QDBusMessage::createSignal(PATH, PLAYER, QStringLiteral("Seeked")) << player->position());
}

#include "NowPlaying.moc"

#else
void systemNowPlaying(QWindow *, const QVariantMap &, std::function<void(const QString &, double)>) {}
#endif
