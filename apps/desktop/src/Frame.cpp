#include "Frame.h"

#include <QScreen>
#include <QWindow>

/// The app's wide layout (rail, lists, preview) needs this much; the small window only the picture.
static const QSize WIDE(960, 540), SMALL_MIN(240, 135), SMALL(480, 270);
/// The small window's distance from the screen's usable edges (the Dock, the taskbar and the menu bar excluded).
static const int MARGIN = 24;

void Frame::attach(QWindow *window) {
  w_ = window;
  w_->setMinimumSize(WIDE);
  connect(w_, &QWindow::visibilityChanged, this, &Frame::shownChanged);
  connect(w_, &QWindow::visibilityChanged, this, &Frame::fullChanged);
}

bool Frame::full() const { return w_ && w_->visibility() == QWindow::FullScreen; }

bool Frame::shown() const {
  const auto v = w_ ? w_->visibility() : QWindow::Hidden;
  return v != QWindow::Minimized && v != QWindow::Hidden;
}

void Frame::setPip(bool on) {
  // Full screen comes back with the big window; a repeated request does not forget it.
  if (on && !wanted_ && !pip_) fullBefore_ = full();
  wanted_ = on;
  if (on && !pip_ && w_->visibility() == QWindow::FullScreen) {
    leaveFullScreen(w_, [this] { apply(); });
    return;
  }
  if (on && !pip_ && w_->visibility() == QWindow::Maximized) w_->showNormal();
  apply();
}

void Frame::setFull(bool on) {
  if (pip_ || wanted_) return; // the small window is never full screen
  if (on && w_->visibility() != QWindow::FullScreen) w_->showFullScreen();
  else if (!on && w_->visibility() == QWindow::FullScreen) w_->showNormal();
}

void Frame::move() {
  if (w_) w_->startSystemMove();
}

void Frame::resize() {
  if (w_) w_->startSystemResize(Qt::RightEdge | Qt::BottomEdge);
}

void Frame::apply() {
  if (wanted_ == pip_) return;
  if (wanted_) {
    normal_ = w_->geometry();
    // Never Qt::Tool: macOS hides a tool window whenever another app is active.
    w_->setFlags(Qt::Window | Qt::FramelessWindowHint | Qt::WindowStaysOnTopHint);
    w_->setMinimumSize(SMALL_MIN);
    const QRect area = w_->screen()->availableGeometry();
    w_->setGeometry(QRect(QPoint(area.right() + 1 - SMALL.width() - MARGIN, area.bottom() + 1 - SMALL.height() - MARGIN),
                          SMALL));
    floatEverywhere(w_, true);
  } else {
    floatEverywhere(w_, false);
    w_->setFlags(Qt::Window);
    w_->setGeometry(normal_);
    w_->setMinimumSize(WIDE);
  }
  w_->setVisible(true); // a flag change may unmap the window (X11)
  pip_ = wanted_;
  if (!pip_ && fullBefore_) w_->showFullScreen();
  emit pipChanged();
}

#ifndef Q_OS_MACOS
void leaveFullScreen(QWindow *window, std::function<void()> done) {
  window->showNormal();
  done();
}
void floatEverywhere(QWindow *, bool) {}
#endif

void Frame::nowPlaying(const QVariantMap &now) {
  systemNowPlaying(w_, now, [this](const QString &kind, double by) { emit command(kind, by); });
}
