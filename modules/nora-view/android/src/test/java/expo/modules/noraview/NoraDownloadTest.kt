package expo.modules.noraview

import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.ServerSocket
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.fail
import org.junit.Test

private class DownloadTestServer(
  requestCount: Int,
  response: (String) -> ByteArray
) : Closeable {
  private val server = ServerSocket(0, 10, java.net.InetAddress.getByName("127.0.0.1"))
  private val executor = Executors.newSingleThreadExecutor()
  val url = "http://127.0.0.1:${server.localPort}"
  val requests = mutableListOf<Map<String, String>>()
  private val task = executor.submit {
    repeat(requestCount) {
      server.accept().use { socket ->
        socket.soTimeout = 5000
        val input = socket.getInputStream().bufferedReader()
        val path = input.readLine().split(" ")[1]
        val headers = mutableMapOf("path" to path)
        while (true) {
          val line = input.readLine() ?: break
          if (line.isEmpty()) break
          headers[line.substringBefore(':').lowercase()] = line.substringAfter(':').trim()
        }
        requests.add(headers)
        socket.getOutputStream().write(response(path))
      }
    }
  }

  fun await() { task.get(5, TimeUnit.SECONDS) }

  override fun close() {
    server.close()
    executor.shutdownNow()
  }
}

class NoraDownloadTest {
  @Test
  fun streamsBinaryFilesWithBrowserHeadersAndCookiesForEachRedirect() {
    val bytes = byteArrayOf(0, 1, 2, -1, 0, -128)
    DownloadTestServer(2) { path ->
      if (path == "/start") {
        "HTTP/1.1 302 Found\r\nLocation: /file\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray()
      } else {
        "HTTP/1.1 200 OK\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n".toByteArray() + bytes
      }
    }.use { server ->
      val output = ByteArrayOutputStream()
      copyDownload("${server.url}/start", "Nora test", "http://example.com/private?token=1", {
        if (it.endsWith("/start")) "session=original" else "session=redirected"
      }) { output }
      server.await()
      assertArrayEquals(bytes, output.toByteArray())
      assertEquals(listOf(
        listOf("/start", "Nora test", "http://example.com/", "session=original"),
        listOf("/file", "Nora test", "http://example.com/", "session=redirected")
      ), server.requests.map { listOf(it["path"], it["user-agent"], it["referer"], it["cookie"]) })
    }
  }

  @Test
  fun rejectsHttpErrorsBeforeWritingTheDestination() {
    DownloadTestServer(1) {
      "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray()
    }.use { server ->
      assertThrows(IOException::class.java) {
        copyDownload(server.url, "Nora", null, { null }) {
          fail("An HTTP error must not be saved as a file")
          ByteArrayOutputStream()
        }
      }
      server.await()
    }
  }

  @Test
  fun sendsEveryRequestThroughTheProxy() {
    DownloadTestServer(2) { path ->
      if (path.endsWith("/start")) {
        "HTTP/1.1 302 Found\r\nLocation: http://cdn.invalid/file\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray()
      } else {
        "HTTP/1.1 200 OK\r\nContent-Length: 1\r\nConnection: close\r\n\r\nx".toByteArray()
      }
    }.use { server ->
      val proxy = ProxyEndpoint("http", "127.0.0.1", URL(server.url).port, "", "").toJavaProxy(null)
      copyDownload("http://image.invalid/start", "Nora", null, { null }, proxy) { ByteArrayOutputStream() }
      server.await()
      assertEquals(listOf("http://image.invalid/start", "http://cdn.invalid/file"), server.requests.map { it["path"] })
    }
  }

  @Test
  fun javaProxyMatchesTheBrowsingProxy() {
    val socks = ProxyEndpoint("socks", "[::1]", 1080, "", "").toJavaProxy(null)
    assertEquals(Proxy.Type.SOCKS, socks.type())
    assertEquals("::1", (socks.address() as InetSocketAddress).hostString)
    val relay = ProxyEndpoint("http", "proxy.example", 80, "user", "pw").toJavaProxy(4321)
    assertEquals(Proxy(Proxy.Type.SOCKS, InetSocketAddress.createUnresolved("127.0.0.1", 4321)), relay)
  }

  @Test
  fun returnsTheContentType() {
    DownloadTestServer(1) {
      "HTTP/1.1 200 OK\r\nContent-Type: image/svg+xml\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray()
    }.use { server ->
      assertEquals("image/svg+xml", copyDownload(server.url, "Nora", null, { null }) { ByteArrayOutputStream() })
      server.await()
    }
  }

  @Test
  fun refererFollowsTheBrowsersDefaultPolicy() {
    val page = "https://user:pw@example.com/a?b=1#secret"
    assertEquals("https://example.com/a?b=1", refererFor(page, URL("https://example.com:443/i.jpg")))
    assertEquals("https://example.com/", refererFor(page, URL("https://cdn.example.com/i.jpg")))
    assertEquals(null, refererFor(page, URL("http://example.com/i.jpg")))
    assertEquals(null, refererFor("about:blank", URL("https://example.com/i.jpg")))
    assertEquals(null, refererFor(null, URL("https://example.com/i.jpg")))
  }

  @Test
  fun sendsOnlyTheHeadersThereAre() {
    val target = URL("https://example.com/file.zip")
    assertEquals(
      mapOf("User-Agent" to "Nora", "Referer" to "https://example.com/page", "Cookie" to "session=1"),
      downloadHeaders(target, "Nora", "https://example.com/page") { if (it == target.toString()) "session=1" else null }
    )
    assertEquals(mapOf("User-Agent" to "Nora"), downloadHeaders(target, "Nora", null) { null })
  }

  @Test
  fun rejectsNonHttpDownloads() {
    assertThrows(IllegalArgumentException::class.java) {
      copyDownload("file:///etc/hosts", "Nora", null, { null }) { ByteArrayOutputStream() }
    }
  }
}
