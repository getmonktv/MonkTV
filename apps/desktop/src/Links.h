// Add-on install links (stremio://) the system opens the app with, shown to the page as `links` on the web channel
// (packages/platform/src/desktop.ts onAddonLink). macOS hands them to the running app (Info.plist.in); Windows and
// Linux start the app with the link as an argument, and a second copy passes it to the first one and quits. Windows
// and Linux register the scheme for the app when no other app has it.
#pragma once

#include <QObject>
#include <QStringList>

class QLocalServer;

class Links : public QObject {
  Q_OBJECT

public:
  /// `args`: the app's arguments, links among them taken.
  explicit Links(const QStringList &args, QObject *parent = nullptr);
  /// A second copy: hands its links to the running one. False when none answers.
  static bool forward(const QStringList &args);

  /// The links not taken yet, once each.
  Q_INVOKABLE QStringList take();

signals:
  /// A link came: take() has it.
  void added();

protected:
  bool eventFilter(QObject *object, QEvent *event) override;

private:
  void add(const QString &link);
  void claimScheme();

  QStringList pending_;
  QLocalServer *server_ = nullptr;
};
