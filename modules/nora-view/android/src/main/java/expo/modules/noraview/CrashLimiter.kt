package expo.modules.noraview

private const val CRASH_LOOP_MS = 60_000L

/** Tells a page that crashes again soon after it was reloaded, which would go on forever. */
internal class CrashLimiter {
  private var lastCrashAt: Long? = null

  /** Whether to load the page again after a crash at `now`, in milliseconds. */
  fun shouldReload(now: Long): Boolean {
    val previous = lastCrashAt
    lastCrashAt = now
    return previous == null || now - previous > CRASH_LOOP_MS
  }

  /** The user asked for the page again. */
  fun reset() {
    lastCrashAt = null
  }
}
