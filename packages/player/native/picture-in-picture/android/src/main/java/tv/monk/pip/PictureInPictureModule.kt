package tv.monk.pip

import android.app.Activity
import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.drawable.Icon
import android.os.Build
import android.util.Rational
import androidx.core.app.OnPictureInPictureModeChangedProvider
import androidx.core.app.OnUserLeaveHintProvider
import androidx.core.app.PictureInPictureModeChangedInfo
import androidx.core.util.Consumer
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

/** What the player says (gate.ts SystemNow). */
class Now : Record {
  @Field var auto: Boolean = false
  @Field var paused: Boolean = false
  @Field var seekable: Boolean = false
  @Field var next: Boolean = false
  @Field var previous: Boolean = false
  @Field var title: String = ""
  @Field var subtitle: String = ""
  @Field var artwork: String = ""
  @Field var position: Double = 0.0
  @Field var duration: Double = 0.0
  @Field var rate: Double = 0.0
}

// The activity's own picture in picture: the window has the video's shape, floats by itself when the user leaves the
// app while a stream plays (setAutoEnterEnabled on Android 12+, onUserLeaveHint before), and has the player's buttons
// (RemoteActions: 10 s back, play/pause, 10 s forward over a title, the next episode). The stream is the same:
// react-native-video moves its picture over the whole activity while it floats (its own listener) and plays on. Closing
// the window stops the activity (it is CREATED when the mode ends), coming back from it resumes it.
class PictureInPictureModule : Module() {
  private var now = Now()
  private var aspect: Rational? = null
  private var attached: Activity? = null
  private var receiver: BroadcastReceiver? = null
  /** The system's media controls (NowPlaying.kt). */
  private var playing: NowPlaying? = null

  private val modeChanged = Consumer<PictureInPictureModeChangedInfo> { info ->
    val a = attached
    // Closed with its ✕: the activity was stopped first. Brought back: it is started and resumes at once.
    val restored = !info.isInPictureInPictureMode &&
      (a as? LifecycleOwner)?.lifecycle?.currentState?.isAtLeast(Lifecycle.State.STARTED) == true
    sendEvent("pip", mapOf("on" to info.isInPictureInPictureMode, "restored" to restored))
  }

  /** Before Android 12 the system cannot float it by itself: the user leaving the app does it here. */
  private val leaveHint = Runnable { if (now.auto && Build.VERSION.SDK_INT < 31) enter() }

  private fun activity(): Activity? = appContext.currentActivity

