package expo.modules.noraview

import java.io.IOException
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.ServerSocket
import okhttp3.OkHttpClient
import okhttp3.Request
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class NoraImageProxyTest {
  private val base = OkHttpClient()
  private fun get(proxy: Proxy?, url: String) =
    imageClient(base, proxy).newCall(Request.Builder().url(url).build()).execute().use { it.body!!.string() }

  @Test fun asksTheProxyForImages() {
    TestProxy { response("image") }.use { server ->
      assertEquals("image", get(server.proxy, "http://cdn.invalid/a.jpg"))
      assertEquals("GET http://cdn.invalid/a.jpg HTTP/1.1", server.requests.single().lines().first())
    }
  }

  @Test fun neverConnectsDirectlyWhenTheProxyFails() {
    val closed = ServerSocket(0).use { it.localPort }
    // Answers as a site itself would, when asked directly.
    TestProxy { response("direct") }.use { site ->
      val url = "http://127.0.0.1:${(site.proxy.address() as InetSocketAddress).port}/a.jpg"
      assertEquals("direct", get(null, url))
      assertThrows(IOException::class.java) { get(Proxy(Proxy.Type.HTTP, InetSocketAddress("127.0.0.1", closed)), url) }
      assertEquals(1, site.requests.size)
    }
  }
}
