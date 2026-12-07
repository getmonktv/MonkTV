// macOS parts of Frame.h: the end of the full-screen animation, and a small window on every Space.
#include "Frame.h"

#include <QWindow>
#import <AppKit/AppKit.h>

static NSWindow *nsWindow(QWindow *w) { return [reinterpret_cast<NSView *>(w->winId()) window]; }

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
