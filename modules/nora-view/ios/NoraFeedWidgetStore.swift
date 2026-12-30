import CryptoKit
import Foundation
import ImageIO
import UniformTypeIdentifiers
import WidgetKit

/// Hands the home screen widget (ios-widget/NoraFeedWidget.swift) what it shows, in the folder of
/// the app group: a widget can't read the app's own files, so the photos are copied there too, small.
enum NoraFeedWidgetStore {
  private static let queue = DispatchQueue(label: "nora.feedWidget")
  // 44 points at 3x, with room for a photo that is not square.
  private static let thumbnailSize = 264

  /// Does nothing in a build without the widget.
  static func save(_ data: String) throws {
    try queue.sync {
      guard let group = Bundle.main.object(forInfoDictionaryKey: "NoraAppGroupId") as? String,
            let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group),
            var root = try JSONSerialization.jsonObject(with: Data(data.utf8)) as? [String: Any] else { return }
      var directory = container.appendingPathComponent("feed-widget", isDirectory: true)
      try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
      // Out of the backups: it is written again from the posts.
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try? directory.setResourceValues(values)

      var kept: Set<String> = ["feed.json"]
      let feeds = root["feeds"] as? [[String: Any]] ?? []
      root["feeds"] = feeds.map { feed in
        var feed = feed
        feed["posts"] = (feed["posts"] as? [[String: Any]] ?? []).map { post in
          var post = post
          let name = (post["image"] as? String).flatMap { thumbnail(of: $0, in: directory) }
          post["image"] = name
          if let name { kept.insert(name) }
          return post
        }
        return feed
      }
      try JSONSerialization.data(withJSONObject: root).write(to: directory.appendingPathComponent("feed.json"), options: .atomic)

      for name in try FileManager.default.contentsOfDirectory(atPath: directory.path) where !kept.contains(name) {
        try? FileManager.default.removeItem(at: directory.appendingPathComponent(name))
      }
      WidgetCenter.shared.reloadTimelines(ofKind: "NoraFeedWidget")
    }
  }

  /// The name of the thumbnail of a kept photo, made when there is none yet; nil when the photo is gone.
  private static func thumbnail(of uri: String, in directory: URL) -> String? {
    guard let photo = URL(string: uri), photo.isFileURL else { return nil }
    // By the name of the photo: the path of the app's folder changes with updates.
    let digest = SHA256.hash(data: Data(photo.lastPathComponent.utf8))
    let name = digest.map { String(format: "%02x", $0) }.joined() + ".jpg"
    let file = directory.appendingPathComponent(name)
    if FileManager.default.fileExists(atPath: file.path) { return name }
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: thumbnailSize,
    ]
    guard let source = CGImageSourceCreateWithURL(photo as CFURL, nil),
          let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
          let destination = CGImageDestinationCreateWithURL(file as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
    CGImageDestinationAddImage(destination, image, nil)
    return CGImageDestinationFinalize(destination) ? name : nil
  }
}
