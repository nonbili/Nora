package expo.modules.noraview

import android.os.Environment
import java.io.File
import java.net.URI

/** The folder under Downloads that holds the folders of the sites. */
private const val DOWNLOADS_SUBFOLDER = "Nora"

// The names are those the app has for the sites, so what a page and the feed save meet in one
// folder. The hosts their media comes from are here too, for an image opened by itself.
private val siteFolders = listOf(
  "Instagram" to listOf("instagram.com", "cdninstagram.com"),
  "Facebook" to listOf("facebook.com", "messenger.com", "fbcdn.net"),
  "X" to listOf("x.com", "twitter.com", "twimg.com"),
  "Threads" to listOf("threads.com", "threads.net"),
  "TikTok" to listOf("tiktok.com"),
  "Reddit" to listOf("reddit.com", "redd.it", "redditmedia.com"),
  "Bluesky" to listOf("bsky.app"),
  "Tumblr" to listOf("tumblr.com"),
  "Pinterest" to listOf("pinterest.com", "pinimg.com"),
  "LinkedIn" to listOf("linkedin.com", "licdn.com"),
  "YouTube" to listOf("youtube.com", "youtu.be"),
)

/** The name of the folder for what a page saves: the site's, or its host when Nora has no name for it. */
internal fun siteFolderFor(pageUrl: String?): String? {
  // Only the origin, as the rest of an address a page has may not be a valid one.
  val origin = Regex("^https?://[^/?#]+", RegexOption.IGNORE_CASE).find(pageUrl ?: return null)?.value ?: return null
  val url = try {
    URI(origin)
  } catch (_: Exception) {
    return null
  }
  val host = url.host?.lowercase()?.trimEnd('.') ?: return null
  // Instagram's media is on Facebook's servers as well, as instagram.fhnd1-1.fna.fbcdn.net.
  if (host.startsWith("instagram.") && host.endsWith(".fbcdn.net")) return "Instagram"
  return siteFolders.firstOrNull { (_, domains) -> domains.any { host == it || host.endsWith(".$it") } }?.first
    ?: safeFolderName(host.removePrefix("www.").removePrefix("m."))
}

/** A single folder name, or null when nothing is left of it. */
internal fun safeFolderName(name: String?): String? =
  name?.replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), "_")?.trim(' ', '.')?.ifEmpty { null }

/** Where in Downloads the files of a site go, as `Nora/X/`; empty for Downloads itself. */
internal fun downloadsSubPath(site: String?): String = if (site == null) "" else "$DOWNLOADS_SUBFOLDER/$site/"

/**
 * The path in Downloads for DownloadManager to save `name` at, with its folder made first: downloads
 * that start together each try to make it, and one that fails waits long for its retry.
 */
internal fun downloadManagerSubPath(site: String?, name: String): String {
  val folder = downloadsSubPath(site)
  if (folder.isNotEmpty()) {
    synchronized(siteFolders) {
      // DownloadManager still tries when Nora may not make it, as on Android 10.
      runCatching { File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), folder).mkdirs() }
    }
  }
  return folder + name
}

/** The same as MediaStore's RELATIVE_PATH. */
internal fun downloadsRelativePath(site: String?): String =
  if (site == null) Environment.DIRECTORY_DOWNLOADS else "${Environment.DIRECTORY_DOWNLOADS}/${downloadsSubPath(site)}"
