#include "HttpSource.h"

#include <algorithm>
#include <cctype>
#include <thread>

extern "C" {
#include <libavformat/avio.h>
#include <libavutil/dict.h>
#include <libavutil/error.h>
#include <libavutil/mem.h>
#include <libavutil/opt.h>
}

namespace {

std::string lower(std::string s) {
  std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c) { return char(std::tolower(c)); });
  return s;
}

std::string clean(const std::string &s) {
  std::string out;
  for (char c : s)
    if (c != '\r' && c != '\n') out += c;
  return out;
}

/// scheme://host:port, lower case.
std::string origin(const std::string &url) {
  auto scheme = url.find("://");
  if (scheme == std::string::npos) return url;
  auto end = url.find_first_of("/?#", scheme + 3);
  std::string host = url.substr(scheme + 3, end == std::string::npos ? std::string::npos : end - scheme - 3);
  auto at = host.rfind('@');
  if (at != std::string::npos) host = host.substr(at + 1);
  return lower(url.substr(0, scheme) + "://" + host);
}

/// FFmpeg's HTTP errors are FFERRTAG(0xF8, '4' or '5', digit or 'X', digit or 'X'). The status (0 for a 4xx it does
/// not name, 500 for any 5xx), or -1 for any other error.
int statusOf(int error) {
  auto v = uint32_t(-error);
  char a = char((v >> 8) & 0xFF), b = char((v >> 16) & 0xFF), c = char((v >> 24) & 0xFF);
  if ((v & 0xFF) != 0xF8 || (a != '4' && a != '5')) return -1;
  if (std::isdigit((unsigned char)b) && std::isdigit((unsigned char)c)) return (a - '0') * 100 + (b - '0') * 10 + (c - '0');
  return a == '5' ? 500 : 0;
}

/// A redirect target that no longer serves this file. 0 (a 4xx FFmpeg does not name, 410 among them) may be a limit:
/// not stale, so a 410 ends the film.
bool stale(int status) { return status < 0 || status == 401 || status == 403 || status == 404 || status >= 500; }

int interrupted(void *flag) { return static_cast<std::atomic<int> *>(flag)->load(); }

} // namespace

HttpSource::HttpSource(std::string url, std::map<std::string, std::string> headers, bool live, std::string format)
    : url_(std::move(url)), headers_(std::move(headers)), live_(live), format_(std::move(format)) {}

HttpSource::~HttpSource() { disconnect(); }

void HttpSource::cancel() {
  cancelled_ = 1;
  bool untaken;
  {
    std::lock_guard<std::mutex> g(lock_);
    if (!opened_) closed_ = true; // mpv has not opened it, and now cannot
    untaken = sniffed_;
    sniffed_ = false;
  }
  // The request sniff() opened and nobody took over: no reader will close it now.
  if (auto self = untaken ? weak_from_this().lock() : nullptr) std::thread([self] { self->close(); }).detach();
  settle();
}

void HttpSource::whenClosed(std::function<void()> done) {
  {
    std::lock_guard<std::mutex> g(lock_);
    waiting_.push_back(std::move(done));
  }
  settle();
}

void HttpSource::settle() {
  std::vector<std::function<void()>> all;
  {
    std::lock_guard<std::mutex> g(lock_);
    if (closed_) all.swap(waiting_);
  }
  for (auto &f : all) f();
}

bool HttpSource::open() {
  {
    std::lock_guard<std::mutex> g(lock_);
    if (sniffed_) {
      sniffed_ = false; // the request sniff() opened, taken over once
      if (!closed_ && !cancelled_) return true;
    } else if (opened_ || closed_ || cancelled_) {
      return false;
    } else {
      opened_ = true;
    }
  }
  if (!cancelled_ && connect()) return true;
  close(); // also a sniffed request whose source was closed or cancelled meanwhile
  return false;
}

int64_t HttpSource::read(char *out, uint64_t most) {
  if (cancelled_) return -1;
  if (headAt_ < head_.size()) {
    size_t n = std::min<size_t>(size_t(most), head_.size() - headAt_);
    std::copy_n(head_.data() + headAt_, n, out);
    headAt_ += n;
    return int64_t(n);
  }
  if (size_ >= 0 && position_ >= size_) return 0;
  if (!io_ && !connect()) {
    cut = cancelled_ == 0;
    return -1;
  }
  int want = int(std::min<uint64_t>(most, 1 << 30));
  int n;
  do n = avio_read_partial(io_, reinterpret_cast<unsigned char *>(out), want);
  while (n <= 0 && resumes());
  if (!io_) {
    cut = cancelled_ == 0;
    return -1;
  }
  if (n == 0 || n == AVERROR_EOF) {
    if (size_ >= 0) cut = true; // position_ < size_, above
    return 0;
  }
  if (n < 0) {
    cut = cancelled_ == 0;
    return -1;
  }
  position_ += n;
  given_ += n;
  cut = false;
  return n;
}

bool HttpSource::resumes() {
  constexpr int64_t enough = 65536;
  if (cancelled_ || !ranges_ || size_ < 0 || given_ < enough) return false;
  refreshed_ = false;
  return connect();
}

bool HttpSource::seek(int64_t to) {
  if (live_ || to < 0 || cancelled_) return false;
  if (to == position_ - int64_t(head_.size() - headAt_)) return true;
  head_.clear();
  headAt_ = 0;
  disconnect();
  position_ = to;
  return true;
}

