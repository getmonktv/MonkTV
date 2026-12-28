#include "Downloads.h"

#include <QDir>
#include <QNetworkReply>
#include <QRegularExpression>
#include <QStandardPaths>
#include <QStorageInfo>

/// Bytes a request gives before another goes on from there.
static constexpr qint64 ENOUGH = 65536;
static constexpr int TELL_MS = 1000, SILENT_MS = 30000, MAX_REDIRECTS = 10;

static QString root() {
  return QStandardPaths::writableLocation(QStandardPaths::AppDataLocation) + QStringLiteral("/downloads");
}

/// The page names the folders: letters and digits only, never a path.
static QString folder(const QString &id) {
  static const QRegularExpression valid(QStringLiteral("^[A-Za-z0-9_-]{1,64}$"));
  return valid.match(id).hasMatch() ? root() + QLatin1Char('/') + id : QString();
}

static QString in(const QString &id, const char *name) { return folder(id) + QLatin1Char('/') + QLatin1String(name); }

QString Downloads::local(const QString &uri) {
  const QUrl u(uri);
  if (!u.isLocalFile()) return {};
  const QString path = QDir::cleanPath(u.toLocalFile());
  return path.startsWith(QDir::cleanPath(root()) + QLatin1Char('/')) && QFile::exists(path) ? path : QString();
}

void Downloads::start(const QVariantMap &job) {
  stop();
  id_ = job.value(QStringLiteral("id")).toString();
  url_ = QUrl(job.value(QStringLiteral("url")).toString());
  headers_ = job.value(QStringLiteral("headers")).toMap();
  landed_ = QUrl();
  const QString scheme = url_.scheme().toLower();
  if (folder(id_).isEmpty() || (scheme != QLatin1String("http") && scheme != QLatin1String("https")))
    return fail(QStringLiteral("not-found"));
  if (QFile::exists(in(id_, "file"))) return whole();
  part_.setFileName(in(id_, "part"));
  if (!QDir().mkpath(folder(id_)) || !part_.open(QIODevice::ReadWrite)) return fail(QStringLiteral("no-space"));
  net_ = new QNetworkAccessManager(this);
  net_->setRedirectPolicy(QNetworkRequest::ManualRedirectPolicy);
  net_->setTransferTimeout(SILENT_MS);
  again();
}

bool Downloads::stop() {
  if (reply_) {
    reply_->disconnect(this);
    if (media_) part_.write(reply_->readAll());
    reply_->abort();
    reply_ = nullptr; // net_'s
  }
  if (net_) {
    // Waits for the connections' thread to close them. Deleted later: this may be a call from one of its signals.
    net_->clearConnectionCache();
    net_->deleteLater();
    net_ = nullptr;
  }
  media_ = false;
  part_.close();
  id_.clear();
  return true;
}

/// A new request, from the byte reached.
void Downloads::again() {
  to_ = landed_.isValid() ? landed_ : url_;
  redirects_ = 0;
  request();
}

void Downloads::request() {
  if (reply_) {
    reply_->disconnect(this);
    reply_->abort();
    reply_->deleteLater();
  }
  QNetworkRequest r(to_);
  r.setAttribute(QNetworkRequest::Http2AllowedAttribute, false);
  r.setAttribute(QNetworkRequest::CookieLoadControlAttribute, QNetworkRequest::Manual);
  const bool elsewhere = to_.host() != url_.host() || to_.port() != url_.port() || to_.scheme() != url_.scheme();
  r.setHeader(QNetworkRequest::UserAgentHeader, QStringLiteral("libmpv")); // the player's own
  static const QRegularExpression breaks(QStringLiteral("[\\r\\n]"));
  for (auto h = headers_.cbegin(); h != headers_.cend(); ++h)
    if (!elsewhere || h.key().compare(QLatin1String("authorization"), Qt::CaseInsensitive) != 0)
      r.setRawHeader(QString(h.key()).remove(breaks).toUtf8(), h.value().toString().remove(breaks).toUtf8());
  // The file's own bytes: a compressed answer has no use for Range.
  r.setRawHeader("Accept-Encoding", "identity");
  if (part_.size() > 0) r.setRawHeader("Range", "bytes=" + QByteArray::number(part_.size()) + '-');
  media_ = false;
  gave_ = 0;
  total_ = -1;
  reply_ = net_->get(r);
  // A slow disk slows the server down instead of filling the memory.
  reply_->setReadBufferSize(4 << 20);
  connect(reply_, &QNetworkReply::metaDataChanged, this, &Downloads::answered);
  connect(reply_, &QNetworkReply::readyRead, this, &Downloads::write);
  connect(reply_, &QNetworkReply::finished, this, &Downloads::finished);
}

