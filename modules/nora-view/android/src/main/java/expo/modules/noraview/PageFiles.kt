package expo.modules.noraview

import java.io.File
import java.io.FileOutputStream
import java.util.Base64

/**
 * Files a page is handing over piece by piece, as a video in one string takes several times its
 * size in memory. Written on the thread the page calls on, so the page waits for each piece.
 */
internal class PageFiles(private val directory: File) {
  private val files = HashMap<String, File>()

  /** False when the piece could not be kept; what came before it is gone then too. */
  @Synchronized
  fun append(id: String, content: String): Boolean {
    var file = files[id]
    return try {
      if (file == null) {
        directory.mkdirs()
        deleteLeftovers()
        file = File.createTempFile("page", null, directory)
        files[id] = file
      }
      FileOutputStream(file, true).use { it.write(Base64.getDecoder().decode(content)) }
      true
    } catch (e: Exception) {
      files.remove(id)
      file?.delete()
      false
    }
  }

  /** Of a run that ended in the middle of a file. Others can be in use by another view. */
  private fun deleteLeftovers() {
    val old = System.currentTimeMillis() - 24 * 60 * 60 * 1000
    directory.listFiles()?.forEach { if (it.lastModified() < old) it.delete() }
  }

  /** Hands over a complete file, which the caller has to delete. */
  @Synchronized
  fun take(id: String): File? = files.remove(id)

  /** Of files that were never completed. */
  @Synchronized
  fun clear() {
    files.values.forEach { it.delete() }
    files.clear()
  }
}