bool HttpSource::sniff(size_t most) {
  if (!open()) return false;
  std::vector<char> buffer(most);
  size_t got = 0;
  while (got < most) {
    int64_t n = read(buffer.data() + got, most - got);
    if (n < 0) {
      close();
      return false;
    }
    if (n == 0) break;
    got += size_t(n);
  }
  head_.assign(buffer.data(), got);
  headAt_ = 0;
  {
    // cancel() sets cancelled_ before it looks at sniffed_: one of the two closes the request.
    std::lock_guard<std::mutex> g(lock_);
    if (!cancelled_) {
      sniffed_ = true;
      return true;
    }
  }
  close();
  return false;
}

std::optional<std::string> HttpSource::readAll(size_t limit) {
  if (!open()) return std::nullopt;
  std::string data;
  std::vector<char> buffer(65536);
  std::optional<std::string> result;
  while (data.size() <= limit) {
    int64_t n = read(buffer.data(), buffer.size());
    if (n < 0) break;
    if (n == 0) {
      result = data;
      break;
    }
    data.append(buffer.data(), size_t(n));
  }
  close();
  return result;
}

void HttpSource::close() {
  disconnect();
  {
    std::lock_guard<std::mutex> g(lock_);
    closed_ = true;
  }
  settle();
}

std::string HttpSource::location() const {
  std::lock_guard<std::mutex> g(lock_);
  return location_;
}

std::string HttpSource::option(const char *name) const {
  uint8_t *value = nullptr;
  if (!io_ || av_opt_get(io_, name, AV_OPT_SEARCH_CHILDREN, &value) < 0 || !value) return {};
  std::string v(reinterpret_cast<char *>(value));
  av_free(value);
  return v;
}

/// Same rule as the app's (gate.ts notMedia): no page, JSON or image, no text but a playlist, and no other video in
/// place of a TS stream.
bool HttpSource::accepts(const std::string &contentType) const {
  std::string ct = lower(contentType.substr(0, contentType.find(';')));
  ct.erase(0, ct.find_first_not_of(' '));
  ct.erase(ct.find_last_not_of(' ') + 1);
  if (ct.rfind("text/html", 0) == 0 || ct.rfind("application/json", 0) == 0 || ct.rfind("image/", 0) == 0) return false;
  // A link that does not say its format may answer with a playlist as text/plain: the app reads it (Player::sniff).
  if (ct.rfind("text/", 0) == 0 && format_ != "hls" && format_ != "other") return false;
  return !(format_ == "ts" && (ct == "video/mp4" || ct == "video/webm" || ct == "video/x-matroska"));
}

void HttpSource::disconnect() {
  if (io_) avio_closep(&io_);
}

bool HttpSource::connect() {
  disconnect();
  given_ = 0;
  const std::string &to = target_.empty() ? url_ : target_;
  AVDictionary *options = nullptr;
  std::string lines;
  // Credentials meant for the panel never go to the target's origin on the later requests. The first request's own
  // redirects are FFmpeg's, which sends every header there too: its public API cannot stop at a redirect.
  bool elsewhere = !target_.empty() && origin(target_) != origin(url_);
  for (const auto &[name, value] : headers_) {
    std::string n = lower(name);
    if (n == "user-agent") av_dict_set(&options, "user_agent", clean(value).c_str(), 0);
    else if (!(elsewhere && n == "authorization")) lines += clean(name) + ": " + clean(value) + "\r\n";
  }
  if (!lines.empty()) av_dict_set(&options, "headers", lines.c_str(), 0);
  if (live_) av_dict_set(&options, "seekable", "0", 0); // no Range header
  else if (position_ > 0) av_dict_set_int(&options, "offset", position_, 0);
  av_dict_set(&options, "rw_timeout", "15000000", 0); // microseconds
  av_dict_set(&options, "reconnect", "0", 0);         // reconnects belong to the app
  av_dict_set(&options, "tls_verify", "1", 0);
  // A redirect never leads to a local file or another protocol.
  av_dict_set(&options, "protocol_whitelist", "http,https,tls,tcp,httpproxy", 0);
  AVIOInterruptCB stop{interrupted, &cancelled_};
  int result = avio_open2(&io_, to.c_str(), AVIO_FLAG_READ, &stop, &options);
  av_dict_free(&options);
  if (result < 0) {
    io_ = nullptr;
    if (cancelled_) return false;
    int status = statusOf(result);
    // The target's token may have run out: the panel gets one chance to hand out a fresh one.
    if (!target_.empty() && !refreshed_ && stale(status)) {
      target_.clear();
      refreshed_ = true;
      return connect();
    }
    httpStatus = status;
    unreachable = status < 0;
    return false;
  }
  std::string at = option("location");
  {
    std::lock_guard<std::mutex> g(lock_);
    if (location_.empty()) location_ = at;
  }
  if (!live_ && target_.empty() && !at.empty() && at != url_) target_ = at;
  mime_ = option("mime_type");
  if (!accepts(mime_)) {
    notMedia = true;
    disconnect();
    return false;
  }
  if (!live_ && size_ < 0) {
    size_ = avio_size(io_);
    ranges_ = io_->seekable != 0;
  }
  return true;
}
