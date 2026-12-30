package expo.modules.noraview

import android.app.Activity
import android.app.AlertDialog
import android.appwidget.AppWidgetManager
import android.content.Intent
import android.content.res.Configuration
import android.os.Bundle

/** Asks which timeline a widget shows, when there is any beside the whole feed. */
class NoraFeedWidgetConfigActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    // Until one is chosen, leaving takes the new widget away again.
    setResult(RESULT_CANCELED)
    val id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
    // Any app can start this, as some launchers do so themselves.
    if (!NoraFeedWidget.isFeedWidget(this, id)) {
      finish()
      return
    }

    val data = NoraFeedWidget.load(this)
    val feeds = NoraFeedWidget.feeds(data)
    if (feeds.size < 2) {
      choose(id, "")
      return
    }
    val timeline = NoraFeedWidget.timelineOf(this, id)
    val isDark = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
    val theme =
      if (isDark) android.R.style.Theme_DeviceDefault_Dialog_Alert else android.R.style.Theme_DeviceDefault_Light_Dialog_Alert
    AlertDialog.Builder(this, theme)
      .setTitle(data?.optString("title"))
      .setSingleChoiceItems(
        feeds.map { "${it.optString("emoji")} ${it.optString("name")}" }.toTypedArray(),
        feeds.indexOfFirst { it.optString("id") == timeline }.coerceAtLeast(0),
      ) { dialog, index ->
        choose(id, feeds[index].optString("id"))
        dialog.dismiss()
      }
      .setOnCancelListener { finish() }
      .show()
  }

  private fun choose(id: Int, timeline: String) {
    NoraFeedWidget.setTimeline(this, id, timeline)
    setResult(RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id))
    finish()
  }
}
