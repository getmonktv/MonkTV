// The app's one window as the page sees it (`frame` on the web channel, driven by packages/player/src/desktop and
// packages/platform/src/desktop.ts): full screen, and picture in picture, where the window turns small, frameless and
// above every other app's. The same window and render context throughout: the stream goes on as it was (libmpv has one
// render context per core; macOS's own picture in picture needs AVKit layers mpv cannot feed).
#pragma once

#include <QObject>
#include <QRect>
#include <functional>

class QWindow;

class Frame : public QObject {
  Q_OBJECT
  /// The window is the small one.
  Q_PROPERTY(bool pip READ pip NOTIFY pipChanged)
  /// The window is on screen (not minimized or hidden): a small window that is not shown floats nothing.
  Q_PROPERTY(bool shown READ shown NOTIFY shownChanged)

public:
  explicit Frame(QObject *parent = nullptr) : QObject(parent) {}
  /// The app's window, once QML made it.
  void attach(QWindow *window);
  bool pip() const { return pip_; }
  bool shown() const;

  /// Small, frameless and on top (out of full screen first), or back where the window was. Answers pipChanged.
  Q_INVOKABLE void setPip(bool on);
  /// The window's own full screen (no user gesture needed, unlike the page's). Ignored while small.
  Q_INVOKABLE void setFull(bool on);
  /// The window follows the pointer while its button stays down (the small window has no title bar).
  Q_INVOKABLE void move();
  /// The window's bottom-right corner follows the pointer while its button stays down.
  Q_INVOKABLE void resize();

signals:
  void pipChanged();
  void shownChanged();

private:
  void apply();

  QWindow *w_ = nullptr;
  bool pip_ = false, wanted_ = false;
  /// Where the window was before it turned small.
  QRect normal_;
};

/// Leaves full screen, then `done` once the window is a window again (macOS animates it: after its animation).
void leaveFullScreen(QWindow *window, std::function<void()> done);
/// macOS: the small window shows on every Space, also over another app's full screen. Elsewhere nothing.
void floatEverywhere(QWindow *window, bool on);
