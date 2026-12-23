package expo.modules.noraview

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class NoraDownloadSiteTest {
  @Test
  fun namesTheFolderAfterTheSiteOfThePage() {
    assertEquals("Instagram", siteFolderFor("https://www.instagram.com/p/abc/?img_index=1"))
    assertEquals("Facebook", siteFolderFor("https://m.facebook.com/reel/1/"))
    assertEquals("X", siteFolderFor("https://x.com/nasa/status/1"))
    assertEquals("Reddit", siteFolderFor("https://old.reddit.com/r/rust/"))
  }

  @Test
  fun knowsWhereASiteKeepsItsMedia() {
    assertEquals("X", siteFolderFor("https://pbs.twimg.com/media/a.jpg?name=orig"))
    assertEquals("Instagram", siteFolderFor("https://instagram.fhnd1-1.fna.fbcdn.net/v/a.jpg"))
    assertEquals("Facebook", siteFolderFor("https://scontent.xx.fbcdn.net/v/a.jpg"))
  }

  @Test
  fun takesTheHostOfOtherSites() {
    assertEquals("example.com", siteFolderFor("https://www.example.com/a|b"))
    // Only the domain itself counts, not a host that ends alike.
    assertEquals("netflix.com", siteFolderFor("https://www.netflix.com/"))
    assertEquals("notx.com", siteFolderFor("https://notx.com/"))
  }

  @Test
  fun hasNoFolderWithoutASite() {
    assertNull(siteFolderFor(null))
    assertNull(siteFolderFor("about:blank"))
    assertNull(siteFolderFor("not a url"))
  }

  @Test
  fun keepsAFolderNameToOneFolder() {
    assertEquals("_.._a", safeFolderName("/../a"))
    assertNull(safeFolderName(".."))
    assertEquals("Nora/X/", downloadsSubPath("X"))
    assertEquals("", downloadsSubPath(null))
  }
}
