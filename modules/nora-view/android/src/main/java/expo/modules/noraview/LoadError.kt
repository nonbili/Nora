package expo.modules.noraview

import android.webkit.WebViewClient

/** What to tell, in plain words, about a page that did not load. */
internal fun loadErrorMessageKey(errorCode: Int, proxied: Boolean): String = when {
  // Whatever failed, the site was only ever reached for through the proxy.
  proxied -> "loadError_proxy"
  errorCode == WebViewClient.ERROR_HOST_LOOKUP -> "loadError_notFound"
  errorCode == WebViewClient.ERROR_TIMEOUT -> "loadError_timeout"
  errorCode == WebViewClient.ERROR_FAILED_SSL_HANDSHAKE -> "loadError_secure"
  else -> "loadError_connect"
}
