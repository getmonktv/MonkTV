#include "Player.h"

#include "Downloads.h"
#include "HttpSource.h"

#include <QDateTime>
#include <QDir>
#include <QFile>
#include <QRegularExpression>
#include <QTemporaryDir>
#include <QTimer>
#include <QUuid>
#include <mpv/client.h>
#include <mpv/stream_cb.h>
#include <cctype>
#include <thread>

namespace {

constexpr uint64_t SEEK_REPLY = 1;
constexpr int CLOSE_MAX_MS = 3000;
const QStringList TUNABLE = {"speed",           "sub-delay",           "audio-delay",       "sub-scale",
                             "sub-pos",         "sub-color",           "sub-border-style",  "sub-back-color",
                             "secondary-sub-delay", "sub-border-size", "sub-shadow-offset", "sub-visibility",
                             "secondary-sub-visibility", "force-seekable", "demuxer-max-back-bytes"};

/// Enough of an answer to tell a playlist, a manifest and media apart.
constexpr size_t SNIFF_BYTES = 512;

enum class Answer { Hls, Dash, Media };

/// What the first answer to a link that does not say its format is: the rule of the app's gate.ts answerKind (TS, FLV
/// and the rest are all media here: FFmpeg reads them).
Answer answerKind(std::string contentType, const std::string &head) {
  std::string ct = contentType.substr(0, contentType.find(';'));
  ct.erase(0, ct.find_first_not_of(' '));
  ct.erase(ct.find_last_not_of(' ') + 1);
  for (auto &c : ct) c = char(std::tolower((unsigned char)c));
  if (ct.size() >= 7 && ct.compare(ct.size() - 7, 7, "mpegurl") == 0) return Answer::Hls;
  if (ct == "application/dash+xml") return Answer::Dash;
  size_t i = head.compare(0, 3, "\xEF\xBB\xBF") == 0 ? 3 : 0;
  while (i < head.size() && (unsigned char)head[i] <= 0x20) i++;
  if (head.compare(i, 7, "#EXTM3U") == 0) return Answer::Hls;
  if (i < head.size() && head[i] == '<' && head.find("<MPD", i) != std::string::npos) return Answer::Dash;
  return Answer::Media;
}

/// Media that is none: text that is no playlist, a page or JSON, or nothing at all.
bool notMedia(const std::string &contentType, const std::string &head) {
  std::string ct;
  for (char c : contentType)
    if (c != ' ') ct += char(std::tolower((unsigned char)c));
  if (ct.rfind("text/", 0) == 0) return true;
  size_t i = 0;
  while (i < head.size() && (unsigned char)head[i] <= 0x20) i++;
  return i == head.size() || head[i] == '<' || head[i] == '{';
}

/// The variant an HLS master playlist would play (the highest bandwidth), as the iOS module picks it: mpv then opens
/// one media playlist, not every variant. Empty: `text` is a media playlist. "separateAudio": its sound is a playlist of
/// its own (two downloads at once), which is not played.
QString pick(const QString &text, const QUrl &base) {
  auto attr = [](const QString &line, const QString &name) -> QString {
    QRegularExpression re(QStringLiteral("[:,]%1=(\"[^\"]*\"|[^,]*)").arg(name));
    auto m = re.match(line);
    if (!m.hasMatch()) return {};
    QString v = m.captured(1);
    return v.startsWith('"') ? v.mid(1, v.size() - 2) : v;
  };
  qint64 bestBandwidth = -1;
  QString best, bestAudio, pendingAudio;
  qint64 pending = -1;
  QMap<QString, bool> separate;
  QSet<QString> hasDefault;
  for (QString line : text.split(QRegularExpression(QStringLiteral("\r?\n")))) {
    line = line.trimmed();
    if (line.startsWith(QLatin1String("#EXT-X-MEDIA:"))) {
      QString g = attr(line, QStringLiteral("GROUP-ID"));
      if (attr(line, QStringLiteral("TYPE")) != QLatin1String("AUDIO") || g.isEmpty()) continue;
      bool uri = !attr(line, QStringLiteral("URI")).isEmpty();
      if (attr(line, QStringLiteral("DEFAULT")) == QLatin1String("YES") && !hasDefault.contains(g)) {
        hasDefault.insert(g);
        separate[g] = uri;
      } else if (!separate.contains(g))
        separate[g] = uri;
    } else if (line.startsWith(QLatin1String("#EXT-X-STREAM-INF:"))) {
      pending = qMax<qint64>(0, attr(line, QStringLiteral("BANDWIDTH")).toLongLong());
      pendingAudio = attr(line, QStringLiteral("AUDIO"));
    } else if (pending >= 0 && !line.isEmpty() && !line.startsWith('#')) {
      if (best.isEmpty() || pending > bestBandwidth) {
        bestBandwidth = pending;
        best = line;
        bestAudio = pendingAudio;
      }
      pending = -1;
    }
  }
  if (best.isEmpty()) return {};
  if (!bestAudio.isEmpty() && separate.value(bestAudio)) return QStringLiteral("separateAudio");
  return base.resolved(QUrl(best)).toString();
}

std::map<std::string, std::string> headersOf(const QVariantMap &source) {
  std::map<std::string, std::string> h;
  const QVariantMap m = source.value(QStringLiteral("headers")).toMap();
  for (auto it = m.begin(); it != m.end(); ++it) h[it.key().toStdString()] = it.value().toString().toStdString();
  return h;
}

QString noBreaks(QString s) { return s.remove('\r').remove('\n'); }

} // namespace

