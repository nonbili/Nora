package expo.modules.noraview

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class XueqiuHostTest {
  @Test
  fun acceptsTheSiteAndItsSubdomains() {
    assertTrue(isXueqiuHost("xueqiu.com"))
    assertTrue(isXueqiuHost("www.xueqiu.com"))
    assertTrue(isXueqiuHost("broker.xueqiu.com"))
  }

  @Test
  fun refusesAHostThatOnlyLooksLikeIt() {
    assertFalse(isXueqiuHost(null))
    assertFalse(isXueqiuHost("notxueqiu.com"))
    assertFalse(isXueqiuHost("xueqiu.com.evil.net"))
  }
}
