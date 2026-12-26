package expo.modules.noraview

import android.os.Build
import android.webkit.WebSettings
import android.webkit.WebView
import androidx.webkit.UserAgentMetadata
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature

// Of a web view that numbers its versions in its own way, as some vendors' do.
private const val FALLBACK_VERSION = "150.0.0.0"

internal fun chromeVersionOf(packageVersion: String?): String =
  packageVersion?.takeIf { Regex("\\d{3,}(\\.\\d+){3}").matches(it) } ?: FALLBACK_VERSION

/** The version of Chrome the installed web view is. Updating it restarts the app. */
internal val webViewVersion: String by lazy { chromeVersionOf(WebView.getCurrentWebViewPackage()?.versionName) }
internal val webViewMajorVersion: String get() = webViewVersion.substringBefore('.')

// https://www.whatismybrowser.com/guides/the-latest-user-agent/chrome
val uaAndroid by lazy { "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/$webViewMajorVersion.0.0.0 Mobile Safari/537.36" }
val uaLinux by lazy { "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/$webViewMajorVersion.0.0.0 Safari/537.36" }

/** A pinned site keeps the user agent of the day it was pinned, and the web view is updated since. */
internal fun withChromeVersion(userAgent: String, major: String): String =
  userAgent.replace(Regex("Chrome/\\d+(\\.\\d+)*"), "Chrome/$major.0.0.0")

/** What the `sec-ch-ua` headers have to say to agree with a user agent. */
internal data class UserAgentPlatform(val name: String, val version: String, val mobile: Boolean, val desktop: Boolean)

internal fun platformOf(userAgent: String, androidVersion: String): UserAgentPlatform {
  val mobile = userAgent.contains(" Mobile ")
  return when {
    userAgent.contains("Android") -> UserAgentPlatform("Android", androidVersion, mobile, false)
    userAgent.contains("Windows") -> UserAgentPlatform("Windows", "10.0.0", mobile, true)
    userAgent.contains("Macintosh") -> UserAgentPlatform("macOS", "15.0.0", mobile, true)
    else -> UserAgentPlatform("Linux", "6.8.0", mobile, true)
  }
}

private const val WEB_VIEW_BRAND = "Android WebView"

/**
 * Sets the user agent, and the client hints with it: left alone those name the web view, its
 * version and Android, whatever the user agent says.
 */
internal fun WebSettings.applyUserAgent(userAgent: String) {
  val value = withChromeVersion(userAgent, webViewMajorVersion)
  val changed = userAgentString != value
  if (changed) userAgentString = value
  if (!WebViewFeature.isFeatureSupported(WebViewFeature.USER_AGENT_METADATA)) return
  try {
    val brands = WebSettingsCompat.getUserAgentMetadata(this).brandVersionList
    if (!changed && brands.none { it.brand == WEB_VIEW_BRAND }) return
    val platform = platformOf(value, Build.VERSION.RELEASE)
    WebSettingsCompat.setUserAgentMetadata(
      this,
      UserAgentMetadata.Builder()
        .setBrandVersionList(brands.map {
          if (it.brand == WEB_VIEW_BRAND) UserAgentMetadata.BrandVersion.Builder(it).setBrand("Google Chrome").build() else it
        })
        .setFullVersion(webViewVersion)
        .setPlatform(platform.name)
        .setPlatformVersion(platform.version)
        .setArchitecture(if (platform.desktop) "x86" else "")
        .setBitness(if (platform.desktop) 64 else UserAgentMetadata.BITNESS_DEFAULT)
        .setModel(if (platform.mobile && !platform.desktop) Build.MODEL else "")
        .setMobile(platform.mobile)
        .build()
    )
  } catch (e: Exception) {
    nouController.log("Could not set the user agent metadata: ${e.message}")
  }
}
