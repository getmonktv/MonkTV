package tv.monk.pip

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Looper
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.SimpleBasePlayer
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaStyleNotificationHelper
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture

/**
 * What plays, for the system's own controls (the notification shade's media controls, the lock screen, headphones and
 * Bluetooth buttons): a media session over a player that only mirrors the app's (gate.ts SystemNow) and sends each press
 * back as the module's "command" (gate.ts SystemCommand), as the floating window's buttons do. Nothing plays through it.
 */
@UnstableApi
internal class NowPlaying(private val context: Context, private val send: (kind: String, by: Double) -> Unit) {
  private var now = Now()
  /** When `now` was told: the position moves on from there at `now.rate`. */
  private var told = SystemClock.elapsedRealtime()

  private fun position(): Long =
    (now.position * 1000).toLong() + ((SystemClock.elapsedRealtime() - told) * now.rate).toLong()

  private val player = object : SimpleBasePlayer(Looper.getMainLooper()) {
    override fun getState(): State {
      val on = now.title.isNotEmpty()
      val commands = Player.Commands.Builder().apply {
        if (on) addAll(Player.COMMAND_PLAY_PAUSE, Player.COMMAND_GET_CURRENT_MEDIA_ITEM, Player.COMMAND_GET_METADATA,
          Player.COMMAND_GET_TIMELINE)
        if (on && now.seekable) addAll(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM, Player.COMMAND_SEEK_BACK,
          Player.COMMAND_SEEK_FORWARD)
        if (on && now.next) add(Player.COMMAND_SEEK_TO_NEXT)
        if (on && now.previous) add(Player.COMMAND_SEEK_TO_PREVIOUS)
      }.build()
      val state = State.Builder().setAvailableCommands(commands)
      if (!on) return state.setPlaybackState(Player.STATE_IDLE).build()
      val live = now.duration <= 0
      val meta = MediaMetadata.Builder().setTitle(now.title).apply {
        if (now.subtitle.isNotEmpty()) setArtist(now.subtitle)
        if (now.artwork.isNotEmpty()) setArtworkUri(Uri.parse(now.artwork))
      }.build()
      val item = MediaItemData.Builder("now")
        .setMediaItem(MediaItem.Builder().setMediaId("now").setMediaMetadata(meta).build())
        .setMediaMetadata(meta)
        .setDurationUs(if (live) C.TIME_UNSET else (now.duration * 1_000_000).toLong())
        .setIsSeekable(now.seekable)
        .setIsDynamic(live)
        .build()
      val start = position()
      return state.setPlaylist(listOf(item))
        .setPlayWhenReady(!now.paused, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
        .setPlaybackState(Player.STATE_READY)
        .setContentPositionMs { if (now.rate > 0) position() else start }
        .setPlaybackParameters(PlaybackParameters(if (now.rate > 0) now.rate.toFloat() else 1f))
        .setSeekBackIncrementMs(10_000)
        .setSeekForwardIncrementMs(10_000)
        .build()
    }

    override fun handleSetPlayWhenReady(playWhenReady: Boolean): ListenableFuture<*> {
      send(if (playWhenReady) "play" else "pause", 0.0)
      return Futures.immediateVoidFuture()
    }

    override fun handleSeek(mediaItemIndex: Int, positionMs: Long, seekCommand: Int): ListenableFuture<*> {
      when (seekCommand) {
        Player.COMMAND_SEEK_TO_NEXT, Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM -> send("next", 0.0)
        Player.COMMAND_SEEK_TO_PREVIOUS, Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM -> send("previous", 0.0)
        // 10 s back or forward, or the bar dragged: a skip from where it is now.
        else -> send("skip", (positionMs - position()) / 1000.0)
      }
      return Futures.immediateVoidFuture()
    }

    fun changed() = invalidateState()
  }

  private val session = MediaSession.Builder(context, player).setId("monktv").build()

  fun update(n: Now) {
    now = n
    told = SystemClock.elapsedRealtime()
    player.changed()
    notifyShade()
  }

  /** The shade's media controls come from a media-style notification of the session (exempt from the notification
   *  permission); there only while something plays. */
  private fun notifyShade() {
    val manager = NotificationManagerCompat.from(context)
    if (now.title.isEmpty()) return manager.cancel(ID)
    if (Build.VERSION.SDK_INT >= 26) {
      context.getSystemService(NotificationManager::class.java)
        ?.createNotificationChannel(NotificationChannel(CHANNEL, "Playing", NotificationManager.IMPORTANCE_LOW))
    }
    val open = context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
      PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
    val n = NotificationCompat.Builder(context, CHANNEL)
      .setSmallIcon(context.applicationInfo.icon)
      .setContentTitle(now.title)
      .setContentText(now.subtitle)
      .setContentIntent(open)
      .setOngoing(!now.paused)
      .setSilent(true)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setStyle(MediaStyleNotificationHelper.MediaStyle(session))
      .build()
    runCatching { manager.notify(ID, n) }
  }

  fun release() {
    NotificationManagerCompat.from(context).cancel(ID)
    session.release()
    player.release()
  }

  private companion object {
    const val CHANNEL = "playing"
    const val ID = 7301
  }
}
