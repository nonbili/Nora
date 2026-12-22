package expo.modules.noraview

import android.app.Activity
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.net.Uri
import android.webkit.CookieManager
import android.webkit.WebView
import android.widget.Toast
import androidx.core.content.FileProvider
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.io.File
import java.io.IOException
import java.io.OutputStream
import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Own subclass, so the manifest entry can't clash with another library's FileProvider. */
class NoraShareProvider : FileProvider()

private const val SHARED_IMAGE_MAX_AGE_MS = 24 * 60 * 60 * 1000L
private const val SHARED_IMAGE_MAX_BYTES = 100 * 1024 * 1024L

/** Fails once more than `limit` bytes are written, so a bad response can't fill the storage. */
internal class LimitedOutputStream(private val output: OutputStream, private val limit: Long) : OutputStream() {
  private var written = 0L

  private fun count(bytes: Int) {
    written += bytes
    if (written > limit) throw IOException("Image is too large to share")
  }

  override fun write(byte: Int) {
    count(1)
    output.write(byte)
  }

  override fun write(bytes: ByteArray, offset: Int, length: Int) {
    count(length)
    output.write(bytes, offset, length)
  }

  override fun flush() = output.flush()

  override fun close() = output.close()
}

/** Cookies of the profile this WebView browses with. */
internal fun cookieManagerFor(webView: WebView): CookieManager =
  if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
    WebViewCompat.getProfile(webView).cookieManager
  } else {
    CookieManager.getInstance()
  }

internal fun canShareImage(url: String): Boolean =
  url.substringBefore(':', "").lowercase() in setOf("http", "https")

/**
 * Names a shared image after its real type: CDNs serve WebP under .jpg names, and the
 * receiving app may go by either the name or the MIME type.
 */
internal fun sharedImageName(
  lastPathSegment: String?,
  mimeType: String,
  mimeTypes: MimeTypeLookup = systemMimeTypes
): String {
  val name = lastPathSegment.orEmpty().substringAfterLast('/')
  val base = name.substringBeforeLast('.')
    .replace(Regex("[^\\p{L}\\p{N}._-]"), "_")
    .trim('.')
    .take(80)
    .ifEmpty { "image" }
  val extension = mimeTypes.extensionFor(mimeType) ?: name.substringAfterLast('.', "").takeIf {
    mimeTypes.mimeTypeFor(it.lowercase()) == mimeType
  }
  return if (extension == null) base else "$base.$extension"
}

/**
 * `decoded` is the type read off the bytes. Formats this Android version can't decode (SVG, AVIF)
 * go by the server's type instead, and by the name only when the server gave no real type, so
 * that a login page answering for a .jpg isn't shared as an image.
 */
internal fun sharedImageType(
  decoded: String?,
  contentType: String?,
  lastPathSegment: String?,
  mimeTypes: MimeTypeLookup = systemMimeTypes
): String? {
  if (decoded != null) return decoded
  val served = contentType.orEmpty().substringBefore(';').trim().lowercase()
  val type = if (served == "" || served == "application/octet-stream") {
    mimeTypes.mimeTypeFor(lastPathSegment.orEmpty().substringAfterLast('.', "").lowercase())
  } else {
    served
  }
  return type?.takeIf { it.startsWith("image/") }
}

private fun decodedImageType(file: File): String? {
  val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
  BitmapFactory.decodeFile(file.path, options)
  return options.outMimeType
}

private fun fetchSharedImage(
  context: Context,
  url: String,
  userAgent: String,
  pageUrl: String?,
  cookies: CookieManager
): Pair<Uri, String> {
  val root = File(context.cacheDir, "shared-images")
  // The receiving app may read the file long after the share sheet closed, so files are
  // only cleaned up by a later share.
  root.listFiles()
    ?.filter { it.lastModified() < System.currentTimeMillis() - SHARED_IMAGE_MAX_AGE_MS }
    ?.forEach { it.deleteRecursively() }
  val folder = File(root, UUID.randomUUID().toString())
  try {
    if (!folder.mkdirs()) throw IOException("Cannot create share folder")
    val download = File(folder, "download")
    val contentType = copyDownload(url, userAgent, pageUrl, cookies::getCookie, nouController.browsingProxy) {
      LimitedOutputStream(download.outputStream(), SHARED_IMAGE_MAX_BYTES)
    }
    if (download.length() == 0L) throw IOException("Empty image")
    val source = Uri.parse(url)
    val mimeType = sharedImageType(decodedImageType(download), contentType, source.lastPathSegment)
      ?: throw IOException("Not an image")
    val image = File(folder, sharedImageName(source.lastPathSegment, mimeType))
    if (!download.renameTo(image)) throw IOException("Cannot name shared image")
    return FileProvider.getUriForFile(context, "${context.packageName}.NoraShareProvider", image) to mimeType
  } catch (error: Exception) {
    folder.deleteRecursively()
    throw error
  }
}

/** Fetches the image and opens the system share sheet with the file itself. */
internal fun shareImage(activity: Activity, webView: WebView, url: String, t: (String) -> String) {
  val context = activity.applicationContext
  CoroutineScope(Dispatchers.Main).launch {
    try {
      val userAgent = webView.settings.userAgentString
      val pageUrl = webView.url
      val cookies = cookieManagerFor(webView)
      val (uri, mimeType) = withContext(Dispatchers.IO) {
        fetchSharedImage(context, url, userAgent, pageUrl, cookies)
      }
      if (activity.isFinishing || activity.isDestroyed) return@launch
      val intent = Intent(Intent.ACTION_SEND).apply {
        type = mimeType
        putExtra(Intent.EXTRA_STREAM, uri)
        // The read grant, and the share sheet's preview, go by the clip data.
        clipData = ClipData.newRawUri(null, uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      activity.startActivity(Intent.createChooser(intent, null))
    } catch (error: Exception) {
      if (error is CancellationException) throw error
      nouController.log("Share image failed: ${error.message}")
      Toast.makeText(context, t("toast_downloadFailed"), Toast.LENGTH_LONG).show()
    }
  }
}
