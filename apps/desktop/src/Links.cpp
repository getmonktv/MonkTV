#include "Links.h"

#include <QCoreApplication>
#include <QCryptographicHash>
#include <QDir>
#include <QFile>
#include <QFileOpenEvent>
#include <QLocalServer>
#include <QLocalSocket>
#include <QProcess>
#include <QSettings>
#include <QStandardPaths>
#include <utility>

static bool isLink(const QString &s) {
  return s.startsWith(QStringLiteral("stremio://"), Qt::CaseInsensitive) && s.size() <= 4096;
}

/// One name per user: the running copy listens on it.
static QString serverName() {
  const QByteArray data = QStandardPaths::writableLocation(QStandardPaths::AppDataLocation).toUtf8();
  return QStringLiteral("monktv-") + QString::fromLatin1(QCryptographicHash::hash(data, QCryptographicHash::Sha1).toHex().left(16));
}

bool Links::forward(const QStringList &args) {
  QLocalSocket socket;
  socket.connectToServer(serverName());
  if (!socket.waitForConnected(1000)) return false;
  for (const QString &a : args)
    if (isLink(a)) socket.write(a.toUtf8() + '\n');
  socket.flush();
  socket.waitForBytesWritten(1000);
  socket.disconnectFromServer();
  return true;
}

Links::Links(const QStringList &args, QObject *parent) : QObject(parent) {
  for (const QString &a : args.mid(1)) add(a);
  // macOS opens a link in the running app as a file-open event.
  QCoreApplication::instance()->installEventFilter(this);
  server_ = new QLocalServer(this);
  QLocalServer::removeServer(serverName()); // a socket left by a copy that crashed
  server_->listen(serverName());
  connect(server_, &QLocalServer::newConnection, this, [this] {
    while (QLocalSocket *s = server_->nextPendingConnection()) {
      connect(s, &QLocalSocket::disconnected, s, [this, s] {
        for (const QByteArray &line : s->readAll().split('\n')) add(QString::fromUtf8(line).trimmed());
        s->deleteLater();
      });
    }
  });
  claimScheme();
}

bool Links::eventFilter(QObject *object, QEvent *event) {
  if (event->type() == QEvent::FileOpen) add(static_cast<QFileOpenEvent *>(event)->url().toString());
  return QObject::eventFilter(object, event);
}

void Links::add(const QString &link) {
  if (!isLink(link) || pending_.size() >= 8) return;
  pending_.append(link);
  emit added();
}

QStringList Links::take() { return std::exchange(pending_, {}); }

/// Windows and Linux: the scheme opens this app, unless another app has it (the user's choice stays). macOS reads it
/// from Info.plist.
void Links::claimScheme() {
#if defined(Q_OS_WIN)
  QSettings scheme(QStringLiteral("HKEY_CURRENT_USER\\Software\\Classes\\stremio"), QSettings::NativeFormat);
  const QString now = scheme.value(QStringLiteral("shell/open/command/Default")).toString();
  if (!now.isEmpty() && !now.contains(QStringLiteral("MonkTV.exe"), Qt::CaseInsensitive)) return;
  const QString exe = QDir::toNativeSeparators(QCoreApplication::applicationFilePath());
  scheme.setValue(QStringLiteral("Default"), QStringLiteral("URL:Add-on install link"));
  scheme.setValue(QStringLiteral("URL Protocol"), QString());
  // Written again on every start: a portable app that moved still opens.
  scheme.setValue(QStringLiteral("shell/open/command/Default"), QStringLiteral("\"%1\" \"%2\"").arg(exe, QStringLiteral("%1")));
#elif !defined(Q_OS_MACOS)
  // The AppImage's own path; absent when the app runs from a build folder.
  const QString image = QString::fromLocal8Bit(qgetenv("APPIMAGE"));
  if (image.isEmpty()) return;
  static const QString entry = QStringLiteral("monktv-links.desktop");
  auto *query = new QProcess(this);
  connect(query, &QProcess::errorOccurred, query, &QObject::deleteLater);
  connect(query, &QProcess::finished, this, [this, query, image] {
    const QString now = QString::fromUtf8(query->readAllStandardOutput()).trimmed();
    query->deleteLater();
    if (!now.isEmpty() && now != entry) return;
    const QString dir = QStandardPaths::writableLocation(QStandardPaths::ApplicationsLocation);
    QDir().mkpath(dir);
    QFile file(dir + QLatin1Char('/') + entry);
    if (!file.open(QIODevice::WriteOnly | QIODevice::Truncate)) return;
    QString exec = image;
    exec.replace(QLatin1Char('\\'), QStringLiteral("\\\\")).replace(QLatin1Char('"'), QStringLiteral("\\\""));
    file.write(QStringLiteral("[Desktop Entry]\nType=Application\nName=MonkTV\nNoDisplay=true\nExec=\"%1\" %u\n"
                              "MimeType=x-scheme-handler/stremio;\n")
                   .arg(exec)
                   .toUtf8());
    file.close();
    QProcess::startDetached(QStringLiteral("xdg-mime"),
                            {QStringLiteral("default"), entry, QStringLiteral("x-scheme-handler/stremio")});
  });
  query->start(QStringLiteral("xdg-mime"), {QStringLiteral("query"), QStringLiteral("default"),
                                            QStringLiteral("x-scheme-handler/stremio")});
#endif
}
