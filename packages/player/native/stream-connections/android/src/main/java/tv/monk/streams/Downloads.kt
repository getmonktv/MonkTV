package tv.monk.streams

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.StatFs
import android.os.SystemClock
import androidx.annotation.OptIn
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.core.os.bundleOf
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import com.facebook.react.modules.network.OkHttpClientProvider
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.cancel
import okhttp3.Call
import okhttp3.ConnectionPool
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.Request
import okhttp3.Response

/** Bytes a request gives before another goes on from there. */
private const val ENOUGH = 65_536L
private const val STOP_MAX_MS = 5_000L
private const val TELL_MS = 1_000L
/** The service outlives a file for this long: the app may not start another while it is not on screen. */
private const val NEXT_MS = 20_000L

class DownloadJob : Record {
  @Field val id: String = ""
  @Field val url: String = ""
  @Field val headers: Map<String, String> = emptyMap()
  @Field val name: String = ""
  @Field val mobileData: Boolean = false
}

/** Why a file was not saved, as types.ts DownloadFailure. */
private class Refused(val reason: String) : Exception(reason)

/**
 * Films kept on the device (src/native/downloads.ts): one file at a time, written as it comes to `downloads/<id>/part`
 * (outside backups) and renamed `file` once whole, so whatever ends it, the next request goes on from the byte reached.
 * On its own thread and its own connections: closing them is what frees the provider's. [DownloadService] keeps the
 * process going while the app is not on screen.
 */
@OptIn(UnstableApi::class)
internal object Downloads {
  var emit: ((Bundle) -> Unit)? = null
  var react: ReactContext? = null

  private class Run(val job: DownloadJob) {
    @Volatile var stopped = false
    @Volatile var call: Call? = null
    val ended = CountDownLatch(1)
  }

  @Volatile private var run: Run? = null

  private fun root(context: Context) = File(context.noBackupFilesDir, "downloads")
  private fun folder(context: Context, id: String) = File(root(context), id)

  val running: String? get() = run?.job?.name