  private fun supported(a: Activity): Boolean =
    Build.VERSION.SDK_INT >= 26 && a.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)

  /** Follows the activity's mode once (the activity outlives the player). */
  private fun attach(a: Activity) {
    if (attached === a) return
    detach()
    attached = a
    (a as? OnPictureInPictureModeChangedProvider)?.addOnPictureInPictureModeChangedListener(modeChanged)
    (a as? OnUserLeaveHintProvider)?.addOnUserLeaveHintListener(leaveHint)
  }

  private fun detach() {
    val a = attached ?: return
    (a as? OnPictureInPictureModeChangedProvider)?.removeOnPictureInPictureModeChangedListener(modeChanged)
    (a as? OnUserLeaveHintProvider)?.removeOnUserLeaveHintListener(leaveHint)
    attached = null
  }

  private fun action(c: Context, code: Int, icon: Int, title: String, kind: String, by: Int = 0): RemoteAction {
    val intent = Intent(ACTION).setPackage(c.packageName).putExtra("kind", kind).putExtra("by", by)
    val pending = PendingIntent.getBroadcast(c, code, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    return RemoteAction(Icon.createWithResource(c, icon), title, title, pending)
  }

  /** As many as the system shows (3 on most phones), the most useful first: play/pause, the next episode, 10 s back,
   *  10 s forward; shown in the player's order. */
  private fun actions(a: Activity): List<RemoteAction> {
    if (Build.VERSION.SDK_INT < 26) return emptyList()
    val play = if (now.paused) action(a, 1, android.R.drawable.ic_media_play, "Play", "play")
    else action(a, 2, android.R.drawable.ic_media_pause, "Pause", "pause")
    val back = if (now.seekable) action(a, 3, android.R.drawable.ic_media_rew, "Back 10 seconds", "skip", -10) else null
    val forward = if (now.seekable) action(a, 4, android.R.drawable.ic_media_ff, "Forward 10 seconds", "skip", 10) else null
    val next = if (now.next) action(a, 5, android.R.drawable.ic_media_next, "Next episode", "next") else null
    val max = a.maxNumPictureInPictureActions
    val kept = listOfNotNull(play, next, back, forward).take(max).toSet()
    return listOfNotNull(back, play, forward, next).filter { it in kept }
  }

  private fun params(a: Activity): PictureInPictureParams {
    val b = PictureInPictureParams.Builder().setActions(actions(a))
    aspect?.let { b.setAspectRatio(it) }
    if (Build.VERSION.SDK_INT >= 31) b.setAutoEnterEnabled(now.auto).setSeamlessResizeEnabled(true)
    return b.build()
  }

  /** The window's parameters, for the next time it floats (and the one floating now). */
  private fun apply() {
    val a = activity() ?: return
    if (!supported(a)) return
    attach(a)
    runCatching { a.setPictureInPictureParams(params(a)) }
  }

  private fun enter(): Boolean {
    val a = activity() ?: return false
    if (!supported(a)) return false
    attach(a)
    if (a.isInPictureInPictureMode) return true
    return runCatching { a.enterPictureInPictureMode(params(a)) }.getOrDefault(false)
  }

  override fun definition() = ModuleDefinition {
    Name("PictureInPicture")
    Events("pip", "command")

    Function("floating") { activity()?.isInPictureInPictureMode == true }

    AsyncFunction("setPip") { on: Boolean ->
      if (on) return@AsyncFunction enter()
      val a = activity() ?: return@AsyncFunction false
      if (!a.isInPictureInPictureMode) return@AsyncFunction false
      // Android has no call that brings a floating activity back: it is started again, at the front of its task.
      a.packageManager.getLaunchIntentForPackage(a.packageName)?.let {
        it.addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT or Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { a.startActivity(it) }
      }
      a.isInPictureInPictureMode
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("update") { n: Now ->
      now = n
      apply()
      // Made on the main thread, the session player's, once something plays.
      if (playing == null && n.title.isNotEmpty()) {
        val c = appContext.reactContext ?: return@AsyncFunction
        playing = NowPlaying(c) { kind, by -> sendEvent("command", mapOf("kind" to kind, "by" to by)) }
      }
      playing?.update(n)
    }.runOnQueue(Queues.MAIN)

    /** The video's shape: Android keeps a floating window between 2.39:1 and 1:2.39. */
    AsyncFunction("aspect") { width: Int, height: Int ->
      if (width <= 0 || height <= 0) return@AsyncFunction
      val r = width.toFloat() / height
      aspect = when {
        r > 2.39f -> Rational(239, 100)
        r < 1 / 2.39f -> Rational(100, 239)
        else -> Rational(width, height)
      }
      apply()
    }.runOnQueue(Queues.MAIN)

    OnCreate {
      val c = appContext.reactContext ?: return@OnCreate
      val r = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
          val kind = intent?.getStringExtra("kind") ?: return
          sendEvent("command", mapOf("kind" to kind, "by" to intent.getIntExtra("by", 0)))
        }
      }
      val filter = IntentFilter(ACTION)
      if (Build.VERSION.SDK_INT >= 33) c.registerReceiver(r, filter, Context.RECEIVER_NOT_EXPORTED)
      else c.registerReceiver(r, filter)
      receiver = r
    }

    OnActivityEntersForeground { activity()?.let { if (supported(it)) attach(it) } }

    OnDestroy {
      playing?.let { p -> android.os.Handler(android.os.Looper.getMainLooper()).post { p.release() } }
      playing = null
      detach()
      receiver?.let { runCatching { appContext.reactContext?.unregisterReceiver(it) } }
      receiver = null
    }
  }

  private companion object {
    const val ACTION = "tv.monk.pip.COMMAND"
  }
}
