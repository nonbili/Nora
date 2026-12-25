package expo.modules.noraview

import java.io.File
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.Proxy
import java.net.URL
import java.nio.charset.Charset
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

private const val TIMEOUT_MS = 30000
private const val MAX_REDIRECTS = 10
private val REDIRECTS = setOf(301, 302, 303, 307, 308)

/** A request that can be cancelled from another thread, before or after it has connected. */
internal class FeedRequest {
  private var connection: HttpURLConnection? = null
  private var cancelled = false
  internal var onCancel: () -> Unit = {}

  @Synchronized
  fun use(next: HttpURLConnection) {
    if (cancelled) throw IOException("Cancelled")
    connection = next
  }

  /** Runs `block` unless cancelled; a cancel from another thread waits for it to be done. */
  @Synchronized
  fun complete(block: () -> Unit) {
    if (cancelled) throw IOException("Cancelled")
    block()
  }

  fun cancel() {
    val current = synchronized(this) {
      cancelled = true
      connection
    }
    onCancel()
    current?.disconnect()
  }
}

private fun sameOrigin(a: URL, b: URL): Boolean {
  fun port(url: URL) = if (url.port == -1) url.defaultPort else url.port
  return a.protocol == b.protocol && a.host.equals(b.host, ignoreCase = true) && port(a) == port(b)
}

/**
 * Sends the request through `proxy`, never directly, following redirects itself: account cookies
 * and authorization are not sent on to another origin. `read` gets the final answer.
 */
internal fun <T> feedRequest(
  request: FeedRequest,
  url: String,
  method: String,
  headers: Map<String, String>,
  body: String?,
  proxy: Proxy,
  read: (HttpURLConnection, URL) -> T,
): T {
  var target = URL(url)
  var currentMethod = method.uppercase()
  var currentHeaders = headers
  var currentBody = body
  repeat(MAX_REDIRECTS + 1) {
    require(target.protocol == "https" || target.protocol == "http") { "Unsupported feed URL" }
    val connection = openConnection(target, proxy)
    try {
      request.use(connection)
      connection.instanceFollowRedirects = false
      connection.useCaches = false
      connection.connectTimeout = TIMEOUT_MS
      connection.readTimeout = TIMEOUT_MS
      connection.requestMethod = currentMethod
      currentHeaders.forEach { (name, value) -> connection.setRequestProperty(name, value) }
      currentBody?.let { text ->
        connection.doOutput = true
        connection.outputStream.use { it.write(text.toByteArray()) }
      }
      val status = connection.responseCode
      // Not an HTTP answer at all.
      if (status == -1) throw IOException("Invalid response")
      val location = if (status in REDIRECTS) connection.getHeaderField("Location") else null
      if (location == null) return read(connection, target)
      val next = URL(target, location)
      if (!sameOrigin(target, next)) {
        currentHeaders = currentHeaders.filterKeys { it.lowercase() !in setOf("cookie", "authorization") }
      }
      if (status == 303 || (status in 301..302 && currentMethod == "POST")) {
        currentMethod = "GET"
        currentBody = null
        currentHeaders = currentHeaders.filterKeys { it.lowercase() != "content-type" }
      }
      target = next
    } finally {
      connection.disconnect()
    }
  }
  throw IOException("Too many redirects")
}

private fun charsetOf(contentType: String?): Charset {
  val name = contentType?.substringAfter("charset=", "")?.substringBefore(';')?.trim(' ', '"', '\'')
  return if (name.isNullOrEmpty()) Charsets.UTF_8 else runCatching { Charset.forName(name) }.getOrDefault(Charsets.UTF_8)
}

internal fun fetchFeed(
  request: FeedRequest,
  url: String,
  method: String,
  headers: Map<String, String>,
  body: String?,
  proxy: Proxy,
): Map<String, Any> = feedRequest(request, url, method, headers, body, proxy) { connection, finalUrl ->
  val status = connection.responseCode
  val stream: InputStream? = if (status >= 400) connection.errorStream else connection.inputStream
  mapOf(
    "status" to status,
    "url" to finalUrl.toString(),
    // The status line has no name.
    "headers" to connection.headerFields.entries.filter { it.key != null }
      .associate { it.key.lowercase() to it.value.joinToString(", ") },
    "body" to (stream?.use { it.readBytes().toString(charsetOf(connection.contentType)) } ?: ""),
  )
}

/**
 * Resolves to the size of the file. It is only put in place once whole: the caller does not wait
 * for a cancelled download to stop, and may have cleaned up, or started it again, by then.
 */
internal fun downloadFeedFile(
  request: FeedRequest,
  url: String,
  headers: Map<String, String>,
  destination: File,
  proxy: Proxy,
): Long = feedRequest(request, url, "GET", headers, null, proxy) { connection, _ ->
  if (connection.responseCode !in 200..299) throw IOException("Download returned HTTP ${connection.responseCode}")
  val partial = File.createTempFile("download", ".part", destination.absoluteFile.parentFile)
  try {
    val size = connection.inputStream.use { input -> partial.outputStream().use { input.copyTo(it) } }
    request.complete {
      if (!partial.renameTo(destination)) throw IOException("Could not save the download")
    }
    size
  } finally {
    partial.delete()
  }
}

/** The feed's requests while a proxy is on, by the ID the app cancels them with. */
internal object NoraFeedRequests {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val requests = ConcurrentHashMap<String, FeedRequest>()

  suspend fun <T> run(id: String, block: (FeedRequest) -> T): T {
    val request = FeedRequest()
    val result = CompletableDeferred<T>()
    // Connecting can't be interrupted, so the caller is answered without waiting for it.
    request.onCancel = { result.completeExceptionally(IOException("Cancelled")) }
    check(requests.putIfAbsent(id, request) == null) { "Duplicate feed request" }
    scope.launch {
      try {
        result.complete(block(request))
      } catch (e: Throwable) {
        result.completeExceptionally(e)
      }
    }
    try {
      return result.await()
    } finally {
      requests.remove(id, request)
    }
  }

  fun cancel(id: String) {
    requests[id]?.cancel()
  }
}
