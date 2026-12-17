package tv.monk.streams

import android.net.Uri
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.ParserException
import androidx.media3.common.Timeline
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.TransferListener
import androidx.media3.exoplayer.dash.DashMediaSource
import androidx.media3.exoplayer.drm.DrmSessionManagerProvider
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.exoplayer.source.CompositeMediaSource
import androidx.media3.exoplayer.source.MediaPeriod
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import androidx.media3.exoplayer.upstream.Allocator
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy
import java.io.IOException
import java.util.concurrent.Executors

/** Enough of the answer to tell a playlist, a manifest and media apart. */
private const val SNIFF = 512

/** A playlist or manifest larger than this is not one. */
private const val MANIFEST_MAX = 4 shl 20

/** Opening and closing sockets is not allowed on the main thread, and the playback thread must not wait for them. */
private val io = Executors.newCachedThreadPool { r -> Thread(r, "monktv-first-answer").apply { isDaemon = true } }

internal enum class Kind { HLS, DASH, MEDIA }

/** What the first answer is, from its Content-Type and its first bytes. */
internal fun kindOf(contentType: String?, head: ByteArray, size: Int): Kind {
  val ct = contentType?.substringBefore(';')?.trim()?.lowercase() ?: ""
  if (ct.endsWith("mpegurl")) return Kind.HLS // application/vnd.apple.mpegurl, application/x-mpegurl, audio/mpegurl
  if (ct == "application/dash+xml") return Kind.DASH
  // Latin-1 keeps one char per byte; a UTF-8 byte order mark reads as these three.
  val text = String(head, 0, size, Charsets.ISO_8859_1).trimStart('ï', '»', '¿', ' ', '\t', '\r', '\n')
  if (text.startsWith("#EXTM3U")) return Kind.HLS
  if (text.startsWith("<") && text.contains("<MPD")) return Kind.DASH
  return Kind.MEDIA
}

private fun closeLater(source: DataSource?) {
  if (source != null) io.execute { try { source.close() } catch (_: IOException) {} }
}

/**
 * The first answer, handed on once: a playlist or manifest read whole (it ends), or media still open after its first
 * bytes. `landed` is where it came from after redirects, `length` what its open returned.
 */
@UnstableApi
private class Answer(
  val uri: Uri,
  val kind: Kind,
  private val head: ByteArray,
  private var open: DataSource?,
  private val landed: Uri,
  private val headers: Map<String, List<String>>,
  private val length: Long
) {
  private var taken = false

  /** The answer to the request it belongs to (its URL, from the start), once; null for any other request. */
  @Synchronized
  fun take(spec: DataSpec): DataSource? {
    if (taken) return null
    taken = true
    val rest = open
    open = null
    if (spec.uri != uri || spec.position != 0L) {
      // Another request comes first: this answer closes before it opens (a Media3 loader thread, which may block).
      try { rest?.close() } catch (_: IOException) {}
      return null
    }
    return Replay(head, rest, landed, headers, length)
  }

  @Synchronized
  fun release() {
    taken = true
    closeLater(open)
    open = null
  }
}

/** `head`, then the rest of the answer when it is still open. */
@UnstableApi
private class Replay(
  private val head: ByteArray,
  private val rest: DataSource?,
  private val landed: Uri,
  private val headers: Map<String, List<String>>,
  private val length: Long
) : DataSource {
  private var at = 0

  override fun addTransferListener(transferListener: TransferListener) {}
  override fun open(dataSpec: DataSpec): Long = length
  override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
    if (length == 0) return 0
    if (at < head.size) {
      val n = minOf(length, head.size - at)
      System.arraycopy(head, at, buffer, offset, n)
      at += n
      return n
    }
    return rest?.read(buffer, offset, length) ?: C.RESULT_END_OF_INPUT
  }
  /** Where the request landed after redirects: a playlist's relative URLs and its refreshes go there. */
  override fun getUri(): Uri = landed
  override fun getResponseHeaders(): Map<String, List<String>> = headers
  override fun close() { rest?.close() }
}

/** The answer for the request it belongs to; every other request goes to the network as before. */
@UnstableApi
private class AnswerFactory(private val answer: Answer, private val upstream: DataSource.Factory) : DataSource.Factory {
  override fun createDataSource(): DataSource = object : DataSource {
    private var inner: DataSource? = null
    private val listeners = ArrayList<TransferListener>()

    override fun addTransferListener(transferListener: TransferListener) { listeners.add(transferListener) }
    override fun open(dataSpec: DataSpec): Long {
      val s = answer.take(dataSpec) ?: upstream.createDataSource().also { d -> listeners.forEach(d::addTransferListener) }
      inner = s
      return s.open(dataSpec)
    }
    override fun read(buffer: ByteArray, offset: Int, length: Int): Int = inner!!.read(buffer, offset, length)
    override fun getUri(): Uri? = inner?.uri
    override fun getResponseHeaders(): Map<String, List<String>> = inner?.responseHeaders ?: emptyMap()
    override fun close() {
      val s = inner
      inner = null
      s?.close()
    }
  }
}

/**
 * A link whose URL does not say its format (a .php, an .mpd, no extension: Format 'other'). Its first answer says it:
 * an HLS playlist, a DASH manifest, or media for Media3's extractors (MPEG-TS, FLV, MP4…). That answer is the request
 * the stream makes anyway, handed to the engine it chose, so the stream sends exactly the requests of one whose format
 * was known: no probe, no second request for the same bytes.
 */
