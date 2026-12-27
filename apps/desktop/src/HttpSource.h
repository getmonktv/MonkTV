// One progressive source, read with FFmpeg's HTTP client (the one mpv uses) through its public API: the desktop twin of
// packages/player/native/mpv-player/ios/HttpSource.swift. FFmpeg's own seek sends the new request while the old one is
// still open; here the old one is closed first (avio_closep returns once its socket is closed). Nothing is read ahead
// of mpv. mpv's demuxer threads call it, one at a time; cancel() and whenClosed() may come from any thread.
// XC_VM / Xtream Codes panels count a connection for every redirect they hand out: a file's later requests (index,
// seeks, resume) go where its first one landed; a failing target gets one fresh redirect.
// Servers close a film's connection halfway (a time limit, a pause, a full buffer that reads nothing for a while): the
// read goes on from the same byte on a new request, once the old one is closed.
#pragma once

#include <atomic>
#include <cstdint>
#include <functional>
#include <map>
#include <memory>
#include <mutex>
#include <optional>
#include <string>
#include <vector>

struct AVIOContext;

class HttpSource : public std::enable_shared_from_this<HttpSource> {
public:
  HttpSource(std::string url, std::map<std::string, std::string> headers, bool live, std::string format);
  ~HttpSource();

  /// Ends a connect or a read that waits. Nothing can be opened after it. Never blocks: a request sniff() opened that
  /// nobody took over closes on a thread of its own (owned by a shared_ptr).
  void cancel();
  /// Runs `done` (on the thread that closes, or at once) once no request of this source is open or can be.
  void whenClosed(std::function<void()> done);

  // mpv's stream callbacks.
  /// False when it was cancelled, was already opened once, or the server refuses it.
  bool open();
  int64_t read(char *out, uint64_t most);
  /// The next read opens the new request: several seeks in a row cost one.
  bool seek(int64_t to);
  /// -1 when unknown or live.
  int64_t length() const { return live_ || size_ < 0 ? -1 : size_; }
  void close();

  /// The whole answer (a playlist), up to `limit` bytes. Blocks: never on the main thread.
  std::optional<std::string> readAll(size_t limit);

  /// Opens and reads the answer's first `most` bytes (fewer if it ends), for a link that does not say its format. They
  /// stay the first bytes of the next open() (mpv's), which reuses this request, or of readAll(). False as open().
  /// Blocks: never on the main thread.
  bool sniff(size_t most);
  const std::string &head() const { return head_; }
  /// The answer's Content-Type.
  std::string contentType() const { return mime_; }

  /// The server answered with something that is not media of the format (a page, a placeholder video).
  std::atomic<bool> notMedia{false};
  /// An HTTP error: its status, 0 when FFmpeg does not tell it, -1 for none.
  std::atomic<int> httpStatus{-1};
  /// No answer at all: DNS, a refused connection, a timeout.
  std::atomic<bool> unreachable{false};
  /// The last read failed or stopped short of the file's size. mpv takes that for the end of the file. A read that works
  /// clears it: a refused look at the file's end does not count for a film that then plays through.
  std::atomic<bool> cut{false};
  /// Where the first answer came from, after redirects.
  std::string location() const;

private:
  bool connect();
  void disconnect();
  /// The request broke off before the end of the file: true once a new one goes on from the same byte.
  bool resumes();
  bool accepts(const std::string &contentType) const;
  std::string option(const char *name) const;
  void settle();

  const std::string url_;
  const std::map<std::string, std::string> headers_;
  const bool live_;
  const std::string format_;
  std::string target_;
  std::string location_;
  std::string mime_;
  /// The first bytes sniff() read, served before the rest of the same request; `headAt_` of them already were.
  std::string head_;
  size_t headAt_ = 0;
  /// sniff() opened the request: the next open() takes it over instead of asking again.
  bool sniffed_ = false;
  /// The target failed and the panel was asked again: one chance, and another after each drop resumed.
  bool refreshed_ = false;
  /// The server gives a part of the file when asked.
  bool ranges_ = false;
  /// What the open request gave so far. One that gave too little before it broke is not followed by another.
  int64_t given_ = 0;
  AVIOContext *io_ = nullptr;
  int64_t position_ = 0;
  int64_t size_ = -1;
  std::atomic<int> cancelled_{0};
  mutable std::mutex lock_;
  bool opened_ = false;
  bool closed_ = false;
  std::vector<std::function<void()>> waiting_;
};
