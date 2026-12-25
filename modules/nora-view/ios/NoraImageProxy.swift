import Foundation
import SDWebImage

// expo-image asks SDWebImage's shared loaders for its images, the last one added first. This one
// takes the requests while a proxy is on, and never passes them on to connect directly.
internal final class NoraImageLoader: NSObject, SDImageLoader, @unchecked Sendable {
  private static let shared = NoraImageLoader()
  private static let registered: Void = SDImageLoadersManager.shared.addLoader(shared)

  static func register() {
    _ = registered
  }

  private let lock = NSLock()
  private var current: (settings: NoraProxySettings, downloader: SDWebImageDownloader)?

  // A session keeps the proxy it was made with, so other settings need another downloader.
  private func downloader() throws -> SDWebImageDownloader {
    lock.lock()
    defer { lock.unlock() }
    let settings = NoraProxy.shared.snapshot()
    if let current, current.settings == settings { return current.downloader }
    let config = SDWebImageDownloaderConfig()
    config.sessionConfiguration = try NoraProxy.shared.sessionConfiguration()
    let downloader = SDWebImageDownloader(config: config)
    current?.downloader.invalidateSessionAndCancel(false)
    current = (settings, downloader)
    return downloader
  }

  func canRequestImage(for url: URL?) -> Bool {
    guard let scheme = url?.scheme?.lowercased(), ["http", "https"].contains(scheme) else { return false }
    return NoraProxy.shared.snapshot().enabled
  }

  func requestImage(
    with url: URL?, options: SDWebImageOptions = [], context: [SDWebImageContextOption: Any]?,
    progress progressBlock: SDImageLoaderProgressBlock?, completed completedBlock: SDImageLoaderCompletedBlock? = nil
  ) -> SDWebImageOperation? {
    do {
      return try downloader().requestImage(
        with: url, options: options, context: context, progress: progressBlock, completed: completedBlock)
    } catch {
      completedBlock?(nil, nil, error, true)
      return nil
    }
  }

  // An image that failed is asked for again next time: it may have been the proxy that failed.
  func shouldBlockFailedURL(with url: URL, error: Error) -> Bool {
    false
  }
}
