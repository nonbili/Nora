package expo.modules.noraview

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Android 13 and later drop the notification of a saved file unless the user allowed them. Asked at
 * the first save, so the prompt has context, and only once while the app runs: a decline leaves the
 * toast. Used on the main thread.
 */
internal class DownloadNotificationPermission(private val timeoutMs: Long = 60_000) {
  private var answer: CompletableDeferred<Unit>? = null

  /** Waits for the answer, also to what another download asked; `ask` calls back once there is one. */
  suspend fun ensure(ask: (() -> Unit) -> Unit) {
    val current = answer ?: CompletableDeferred<Unit>().also { asked ->
      answer = asked
      try {
        ask { asked.complete(Unit) }
      } catch (_: Exception) {
        asked.complete(Unit)
      }
    }
    // An answer can get lost with the activity, which must not keep any file from being saved.
    if (withTimeoutOrNull(timeoutMs) { current.await() } == null) current.complete(Unit)
  }
}

internal val downloadNotificationPermission = DownloadNotificationPermission()
