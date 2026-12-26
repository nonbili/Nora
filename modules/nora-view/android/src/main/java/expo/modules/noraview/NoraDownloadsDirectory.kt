package expo.modules.noraview

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.provider.MediaStore
import java.io.IOException
import java.io.OutputStream

/** Saves into the shared Downloads directory without DownloadManager, which can't use Nora's proxy. */
internal object NoraDownloadsDirectory {
  /** `site` names the folder for it, or null for Downloads itself. `write` is given the function that opens the destination. Nothing is left behind if it throws. */
  fun save(context: Context, fileName: String, mimeType: String, site: String?, write: (() -> OutputStream) -> Unit): Uri {
    val resolver = context.contentResolver
    val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, ContentValues().apply {
      put(MediaStore.MediaColumns.DISPLAY_NAME, fileName)
      put(MediaStore.MediaColumns.MIME_TYPE, mimeType)
      put(MediaStore.MediaColumns.RELATIVE_PATH, downloadsRelativePath(site))
      // Hidden from other apps until it is complete.
      put(MediaStore.MediaColumns.IS_PENDING, 1)
    }) ?: throw IOException("Cannot create a file in Downloads")
    try {
      write { resolver.openOutputStream(uri, "w") ?: throw IOException("Cannot open download destination") }
      resolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
    } catch (error: Exception) {
      runCatching { resolver.delete(uri, null, null) }
      throw error
    }
    return uri
  }
}
