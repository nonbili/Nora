package expo.modules.noraview

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Shader
import android.graphics.Typeface
import android.net.Uri
import android.text.SpannableString
import android.text.Spanned
import android.text.format.DateUtils
import android.text.style.StyleSpan
import android.util.AtomicFile
import android.view.View
import android.widget.RemoteViews
import android.widget.RemoteViewsService
import java.io.File
import org.json.JSONObject

/**
 * The feed, or one of its timelines, on the home screen. lib/feed-widget.ts writes what it shows
 * whenever the posts change; the widget only draws that, and asks no site for anything.
 */
class NoraFeedWidget : AppWidgetProvider() {
  // Also every half an hour, for the ages of the posts.
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = update(context, ids)

  override fun onDeleted(context: Context, ids: IntArray) {
    val editor = preferences(context).edit()
    ids.forEach { editor.remove(it.toString()) }
    editor.apply()
  }

  companion object {
    private fun preferences(context: Context) = context.getSharedPreferences("nora.feedWidget", Context.MODE_PRIVATE)

    // Out of the backups: it is written again from the posts.
    private fun file(context: Context) = AtomicFile(File(context.noBackupFilesDir, "feed-widget.json"))

    @Synchronized
    fun save(context: Context, data: String) {
      val file = file(context)
      val stream = file.startWrite()
      try {
        stream.write(data.toByteArray())
        file.finishWrite(stream)
      } catch (e: Exception) {
        file.failWrite(stream)
        throw e
      }
      val ids = AppWidgetManager.getInstance(context).getAppWidgetIds(ComponentName(context, NoraFeedWidget::class.java))
      update(context, ids)
    }

    /** What was last written, or null before the app ran for the first time. */
    // Under the lock of save: a read of an AtomicFile being written can undo the write.
    @Synchronized
    fun load(context: Context): JSONObject? =
      try {
        JSONObject(file(context).readFully().toString(Charsets.UTF_8))
      } catch (e: Exception) {
        null
      }

    fun feeds(data: JSONObject?): List<JSONObject> {
      val feeds = data?.optJSONArray("feeds") ?: return emptyList()
      return (0 until feeds.length()).mapNotNull { feeds.optJSONObject(it) }
    }

    fun isFeedWidget(context: Context, id: Int): Boolean =
      AppWidgetManager.getInstance(context).getAppWidgetInfo(id)?.provider == ComponentName(context, NoraFeedWidget::class.java)

    fun timelineOf(context: Context, id: Int): String = preferences(context).getString(id.toString(), null).orEmpty()

    fun setTimeline(context: Context, id: Int, timeline: String) {
      preferences(context).edit().putString(id.toString(), timeline).commit()
      update(context, intArrayOf(id))
    }

    /** The feed a widget shows: the whole one when its timeline is gone. */
    fun feedOf(context: Context, id: Int): JSONObject? {
      val feeds = feeds(load(context))
      val timeline = timelineOf(context, id)
      return feeds.find { it.optString("id") == timeline } ?: feeds.firstOrNull()
    }

    // The same VIEW intent as a notification or a pinned feed.
    private fun viewIntent(context: Context): Intent? =
      context.packageManager.getLaunchIntentForPackage(context.packageName)
        ?.setAction(Intent.ACTION_VIEW)
        ?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

    private fun update(context: Context, ids: IntArray) {
      if (ids.isEmpty()) return
      val manager = AppWidgetManager.getInstance(context)
      ids.forEach { manager.updateAppWidget(it, buildViews(context, it)) }
      @Suppress("DEPRECATION")
      manager.notifyAppWidgetViewDataChanged(ids, R.id.nora_widget_posts)
    }

    private fun buildViews(context: Context, id: Int): RemoteViews {
      val feed = feedOf(context, id)
      val views = RemoteViews(context.packageName, R.layout.nora_feed_widget)
      views.setTextViewText(
        R.id.nora_widget_title,
        feed?.let { "${it.optString("emoji")} ${it.optString("name")}" } ?: context.getString(R.string.nora_feed_widget_label),
      )
      views.setTextViewText(
        R.id.nora_widget_empty,
        feed?.optString("empty") ?: context.getString(R.string.nora_feed_widget_open),
      )
      // The data tells the widgets apart: extras alone would give them all one list.
      val adapter = Intent(context, NoraFeedWidgetService::class.java)
        .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
        .setData(Uri.parse("nora-widget://$id"))
      @Suppress("DEPRECATION")
      views.setRemoteAdapter(R.id.nora_widget_posts, adapter)
      views.setEmptyView(R.id.nora_widget_posts, R.id.nora_widget_empty)

      val feedUrl = feed?.optString("url") ?: "nora://feed"
      viewIntent(context)?.setData(Uri.parse(feedUrl))?.let {
        val open = PendingIntent.getActivity(context, id, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        views.setOnClickPendingIntent(R.id.nora_widget_title, open)
        views.setOnClickPendingIntent(R.id.nora_widget_empty, open)
      }
      // Each post fills in its own link, so this one has to be mutable; it names Nora's activity.
      viewIntent(context)?.let {
        views.setPendingIntentTemplate(
          R.id.nora_widget_posts,
          PendingIntent.getActivity(context, id, it, PendingIntent.FLAG_UPDATE_CURRENT or mutableFlag),
        )
      }
      return views
    }

    private val mutableFlag =
      if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
  }
}

class NoraFeedWidgetService : RemoteViewsService() {
  override fun onGetViewFactory(intent: Intent): RemoteViewsFactory =
    PostsFactory(applicationContext, intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID))
}

