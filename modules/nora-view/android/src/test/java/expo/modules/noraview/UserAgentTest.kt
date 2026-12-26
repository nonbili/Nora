package expo.modules.noraview

import org.junit.Assert.assertEquals
import org.junit.Test

class UserAgentTest {
  private val windows = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36"
  private val android = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36"

  @Test fun takesTheVersionOfTheInstalledWebView() {
    assertEquals("144.0.7559.76", chromeVersionOf("144.0.7559.76"))
    // Huawei's own numbers, and none at all.
    assertEquals("150.0.0.0", chromeVersionOf("14.0.0.331"))
    assertEquals("150.0.0.0", chromeVersionOf(null))
  }

  @Test fun replacesTheVersionAUserAgentWasMadeWith() {
    assertEquals(android.replace("150", "144"), withChromeVersion(android, "144"))
    assertEquals("Nora", withChromeVersion("Nora", "144"))
  }

  @Test fun namesTheSamePlatformAsTheUserAgent() {
    assertEquals(UserAgentPlatform("Android", "15", mobile = true, desktop = false), platformOf(android, "15"))
    assertEquals(UserAgentPlatform("Android", "15", mobile = false, desktop = false), platformOf(android.replace("Mobile ", ""), "15"))
    assertEquals(UserAgentPlatform("Windows", "10.0.0", mobile = false, desktop = true), platformOf(windows, "15"))
    assertEquals("Linux", platformOf("Mozilla/5.0 (X11; Linux x86_64) Chrome/150.0.0.0 Safari/537.36", "15").name)
  }
}
