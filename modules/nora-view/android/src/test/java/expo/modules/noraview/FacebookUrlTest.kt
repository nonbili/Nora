package expo.modules.noraview

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FacebookUrlTest {
  @Test
  fun detectsMessengerAndMarketplacePathsOnFacebookHosts() {
    assertTrue(isMessengerUrl("https://www.facebook.com/messages"))
    assertTrue(isMessengerUrl("https://m.facebook.com/messages/t/123/"))
    assertTrue(isMarketplaceUrl("https://www.facebook.com/marketplace"))
    assertTrue(isMarketplaceUrl("https://m.facebook.com/marketplace/item/123456/"))
    assertTrue(isDesktopFacebookUrl("https://m.facebook.com/marketplace/item/123456/"))

    assertFalse(isMarketplaceUrl("https://m.facebook.com/marketplace-other"))
    assertFalse(isMarketplaceUrl("http://m.facebook.com/marketplace/"))
    assertFalse(isMarketplaceUrl("https://example.com/marketplace/"))
  }

  @Test
  fun rewritesMobileFacebookUrlToDesktop() {
    assertEquals(
      "https://www.facebook.com/marketplace/item/123456/?ref=search",
      desktopFacebookUrl("https://m.facebook.com/marketplace/item/123456/?ref=search"),
    )
    assertEquals(
      "https://www.facebook.com/messages/",
      desktopFacebookUrl("https://m.facebook.com/messages/"),
    )
  }

  @Test
  fun keepsMarketplaceAndMessengerOnDesktopWithoutStuckDesktopFeed() {
    assertFalse(
      shouldRedirectFacebookToMobile(
        currentUrl = "https://m.facebook.com/",
        targetUrl = "https://www.facebook.com/marketplace/item/123456/",
        desktopMode = false,
      ),
    )
    assertFalse(
      shouldRedirectFacebookToMobile(
        currentUrl = "https://m.facebook.com/",
        targetUrl = "https://www.facebook.com/messages/",
        desktopMode = false,
      ),
    )
    assertTrue(
      shouldRedirectFacebookToMobile(
        currentUrl = "https://www.facebook.com/marketplace/item/123456/",
        targetUrl = "https://www.facebook.com/",
        desktopMode = false,
      ),
    )
    assertFalse(
      shouldRedirectFacebookToMobile(
        currentUrl = "https://www.facebook.com/messages/t/123/",
        targetUrl = "https://www.facebook.com/photo/?fbid=1",
        desktopMode = false,
      ),
    )
  }

  @Test
  fun sendsReferrerOnlyForMobilePostLinks() {
    listOf(
      "https://m.facebook.com/share/19z2nkSTjZ/",
      "https://m.facebook.com/share/p/1CdWgAVvFw/?mibextid=abc",
      "https://m.facebook.com/story.php?story_fbid=1&id=2",
      "https://m.facebook.com/permalink.php?story_fbid=1&id=2",
      "https://m.facebook.com/someone/posts/some-title/123/",
      "https://m.facebook.com/groups/123/permalink/456/",
      "https://m.facebook.com/story.php?story_fbid=1&id=2&__cft__[0]=AZX",
    ).forEach { assertEquals(it, "https://www.google.com/", facebookPostReferrer(it)) }

    listOf(
      "https://m.facebook.com/",
      "https://m.facebook.com/someone",
      "https://m.facebook.com/groups/123/",
      "https://m.facebook.com/share/r/abc/",
      "https://m.facebook.com/share/v/abc/",
      "https://www.facebook.com/share/19z2nkSTjZ/",
      "https://example.com/share/19z2nkSTjZ/",
    ).forEach { assertNull(it, facebookPostReferrer(it)) }
  }

  @Test
  fun loadsPostLinksReachedFromAPageAgain() {
    val post = "https://m.facebook.com/share/p/1CdWgAVvFw/"
    assertTrue(shouldLoadFacebookPost(post, isRedirect = false, carriesReferrer = false))
    assertTrue(shouldLoadFacebookPost(post, isRedirect = false, carriesReferrer = true))
    assertTrue(shouldLoadFacebookPost(post, isRedirect = true, carriesReferrer = false))
    assertFalse(shouldLoadFacebookPost(post, isRedirect = true, carriesReferrer = true))
    assertFalse(shouldLoadFacebookPost("https://m.facebook.com/", isRedirect = false, carriesReferrer = false))
  }
}
