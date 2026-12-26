package expo.modules.noraview

import java.io.File
import java.nio.file.Files
import java.util.Base64
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PageFilesTest {
  private val directory: File = Files.createTempDirectory("page-files").toFile()
  private val pages = PageFiles(directory)
  private fun encoded(vararg bytes: Byte) = Base64.getEncoder().encodeToString(bytes)

  @After fun cleanUp() {
    directory.deleteRecursively()
  }

  @Test fun joinsThePiecesOfEachFile() {
    assertTrue(pages.append("a", encoded(1, 2)))
    assertTrue(pages.append("b", encoded(9)))
    assertTrue(pages.append("a", encoded(3)))
    assertArrayEquals(byteArrayOf(1, 2, 3), pages.take("a")!!.readBytes())
    assertArrayEquals(byteArrayOf(9), pages.take("b")!!.readBytes())
    assertNull(pages.take("a"))
  }

  @Test fun dropsAFileWithABrokenPiece() {
    assertTrue(pages.append("a", encoded(1)))
    assertFalse(pages.append("a", "*"))
    assertNull(pages.take("a"))
    assertEquals(0, directory.list()!!.size)
  }

  @Test fun neverUsesTheIdAsAPath() {
    assertTrue(pages.append("../../evil", encoded(1)))
    assertEquals(directory.canonicalFile, pages.take("../../evil")!!.canonicalFile.parentFile)
  }

  @Test fun deletesWhatAnEarlierRunLeft() {
    val old = File(directory, "old").apply { writeText("x"); setLastModified(System.currentTimeMillis() - 48L * 60 * 60 * 1000) }
    val recent = File(directory, "recent").apply { writeText("x") }
    pages.append("a", encoded(1))
    assertFalse(old.exists())
    assertTrue(recent.exists())
  }

  @Test fun clearsOnlyWhatWasNotTaken() {
    pages.append("a", encoded(1))
    pages.append("b", encoded(2))
    val taken = pages.take("a")!!
    pages.clear()
    assertEquals(listOf(taken.name), directory.list()!!.toList())
  }
}
