// The app's one libmpv player, shown to the page as `mpv` on the web channel: the desktop twin of the iOS module
// (packages/player/native/mpv-player/ios: MpvPlayerView + MpvCore), driven by packages/player/src/mpv.ts through
// packages/player/src/desktop. The page always closes before it opens (the player's gate); open() still closes whatever
// is open first and opens nothing when that is not confirmed in 3 s. Every call and signal carries the page's view id:
// a signal of an older view is dropped there. Main thread only, but for mpv's stream callbacks.
#pragma once

#include <QObject>
#include <QRectF>
#include <QString>
#include <QUrl>
#include <QVariantMap>
#include <functional>
#include <memory>
#include <optional>
#include <mutex>
#include <vector>

struct mpv_handle;
class HttpSource;

class Player : public QObject {
  Q_OBJECT
  /// Where the picture shows, in the page's px (from place()); empty: hidden.
  Q_PROPERTY(QRectF box READ box NOTIFY boxChanged)

public:
  explicit Player(QObject *parent = nullptr);
  ~Player() override;
  mpv_handle *handle() const { return mpv_; }
  QRectF box() const { return box_; }
  /// Before the window goes: ends mpv's file and threads (its streams with them).
  void shutdown();

  /// `source`: uri, hls, live, format, headers {name: value}, start (s), options {mpv option: value} (mpv.ts tuning).
  Q_INVOKABLE void open(int id, const QVariantMap &source, bool paused, double volume, const QString &fit);
  /// Answers stopped(id, ok): ok once mpv ended the file and no request of it is open.
  Q_INVOKABLE void stop(int id);
  Q_INVOKABLE void setPaused(bool paused);
  /// 0–100.
  Q_INVOKABLE void setVolume(double volume);
  /// contain, cover or fill.
  Q_INVOKABLE void setFit(const QString &fit);
  Q_INVOKABLE void seek(double seconds);
  /// aid or sid; an mpv track id or "no".
  Q_INVOKABLE void select(const QString &type, const QString &id);
  /// One of the options mpv.ts tunes (speed, delays, subtitle look); others are ignored.
  Q_INVOKABLE void option(const QString &name, const QString &value);
  /// A WebVTT text written to a file of this session (`name`: x0, x1…) and added to mpv, selected.
  Q_INVOKABLE void addSubtitle(const QString &text, const QString &name, const QString &title, const QString &lang);
  Q_INVOKABLE void place(double x, double y, double width, double height);

signals:
  /// started, playing (first picture, and after every seek), paused, resumed, buffering, buffered, ended, seekFailed.
  void state(int id, const QString &state);
  /// kind: http (status 0: unknown), notMedia, media, player, source, separateAudio, stillOpen, tls, network.
  void failure(int id, const QString &kind, int status);
  void time(int id, double seconds);
  void duration(int id, double seconds);
  /// mpv's track-list as JSON.
  void tracks(int id, const QString &json);
  /// A subtitle line's text (0 the first, 1 the second), empty when none: the page draws it.
  void text(int id, int line, const QString &text);
  /// Live: mpv's demuxer-cache-state (JSON), at most twice a second.
  void cache(int id, const QString &json);
  void stopped(int id, bool ok);
  void boxChanged();

private:
  Q_INVOKABLE void drain();
  void begin(int id, const QVariantMap &source);
  /// `in`: the request a link of unknown format already opened (sniff), else a new one for a file.
  void play(const QVariantMap &source, const QString &url, std::shared_ptr<HttpSource> in = nullptr);
  /// A link that does not say its format: its first answer says (a playlist, media, or a DASH manifest).
  void sniff(int id, const QVariantMap &source, const QString &uri);
  /// mpv gets the playlist's variant, or the playlist itself.
  void fromPlaylist(const QVariantMap &source, const QString &uri, const std::shared_ptr<HttpSource> &p,
                    const std::optional<std::string> &text);
  void closeThen(std::function<void(bool)> done);
  void settle();
  void fail(const QVariantMap &f);
  QVariantMap failureOf(int error) const;
  void command(const QStringList &args, uint64_t reply = 0);
  void set(const QString &name, const QString &value);
  static int openSource(void *user, char *uri, void *info);

  mpv_handle *mpv_ = nullptr;
  QRectF box_;
  int id_ = 0;
  bool hls_ = false;
  bool paused_ = false;
  double volume_ = 100;
  QString defaultAgent_;
  /// mpv has a file (loading or loaded) until its END_FILE.
  bool active_ = false;
  /// The progressive source mpv reads (stream callbacks), and the HLS playlist read before mpv starts.
  std::shared_ptr<HttpSource> input_, playlist_;
  bool inputClosed_ = true, playlistClosed_ = true;
  mutable std::mutex inputLock_;
  std::vector<std::function<void(bool)>> closing_;
  int closings_ = 0;
  int status_ = -1;
  bool badCertificate_ = false;
  double sentDuration_ = -1, duration_ = -1, at_ = 0;
  qint64 lastTime_ = 0, lastDuration_ = 0, lastCache_ = 0;
  /// The open source is a live channel.
  bool liveStream_ = false;
  QString subtitles_;
};
