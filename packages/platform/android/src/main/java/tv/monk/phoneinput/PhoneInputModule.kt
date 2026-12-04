package tv.monk.phoneinput

import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.InputStream
import java.io.OutputStream
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.atomic.AtomicBoolean

/**
 * A TV form typed on a phone (packages/platform/src/native/phone-input.ts). While the QR code is shown a small HTTP
 * server listens on the TV's local network address only, at a random one-time path: GET serves the form's page, the
 * first POST hands its body to JavaScript, tagged with the server's address, and stops the server. Nothing is logged: the body holds links and passwords.
 */
class PhoneInputModule : Module() {
  private var server: PhoneServer? = null

  private fun stop() {
    server?.stop()
    server = null
  }

  override fun definition() = ModuleDefinition {
    Name("MonkPhoneInput")
    Events("onAnswer")

    // Synchronous, both: start and stop run in the order JavaScript calls them, so no server outlives its dialog.
    Function("start") { page: String ->
      stop()
      server = PhoneServer.start(page) { url, body -> sendEvent("onAnswer", mapOf("url" to url, "body" to body)) }
      server?.url
    }
    Function("stop") { stop() }

    OnActivityEntersBackground { stop() }
    OnDestroy { stop() }
  }
}

private class PhoneServer(
  private val socket: ServerSocket,
  private val page: ByteArray,
  private val path: String,
  private val onAnswer: (url: String, body: String) -> Unit,
) {
  val url = "http://${socket.inetAddress.hostAddress}:${socket.localPort}$path"

  /** Claimed by the one answer, or cleared by stop(): a request already accepted when the code closes is refused. */
  private val open = AtomicBoolean(true)

  init {
    Thread({ serve() }, "MonkPhoneInput").apply { isDaemon = true }.start()
  }

  fun stop() {
    open.set(false)
    runCatching { socket.close() }
  }

  /** One request at a time, each closed after its answer or after DEADLINE_MS in all, so an idle peer cannot hold it. */
  private fun serve() {
    while (open.get()) {
      val client = try {
        socket.accept()
      } catch (_: Exception) {
        return
      }
      client.use { runCatching { handle(it) } }
    }
  }

  private fun handle(c: Socket) {
    if (!local(c.inetAddress)) return
    val input = Deadline(c, DEADLINE_MS).buffered()
    val out = c.getOutputStream()
    val request = line(input)?.split(' ') ?: return
    var length = -1
    for (n in 1..100) {
      val h = line(input) ?: return
      if (h.isEmpty()) break
      if (n == 100) return
      val colon = h.indexOf(':')
      if (colon > 0 && h.substring(0, colon).trim().equals("content-length", ignoreCase = true)) {
        length = h.substring(colon + 1).trim().toIntOrNull() ?: -1
      }
    }
    val target = request.getOrNull(1).orEmpty()
    if (!MessageDigest.isEqual(target.toByteArray(), path.toByteArray())) return reply(out, "404 Not Found", null)
    when (request[0]) {
      "GET" -> reply(out, "200 OK", page)
      "POST" -> {
        if (length !in 1..MAX_BODY) return reply(out, "413 Content Too Large", null)
        val body = ByteArray(length)
        var read = 0
        while (read < length) {
          val n = input.read(body, read, length - read)
          if (n < 0) return
          read += n
        }
        // One answer per code, and none once it is closed: the next one needs a new code.
        if (!open.compareAndSet(true, false)) return reply(out, "404 Not Found", null)
        runCatching { socket.close() }
        reply(out, "200 OK", null)
        onAnswer(url, String(body, Charsets.UTF_8))
      }
      else -> reply(out, "405 Method Not Allowed", null)
    }
  }

  private fun reply(out: OutputStream, status: String, html: ByteArray?) {
    val body = html ?: ByteArray(0)
    val head = "HTTP/1.1 $status\r\n" +
      (if (html != null) "Content-Type: text/html; charset=utf-8\r\n" else "") +
      "Content-Length: ${body.size}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\n" +
      "X-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n"
    out.write(head.toByteArray(Charsets.US_ASCII))
    out.write(body)
    out.flush()
  }

  companion object {
    private const val MAX_BODY = 64 * 1024
    private const val DEADLINE_MS = 5_000L

    /** A server on the TV's local network address and a free port; null without either. */
    fun start(page: String, onAnswer: (url: String, body: String) -> Unit): PhoneServer? {
      val address = lanAddress() ?: return null
      val socket = runCatching { ServerSocket(0, 4, address) }.getOrNull() ?: return null
      val token = ByteArray(16).also { SecureRandom().nextBytes(it) }
      val path = "/" + Base64.encodeToString(token, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
      return PhoneServer(socket, page.toByteArray(Charsets.UTF_8), path, onAnswer)
    }

    /** The private IPv4 address of Ethernet, else Wi-Fi, else another interface that is up (never a loopback). */
    private fun lanAddress(): Inet4Address? {
      val all = runCatching { NetworkInterface.getNetworkInterfaces()?.toList() }.getOrNull().orEmpty()
        .filter { runCatching { it.isUp && !it.isLoopback && !it.isVirtual }.getOrDefault(false) }
        .sortedBy { if (it.name.startsWith("eth")) 0 else if (it.name.startsWith("wlan")) 1 else 2 }
      return all.firstNotNullOfOrNull { i ->
        i.inetAddresses.toList().filterIsInstance<Inet4Address>().firstOrNull { it.isSiteLocalAddress }
      }
    }

    /** A phone on the same network: private, link-local or this device. */
    private fun local(a: InetAddress): Boolean = a.isSiteLocalAddress || a.isLinkLocalAddress || a.isLoopbackAddress

    /** A request or header line, without its CRLF; null past 8 KB or at the end of the stream. */
    private fun line(input: InputStream): String? {
      val b = StringBuilder()
      while (b.length < 8192) {
        val c = input.read()
        if (c < 0) return null
        if (c == '\n'.code) return b.toString().trimEnd('\r')
        b.append(c.toChar())
      }
      return null
    }
  }
}

/** A socket's input that fails once `ms` have passed since it was opened, whatever the pace of its bytes. */
private class Deadline(private val c: Socket, ms: Long) : InputStream() {
  private val raw = c.getInputStream()
  private val end = System.nanoTime() + ms * 1_000_000

  private fun arm() {
    val left = (end - System.nanoTime()) / 1_000_000
    if (left <= 0) throw SocketTimeoutException()
    c.soTimeout = left.toInt()
  }

  override fun read(): Int {
    arm()
    return raw.read()
  }

  override fun read(b: ByteArray, off: Int, len: Int): Int {
    arm()
    return raw.read(b, off, len)
  }
}
