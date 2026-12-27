package tv.monk.streams

import android.content.Context
import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.HttpDataSource.HttpDataSourceException
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.dash.DashMediaSource
import androidx.media3.exoplayer.drm.DrmSessionManagerProvider
import androidx.media3.exoplayer.smoothstreaming.SsMediaSource
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy
import com.brentvatne.common.api.Source
import com.brentvatne.exoplayer.RNVExoplayerPlugin
import com.facebook.react.modules.network.OkHttpClientProvider
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import okhttp3.Call
import okhttp3.ConnectionPool
import okhttp3.EventListener
import okhttp3.HttpUrl
import okhttp3.Interceptor
import okhttp3.Request
import okhttp3.Response

/** How long the close of the previous source may take. Only a safety bound: a close ends as soon as its sockets are closed. */
private const val CLOSE_MAX_MS = 1_000L

/** Bytes a request gives before a drop for a new one to go on from there. */
private const val ENOUGH = 65_536L

/** Cancelling a call closes its socket, which Android does not allow on the main thread. */
private val closer = Executors.newSingleThreadExecutor { r -> Thread(r, "monktv-stream-close").apply { isDaemon = true } }

/**
 * False for an answer that is not media of this format (the source's `type`): a page, JSON, an image, or another video in
 * place of a TS stream (an "account full" placeholder). Media3 then fails with ERROR_CODE_IO_INVALID_HTTP_CONTENT_TYPE.
 */
private fun accepts(format: String?, contentType: String): Boolean {
  val ct = contentType.substringBefore(';').trim().lowercase()
  if (ct.startsWith("text/html") || ct.startsWith("application/json") || ct.startsWith("image/")) return false
  // A link that does not say its format may answer with a playlist sent as text/plain (FirstAnswerSource reads it).
  if (ct.startsWith("text/") && format != "m3u8" && format != "other") return false
  return !(format == "ts" && (ct == "video/mp4" || ct == "video/webm" || ct == "video/x-matroska"))
}

/** A redirect target that no longer serves the file (its token ran out). Other 4xx may be a limit: not stale. */
private fun stale(code: Int) = code == 401 || code == 403 || code == 404 || code == 410 || code >= 500

/** As OkHttp's own redirects do: credentials meant for the panel never travel to another origin. */
private fun Request.redirectedTo(target: HttpUrl): Request = newBuilder().url(target).apply {
  if (url.scheme != target.scheme || url.host != target.host || url.port != target.port) removeHeader("Authorization")
}.build()

/**
 * Engines never retry a refusal, and nothing falls back to another rendition or host (another request). Only a title's
 * load that breaks off while it is read (servers close a film's connection halfway: a time limit, a pause) goes on from
 * the same byte, at once, on a new request, the old one closed. One that gave less than [ENOUGH] before it broke fails.
 * Not by Media3's errorCount: after a load that progressed it starts from 1 again, as if one had failed already.
 */
@UnstableApi
private class ResumeOnly(private val session: StreamSession?) : DefaultLoadErrorHandlingPolicy() {
  /** The last load that was resumed, and what it had read by then: its count goes on over its requests. */
  private var task = -1L
  private var read = 0L

  @Synchronized
  override fun getRetryDelayMsFor(loadErrorInfo: LoadErrorHandlingPolicy.LoadErrorInfo): Long {
    val e = loadErrorInfo.exception as? HttpDataSourceException
    if (e?.type != HttpDataSourceException.TYPE_READ) return C.TIME_UNSET
    val load = loadErrorInfo.loadEventInfo
    val gave = load.bytesLoaded - if (load.loadTaskId == task) read else 0
    if (gave < ENOUGH || session?.resume() != true) return C.TIME_UNSET
    task = load.loadTaskId
    read = load.bytesLoaded
    return 0
  }

  override fun getFallbackSelectionFor(
    fallbackOptions: LoadErrorHandlingPolicy.FallbackOptions,
    loadErrorInfo: LoadErrorHandlingPolicy.LoadErrorInfo
  ): LoadErrorHandlingPolicy.FallbackSelection? = null
}

