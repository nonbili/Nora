package expo.modules.noraview

import java.io.ByteArrayOutputStream
import java.io.IOException
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class NoraShareImageTest {
  private val types = mapOf("jpg" to "image/jpeg", "png" to "image/png", "webp" to "image/webp")
  private val lookup = object : MimeTypeLookup {
    override fun mimeTypeFor(extension: String) = types[extension]

    override fun extensionFor(mimeType: String) = types.entries.find { it.value == mimeType }?.key
  }

  private fun name(segment: String?, mimeType: String) = sharedImageName(segment, mimeType, lookup)

  @Test
  fun namesFollowTheRealType() {
    assertEquals("123_n.jpg", name("123_n.jpg", "image/jpeg"))
    assertEquals("123_n.webp", name("123_n.jpg", "image/webp"))
    assertEquals("GabcXYZ.jpg", name("GabcXYZ", "image/jpeg"))
  }

  @Test
  fun namesAreSafeFileNames() {
    assertEquals("image.png", name(null, "image/png"))
    assertEquals("image.png", name("..", "image/png"))
    assertEquals("passwd.png", name("../../etc/passwd", "image/png"))
    assertEquals("a_b.png", name("a:b.png", "image/png"))
  }

  @Test
  fun typeComesFromTheResponse() {
    fun type(decoded: String?, served: String?, name: String) = sharedImageType(decoded, served, name, lookup)
    assertEquals("image/webp", type("image/webp", "image/jpeg", "a.jpg"))
    assertEquals("image/svg+xml", type(null, "image/svg+xml; charset=utf-8", "logo"))
    assertEquals("image/png", type(null, "application/octet-stream", "a.png"))
    assertEquals("image/png", type(null, null, "a.png"))
    assertEquals(null, type(null, "text/html; charset=utf-8", "a.jpg"))
    assertEquals(null, type(null, null, "a"))
  }

  @Test
  fun oversizedImagesAreRejected() {
    val output = ByteArrayOutputStream()
    val limited = LimitedOutputStream(output, 4)
    limited.write(byteArrayOf(1, 2, 3))
    limited.write(4)
    assertThrows(IOException::class.java) { limited.write(byteArrayOf(5)) }
    assertArrayEquals(byteArrayOf(1, 2, 3, 4), output.toByteArray())
  }

  @Test
  fun onlyWebImagesCanBeShared() {
    assertTrue(canShareImage("https://example.com/a.jpg"))
    assertTrue(canShareImage("HTTP://example.com/a.jpg"))
    assertFalse(canShareImage("blob:https://example.com/1"))
    assertFalse(canShareImage("data:image/png;base64,AAAA"))
  }
}
