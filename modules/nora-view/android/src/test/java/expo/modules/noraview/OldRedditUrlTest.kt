package expo.modules.noraview

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class OldRedditUrlTest {
  @Test
  fun movesWwwPagesToOldReddit() {
    assertEquals("https://old.reddit.com", oldRedditUrl("https://www.reddit.com"))
    assertEquals("https://old.reddit.com/r/rust/?a=1", oldRedditUrl("https://www.reddit.com/r/rust/?a=1"))
    assertEquals(
      "https://old.reddit.com/login/?dest=https://www.reddit.com/",
      oldRedditUrl("https://www.reddit.com/login/?dest=https://www.reddit.com/")
    )
  }

  @Test
  fun leavesOtherPagesAlone() {
    assertNull(oldRedditUrl("https://old.reddit.com/r/rust/"))
    assertNull(oldRedditUrl("https://www.reddit.com.example.com/"))
    assertNull(oldRedditUrl("https://example.com/?u=https://www.reddit.com/"))
  }
}