/** react-native-video sets its own policy on the factory after the plugin ran (buildMediaSource): this one keeps ours. */
@UnstableApi
private class ResumeOnlyFactory(private val inner: MediaSource.Factory, session: StreamSession?) : MediaSource.Factory by inner {
  init { inner.setLoadErrorHandlingPolicy(ResumeOnly(session)) }
  override fun setLoadErrorHandlingPolicy(loadErrorHandlingPolicy: LoadErrorHandlingPolicy): MediaSource.Factory = this
  override fun setDrmSessionManagerProvider(drmSessionManagerProvider: DrmSessionManagerProvider): MediaSource.Factory =
    apply { inner.setDrmSessionManagerProvider(drmSessionManagerProvider) }
}

/**
 * The network requests of one source of react-native-video. Once closed it has none, and can never have one again:
 * the library opens a source asynchronously, so one that was replaced meanwhile can still try (REV:722-797).
 * `vod`: not live (see [proceed]).
 */
private class StreamSession(
  private val previous: CountDownLatch?,
  closed: Boolean,
  val player: ExoPlayer?,
  private val vod: Boolean
) {
  private val lock = Any()
  private val calls = HashSet<Call>()
  private var isClosed = closed
  /** Where each URL's first request landed after redirects. */
  private val targets = HashMap<HttpUrl, HttpUrl>()
  /** A target failed and the panel was asked again: one chance, and another after each drop resumed ([resume]). */
  private var refreshed = false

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
    proceed(chain)
  }

  /**
   * XC_VM / Xtream Codes panels count a connection for every redirect they hand out (a film's URL answers 302 to a
   * streaming server with a token), so a film's later requests (index, seeks, resume) go where its first one landed.
   * If that target fails, the panel gets one chance to hand out a fresh one. Live sources never: a live redirect may
   * carry a one-shot token. An application interceptor may call proceed() again once the first answer is closed.
   */
  private fun proceed(chain: Interceptor.Chain): Response {
    val request = chain.request()
    if (!vod || request.method != "GET") return chain.proceed(request)
    val target = synchronized(lock) { targets[request.url] }
    if (target != null) {
      val answer = try {
        chain.proceed(request.redirectedTo(target))
      } catch (e: IOException) {
        if (chain.call().isCanceled() || !refresh(request.url)) throw e
        null
      }
      if (answer != null) {
        if (!stale(answer.code) || !refresh(request.url)) return answer
        answer.close()
      }
    }
    val response = chain.proceed(request)
    val landed = response.request.url
    if (response.isSuccessful && response.priorResponse != null && landed != request.url) {
      synchronized(lock) { if (!isClosed) targets[request.url] = landed }
    }
    return response
  }

  /** Takes the one chance: the next request goes to the panel again. */
  private fun refresh(url: HttpUrl): Boolean {
    synchronized(lock) {
      if (refreshed || isClosed) return false
      refreshed = true
      targets.remove(url)
      return true
    }
  }

  /** True when a load that broke off may go on: a title's, while its source is open. */
  fun resume(): Boolean = synchronized(lock) {
    if (vod && !isClosed) refreshed = false
    vod && !isClosed
  }

  /** A call ends when its response body is closed. */
  private val events = object : EventListener() {
    override fun callEnd(call: Call) = forget(call)
    override fun callFailed(call: Call, ioe: IOException) = forget(call)
  }

  private fun forget(call: Call) { synchronized(lock) { calls.remove(call) } }

  /**
   * Its own connections: a pooled one the server already closed (a film read to its end, then played again) would fail
   * the first request at once ("unexpected end of stream"), as nothing is retried; and closing the source closes its
   * sockets, so the provider sees the stream end. Never shared with another source or the app's API calls.
   */
  private val pool = ConnectionPool()

  /**
   * The client of React Native, as react-native-video uses it (same cookies and dispatcher), with its own connections.
   * The gate runs first. OkHttp would otherwise repeat a request by itself after a failed connection, a 408 or a 503
   * with Retry-After 0.
   */
  val client = OkHttpClientProvider.getOkHttpClient().newBuilder()
    .apply { interceptors().add(0, gate) }
    .connectionPool(pool)
    .retryOnConnectionFailure(false)
    .eventListener(events)
    .build()

  fun close() {
    val open = synchronized(lock) {
      if (isClosed) return
      isClosed = true
      calls.toList().also { calls.clear() }
    }
    closer.execute {
      try { open.forEach { it.cancel() }; pool.evictAll() } finally { ended.countDown() }
    }
  }
}