Player::Player(QObject *parent) : QObject(parent) {
  mpv_ = mpv_create();
  if (!mpv_) qFatal("mpv_create failed");
  // Only to find the HTTP status or a refused certificate: the text has URLs and is never passed on.
  mpv_request_log_messages(mpv_, "warn");
  const char *fixed[][2] = {
      {"config", "no"}, {"terminal", "no"}, {"ytdl", "no"}, {"load-scripts", "no"}, {"input-default-bindings", "no"},
      {"input-vo-keyboard", "no"}, {"osc", "no"}, {"vo", "libmpv"}, {"hwdec", "auto-safe"}, {"idle", "yes"},
      {"keep-open", "no"}, {"prefetch-playlist", "no"}, {"cache", "yes"}, {"demuxer-max-bytes", "48MiB"},
      {"demuxer-max-back-bytes", "16MiB"}, {"network-timeout", "15"},
      // Reconnects belong to the app. HLS never fetches two segments at once, never reconnects after a failed keep-alive
      // request and never loads a segment again (as on iOS: MpvCore.swift).
      {"stream-lavf-o", "reconnect=0"},
      {"demuxer-lavf-o", "http_multiple=0,http_persistent=0,seg_max_retry=0,reconnect=0"}, {"autoload-files", "no"},
      {"sub-use-margins", "no"}, {"tls-verify", "yes"}, {"audio-client-name", "MonkTV"}, {"sid", "no"}};
  for (auto &o : fixed) mpv_set_option_string(mpv_, o[0], o[1]);
  if (mpv_initialize(mpv_) < 0) qFatal("mpv_initialize failed");
  char *agent = mpv_get_property_string(mpv_, "user-agent");
  defaultAgent_ = QString::fromUtf8(agent ? agent : "");
  mpv_free(agent);
  mpv_stream_cb_add_ro(mpv_, "tuo", this, reinterpret_cast<mpv_stream_cb_open_ro_fn>(&Player::openSource));
  const std::pair<const char *, mpv_format> observed[] = {
      {"time-pos", MPV_FORMAT_DOUBLE}, {"duration", MPV_FORMAT_DOUBLE},       {"pause", MPV_FORMAT_FLAG},
      {"paused-for-cache", MPV_FORMAT_FLAG}, {"track-list", MPV_FORMAT_STRING},
      {"sub-text", MPV_FORMAT_STRING},       {"secondary-sub-text", MPV_FORMAT_STRING},
      {"demuxer-cache-state", MPV_FORMAT_STRING}};
  for (auto &[name, format] : observed) mpv_observe_property(mpv_, 0, name, format);
  mpv_set_wakeup_callback(
      mpv_, [](void *me) { QMetaObject::invokeMethod(static_cast<Player *>(me), "drain", Qt::QueuedConnection); }, this);
}

