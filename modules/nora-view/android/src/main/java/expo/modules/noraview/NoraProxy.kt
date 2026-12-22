package expo.modules.noraview

import android.content.Context
import android.util.AtomicFile
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebViewFeature
import java.io.File
import java.io.FileNotFoundException
import java.net.Proxy
import java.util.concurrent.Executor
import kotlinx.coroutines.CompletableDeferred
import org.json.JSONObject

internal fun proxyEndpointFor(settings: NoraSettings): ProxyEndpoint? {
  if (!settings.proxyEnabled || settings.proxyHost.isBlank()) return null
  val port = if (settings.proxyPort.isBlank()) {
    if (settings.proxyType == "socks") 1080 else 80
  } else {
    settings.proxyPort.toIntOrNull()?.takeIf { it in 1..65535 } ?: throw IllegalArgumentException("Invalid proxy port")
  }
  return ProxyEndpoint(settings.proxyType, settings.proxyHost.trim(), port, settings.proxyUsername, settings.proxyPassword)
}

/**
 * The proxy of the whole process, as WebView's own override is. It outlives the React module:
 * windows of pinned sites keep browsing without it, and can start before it.
 */
internal object NoraProxy {
  private var configured = false
  private var endpoint: ProxyEndpoint? = null
  private var relay: ProxyRelay? = null
  private var appliedRule = ""
  private var ready = CompletableDeferred(true)
  private var applyFailed = false
  // What the file holds, once known. A failed write is retried by the next `configure`.
  private var stored: Stored? = null

  private class Stored(val endpoint: ProxyEndpoint?)

  /** What the WebViews browse through. Requests made outside them have to pass it on. */
  @Volatile
  var javaProxy: Proxy? = null
    private set

  /** Applies the settings and keeps them for `restore`. */
  @Synchronized
  fun configure(context: Context?, settings: NoraSettings) {
    val next = proxyEndpointFor(settings)
    if (context != null && stored.let { it == null || it.endpoint != next }) {
      stored = null
      try {
        save(context, next)
        stored = Stored(next)
      } catch (e: Exception) {
        nouController.log("Could not store proxy settings")
      }
    }
    apply(next)
  }

  /**
   * Run on IO before a standalone page is loaded; returns once the WebViews use the proxy.
   * False means they can't, and that loading anything would connect directly.
   */
  suspend fun restore(context: Context): Boolean {
    val applied = synchronized(this) {
      if (!configured) {
        try {
          val saved = Stored(load(context))
          stored = saved
          apply(saved.endpoint)
        } catch (e: Exception) {
          nouController.log("Could not restore proxy settings")
          return false
        }
      }
      ready
    }
    return applied.await()
  }

  private fun apply(next: ProxyEndpoint?) {
    if (next != endpoint || relay?.isClosed == true) {
      val replacement = next?.takeIf { it.username.isNotEmpty() || it.password.isNotEmpty() }?.let {
        ProxyRelay(it) { nouController.log("Proxy relay stopped; reapply proxy settings to retry") }
      }
      val previous = relay
      relay = replacement
      endpoint = next
      previous?.close()
    }
    javaProxy = next?.toJavaProxy(relay?.port)
    configured = true
    val rule = relay?.let { "socks://127.0.0.1:${it.port}" } ?: next?.let {
      val scheme = if (it.type == "socks") "socks" else "http"
      val host = if (it.host.contains(':') && !it.host.startsWith('[')) "[${it.host}]" else it.host
      "$scheme://$host:${it.port}"
    } ?: ""
    if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
      ready = CompletableDeferred(next == null)
      return
    }
    if (rule == appliedRule) {
      if (applyFailed) ready = CompletableDeferred(true)
      applyFailed = false
      return
    }
    applyFailed = false
    val done = CompletableDeferred<Boolean>()
    ready = done
    val executor = Executor { command -> command.run() }
    val listener = Runnable {
      nouController.log(if (rule.isEmpty()) "proxy override cleared" else "proxy override applied")
      done.complete(true)
    }
    try {
      if (rule.isEmpty()) {
        ProxyController.getInstance().clearProxyOverride(executor, listener)
      } else {
        ProxyController.getInstance().setProxyOverride(ProxyConfig.Builder().addProxyRule(rule).build(), executor, listener)
      }
      appliedRule = rule
    } catch (e: Exception) {
      nouController.log("Could not apply proxy settings")
      applyFailed = true
      done.complete(false)
    }
  }

  // Credentials must stay out of backups, which include shared preferences.
  private fun file(context: Context) = AtomicFile(File(context.noBackupFilesDir, "nora-proxy.json"))

  private fun save(context: Context, endpoint: ProxyEndpoint?) {
    val file = file(context)
    if (endpoint == null) {
      file.delete()
      return
    }
    val json = JSONObject()
      .put("type", endpoint.type).put("host", endpoint.host).put("port", endpoint.port)
      .put("username", endpoint.username).put("password", endpoint.password)
    val output = file.startWrite()
    try {
      output.write(json.toString().toByteArray())
      file.finishWrite(output)
    } catch (e: Exception) {
      file.failWrite(output)
      throw e
    }
  }

  /** Null without a proxy; throws when there is one that can't be read. */
  private fun load(context: Context): ProxyEndpoint? {
    val content = try {
      file(context).readFully()
    } catch (_: FileNotFoundException) {
      return null
    }
    val json = JSONObject(String(content))
    return ProxyEndpoint(json.getString("type"), json.getString("host"), json.getInt("port"),
      json.getString("username"), json.getString("password"))
  }
}