private class PostsFactory(private val context: Context, private val widgetId: Int) : RemoteViewsService.RemoteViewsFactory {
  private var posts = emptyList<JSONObject>()

  override fun onCreate() {}

  override fun onDataSetChanged() {
    val list = NoraFeedWidget.feedOf(context, widgetId)?.optJSONArray("posts")
    posts = if (list == null) emptyList() else (0 until list.length()).mapNotNull { list.optJSONObject(it) }
  }

  override fun onDestroy() {
    posts = emptyList()
  }

  override fun getCount() = posts.size

  override fun getViewAt(position: Int): RemoteViews {
    val views = RemoteViews(context.packageName, R.layout.nora_feed_widget_post)
    // The list can become shorter while it is being drawn.
    val post = posts.getOrNull(position) ?: return views
    val age = DateUtils.getRelativeTimeSpanString(
      post.optLong("time"),
      System.currentTimeMillis(),
      DateUtils.MINUTE_IN_MILLIS,
      DateUtils.FORMAT_ABBREV_ALL,
    )
    // In one line, for a narrow widget to cut the age before the name.
    val name = post.optString("name")
    val source = SpannableString("$name · ${post.optString("site")} · $age")
    source.setSpan(StyleSpan(Typeface.BOLD), 0, name.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
    views.setTextViewText(R.id.nora_widget_post_source, source)
    views.setTextViewText(R.id.nora_widget_post_text, post.optString("text"))
    val image = post.optString("image").takeIf { it.isNotEmpty() }?.let { thumbnail(it) }
    views.setViewVisibility(R.id.nora_widget_post_image, if (image == null) View.GONE else View.VISIBLE)
    if (image != null) views.setImageViewBitmap(R.id.nora_widget_post_image, image)
    views.setOnClickFillInIntent(R.id.nora_widget_post, Intent().setData(Uri.parse(post.optString("url"))))
    return views
  }

  // A rounded square cut from the middle of a kept photo, which may be gone by now.
  private fun thumbnail(uri: String): Bitmap? =
    try {
      val path = Uri.parse(uri).path
      val density = context.resources.displayMetrics.density
      val size = (56 * density).toInt()
      val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeFile(path, bounds)
      var sample = 1
      while (minOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= size) sample *= 2
      BitmapFactory.decodeFile(path, BitmapFactory.Options().apply { inSampleSize = sample })?.let { photo ->
        val scale = size.toFloat() / minOf(photo.width, photo.height)
        val matrix = Matrix().apply {
          setScale(scale, scale)
          postTranslate((size - photo.width * scale) / 2, (size - photo.height * scale) / 2)
        }
        val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply {
          shader = BitmapShader(photo, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply { setLocalMatrix(matrix) }
        }
        Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888).also {
          Canvas(it).drawRoundRect(0f, 0f, size.toFloat(), size.toFloat(), 8 * density, 8 * density, paint)
        }
      }
    } catch (e: Exception) {
      null
    } catch (e: OutOfMemoryError) {
      null
    }

  override fun getLoadingView(): RemoteViews? = null

  override fun getViewTypeCount() = 1

  override fun getItemId(position: Int) = position.toLong()

  override fun hasStableIds() = false
}