Player::~Player() { shutdown(); }

void Player::shutdown() {
  if (!mpv_) return;
  if (input_) input_->cancel();
  if (playlist_) playlist_->cancel();
  mpv_set_wakeup_callback(mpv_, nullptr, nullptr);
  mpv_terminate_destroy(mpv_); // returns once its threads have ended, so its streams are closed
  mpv_ = nullptr;
  if (!subtitles_.isEmpty()) QDir(subtitles_).removeRecursively();
}

// MARK: the stream callbacks (mpv's threads)

int Player::openSource(void *user, char *, void *raw) {
  auto *me = static_cast<Player *>(user);
  auto *info = static_cast<mpv_stream_cb_info *>(raw);
  std::shared_ptr<HttpSource> s;
  {
    std::lock_guard<std::mutex> g(me->inputLock_);
    s = me->input_;
  }
  if (!s || !s->open()) return MPV_ERROR_LOADING_FAILED;
  info->cookie = new std::shared_ptr<HttpSource>(s);
  auto of = [](void *c) { return static_cast<std::shared_ptr<HttpSource> *>(c)->get(); };
  info->read_fn = [](void *c, char *buf, uint64_t n) -> int64_t {
    return static_cast<std::shared_ptr<HttpSource> *>(c)->get()->read(buf, n);
  };
  info->seek_fn = [](void *c, int64_t to) -> int64_t {
    return static_cast<std::shared_ptr<HttpSource> *>(c)->get()->seek(to) ? to : MPV_ERROR_UNSUPPORTED;
  };
  info->size_fn = [](void *c) -> int64_t {
    int64_t n = static_cast<std::shared_ptr<HttpSource> *>(c)->get()->length();
    return n < 0 ? MPV_ERROR_UNSUPPORTED : n;
  };
  info->cancel_fn = [](void *c) { static_cast<std::shared_ptr<HttpSource> *>(c)->get()->cancel(); };
  info->close_fn = [](void *c) {
    auto *p = static_cast<std::shared_ptr<HttpSource> *>(c);
    (*p)->close();
    delete p;
  };
  (void)of;
  return 0;
}

// MARK: the page's calls

void Player::open(int id, const QVariantMap &source, bool paused, double volume, const QString &fit) {
  id_ = id;
  paused_ = paused;
  volume_ = volume;
  setFit(fit);
  closeThen([this, id, source](bool ok) {
    if (id != id_) return;
    if (ok) begin(id, source);
    else emit failure(id, QStringLiteral("stillOpen"), 0);
  });
}

void Player::begin(int id, const QVariantMap &s) {
  hls_ = s.value(QStringLiteral("hls")).toBool();
  status_ = -1;
  badCertificate_ = false;
  duration_ = sentDuration_ = -1;
  at_ = 0;
  const QString uri = s.value(QStringLiteral("uri")).toString();
  if (const QString file = Downloads::local(uri); !file.isEmpty()) {
    hls_ = false;
    return play(s, file);
  }
  const QString scheme = QUrl(uri).scheme().toLower();
  if (scheme != QLatin1String("http") && scheme != QLatin1String("https"))
    return fail({{"kind", "source"}});
  if (!hls_ && s.value(QStringLiteral("format")).toString() == QLatin1String("other")) return sniff(id, s, uri);
  if (!hls_) return play(s, uri);
  // The master playlist is read here, then closed, before mpv opens the one variant it plays.
  auto p = std::make_shared<HttpSource>(uri.toStdString(), headersOf(s), true, "hls");
  playlist_ = p;
  playlistClosed_ = false;
  p->whenClosed([this, p] {
    QMetaObject::invokeMethod(this, [this, p] {
      if (playlist_ == p) playlistClosed_ = true;
      settle();
    }, Qt::QueuedConnection);
  });
  std::thread([this, p, id, s, uri] {
    auto text = p->readAll(4 << 20);
    QMetaObject::invokeMethod(this, [this, p, id, s, uri, text] {
      if (playlist_ != p || id != id_ || !closing_.empty()) return;
      fromPlaylist(s, uri, p, text);
    }, Qt::QueuedConnection);
  }).detach();
}

