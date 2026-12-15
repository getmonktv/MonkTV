// macOS parts of Frame.h: the end of the full-screen animation, a small window on every Space, and Now Playing.
#include "Frame.h"

#include <QWindow>
#import <AppKit/AppKit.h>
#import <MediaPlayer/MediaPlayer.h>

static NSWindow *nsWindow(QWindow *w) { return [(__bridge NSView *)reinterpret_cast<void *>(w->winId()) window]; }

void leaveFullScreen(QWindow *window, std::function<void()> done) {
  NSWindow *ns = nsWindow(window);
  if (!ns || !(ns.styleMask & NSWindowStyleMaskFullScreen)) {
    window->showNormal();
    done();
    return;
  }
  // Qt reports the window state at once; the window is a window only when AppKit says its animation ended.
  __block id token = [[NSNotificationCenter defaultCenter] addObserverForName:NSWindowDidExitFullScreenNotification
                                                                       object:ns
                                                                        queue:[NSOperationQueue mainQueue]
                                                                   usingBlock:^(NSNotification *) {
                                                                     [[NSNotificationCenter defaultCenter]
                                                                         removeObserver:token];
                                                                     token = nil; // the observer held this block
                                                                     done();
                                                                   }];
  window->showNormal();
}

void floatEverywhere(QWindow *window, bool on) {
  NSWindow *ns = nsWindow(window);
  if (!ns) return;
  const NSWindowCollectionBehavior everywhere =
      NSWindowCollectionBehaviorCanJoinAllSpaces | NSWindowCollectionBehaviorFullScreenAuxiliary;
  // Primary and Auxiliary exclude each other; Qt sets Primary again when the window gets its frame back.
  ns.collectionBehavior = on ? (ns.collectionBehavior & ~NSWindowCollectionBehaviorFullScreenPrimary) | everywhere
                             : ns.collectionBehavior & ~everywhere;
}

namespace {
std::function<void(const QString &, double)> pressed;
QVariantMap shown;
NSString *pictureUrl = @"";
MPMediaItemArtwork *picture = nil;

MPRemoteCommandHandlerStatus send(const QString &kind, double by = 0) {
  if (pressed) pressed(kind, by);
  return MPRemoteCommandHandlerStatusSuccess;
}

void listen() {
  MPRemoteCommandCenter *c = [MPRemoteCommandCenter sharedCommandCenter];
  [c.playCommand addTargetWithHandler:^(MPRemoteCommandEvent *) { return send("play"); }];
  [c.pauseCommand addTargetWithHandler:^(MPRemoteCommandEvent *) { return send("pause"); }];
  [c.togglePlayPauseCommand addTargetWithHandler:^(MPRemoteCommandEvent *) {
    return send(shown.value("rate").toDouble() > 0 ? "pause" : "play");
  }];
  c.skipForwardCommand.preferredIntervals = @[ @10 ];
  c.skipBackwardCommand.preferredIntervals = @[ @10 ];
  [c.skipForwardCommand addTargetWithHandler:^(MPRemoteCommandEvent *) { return send("skip", 10); }];
  [c.skipBackwardCommand addTargetWithHandler:^(MPRemoteCommandEvent *) { return send("skip", -10); }];
  [c.nextTrackCommand addTargetWithHandler:^(MPRemoteCommandEvent *) { return send("next"); }];
  [c.previousTrackCommand addTargetWithHandler:^(MPRemoteCommandEvent *) { return send("previous"); }];
  // The bar dragged to a time: a skip from where it is now (the position moves on at its rate since it was sent).
  [c.changePlaybackPositionCommand addTargetWithHandler:^(MPRemoteCommandEvent *e) {
    NSNumber *now = MPNowPlayingInfoCenter.defaultCenter.nowPlayingInfo[MPNowPlayingInfoPropertyElapsedPlaybackTime];
    double at = now ? now.doubleValue : shown.value("position").toDouble();
    return send("skip", static_cast<MPChangePlaybackPositionCommandEvent *>(e).positionTime - at);
  }];
}

void show();

/// The poster, fetched once per title (a catalogue's image, never the stream's server).
void load(NSString *url) {
  pictureUrl = url;
  picture = nil;
  NSURL *u = [NSURL URLWithString:url];
  if (!u || !([u.scheme isEqualToString:@"https"] || [u.scheme isEqualToString:@"http"])) return;
  [[NSURLSession.sharedSession dataTaskWithURL:u
                             completionHandler:^(NSData *data, NSURLResponse *, NSError *) {
                               NSImage *image = data ? [[NSImage alloc] initWithData:data] : nil;
                               if (!image) return;
                               dispatch_async(dispatch_get_main_queue(), ^{
                                 if (![pictureUrl isEqualToString:url]) return;
                                 picture = [[MPMediaItemArtwork alloc] initWithBoundsSize:image.size
                                                                           requestHandler:^(CGSize) { return image; }];
                                 show();
                               });
                             }] resume];
}

void show() {
  const QString title = shown.value("title").toString();
  const bool on = !title.isEmpty(), seekable = on && shown.value("seekable").toBool();
  MPRemoteCommandCenter *c = [MPRemoteCommandCenter sharedCommandCenter];
  c.playCommand.enabled = c.pauseCommand.enabled = c.togglePlayPauseCommand.enabled = on;
  c.skipForwardCommand.enabled = c.skipBackwardCommand.enabled = c.changePlaybackPositionCommand.enabled = seekable;
  c.nextTrackCommand.enabled = on && shown.value("next").toBool();
  c.previousTrackCommand.enabled = on && shown.value("previous").toBool();
  MPNowPlayingInfoCenter *center = MPNowPlayingInfoCenter.defaultCenter;
  if (!on) {
    center.nowPlayingInfo = nil;
    center.playbackState = MPNowPlayingPlaybackStateStopped;
    return;
  }
  const double rate = shown.value("rate").toDouble(), duration = shown.value("duration").toDouble();
  NSMutableDictionary *info = [@{
    MPMediaItemPropertyTitle : title.toNSString(),
    MPNowPlayingInfoPropertyElapsedPlaybackTime : @(shown.value("position").toDouble()),
    MPNowPlayingInfoPropertyPlaybackRate : @(rate),
    MPNowPlayingInfoPropertyIsLiveStream : @(duration <= 0),
  } mutableCopy];
  const QString subtitle = shown.value("subtitle").toString();
  if (!subtitle.isEmpty()) info[MPMediaItemPropertyArtist] = subtitle.toNSString();
  if (duration > 0) info[MPMediaItemPropertyPlaybackDuration] = @(duration);
  NSString *art = shown.value("artwork").toString().toNSString();
  if ([art isEqualToString:pictureUrl] && picture) info[MPMediaItemPropertyArtwork] = picture;
  center.nowPlayingInfo = info;
  center.playbackState = rate > 0 ? MPNowPlayingPlaybackStatePlaying : MPNowPlayingPlaybackStatePaused;
  if (![art isEqualToString:pictureUrl]) load(art);
}
} // namespace

void systemNowPlaying(QWindow *, const QVariantMap &now, std::function<void(const QString &kind, double by)> command) {
  if (!pressed) listen();
  pressed = std::move(command);
  shown = now;
  show();
}
