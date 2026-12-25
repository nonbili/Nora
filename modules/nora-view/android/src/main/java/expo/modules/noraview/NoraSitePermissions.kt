package expo.modules.noraview

import android.app.Activity
import android.app.AlertDialog
import android.webkit.PermissionRequest

/** The profiles and origins that may use the microphone, until the app's process ends. */
private val microphoneGrants = mutableSetOf<Pair<String, String>>()

/**
 * Asks the user before a site gets the microphone: Android's own permission is for the whole app,
 * and says nothing of the site, or the frame in it, that wants to listen. One per WebView, used on
 * the main thread. `withAndroidPermission` asks for Android's permission if needed and tells
 * whether the app has it.
 */
internal class NoraSitePermissions(
  private val t: (String) -> String,
  private val withAndroidPermission: ((Boolean) -> Unit) -> Unit,
) {
  private var pending: PermissionRequest? = null
  private var dialog: AlertDialog? = null
  // Not asked again until the next page, so a refused frame can't keep asking.
  private val refused = mutableSetOf<String>()

  fun onRequest(activity: Activity?, request: PermissionRequest, profile: String) {
    // The app does not declare the camera, so Android never lets it have it.
    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE in request.resources) {
      request.deny()
      return
    }
    if (PermissionRequest.RESOURCE_AUDIO_CAPTURE !in request.resources) {
      request.grant(request.resources)
      return
    }
    // The origin of the frame that asks, which can be another site's than the page's.
    val origin = request.origin.toString().trimEnd('/')
    if (activity == null || activity.isFinishing || pending != null || origin in refused) {
      request.deny()
      return
    }
    pending = request
    if ((profile to origin) in microphoneGrants) {
      grantWithAndroidPermission(request)
      return
    }
    dialog = AlertDialog.Builder(activity)
      .setMessage(t("microphone_request").replace("%s", origin))
      .setPositiveButton(t("microphone_allow")) { _, _ ->
        microphoneGrants.add(profile to origin)
        grantWithAndroidPermission(request)
      }
      .setNegativeButton(t("microphone_deny")) { _, _ -> refuse(request, origin) }
      .setOnCancelListener { refuse(request, origin) }
      .show()
  }

  private fun refuse(request: PermissionRequest, origin: String) {
    refused.add(origin)
    finish(request, false)
  }

  private fun grantWithAndroidPermission(request: PermissionRequest) {
    withAndroidPermission { granted -> finish(request, granted) }
  }

  private fun finish(request: PermissionRequest, granted: Boolean) {
    // The page can have withdrawn it while the user was asked.
    if (pending !== request) return
    pending = null
    dialog = null
    if (granted) request.grant(request.resources) else request.deny()
  }

  fun onRequestCanceled(request: PermissionRequest) {
    if (pending === request) dismiss()
  }

  fun onPageStarted() {
    dismiss()
    refused.clear()
  }

  /** Drops the request being asked about, when its page or its window goes away. */
  fun dismiss() {
    pending = null
    dialog?.dismiss()
    dialog = null
  }
}