void Player::fromPlaylist(const QVariantMap &s, const QString &uri, const std::shared_ptr<HttpSource> &p,
                          const std::optional<std::string> &text) {
  if (!text) return fail({{"kind", p->notMedia ? "notMedia" : p->httpStatus >= 0 ? "http" : "network"},
                          {"status", qMax(0, p->httpStatus.load())}});
  QString body = QString::fromUtf8(text->data(), qsizetype(text->size()));
  if (!body.trimmed().remove(QChar(0xFEFF)).startsWith(QLatin1String("#EXTM3U"))) return fail({{"kind", "notMedia"}});
  const QString loc = QString::fromStdString(p->location());
  const QUrl base(loc.isEmpty() ? uri : loc);
  QString variant = pick(body, base);
  if (variant == QLatin1String("separateAudio")) return fail({{"kind", "separateAudio"}});
  play(s, variant.isEmpty() ? base.toString() : variant);
}

void Player::sniff(int id, const QVariantMap &s, const QString &uri) {
  const bool live = s.value(QStringLiteral("live")).toBool();
  auto p = std::make_shared<HttpSource>(uri.toStdString(), headersOf(s), live, "other");
  playlist_ = p; // closed and waited for as a playlist is, until mpv takes it over
  playlistClosed_ = false;
  p->whenClosed([this, p] {
    QMetaObject::invokeMethod(this, [this, p] {
      if (playlist_ == p) playlistClosed_ = true;
      settle();
    }, Qt::QueuedConnection);
  });
  std::thread([this, p, id, s, uri] {
    const bool ok = p->sniff(SNIFF_BYTES);
    const Answer kind = ok ? answerKind(p->contentType(), p->head()) : Answer::Media;
    std::optional<std::string> text;
    if (ok && kind == Answer::Hls) text = p->readAll(4 << 20);
    else if (ok && kind == Answer::Dash) p->close();
    QMetaObject::invokeMethod(this, [this, p, id, s, uri, ok, kind, text] {
      if (playlist_ != p || id != id_ || !closing_.empty()) {
        std::thread([p] { p->close(); }).detach(); // media it read stays open until here: nobody takes it now
        return;
      }
      if (!ok) return fail({{"kind", p->notMedia ? "notMedia" : p->httpStatus >= 0 ? "http" : "network"},
                            {"status", qMax(0, p->httpStatus.load())}});
      if (kind == Answer::Hls) {
        hls_ = true;
        return fromPlaylist(s, uri, p, text);
      }
      if (kind == Answer::Dash) return fail({{"kind", "dash"}});
      // Text that is no playlist, a page, JSON or nothing: a message in place of the stream (gate.ts notMedia).
      if (notMedia(p->contentType(), p->head())) {
        std::thread([p] { p->close(); }).detach();
        return fail({{"kind", "notMedia"}});
      }
      // Media: mpv reads it from the same request, its first bytes first.
      playlist_.reset();
      playlistClosed_ = true;
      play(s, uri, p);
    }, Qt::QueuedConnection);
  }).detach();
}

