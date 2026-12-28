// Films kept on the computer, shown to the page as `downloads` on the web channel (packages/player/src/desktop): one
// file at a time, written as it comes to `downloads/<id>/part` in the app's data folder and renamed `file` once whole,
// so whatever ends it, the next request goes on from the byte reached.
#pragma once

#include <QElapsedTimer>
#include <QFile>
#include <QNetworkAccessManager>
#include <QObject>
#include <QStringList>
#include <QUrl>
#include <QVariantMap>

class QNetworkReply;

class Downloads : public QObject {
  Q_OBJECT

public:
  explicit Downloads(QObject *parent = nullptr) : QObject(parent) {}
  ~Downloads() override { stop(); }

  /// The path of a whole file this class saved, from the address url() gave; empty for any other address.
  static QString local(const QString &uri);

  /// Ends the one that runs. `job`: types.ts DownloadJob.
  Q_INVOKABLE void start(const QVariantMap &job);
  /// True: its connection is closed when this returns. No event follows.
  Q_INVOKABLE bool stop();
  /// Each `{ id, state: 'running' | 'part' | 'done', size }`.
  Q_INVOKABLE QVariantList files() const;
  Q_INVOKABLE void remove(const QStringList &ids);
  /// Empty when the file is not whole.
  Q_INVOKABLE QString url(const QString &id) const;
  Q_INVOKABLE double free() const;

signals:
  /// types.ts DownloadEvent.
  void event(const QVariantMap &e);

private:
  void request();
  void answered();
  void write();
  void finished();
  void again();
  void whole();
  void fail(const QString &reason);

  QString id_;
  QUrl url_;
  /// Where the last redirect led: the panel counts a connection for every redirect it hands out, so later requests go
  /// there, and the panel is asked again only when that address no longer serves the file.
  QUrl landed_, to_;
  QVariantMap headers_;
  /// One per file: ending it closes its connection.
  QNetworkAccessManager *net_ = nullptr;
  QNetworkReply *reply_ = nullptr;
  QFile part_;
  /// The answer is the file: its bytes are written.
  bool media_ = false;
  int redirects_ = 0;
  qint64 total_ = -1, gave_ = 0;
  QElapsedTimer told_;
};
