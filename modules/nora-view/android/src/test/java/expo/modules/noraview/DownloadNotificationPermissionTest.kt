package expo.modules.noraview

import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Test

class DownloadNotificationPermissionTest {
  @Test fun asksOnceAndHoldsEveryDownloadUntilTheAnswer() = runBlocking {
    val permission = DownloadNotificationPermission()
    var asked = 0
    var saved = 0
    var answer = {}
    val downloads = List(2) {
      launch {
        permission.ensure { onAnswer -> asked++; answer = onAnswer }
        saved++
      }
    }
    yield()
    assertEquals(0, saved)
    answer()
    downloads.forEach { it.join() }
    permission.ensure { asked++ }
    assertEquals(2, saved)
    assertEquals(1, asked)
  }

  @Test fun savesWithoutAnAnswer() = runBlocking {
    val permission = DownloadNotificationPermission(timeoutMs = 10)
    permission.ensure { }
    permission.ensure { error("asked again") }
    DownloadNotificationPermission().ensure { throw IllegalStateException("no activity") }
  }
}