void Player::play(const QVariantMap &s, const QString &url, std::shared_ptr<HttpSource> in) {
  const bool live = s.value(QStringLiteral("live")).toBool();
  liveStream_ = live;
  const double start = s.value(QStringLiteral("start")).toDouble();
  set("pause", paused_ ? "yes" : "no");
  set("volume", QString::number(volume_));
  set("sid", "no");
  set("aid", "auto");
  set("start", start > 0 && !live ? QString::number(start) : QStringLiteral("none"));
  set("access-references", hls_ ? "yes" : "no"); // off, mpv would not open what a playlist points to
  const QVariantMap headers = s.value(QStringLiteral("headers")).toMap();
  QString agent = defaultAgent_;
  QStringList fields;
  if (hls_)
    for (auto it = headers.begin(); it != headers.end(); ++it) {
      if (it.key().compare(QLatin1String("user-agent"), Qt::CaseInsensitive) == 0) agent = noBreaks(it.value().toString());
      else fields << noBreaks(it.key()) + QStringLiteral(": ") + noBreaks(it.value().toString());
    }
  set("user-agent", agent);
  {
    // A list, so a comma inside a value does not split it.
    mpv_node_list list{};
    std::vector<QByteArray> bytes;
    std::vector<mpv_node> values(size_t(fields.size()));
    for (int i = 0; i < fields.size(); i++) {
      bytes.push_back(fields[i].toUtf8());
      values[size_t(i)].format = MPV_FORMAT_STRING;
      values[size_t(i)].u.string = bytes.back().data();
    }
    list.num = int(values.size());
    list.values = values.data();
    mpv_node node{};
    node.format = MPV_FORMAT_NODE_ARRAY;
    node.u.list = &list;
    mpv_set_property(mpv_, "http-header-fields", MPV_FORMAT_NODE, &node);
  }
  const QVariantMap options = s.value(QStringLiteral("options")).toMap();
  for (auto it = options.begin(); it != options.end(); ++it)
    if (TUNABLE.contains(it.key())) set(it.key(), it.value().toString());
  const bool saved = QDir::isAbsolutePath(url); // a file of Downloads: mpv reads it itself
  if (!hls_ && !saved) {
    if (!in)
      in = std::make_shared<HttpSource>(url.toStdString(), headersOf(s), live,
                                        s.value(QStringLiteral("format")).toString().toStdString());
    {
      std::lock_guard<std::mutex> g(inputLock_);
      input_ = in;
    }
    inputClosed_ = false;
    in->whenClosed([this, in] {
      QMetaObject::invokeMethod(this, [this, in] {
        if (input_ == in) inputClosed_ = true;
        settle();
      }, Qt::QueuedConnection);
    });
  }
  active_ = true;
  command({QStringLiteral("loadfile"), hls_ || saved ? url : QStringLiteral("tuo://source")});
  emit state(id_, QStringLiteral("started"));
}

void Player::stop(int id) {
  closeThen([this, id](bool ok) { emit stopped(id, ok); });
}

/// `done` once mpv has ended the file and no request of its source or playlist is open; false after 3 s.
void Player::closeThen(std::function<void(bool)> done) {
  closing_.push_back(std::move(done));
  if (closing_.size() > 1) return;
  const int round = ++closings_;
  if (playlist_) playlist_->cancel();
  if (input_) input_->cancel();
  if (active_) command({QStringLiteral("stop")});
  QTimer::singleShot(CLOSE_MAX_MS, this, [this, round] {
    if (round != closings_ || closing_.empty()) return;
    auto all = std::move(closing_);
    closing_.clear();
    for (auto &f : all) f(false);
  });
  settle();
}

void Player::settle() {
  if (closing_.empty() || active_ || !inputClosed_ || !playlistClosed_) return;
  {
    std::lock_guard<std::mutex> g(inputLock_);
    input_.reset();
  }
  playlist_.reset();
  ++closings_;
  auto all = std::move(closing_);
  closing_.clear();
  for (auto &f : all) f(true);
}

void Player::setPaused(bool paused) {
  paused_ = paused;
  set("pause", paused ? "yes" : "no");
}

void Player::setVolume(double volume) {
  volume_ = volume;
  set("volume", QString::number(volume));
}

void Player::setFit(const QString &fit) {
  set("keepaspect", fit == QLatin1String("fill") ? "no" : "yes");
  set("panscan", fit == QLatin1String("cover") ? "1" : "0");
}

