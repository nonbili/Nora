package expo.modules.noraview

import android.content.Context
import android.content.pm.ApplicationInfo
import com.bumptech.glide.Glide
import com.bumptech.glide.load.Options
import com.bumptech.glide.load.model.GlideUrl
import com.bumptech.glide.load.model.ModelLoader
import com.bumptech.glide.load.model.ModelLoaderFactory
import com.bumptech.glide.load.model.MultiModelLoaderFactory
import com.bumptech.glide.integration.okhttp3.OkHttpUrlLoader
import com.facebook.react.modules.network.OkHttpClientProvider
import com.facebook.react.modules.systeminfo.AndroidInfoHelpers
import expo.modules.image.okhttp.GlideUrlWrapper
import expo.modules.image.okhttp.GlideUrlWrapperLoader
import java.io.IOException
import java.io.InputStream
import java.net.Proxy
import java.net.ProxySelector
import java.net.SocketAddress
import java.net.URI
import okhttp3.OkHttpClient

/**
 * Shares the connections of `base`, but not between proxies: OkHttp only reuses a connection for
 * the same one. With a proxy it never connects directly, but to `devServer`.
 */
internal fun imageClient(base: OkHttpClient, proxy: Proxy?, devServer: String? = null): OkHttpClient = when {
  proxy == null -> base
  devServer == null -> base.newBuilder().proxy(proxy).build()
  else -> base.newBuilder().proxySelector(object : ProxySelector() {
    override fun select(uri: URI) = listOf(if ("${uri.host}:${uri.port}" == devServer) Proxy.NO_PROXY else proxy)
    override fun connectFailed(uri: URI, address: SocketAddress, error: IOException) = Unit
  }).build()
}

/** Metro, which serves the app's own images in a debug build, and which a proxy cannot reach. */
private fun devServer(context: Context): String? =
  if (context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) AndroidInfoHelpers.getServerHost(context) else null

/** Asks which proxy to use for every image, as it can change while the app runs. */
private class ProxiedLoaderFactory<T : Any>(
  private val base: OkHttpClient,
  private val devServer: String?,
  private val loaderFor: (OkHttpClient) -> ModelLoader<T, InputStream>,
) : ModelLoaderFactory<T, InputStream> {
  override fun build(multiFactory: MultiModelLoaderFactory) = object : ModelLoader<T, InputStream> {
    override fun buildLoadData(model: T, width: Int, height: Int, options: Options) =
      loaderFor(imageClient(base, NoraProxy.javaProxy, devServer)).buildLoadData(model, width, height, options)

    override fun handles(model: T) = true
  }

  override fun teardown() = Unit
}

/**
 * Sends expo-image's requests through the proxy. Its own loaders are replaced, as Glide would try
 * them, and so a direct connection, after one in front of them failed.
 */
internal fun loadImagesThroughProxy(context: Context) {
  val base = OkHttpClientProvider.createClient()
  val devServer = devServer(context)
  val registry = Glide.get(context).registry
  registry.replace(GlideUrl::class.java, InputStream::class.java, ProxiedLoaderFactory(base, devServer) { OkHttpUrlLoader(it) })
  registry.replace(GlideUrlWrapper::class.java, InputStream::class.java, ProxiedLoaderFactory(base, devServer) { GlideUrlWrapperLoader(it) })
}
