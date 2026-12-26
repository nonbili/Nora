package expo.modules.noraview

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CrashLimiterTest {
  @Test
  fun stopsReloadingAPageThatCrashesAgainSoon() {
    val limiter = CrashLimiter()
    assertTrue(limiter.shouldReload(1_000))
    assertFalse(limiter.shouldReload(5_000))
    assertFalse(limiter.shouldReload(9_000))
  }

  @Test
  fun reloadsAfterACrashLongAfterTheLastOne() {
    val limiter = CrashLimiter()
    assertTrue(limiter.shouldReload(1_000))
    assertTrue(limiter.shouldReload(3_600_000))
  }

  @Test
  fun startsOverWhenTheUserRetries() {
    val limiter = CrashLimiter()
    limiter.shouldReload(1_000)
    limiter.shouldReload(2_000)
    limiter.reset()
    assertTrue(limiter.shouldReload(3_000))
  }
}