@UnstableApi
internal class FirstAnswerSource private constructor(
  private val item: MediaItem,
  private val upstream: DataSource.Factory,
  private val drm: DrmSessionManagerProvider?,
  private val policy: LoadErrorHandlingPolicy?
) : CompositeMediaSource<Unit>() {
  private var child: MediaSource? = null
  private var answer: Answer? = null
  private var error: IOException? = null

  /**
   * The read of the current preparation and its result until the playback thread takes it. A release (or a new
   * preparation of this source) ends the token, and a result nobody took is released with it: the playback thread may
   * already be gone, and its queued message with it.
   */
  private val lock = Any()
  private var token: Any? = null
  private var arrived: Result<Answer>? = null

  override fun getMediaItem(): MediaItem = item

  override fun prepareSourceInternal(mediaTransferListener: TransferListener?) {
    super.prepareSourceInternal(mediaTransferListener)
    val playback = Util.createHandlerForCurrentLooper()
    val uri = item.localConfiguration!!.uri
    val mine = Any()
    synchronized(lock) { token = mine }
    io.execute {
      val result = try {
        Result.success(read(uri))
      } catch (e: IOException) {
        Result.failure(e)
      } catch (e: Exception) {
        Result.failure(IOException(e)) // a header OkHttp refuses: an error of this stream, never of the app
      }
      val current = synchronized(lock) { (token === mine).also { if (it) arrived = result } }
      if (!current) return@execute result.getOrNull()?.release() ?: Unit
      playback.post {
        val r = synchronized(lock) { arrived.takeIf { token === mine }?.also { arrived = null } } ?: return@post
        r.fold({ start(it) }, { error = it as IOException })
      }
    }
  }

  private fun read(uri: Uri): Answer {
    val source = upstream.createDataSource()
    var keep = false
    try {
      val length = source.open(DataSpec(uri))
      var head = ByteArray(SNIFF)
      var size = fill(source, head, 0)
      val landed = source.uri ?: uri
      val headers = source.responseHeaders
      val type = headers.entries.firstOrNull { it.key.equals("Content-Type", true) }?.value?.firstOrNull()
      val kind = kindOf(type, head, size)
      // Text that is no playlist or manifest: a refusal (a message in place of the stream), as for a known format.
      if (kind == Kind.MEDIA && type?.trim()?.startsWith("text/", true) == true) {
        throw HttpDataSource.InvalidContentTypeException(type, DataSpec(uri))
      }
      if (kind == Kind.MEDIA) {
        keep = true
        return Answer(uri, kind, head.copyOf(size), source, landed, headers, length)
      }
      while (size == head.size) {
        if (head.size == MANIFEST_MAX) throw ParserException.createForMalformedManifest("Larger than 4 MB", null)
        head = head.copyOf(minOf(head.size * 4, MANIFEST_MAX))
        size = fill(source, head, size)
      }
      return Answer(uri, kind, head.copyOf(size), null, landed, headers, size.toLong())
    } finally {
      if (!keep) source.close()
    }
  }

  /** Reads into `buf` from `from` until it is full or the answer ends; the new size. */
  private fun fill(source: DataSource, buf: ByteArray, from: Int): Int {
    var size = from
    while (size < buf.size) {
      val n = source.read(buf, size, buf.size - size)
      if (n == C.RESULT_END_OF_INPUT) break
      size += n
    }
    return size
  }

  private fun start(a: Answer) {
    answer = a
    val data = AnswerFactory(a, upstream)
    val factory: MediaSource.Factory = when (a.kind) {
      Kind.HLS -> HlsMediaSource.Factory(data)
      Kind.DASH -> DashMediaSource.Factory(data)
      Kind.MEDIA -> ProgressiveMediaSource.Factory(data)
    }
    drm?.let(factory::setDrmSessionManagerProvider)
    policy?.let(factory::setLoadErrorHandlingPolicy)
    // Set before it is prepared: a progressive child gives its timeline, and asks for a period, within that call.
    val c = factory.createMediaSource(item)
    child = c
    prepareChildSource(Unit, c)
  }

  override fun maybeThrowSourceInfoRefreshError() {
    error?.let { throw it }
    super.maybeThrowSourceInfoRefreshError()
  }

  override fun onChildSourceInfoRefreshed(childSourceId: Unit, mediaSource: MediaSource, newTimeline: Timeline) =
    refreshSourceInfo(newTimeline)

  // Periods exist only once the child gave a timeline.
  override fun createPeriod(id: MediaSource.MediaPeriodId, allocator: Allocator, startPositionUs: Long): MediaPeriod =
    child!!.createPeriod(id, allocator, startPositionUs)

  override fun releasePeriod(mediaPeriod: MediaPeriod) = child!!.releasePeriod(mediaPeriod)

  override fun releaseSourceInternal() {
    val waiting = synchronized(lock) { arrived.also { token = null; arrived = null } }
    waiting?.getOrNull()?.release()
    answer?.release()
    answer = null
    child = null
    error = null
    super.releaseSourceInternal()
  }

  /** In place of react-native-video's progressive factory, for an http(s) link of type 'other'. */
  class Factory(private val upstream: DataSource.Factory) : MediaSource.Factory {
    private var drm: DrmSessionManagerProvider? = null
    private var policy: LoadErrorHandlingPolicy? = null

    override fun setDrmSessionManagerProvider(drmSessionManagerProvider: DrmSessionManagerProvider) =
      apply { drm = drmSessionManagerProvider }
    override fun setLoadErrorHandlingPolicy(loadErrorHandlingPolicy: LoadErrorHandlingPolicy) =
      apply { policy = loadErrorHandlingPolicy }
    override fun getSupportedTypes(): IntArray = intArrayOf(C.CONTENT_TYPE_OTHER)
    override fun createMediaSource(mediaItem: MediaItem): MediaSource =
      FirstAnswerSource(mediaItem, upstream, drm, policy)
  }
}
