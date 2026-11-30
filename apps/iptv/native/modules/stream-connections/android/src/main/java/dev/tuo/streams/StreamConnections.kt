package dev.tuo.streams

import android.content.Context
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.dash.DashMediaSource
import androidx.media3.exoplayer.smoothstreaming.SsMediaSource
import androidx.media3.exoplayer.source.MediaSource
import com.brentvatne.common.api.Source
import com.brentvatne.exoplayer.RNVExoplayerPlugin
import com.facebook.react.modules.network.OkHttpClientProvider
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import okhttp3.Call
import okhttp3.EventListener
import okhttp3.Interceptor

/** How long the close of the previous source may take. Only a safety bound: a close ends as soon as its sockets are closed. */
private const val CLOSE_MAX_MS = 1_000L

/** Cancelling a call closes its socket, which Android does not allow on the main thread. */
private val closer = Executors.newSingleThreadExecutor { r -> Thread(r, "tuo-stream-close").apply { isDaemon = true } }

/**
 * The network requests of one source of react-native-video. Once closed it has none, and can never have one again:
 * the library opens a source asynchronously, so one that was replaced meanwhile can still try (REV:722-797).
 */
private class StreamSession(private val previous: CountDownLatch?, closed: Boolean) {
  private val lock = Any()
  private val calls = HashSet<Call>()
  private var isClosed = closed

  /** Open once every call of this session is cancelled. */
  val ended = CountDownLatch(1)

  init { if (closed) ended.countDown() }

  /** Runs on Media3's loader thread, before anything is sent. */
  private val gate = Interceptor { chain ->
    if (previous != null && !previous.await(CLOSE_MAX_MS, TimeUnit.MILLISECONDS)) {
      throw IOException("The previous stream is not closed: this one is not opened")
    }
    val call = chain.call()
    synchronized(lock) {
      if (isClosed) throw IOException("This stream is closed")
      calls.add(call)
    }
    chain.proceed(chain.request())
  }

  /** A call ends when its response body is closed. */
  private val events = object : EventListener() {
    override fun callEnd(call: Call) = forget(call)
    override fun callFailed(call: Call, ioe: IOException) = forget(call)
  }

  private fun forget(call: Call) { synchronized(lock) { calls.remove(call) } }

  /** The client of React Native, as react-native-video uses it: same cookies, pool and dispatcher. The gate runs first. */
  val client = OkHttpClientProvider.getOkHttpClient().newBuilder()
    .apply { interceptors().add(0, gate) }
    .eventListener(events)
    .build()

  fun close() {
    val open = synchronized(lock) {
      if (isClosed) return
      isClosed = true
      calls.toList().also { calls.clear() }
    }
    closer.execute {
      try { open.forEach { it.cancel() } } finally { ended.countDown() }
    }
  }
}

/**
 * At most one source of react-native-video has network access, through its documented plugin API
 * (overrideMediaDataSourceFactory, called when a view gets its source). Same idea as ARVIO's stream sessions.
 */
@UnstableApi
internal class StreamConnections(private val context: Context) : RNVExoplayerPlugin {
  private val lock = Any()
  private var current: StreamSession? = null

  /** Between allow() and close(). Without it a source gets no network access. */
  private var allowed = false

  /**
   * The newest source gets the network and closes the one before it. Not one source per call: the main thread may mount
   * a view that is already replaced only after this, followed by its replacement, which must not be the one refused.
   */
  fun allow() = synchronized(lock) { allowed = true }

  /** Closes the source that has network access and allows no other. Never blocks: see [awaitClosed]. */
  fun close() = synchronized(lock) {
    allowed = false
    current?.close()
    closing = current?.ended
  }

  private var closing: CountDownLatch? = null

  /** True once the calls of the source that close() closed are cancelled; false when that takes too long. */
  fun awaitClosed(): Boolean = synchronized(lock) { closing }?.await(CLOSE_MAX_MS, TimeUnit.MILLISECONDS) ?: true

  override fun overrideMediaDataSourceFactory(source: Source, mediaDataSourceFactory: DataSource.Factory): DataSource.Factory {
    val session = synchronized(lock) {
      if (!allowed) return@synchronized StreamSession(null, closed = true)
      val before = current
      before?.close()
      StreamSession(before?.ended, closed = false).also { current = it }
    }
    // As DataSourceUtil.buildHttpDataSourceFactory does: the source's headers, and the library's user agent without one.
    // ExoPlayer adds its bandwidth meter to every data source itself.
    val headers = source.headers
    val http = OkHttpDataSource.Factory(session.client as Call.Factory).setDefaultRequestProperties(headers)
    if (headers.keys.none { it.equals("User-Agent", ignoreCase = true) }) {
      http.setUserAgent(Util.getUserAgent(context, context.packageName))
    }
    return DefaultDataSource.Factory(context, http)
  }

  /** The library reads these manifests with its own client, not with the factory above: the same sources, all on it. */
  override fun overrideMediaSourceFactory(
    source: Source,
    mediaSourceFactory: MediaSource.Factory,
    mediaDataSourceFactory: DataSource.Factory
  ): MediaSource.Factory? = when (mediaSourceFactory) {
    is DashMediaSource.Factory -> DashMediaSource.Factory(mediaDataSourceFactory)
    is SsMediaSource.Factory -> SsMediaSource.Factory(mediaDataSourceFactory)
    else -> null
  }

  override fun onInstanceCreated(id: String, player: ExoPlayer) = Unit
  override fun onInstanceRemoved(id: String, player: ExoPlayer) = Unit
}