/**
 * At most one source of react-native-video has network access, through its documented plugin API
 * (overrideMediaDataSourceFactory, called when a view gets its source).
 */
@UnstableApi
internal class StreamConnections(private val context: Context) : RNVExoplayerPlugin {
  private val lock = Any()
  private var current: StreamSession? = null
  /** The library's newest player: the next source belongs to it. */
  private var latest: ExoPlayer? = null

  /** Between allow() and close(). Without it a source gets no network access. */
  private var allowed = false
  /** The allowed source is not live (StreamSession.proceed). */
  private var vod = false

  /**
   * The newest source gets the network and closes the one before it. Not one source per call: the main thread may mount
   * a view that is already replaced only after this, followed by its replacement, which must not be the one refused.
   */
  fun allow(live: Boolean) = synchronized(lock) {
    allowed = true
    vod = !live
  }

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
      if (!allowed) return@synchronized StreamSession(null, closed = true, null, vod = false)
      val before = current
      before?.close()
      StreamSession(before?.ended, closed = false, latest, vod).also { current = it }
    }
    // As DataSourceUtil.buildHttpDataSourceFactory does: the source's headers, and the library's user agent without one.
    // ExoPlayer adds its bandwidth meter to every data source itself.
    val headers = source.headers
    val format = source.extension
    val http = OkHttpDataSource.Factory(session.client as Call.Factory)
      .setDefaultRequestProperties(headers)
      .setContentTypePredicate { accepts(format, it ?: "") }
    if (headers.keys.none { it.equals("User-Agent", ignoreCase = true) }) {
      http.setUserAgent(Util.getUserAgent(context, context.packageName))
    }
    return DefaultDataSource.Factory(context, http)
  }

  /**
   * The library reads DASH and SS manifests with its own client, not with the factory above: all on it. No retries
   * but [ResumeOnly]'s.
   * A link whose URL does not say its format (type 'other', which the library plays as a file): its first answer says.
   */
  override fun overrideMediaSourceFactory(
    source: Source,
    mediaSourceFactory: MediaSource.Factory,
    mediaDataSourceFactory: DataSource.Factory
  ): MediaSource.Factory = ResumeOnlyFactory(when {
    mediaSourceFactory is DashMediaSource.Factory -> DashMediaSource.Factory(mediaDataSourceFactory)
    mediaSourceFactory is SsMediaSource.Factory -> SsMediaSource.Factory(mediaDataSourceFactory)
    source.extension == "other" && source.uri?.scheme?.lowercase()?.startsWith("http") == true ->
      FirstAnswerSource.Factory(mediaDataSourceFactory)
    else -> mediaSourceFactory
  }, synchronized(lock) { current })

  /**
   * After an error the library may load again by itself (it prepares again after BEHIND_LIVE_WINDOW). This listener is
   * added before the library's own, so the source has no network by then. The next source needs a new allow().
   */
  override fun onInstanceCreated(id: String, player: ExoPlayer) {
    synchronized(lock) { latest = player }
    player.addListener(object : Player.Listener {
      override fun onPlayerError(error: PlaybackException) {
        synchronized(lock) { if (current?.player === player) close() }
      }
    })
  }

  override fun onInstanceRemoved(id: String, player: ExoPlayer) {
    synchronized(lock) { if (latest === player) latest = null }
  }
}
