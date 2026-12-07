package tv.monk.volume

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioManager
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.math.roundToInt

// The device's media volume (STREAM_MUSIC, the one its buttons set while a video plays), for the player's slide, as
// ARVIO's player: set without the system's indicator (the app draws the level), and followed while JavaScript watches.
class SystemVolumeModule : Module() {
  private val audio: AudioManager?
    get() = appContext.reactContext?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

  private var receiver: BroadcastReceiver? = null

  private fun level(a: AudioManager): Double =
    a.getStreamVolume(AudioManager.STREAM_MUSIC).toDouble() / a.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)

  override fun definition() = ModuleDefinition {
    Name("SystemVolume")
    Events("change")

    Function("get") { audio?.let { level(it) } ?: 1.0 }

    Function("set") { value: Double ->
      val a = audio ?: return@Function
      val max = a.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
      // A fixed-volume device (some TV boxes) ignores it; Do Not Disturb can refuse it.
      runCatching { a.setStreamVolume(AudioManager.STREAM_MUSIC, (value * max).roundToInt().coerceIn(0, max), 0) }
    }

    // The buttons, the notification shade, another app: the system says so with this (hidden) broadcast.
    OnStartObserving("change") {
      val context = appContext.reactContext ?: return@OnStartObserving
      val r = object : BroadcastReceiver() {
        override fun onReceive(c: Context?, intent: Intent?) {
          val stream = intent?.getIntExtra("android.media.EXTRA_VOLUME_STREAM_TYPE", -1) ?: return
          if (stream != AudioManager.STREAM_MUSIC && stream != -1) return
          val a = audio ?: return
          sendEvent("change", mapOf("level" to level(a)))
        }
      }
      val filter = IntentFilter("android.media.VOLUME_CHANGED_ACTION")
      if (Build.VERSION.SDK_INT >= 33) context.registerReceiver(r, filter, Context.RECEIVER_EXPORTED)
      else context.registerReceiver(r, filter)
      receiver = r
    }

    OnStopObserving("change") {
      receiver?.let { runCatching { appContext.reactContext?.unregisterReceiver(it) } }
      receiver = null
    }

    OnDestroy {
      receiver?.let { runCatching { appContext.reactContext?.unregisterReceiver(it) } }
      receiver = null
    }
  }
}
