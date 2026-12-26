package expo.modules.noraview

import android.webkit.JavascriptInterface
import java.util.UUID

/**
 * What pages call Nora through. Android adds a JavaScript interface to every frame of a page, ads
 * included, and does not tell which one called, so each call has to bring a token that only the
 * main frame is given: `mainFrameScript` is to be run with evaluateJavascript, which no other
 * frame sees.
 */
class NouJsInterface(private val noraView: NoraView) {
  private val token = UUID.randomUUID().toString()

  /** Sets up `window.NoraI`, which the content scripts use, in the main frame. Can be run again. */
  internal val mainFrameScript = bridgeScript(token)

  private inline fun fromMainFrame(token: String?, block: () -> Unit) {
    if (token == this.token) block()
  }

  @JavascriptInterface
  fun onMessage(token: String?, payload: String) = fromMainFrame(token) {
    noraView.onMessage(mapOf("payload" to payload))
  }

  /** A piece of a file, in base64; a `save-file` message with the same id ends it. */
  @JavascriptInterface
  fun saveChunk(token: String?, id: String, content: String): Boolean =
    token == this.token && noraView.pageFiles.append(id, content)

  // Called from the page whenever the screen area covered by its scrolled away
  // inner scrollers changes, so pull to refresh can ignore drags that start
  // inside a scrolled feed.
  @JavascriptInterface
  fun setScrolledRegions(token: String?, rects: String) = fromMainFrame(token) {
    noraView.setScrolledRegions(rects)
  }

  // Called from the page while it holds a video to speed it up, so sliding to pick
  // a speed can't turn into a pull to refresh.
  @JavascriptInterface
  fun setPullToRefreshSuspended(token: String?, suspended: Boolean) = fromMainFrame(token) {
    noraView.setPullToRefreshSuspended(suspended)
  }

  // Called from the page when a long-press starts on an element with its own
  // long-press action (e.g. Facebook reaction picker), so Android's context menu
  // does not open on top of it.
  @JavascriptInterface
  fun setContextMenuSuppressed(token: String?, suppressed: Boolean) = fromMainFrame(token) {
    noraView.setContextMenuSuppressed(suppressed)
  }

  companion object {
    /** The name of the interface itself; pages use `window.NoraI`. */
    const val NAME = "NoraBridge"

    internal fun bridgeScript(token: String): String {
      val methods = listOf("onMessage", "setScrolledRegions", "setPullToRefreshSuspended", "setContextMenuSuppressed")
        .joinToString(",") { "$it:function(v){b.$it(t,v)}" } + ",saveChunk:function(i,c){return b.saveChunk(t,i,c)}"
      return "(function(){var b=window.$NAME,t=${'"'}$token${'"'};if(!b||window.NoraI)return;window.NoraI={$methods}})();"
    }
  }
}