void Player::seek(double seconds) {
  command({QStringLiteral("seek"), QString::number(seconds, 'f', 3), QStringLiteral("absolute")}, SEEK_REPLY);
}

void Player::select(const QString &type, const QString &id) {
  if (type == QLatin1String("aid") || type == QLatin1String("sid") || type == QLatin1String("secondary-sid"))
    set(type, id);
}

void Player::option(const QString &name, const QString &value) {
  if (!TUNABLE.contains(name)) return;
  set(name, value);
}

void Player::addSubtitle(const QString &text, const QString &name, const QString &title, const QString &lang) {
  static const QRegularExpression valid(QStringLiteral("^x[0-9]{1,3}$"));
  if (!active_ || !closing_.empty() || !valid.match(name).hasMatch()) return;
  if (subtitles_.isEmpty()) {
    subtitles_ = QDir::temp().filePath(QStringLiteral("monktv-subtitles-") + QUuid::createUuid().toString(QUuid::Id128));
    QDir().mkpath(subtitles_);
  }
  const QString path = QDir(subtitles_).filePath(name + QStringLiteral(".vtt"));
  QFile f(path);
  if (!f.open(QIODevice::WriteOnly | QIODevice::Truncate)) return;
  f.write(text.toUtf8());
  f.close();
  QStringList args{QStringLiteral("sub-add"), path, QStringLiteral("select"), title};
  if (!lang.isEmpty()) args << lang;
  command(args);
}

void Player::place(double x, double y, double width, double height) {
  QRectF b = width > 1 && height > 1 ? QRectF(x, y, width, height) : QRectF();
  if (b == box_) return;
  box_ = b;
  emit boxChanged();
}

// MARK: mpv

void Player::command(const QStringList &args, uint64_t reply) {
  if (!mpv_) return;
  std::vector<QByteArray> bytes;
  std::vector<const char *> c;
  for (const auto &a : args) bytes.push_back(a.toUtf8());
  for (auto &b : bytes) c.push_back(b.constData());
  c.push_back(nullptr);
  mpv_command_async(mpv_, reply, c.data());
}

void Player::set(const QString &name, const QString &value) {
  if (mpv_) mpv_set_property_string(mpv_, name.toUtf8().constData(), value.toUtf8().constData());
}

void Player::fail(const QVariantMap &f) {
  emit failure(id_, f.value(QStringLiteral("kind")).toString(), f.value(QStringLiteral("status")).toInt());
}

QVariantMap Player::failureOf(int error) const {
  HttpSource *s = input_.get();
  if (s && s->notMedia) return {{"kind", "notMedia"}};
  int status = status_ >= 0 ? status_ : s ? s->httpStatus.load() : -1;
  if (status >= 0) return {{"kind", "http"}, {"status", status}};
  if (badCertificate_) return {{"kind", "tls"}};
  if (s && s->unreachable) return {{"kind", "network"}};
  if (error == MPV_ERROR_UNKNOWN_FORMAT) return {{"kind", "media"}};
  if (error == MPV_ERROR_NOTHING_TO_PLAY || error == MPV_ERROR_UNSUPPORTED) return {{"kind", "player"}};
  return {{"kind", "network"}}; // mpv could not load it and nothing answered with an error: DNS, connection, timeout
}