  fun start(context: Context, job: DownloadJob) {
    stop()
    val r = Run(job)
    run = r
    DownloadService.show(context, job.name)
    Thread({
      val wake = context.getSystemService(PowerManager::class.java)
        ?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "monktv:download")?.apply { setReferenceCounted(false) }
      var end: Bundle? = null
      try {
        wake?.acquire(24 * 3600 * 1000L)
        val size = save(context, r)
        end = bundleOf("id" to job.id, "type" to "done", "size" to size.toDouble())
      } catch (e: Exception) {
        val reason = when {
          e is Refused -> e.reason
          e.message?.contains("ENOSPC") == true || e.cause?.message?.contains("ENOSPC") == true -> "no-space"
          else -> "network"
        }
        end = bundleOf("id" to job.id, "type" to "failed", "reason" to reason)
      } finally {
        wake?.release()
        if (run === r) run = null
        r.ended.countDown()
        DownloadService.idle(context, if (r.stopped) 0 else NEXT_MS)
        if (!r.stopped) end?.let { emit?.invoke(it) }
      }
    }, "monktv-download").apply { isDaemon = true }.start()
  }

  /** Blocks until its connections are closed: true, or false when that takes too long. Never on the main thread. */
  fun stop(): Boolean {
    val r = run ?: return true
    r.stopped = true
    r.call?.cancel()
    return r.ended.await(STOP_MAX_MS, TimeUnit.MILLISECONDS)
  }

  fun files(context: Context): List<Bundle> = (root(context).listFiles() ?: emptyArray()).map { dir ->
    val whole = File(dir, "file")
    bundleOf(
      "id" to dir.name,
      "state" to if (whole.exists()) "done" else if (run?.job?.id == dir.name) "running" else "part",
      "size" to (if (whole.exists()) whole else File(dir, "part")).length().toDouble()
    )
  }

  fun remove(context: Context, ids: List<String>) {
    if (run?.job?.id in ids) stop()
    ids.forEach { folder(context, it).deleteRecursively() }
  }

  fun url(context: Context, id: String): String? =
    File(folder(context, id), "file").takeIf { it.exists() }?.let { Uri.fromFile(it).toString() }

  fun free(context: Context): Double = StatFs(context.noBackupFilesDir.path).availableBytes.toDouble()

  /** True when the device is online and may use this connection for `job`. */
  private fun allowed(context: Context, job: DownloadJob): Boolean {
    val m = context.getSystemService(ConnectivityManager::class.java) ?: return true
    val c = m.getNetworkCapabilities(m.activeNetwork ?: return false) ?: return false
    return job.mobileData || !c.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)
  }

  private fun save(context: Context, r: Run): Long {
    val dir = folder(context, r.job.id)
    val whole = File(dir, "file")
    if (whole.exists()) return whole.length()
    if (!dir.isDirectory && !dir.mkdirs()) throw Refused("no-space")
    val part = File(dir, "part")
    val url = r.job.url.toHttpUrlOrNull() ?: throw Refused("not-found")
    // The panel counts a connection for every redirect it hands out: later requests go where the first one landed, and
    // the panel is asked again only when that address no longer serves the file.
    var landed: HttpUrl? = null
    val pool = ConnectionPool()
    val client = OkHttpClientProvider.getOkHttpClient().newBuilder()
      .connectionPool(pool)
      .retryOnConnectionFailure(false)
      .connectTimeout(15, TimeUnit.SECONDS)
      .readTimeout(30, TimeUnit.SECONDS)
      .callTimeout(0, TimeUnit.SECONDS)
      .build()
    try {
      while (true) {
        if (!allowed(context, r.job)) throw Refused("network")
        val at = part.length()
        val to = landed ?: url
        val request = Request.Builder().url(to).apply {
          r.job.headers.forEach { (k, v) ->
            val elsewhere = to.host != url.host || to.port != url.port || to.scheme != url.scheme
            if (!(elsewhere && k.equals("Authorization", ignoreCase = true))) header(k, v)
          }
          if (r.job.headers.keys.none { it.equals("User-Agent", ignoreCase = true) }) {
            header("User-Agent", Util.getUserAgent(context, context.packageName))
          }
          if (at > 0) header("Range", "bytes=$at-")
          // The file's own bytes: a compressed answer has no use for Range.
          header("Accept-Encoding", "identity")
        }.build()
        val call = client.newCall(request)
        r.call = call
        if (r.stopped) throw IOException("stopped")
        var gave = 0L
        val answer = try { call.execute() } catch (e: IOException) {
          if (r.stopped || landed == null) throw e
          landed = null
          continue
        }
        answer.use { res ->
          if (!res.isSuccessful) {
            if (res.code == 416 && at > 0) {
              // Nothing left to give, or another file now.
              if (at == sizeIn(res)) return finish(part, whole)
              part.delete()
              gave = ENOUGH
              return@use
            }
            if (landed != null) {
              landed = null
              gave = ENOUGH
              return@use
            }
            throw Refused(when (res.code) {
              404, 410 -> "not-found"
              in 400..499 -> "refused"
              else -> "network"
            })
          }
          val type = res.header("Content-Type").orEmpty().lowercase()
          if (type.startsWith("text/") || type.startsWith("application/json") || type.startsWith("image/") ||
            type.contains("mpegurl") || type.contains("dash+xml")) throw Refused("not-a-file")
          if (res.request.url != url) landed = res.request.url
          val from = if (res.code == 206) at else 0L
          val length = res.body?.contentLength() ?: -1L
          val total = if (length >= 0) from + length else -1L
          // Another file under the same address: from the start.
          val before = File(dir, "size")
          val known = if (before.exists()) before.readText().toLongOrNull() else null
          if (from > 0 && known != null && total >= 0 && known != total) {
            part.delete()
            gave = ENOUGH
            return@use
          }
          if (total >= 0) before.writeText(total.toString())
          gave = copy(context, r, res, part, from, total)
          val now = part.length()
          if (now == 0L) throw Refused("not-a-file")
          if (total < 0 || now >= total) return finish(part, whole)
        }
        if (r.stopped) throw IOException("stopped")
        // The connection broke (servers close a film's halfway): from the same byte, if it gave anything.
        if (gave < ENOUGH) throw Refused("network")
      }
    } finally {
      r.call = null
      pool.evictAll()
    }
  }

  private fun sizeIn(res: Response): Long = res.header("Content-Range")?.substringAfter('/')?.toLongOrNull() ?: -1L

  private fun finish(part: File, whole: File): Long {
    if (!part.renameTo(whole)) throw Refused("no-space")
    return whole.length()
  }

  /** Writes the answer from `from` on; returns what it gave. A read that breaks off ends it, a write that fails throws. */
  private fun copy(context: Context, r: Run, res: Response, part: File, from: Long, total: Long): Long {
    val input = res.body?.byteStream() ?: return 0
    val buffer = ByteArray(128 * 1024)
    var gave = 0L
    var told = 0L
    FileOutputStream(part, from > 0).use { out ->
      while (!r.stopped) {
        val n = try { input.read(buffer) } catch (e: IOException) {
          // Without a length, a broken answer cannot be told from a whole one.
          if (total < 0) throw e
          break
        }
        if (n < 0) break
        out.write(buffer, 0, n)
        gave += n
        val now = SystemClock.elapsedRealtime()
        if (now - told >= TELL_MS) {
          told = now
          val received = (from + gave).toDouble()
          emit?.invoke(
            if (total > 0) bundleOf("id" to r.job.id, "type" to "progress", "received" to received, "total" to total.toDouble())
            else bundleOf("id" to r.job.id, "type" to "progress", "received" to received)
          )
          DownloadService.progress(context, r.job.name, from + gave, total)
        }
      }
    }
    if (r.stopped) throw IOException("stopped")
    return gave
  }
}

