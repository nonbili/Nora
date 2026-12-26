package expo.modules.noraview

import android.webkit.WebViewClient
import org.junit.Assert.assertEquals
import org.junit.Test

class LoadErrorTest {
  @Test
  fun tellsWhatToCheck() {
    assertEquals("loadError_notFound", loadErrorMessageKey(WebViewClient.ERROR_HOST_LOOKUP, false))
    assertEquals("loadError_timeout", loadErrorMessageKey(WebViewClient.ERROR_TIMEOUT, false))
    assertEquals("loadError_connect", loadErrorMessageKey(WebViewClient.ERROR_UNKNOWN, false))
  }

  @Test
  fun pointsToTheProxyWhileOneIsOn() {
    assertEquals("loadError_proxy", loadErrorMessageKey(WebViewClient.ERROR_CONNECT, true))
  }
}