/// mpv returns its log messages after the other events, so END_FILE can come before the error that explains it: the
/// end is reported once everything that waits was read.
void Player::drain() {
  bool ended = false;
  int endError = 0;
  const qint64 now = QDateTime::currentMSecsSinceEpoch();
  while (mpv_) {
    mpv_event *e = mpv_wait_event(mpv_, 0);
    if (!e || e->event_id == MPV_EVENT_NONE) break;
    const bool live = closing_.empty() && active_;
    switch (e->event_id) {
    case MPV_EVENT_PLAYBACK_RESTART:
      if (live) emit state(id_, QStringLiteral("playing"));
      break;
    case MPV_EVENT_COMMAND_REPLY:
      // A seek mpv refused restarts nothing: it is answered all the same.
      if (e->reply_userdata == SEEK_REPLY && e->error < 0 && live) emit state(id_, QStringLiteral("seekFailed"));
      break;
    case MPV_EVENT_END_FILE: {
      auto *end = static_cast<mpv_event_end_file *>(e->data);
      if (end->reason == MPV_END_FILE_REASON_REDIRECT) break; // a playlist entry follows
      if (live) {
        ended = true;
        endError = end->reason == MPV_END_FILE_REASON_ERROR ? end->error : 0;
      }
      active_ = false;
      break;
    }
    case MPV_EVENT_LOG_MESSAGE: {
      const QString text = QString::fromUtf8(static_cast<mpv_event_log_message *>(e->data)->text);
      const int at = text.indexOf(QLatin1String("HTTP error "));
      if (at >= 0) {
        bool ok = false;
        int code = text.mid(at + 11, 3).toInt(&ok);
        if (ok && live) {
          status_ = code;
          // HLS: FFmpeg moves on to the next segment after a refused one; here the first HTTP error ends it.
          if (hls_ && code >= 400) {
            fail(failureOf(0));
            closeThen([](bool) {});
          }
        }
      } else if (text.contains(QLatin1String("certificate"), Qt::CaseInsensitive))
        badCertificate_ = true;
      break;
    }
    case MPV_EVENT_PROPERTY_CHANGE: {
      auto *p = static_cast<mpv_event_property *>(e->data);
      const QByteArray name(p->name);
      // The lines the page draws: without a value (no track, or no line now) they are empty.
      if (live && (name == "sub-text" || name == "secondary-sub-text")) {
        const bool has = p->data && p->format == MPV_FORMAT_STRING;
        emit text(id_, name == "sub-text" ? 0 : 1, has ? QString::fromUtf8(*static_cast<char **>(p->data)) : QString());
        break;
      }
      if (!p->data || !live) break;
      // Live only, at most twice a second: what a seek can reach without a request (it changes with every packet).
      if (name == "demuxer-cache-state") {
        if (p->format == MPV_FORMAT_STRING && liveStream_ && now - lastCache_ >= 500) {
          lastCache_ = now;
          emit cache(id_, QString::fromUtf8(*static_cast<char **>(p->data)));
        }
        break;
      }
      if (name == "time-pos" && p->format == MPV_FORMAT_DOUBLE) {
        at_ = *static_cast<double *>(p->data);
        if (now - lastTime_ >= 250) {
          lastTime_ = now;
          emit time(id_, at_);
        }
      } else if (name == "duration" && p->format == MPV_FORMAT_DOUBLE)
        duration_ = *static_cast<double *>(p->data);
      else if (name == "pause" && p->format == MPV_FORMAT_FLAG)
        emit state(id_, *static_cast<int *>(p->data) ? QStringLiteral("paused") : QStringLiteral("resumed"));
      else if (name == "paused-for-cache" && p->format == MPV_FORMAT_FLAG)
        emit state(id_, *static_cast<int *>(p->data) ? QStringLiteral("buffering") : QStringLiteral("buffered"));
      else if (name == "track-list" && p->format == MPV_FORMAT_STRING)
        emit tracks(id_, QString::fromUtf8(*static_cast<char **>(p->data)));
      if (duration_ >= 0 && duration_ != sentDuration_ && now - lastDuration_ >= 250) {
        lastDuration_ = now;
        sentDuration_ = duration_;
        emit duration(id_, duration_);
      }
      break;
    }
    default:
      break;
    }
  }
  if (ended) {
    // mpv ends without an error when its input breaks off: HttpSource knows; for HLS, which FFmpeg reads itself (passing
    // over the segments it cannot get), a film that ends well before its length.
    const bool brokeOff = hls_ ? !liveStream_ && duration_ - at_ > 30 : input_ && input_->cut;
    if (endError || brokeOff) fail(failureOf(endError));
    else emit state(id_, QStringLiteral("ended"));
  }
  settle();
}