void Downloads::answered() {
  const int status = reply_->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();
  if (media_ || (status != 200 && status != 206)) return;
  const QString type = reply_->header(QNetworkRequest::ContentTypeHeader).toString().toLower();
  static const QRegularExpression page(QStringLiteral("^(text/|image/|application/json)|mpegurl|dash\\+xml"));
  if (page.match(type).hasMatch()) return fail(QStringLiteral("not-a-file"));
  const qint64 from = status == 206 ? part_.size() : 0;
  const QVariant length = reply_->header(QNetworkRequest::ContentLengthHeader);
  total_ = length.isValid() ? from + length.toLongLong() : -1;
  // Another file under the same address: from the start.
  QFile size(in(id_, "size"));
  const qint64 known = size.open(QIODevice::ReadOnly) ? size.readAll().toLongLong() : -1;
  size.close();
  if (from > 0 && known > 0 && total_ >= 0 && known != total_) {
    part_.resize(0);
    return again();
  }
  if (total_ >= 0 && size.open(QIODevice::WriteOnly)) size.write(QByteArray::number(total_));
  if (from == 0) part_.resize(0);
  part_.seek(from);
  if (to_ != url_) landed_ = to_;
  media_ = true;
}

void Downloads::write() {
  if (!media_) return;
  const QByteArray bytes = reply_->readAll();
  if (part_.write(bytes) != bytes.size() || !part_.flush()) return fail(QStringLiteral("no-space"));
  gave_ += bytes.size();
  if (told_.isValid() && told_.elapsed() < TELL_MS) return;
  told_.start();
  QVariantMap e{{"id", id_}, {"type", "progress"}, {"received", double(part_.pos())}};
  if (total_ > 0) e.insert(QStringLiteral("total"), double(total_));
  emit event(e);
}

void Downloads::finished() {
  const int status = reply_->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();
  if (media_) {
    write();
    if (!reply_) return; // the disk is full
    const qint64 now = part_.size();
    // Without a length, a broken answer cannot be told from a whole one.
    const bool all = total_ >= 0 ? now >= total_ : reply_->error() == QNetworkReply::NoError;
    if (all && now == 0) return fail(QStringLiteral("not-a-file"));
    if (all) {
      media_ = false;
      part_.close();
      if (!part_.rename(in(id_, "file"))) return fail(QStringLiteral("no-space"));
      return whole();
    }
    // The connection broke (servers close a film's halfway): from the same byte, if it gave anything.
    return gave_ >= ENOUGH ? again() : fail(QStringLiteral("network"));
  }
  const QUrl next = reply_->attribute(QNetworkRequest::RedirectionTargetAttribute).toUrl();
  if (status >= 300 && status < 400 && next.isValid() && ++redirects_ <= MAX_REDIRECTS) {
    to_ = to_.resolved(next);
    const QString scheme = to_.scheme().toLower();
    if (scheme == QLatin1String("http") || scheme == QLatin1String("https")) return request();
  }
  if (status == 416 && part_.size() > 0) {
    // Nothing left to give, or another file now.
    if (reply_->rawHeader("Content-Range").split('/').last().toLongLong() == part_.size()) {
      part_.close();
      if (part_.rename(in(id_, "file"))) return whole();
      return fail(QStringLiteral("no-space"));
    }
    part_.resize(0);
    return again();
  }
  if (landed_.isValid()) {
    landed_ = QUrl();
    return again();
  }
  fail(status == 404 || status == 410    ? QStringLiteral("not-found")
       : status >= 400 && status < 500 ? QStringLiteral("refused")
                                       : QStringLiteral("network"));
}

void Downloads::whole() {
  const QString id = id_;
  stop();
  emit event({{"id", id}, {"type", "done"}, {"size", double(QFile(in(id, "file")).size())}});
}

void Downloads::fail(const QString &reason) {
  const QString id = id_;
  stop();
  emit event({{"id", id}, {"type", "failed"}, {"reason", reason}});
}

QVariantList Downloads::files() const {
  QVariantList all;
  for (const QString &id : QDir(root()).entryList(QDir::Dirs | QDir::NoDotAndDotDot)) {
    const QFile file(in(id, "file"));
    const bool done = file.exists();
    all.append(QVariantMap{{"id", id},
                           {"state", done ? "done" : id == id_ ? "running" : "part"},
                           {"size", double(done ? file.size() : QFile(in(id, "part")).size())}});
  }
  return all;
}

void Downloads::remove(const QStringList &ids) {
  if (ids.contains(id_)) stop();
  for (const QString &id : ids)
    if (const QString dir = folder(id); !dir.isEmpty()) QDir(dir).removeRecursively();
}

QString Downloads::url(const QString &id) const {
  const QString file = in(id, "file");
  return QFile::exists(file) ? QUrl::fromLocalFile(file).toString(QUrl::FullyEncoded) : QString();
}

double Downloads::free() const {
  QDir().mkpath(root());
  return double(QStorageInfo(root()).bytesAvailable());
}
