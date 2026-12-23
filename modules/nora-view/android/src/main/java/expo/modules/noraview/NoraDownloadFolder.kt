package expo.modules.noraview

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import java.io.IOException

/** Writes downloads into the folder picked in Settings, a tree URI the app holds a persisted grant for. */
internal object NoraDownloadFolder {
  /** The grant is gone: the folder was removed, or the user revoked it from system settings. */
  class UnavailableException : IOException("Download folder access was lost")

  /** `site` names the folder inside the picked one for it, or null for the picked one itself. */
  fun createDocument(context: Context, folder: String, fileName: String, mimeType: String, site: String?): Uri {
    val tree = Uri.parse(folder)
    val resolver = context.contentResolver
    val hasAccess = DocumentsContract.isTreeUri(tree) &&
      resolver.persistedUriPermissions.any { it.uri == tree && it.isWritePermission }
    if (!hasAccess) throw UnavailableException()
    val parent = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))
    val directory = if (site == null) parent else siteDirectory(context, tree, parent, site)
    // The provider renames on a name clash, as "name (1).ext".
    return try {
      DocumentsContract.createDocument(resolver, directory, mimeType, fileName)
    } catch (error: Exception) {
      if (error is SecurityException) throw UnavailableException()
      throw error
    } ?: throw IOException("Cannot create a file in the download folder")
  }

  // One at a time: two downloads that both found none would each make one, the second as "X (1)".
  @Synchronized
  private fun siteDirectory(context: Context, tree: Uri, parent: Uri, name: String): Uri {
    val resolver = context.contentResolver
    val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getDocumentId(parent))
    try {
      resolver.query(
        children,
        arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE),
        null, null, null
      )?.use { cursor ->
        while (cursor.moveToNext()) {
          // Shared storage does not tell case apart, so neither does this.
          if (cursor.getString(2) == Document.MIME_TYPE_DIR && name.equals(cursor.getString(1), ignoreCase = true)) {
            return DocumentsContract.buildDocumentUriUsingTree(tree, cursor.getString(0))
          }
        }
      }
      return DocumentsContract.createDocument(resolver, parent, Document.MIME_TYPE_DIR, name)
        ?: throw IOException("Cannot create a folder in the download folder")
    } catch (error: SecurityException) {
      throw UnavailableException()
    }
  }

  fun failureMessageKey(error: Throwable): String =
    if (error is UnavailableException) "toast_downloadFolderUnavailable" else "toast_downloadFailed"
}