/** Keeps the process and its network while a file is saved and the app is not on screen, and says so. */
class DownloadService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val n = notification(this, intent?.getStringExtra("name") ?: Downloads.running ?: "", 0, 0)
    try {
      if (Build.VERSION.SDK_INT >= 29) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
      else startForeground(ID, n)
    } catch (_: Exception) {
      // Not allowed now (Android 12+ from the background, 15's six hours a day): the file goes on while the app lives.
      stopSelf()
    }
    return START_NOT_STICKY
  }

  /** Android 15: six hours a day. */
  override fun onTimeout(startId: Int, fgsType: Int) = stopSelf()

  companion object {
    private const val ID = 7302
    private const val CHANNEL = "downloads"
    private val main = Handler(Looper.getMainLooper())
    private var ending: Runnable? = null
    /** Only main: whether it was started. */
    private var on = false
    /** Only main: the task that keeps JavaScript's timers going, and the context it runs in. */
    private var task: Pair<ReactContext, Int>? = null

    /** React Native stops them while the app is not on screen, and the next file is chosen in JavaScript. */
    private fun keepTimers() {
      val react = Downloads.react ?: return
      if (task?.first === react) return
      val config = HeadlessJsTaskConfig("downloads", Arguments.createMap(), 0, true)
      task = react to HeadlessJsTaskContext.getInstance(react).startTask(config)
    }
    private fun letTimers() {
      task?.let { (react, id) -> HeadlessJsTaskContext.getInstance(react).finishTask(id) }
      task = null
    }

    fun show(context: Context, name: String) = main.post {
      ending?.let(main::removeCallbacks)
      ending = null
      keepTimers()
      if (on) return@post notify(context, name, 0, 0)
      try {
        ContextCompat.startForegroundService(context, Intent(context, DownloadService::class.java).putExtra("name", name))
        on = true
      } catch (_: Exception) {
        // From the background it may not start (Android 12+).
      }
    }

    /** The file ended: the service goes in `after` ms, unless another starts. */
    fun idle(context: Context, after: Long) = main.post {
      ending?.let(main::removeCallbacks)
      ending = Runnable {
        ending = null
        letTimers()
        on = false
        context.stopService(Intent(context, DownloadService::class.java))
      }.also { main.postDelayed(it, after) }
    }

    fun progress(context: Context, name: String, received: Long, total: Long) = main.post {
      if (on) notify(context, name, received, total)
    }

    private fun notify(context: Context, name: String, received: Long, total: Long) {
      try {
        context.getSystemService(NotificationManager::class.java)?.notify(ID, notification(context, name, received, total))
      } catch (_: SecurityException) {}
    }

    private fun notification(context: Context, name: String, received: Long, total: Long): Notification {
      if (Build.VERSION.SDK_INT >= 26) {
        context.getSystemService(NotificationManager::class.java)
          ?.createNotificationChannel(NotificationChannel(CHANNEL, "Download", NotificationManager.IMPORTANCE_LOW))
      }
      val open = context.packageManager.getLaunchIntentForPackage(context.packageName)
      val percent = if (total > 0) (received * 100 / total).toInt() else 0
      return NotificationCompat.Builder(context, CHANNEL)
        .setSmallIcon(android.R.drawable.stat_sys_download)
        .setContentTitle(name)
        .apply { if (total > 0) setContentText("$percent%") }
        .setProgress(100, percent, total <= 0)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setSilent(true)
        .setCategory(NotificationCompat.CATEGORY_PROGRESS)
        .apply { if (open != null) setContentIntent(PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE)) }
        .build()
    }
  }
}

class DownloadsModule : Module() {
  private val waits = CoroutineScope(Dispatchers.IO)
  private val context: Context
    get() = (appContext.reactContext ?: throw Exceptions.ReactContextLost()).applicationContext

  override fun definition() = ModuleDefinition {
    Name("Downloads")
    Events("download")
    OnCreate {
      Downloads.emit = { sendEvent("download", it) }
      Downloads.react = appContext.reactContext as? ReactContext
    }
    OnDestroy {
      Downloads.emit = null
      Downloads.react = null
      waits.cancel()
    }
    AsyncFunction("start") { job: DownloadJob -> Downloads.start(context, job) }.runOnQueue(waits)
    AsyncFunction("stop") { Downloads.stop() }.runOnQueue(waits)
    AsyncFunction("files") { Downloads.files(context) }.runOnQueue(waits)
    AsyncFunction("remove") { ids: List<String> -> Downloads.remove(context, ids) }.runOnQueue(waits)
    AsyncFunction("url") { id: String -> Downloads.url(context, id) }.runOnQueue(waits)
    AsyncFunction("free") { Downloads.free(context) }.runOnQueue(waits)
  }
}
