package expo.modules.noraview

import java.io.IOException
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.MalformedURLException
import java.net.Proxy
import java.net.URL

private fun origin(url: URL): String {
  val port = if (url.port == -1 || url.port == url.defaultPort) "" else ":${url.port}"
  return "${url.protocol}://${url.host.lowercase()}$port"
}

/** Browsers' default policy, strict-origin-when-cross-origin: other sites only learn the page's origin. */
internal fun refererFor(page: String?, target: URL): String? {
  val url = try {
    URL(page ?: return null)
  } catch (_: MalformedURLException) {
    return null
  }
  if (url.protocol != "https" && url.protocol != "http") return null
  if (origin(url) == origin(target)) return origin(url) + url.file.ifEmpty { "/" }
  if (url.protocol == "https" && target.protocol != "https") return null
  return origin(url) + "/"
}

/** What a browser sends along with a download, so that sites that check a login or hotlinks allow it. */
internal fun downloadHeaders(
  target: URL,
  userAgent: String,
  pageUrl: String?,
  cookieForUrl: (String) -> String?
): Map<String, String> = buildMap {
  put("User-Agent", userAgent)
  refererFor(pageUrl, target)?.let { put("Referer", it) }
  cookieForUrl(target.toString())?.let { put("Cookie", it) }
}

/** Whether a download has cookies to send, which only `copyDownload` keeps from other sites. */
internal fun hasCookies(url: String, cookieForUrl: (String) -> String?): Boolean = !cookieForUrl(url).isNullOrEmpty()

/** Goes through `proxy` when there is one, never falling back to a direct connection. */
internal fun openConnection(url: URL, proxy: Proxy?): HttpURLConnection =
  (if (proxy == null) url.openConnection() else url.openConnection(proxy)) as HttpURLConnection

/**
 * Streams the response without buffering a video in memory. Cookies and the referer follow each
 * redirect's host. A `proxy` is used for every request, never falling back to a direct one. Returns the Content-Type of the final response.
 */
internal fun copyDownload(
  url: String,
  userAgent: String,
  pageUrl: String?,
  cookieForUrl: (String) -> String?,
  proxy: Proxy? = null,
  openOutput: () -> OutputStream
): String? {
  var target = URL(url)
  repeat(10) {
    require(target.protocol == "https" || target.protocol == "http") { "Unsupported download URL" }
    val connection = openConnection(target, proxy)
    try {
      connection.instanceFollowRedirects = false
      connection.connectTimeout = 30000
      connection.readTimeout = 30000
      downloadHeaders(target, userAgent, pageUrl, cookieForUrl).forEach { (name, value) ->
        connection.setRequestProperty(name, value)
      }
      val status = connection.responseCode
      if (status in listOf(301, 302, 303, 307, 308)) {
        val location = connection.getHeaderField("Location") ?: throw IOException("Missing redirect location")
        target = URL(target, location)
      } else {
        if (status !in 200..299) throw IOException("Download returned HTTP $status")
        connection.inputStream.use { input ->
          openOutput().use { input.copyTo(it) }
        }
        return connection.contentType
      }
    } finally {
      connection.disconnect()
    }
  }
  throw IOException("Too many download redirects")
}
