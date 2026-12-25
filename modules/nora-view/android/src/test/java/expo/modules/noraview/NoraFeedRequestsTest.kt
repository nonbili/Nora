package expo.modules.noraview

import java.io.Closeable
import java.io.File
import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.ServerSocket
import java.util.concurrent.Executors
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/** An HTTP proxy that answers plain requests itself; the hosts asked for do not exist. */
internal class TestProxy(private val answer: (String) -> String) : Closeable {
  private val server = ServerSocket(0, 10, InetAddress.getByName("127.0.0.1"))
  private val executor = Executors.newSingleThreadExecutor()
  val proxy = Proxy(Proxy.Type.HTTP, InetSocketAddress("127.0.0.1", server.localPort))
  val requests = mutableListOf<String>()

  init {
    executor.submit {
      while (!server.isClosed) {
        server.accept().use { socket ->
          val input = socket.getInputStream().bufferedReader()
          val lines = generateSequence { input.readLine()?.ifEmpty { null } }.toList()
          val length = lines.firstOrNull { it.startsWith("Content-Length:", true) }?.substringAfter(':')?.trim()?.toInt() ?: 0
          val body = CharArray(length).also { if (length > 0) input.read(it) }.concatToString()
          requests.add((lines + body).joinToString("\n"))
          socket.getOutputStream().write(answer(lines.first().split(" ")[1]).toByteArray())
        }
      }
    }
  }

  override fun close() {
    server.close()
    executor.shutdownNow()
  }
}

internal fun response(body: String, status: String = "200 OK", headers: String = "") =
  "HTTP/1.1 $status\r\nContent-Length: ${body.toByteArray().size}\r\n${headers}Connection: close\r\n\r\n$body"

class NoraFeedRequestsTest {
  private val account = mapOf("cookie" to "session=secret", "accept" to "text/html")

  @Test fun sendsHeadersThroughTheProxyAndReadsTheAnswer() {
    TestProxy { response("héllo", headers = "X-Rate: 1\r\n") }.use { server ->
      val answer = fetchFeed(FeedRequest(), "http://feed.invalid/a", "GET", account, null, server.proxy)
      assertEquals(200, answer["status"])
      assertEquals("héllo", answer["body"])
      assertEquals("1", (answer["headers"] as Map<*, *>)["x-rate"])
      assertTrue(server.requests.single().startsWith("GET http://feed.invalid/a "))
      assertTrue(server.requests.single().contains("cookie: session=secret"))
    }
  }

  @Test fun keepsCookiesWithinTheOriginOnly() {
    TestProxy { url ->
      when (url) {
        "http://feed.invalid/a" -> response("", "302 Found", "Location: /b\r\n")
        "http://feed.invalid/b" -> response("", "302 Found", "Location: http://other.invalid/c\r\n")
        else -> response("done")
      }
    }.use { server ->
      val answer = fetchFeed(FeedRequest(), "http://feed.invalid/a", "GET", account, null, server.proxy)
      assertEquals("http://other.invalid/c", answer["url"])
      assertEquals(listOf(true, true, false), server.requests.map { it.contains("session=secret") })
      assertTrue(server.requests.last().contains("accept: text/html"))
    }
  }

  @Test fun postsTheBodyAndReadsErrors() {
    TestProxy { response("slow down", "429 Too Many Requests") }.use { server ->
      val answer = fetchFeed(FeedRequest(), "http://feed.invalid/a", "POST", account, "q=1", server.proxy)
      assertEquals(429, answer["status"])
      assertEquals("slow down", answer["body"])
      assertTrue(server.requests.single().endsWith("\nq=1"))
    }
  }

  @Test fun failsWhenTheProxyIsUnreachable() {
    // The target is up, and must not be reached without the proxy.
    TestProxy { response("direct") }.use { target ->
      val port = (target.proxy.address() as InetSocketAddress).port
      val closed = ServerSocket(0).use { it.localPort }
      val proxy = Proxy(Proxy.Type.HTTP, InetSocketAddress("127.0.0.1", closed))
      assertThrows(IOException::class.java) {
        fetchFeed(FeedRequest(), "http://127.0.0.1:$port/", "GET", account, null, proxy)
      }
      assertTrue(target.requests.isEmpty())
    }
  }

  @Test fun sendsNothingOnceCancelled() {
    TestProxy { response("late") }.use { server ->
      val request = FeedRequest().apply { cancel() }
      assertThrows(IOException::class.java) { fetchFeed(request, "http://feed.invalid/a", "GET", account, null, server.proxy) }
      assertTrue(server.requests.isEmpty())
    }
  }

  @Test fun aDownloadCancelledWhileAnsweringLeavesNoFile() {
    val directory = java.nio.file.Files.createTempDirectory("feed").toFile()
    try {
      val request = FeedRequest()
      TestProxy { request.cancel(); response("late") }.use { server ->
        assertThrows(IOException::class.java) {
          downloadFeedFile(request, "http://cdn.invalid/ok", emptyMap(), File(directory, "a.jpg"), server.proxy)
        }
      }
      assertThrows(IOException::class.java) { request.complete { File(directory, "a.jpg").createNewFile() } }
      assertEquals(emptyList<String>(), directory.list()!!.toList())
    } finally {
      directory.deleteRecursively()
    }
  }

  @Test fun downloadsAFileAndRejectsErrorPages() {
    val file = File.createTempFile("feed", ".jpg").apply { delete() }
    try {
      TestProxy { if (it.endsWith("ok")) response("photo") else response("gone", "404 Not Found") }.use { server ->
        assertThrows(IOException::class.java) { downloadFeedFile(FeedRequest(), "http://cdn.invalid/no", emptyMap(), file, server.proxy) }
        assertFalse(file.exists())
        assertEquals(5L, downloadFeedFile(FeedRequest(), "http://cdn.invalid/ok", emptyMap(), file, server.proxy))
        assertEquals("photo", file.readText())
      }
    } finally {
      file.delete()
    }
  }
}
