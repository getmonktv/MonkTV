// The app's one window as the page sees it (`frame` on the web channel, driven by packages/player/src/desktop and
// packages/platform/src/desktop.ts): full screen, and picture in picture, where the window turns small, frameless and
// above every other app's. The same window and render context throughout: the stream goes on as it was (libmpv has one
// render context per core; macOS's own picture in picture needs AVKit layers mpv cannot feed).
#pragma once

#include <QObject>
#include <QRect>
#include <QVariantMap>
#include <functional>

class QWindow;

class Frame : public QObject {
  Q_OBJECT
  /// The window is the small one.
  Q_PROPERTY(bool pip READ pip NOTIFY pipChanged)
  /// The window is on screen (not minimized or hidden): a small window that is not shown floats nothing.
  Q_PROPERTY(bool shown READ shown NOTIFY shownChanged)
  /// The window fills the screen: the user's choice (the player's button, F, the system's own), never the app's.
  Q_PROPERTY(bool full READ full NOTIFY fullChanged)

public:
  explicit Frame(QObject *parent = nullptr) : QObject(parent) {}
  /// The app's window, once QML made it.
  void attach(QWindow *window);
  bool pip() const { return pip_; }
  bool shown() const;
  bool full() const;

  /// Small, frameless and on top (out of full screen first), or back where the window was. Answers pipChanged.
  Q_INVOKABLE void setPip(bool on);
  /// The window's own full screen (no user gesture needed, unlike the page's). Ignored while small; the small window
  /// gives full screen back when it turns big again.
  Q_INVOKABLE void setFull(bool on);
  /// The window follows the pointer while its button stays down (the small window has no title bar).
  Q_INVOKABLE void move();
  /// The window's bottom-right corner follows the pointer while its button stays down.
  Q_INVOKABLE void resize();
  /// What plays, for the system's media controls (gate.ts SystemNow: title, subtitle, artwork, position, duration, rate,
  /// seekable, next, previous; no title: nothing plays). macOS: Now Playing in Control Center and the media keys.
  Q_INVOKABLE void nowPlaying(const QVariantMap &now);

signals:
  void pipChanged();
  void shownChanged();
  void fullChanged();
  /// A press on the system's media controls: play, pause, next, previous, or skip by `by` seconds (gate.ts SystemCommand).
  void command(const QString &kind, double by);

private:
  void apply();

  QWindow *w_ = nullptr;
  bool pip_ = false, wanted_ = false, fullBefore_ = false;
  /// Where the window was before it turned small.
  QRect normal_;
};

/// Leaves full screen, then `done` once the window is a window again (macOS animates it: after its animation).
void leaveFullScreen(QWindow *window, std::function<void()> done);
/// macOS: the small window shows on every Space, also over another app's full screen. Elsewhere nothing.
void floatEverywhere(QWindow *window, bool on);
/// The system's media controls and the media keys, their presses to `command`: macOS Now Playing (FrameMac.mm), Windows'
/// SystemMediaTransportControls for `window` and Linux's MPRIS (NowPlaying.cpp).
void systemNowPlaying(QWindow *window, const QVariantMap &now,
                      std::function<void(const QString &kind, double by)> command);
