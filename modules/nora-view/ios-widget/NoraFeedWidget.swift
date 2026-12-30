import AppIntents
import SwiftUI
import UIKit
import WidgetKit

// The feed, or one of its timelines, on the home screen. lib/feed-widget.ts writes what it shows
// whenever the posts change, through NoraFeedWidgetStore.swift of the app; the widget only draws
// that, and asks no site for anything.

struct FeedPost: Decodable {
  let name: String
  let site: String
  let text: String
  let time: Double
  let url: String
  // The name of a thumbnail beside the data.
  let image: String?

  // Nora's own scheme: the system may give a web address to the browser instead.
  var link: URL? {
    var link = URLComponents()
    link.scheme = "nora"
    link.host = "post"
    link.queryItems = [URLQueryItem(name: "url", value: url)]
    // Left as it is by URLComponents, and read as a space by URLSearchParams.
    let query = link.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
    link.percentEncodedQuery = query
    return link.url
  }
}

struct Feed: Decodable {
  let id: String
  let name: String
  let emoji: String
  let url: String
  let empty: String
  let posts: [FeedPost]

  var title: String { "\(emoji) \(name)" }
}

struct FeedData: Decodable {
  let feeds: [Feed]

  static let directory: URL? = (Bundle.main.object(forInfoDictionaryKey: "NoraAppGroupId") as? String)
    .flatMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) }?
    .appendingPathComponent("feed-widget", isDirectory: true)

  /// What was last written; no feeds before the app ran for the first time.
  static func load() -> [Feed] {
    guard let file = directory?.appendingPathComponent("feed.json"), let data = try? Data(contentsOf: file) else { return [] }
    return (try? JSONDecoder().decode(FeedData.self, from: data))?.feeds ?? []
  }
}

// MARK: - Choosing a timeline

struct TimelineEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Timeline"
  static let defaultQuery = TimelineQuery()

  let id: String
  let title: String

  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(title)") }
}

struct TimelineQuery: EntityQuery {
  func entities(for identifiers: [String]) async throws -> [TimelineEntity] {
    try await suggestedEntities().filter { identifiers.contains($0.id) }
  }

  func suggestedEntities() async throws -> [TimelineEntity] {
    FeedData.load().map { TimelineEntity(id: $0.id, title: $0.title) }
  }

  func defaultResult() async -> TimelineEntity? {
    try? await suggestedEntities().first
  }
}

struct FeedWidgetIntent: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "Feed"
  static let description = IntentDescription("New posts of the sources you watch")

  @Parameter(title: "Timeline")
  var timeline: TimelineEntity?
}

// MARK: - Timeline

struct FeedEntry: TimelineEntry {
  let date: Date
  let feed: Feed?
}

struct FeedProvider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> FeedEntry {
    FeedEntry(date: .now, feed: nil)
  }

  func snapshot(for configuration: FeedWidgetIntent, in context: Context) async -> FeedEntry {
    FeedEntry(date: .now, feed: feed(for: configuration))
  }

  // An entry every half an hour, for the ages of the posts; the app asks for new ones when the posts change.
  func timeline(for configuration: FeedWidgetIntent, in context: Context) async -> Timeline<FeedEntry> {
    let feed = feed(for: configuration)
    let now = Date.now
    let entries = (0..<8).map { FeedEntry(date: now.addingTimeInterval(Double($0) * 30 * 60), feed: feed) }
    return Timeline(entries: entries, policy: .atEnd)
  }

  // The whole feed when the timeline is gone.
  private func feed(for configuration: FeedWidgetIntent) -> Feed? {
    let feeds = FeedData.load()
    return feeds.first { $0.id == configuration.timeline?.id } ?? feeds.first
  }
}

// MARK: - Views

struct FeedWidgetView: View {
  @Environment(\.widgetFamily) private var family
  let entry: FeedEntry

  private var limit: Int {
    switch family {
    case .systemSmall: 1
    case .systemMedium: 2
    default: 5
    }
  }

  var body: some View {
    let posts = Array((entry.feed?.posts ?? []).prefix(limit))
    let feedUrl = URL(string: entry.feed?.url ?? "nora://feed")
    VStack(alignment: .leading, spacing: 8) {
      Text(entry.feed?.title ?? "Feed")
        .font(.subheadline.bold())
        .lineLimit(1)
      if posts.isEmpty {
        Text(entry.feed?.empty ?? "Open Nora to fill the feed")
          .font(.footnote)
          .foregroundStyle(.secondary)
          .multilineTextAlignment(.center)
          .frame(maxWidth: .infinity, maxHeight: .infinity)
      } else if family == .systemSmall {
        PostView(post: posts[0], now: entry.date, isSmall: true)
        Spacer(minLength: 0)
      } else {
        ForEach(Array(posts.enumerated()), id: \.offset) { index, post in
          if index > 0 { Divider() }
          if let link = post.link {
            Link(destination: link) { PostView(post: post, now: entry.date) }
          } else {
            PostView(post: post, now: entry.date)
          }
        }
        Spacer(minLength: 0)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    // Around the posts; a small widget has only this one link, and shows only one post.
    .widgetURL(family == .systemSmall ? posts.first?.link ?? feedUrl : feedUrl)
    .containerBackground(for: .widget) { Color(uiColor: .systemBackground) }
  }
}

struct PostView: View {
  let post: FeedPost
  let now: Date
  var isSmall = false

  private var age: String {
    let time = Date(timeIntervalSince1970: post.time / 1000)
    let formatter = RelativeDateTimeFormatter()
    formatter.unitsStyle = .abbreviated
    // A post of this minute, or of a clock ahead of this one, is not from the future.
    return formatter.localizedString(for: min(time, now.addingTimeInterval(-60)), relativeTo: now)
  }

  private var thumbnail: UIImage? {
    guard let image = post.image, let file = FeedData.directory?.appendingPathComponent(image) else { return nil }
    return UIImage(contentsOfFile: file.path)
  }

  var body: some View {
    HStack(spacing: 10) {
      VStack(alignment: .leading, spacing: 2) {
        // In one line, for a narrow widget to cut the age before the name.
        Text("\(Text(verbatim: post.name).bold()) · \(post.site) · \(age)")
          .font(.caption)
          .lineLimit(1)
        Text(verbatim: post.text)
          .font(.footnote)
          .lineLimit(isSmall ? 6 : 2)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      if !isSmall, let thumbnail {
        Image(uiImage: thumbnail)
          .resizable()
          .scaledToFill()
          .frame(width: 44, height: 44)
          .clipShape(RoundedRectangle(cornerRadius: 8))
          .accessibilityHidden(true)
      }
    }
    .foregroundStyle(.primary)
    .accessibilityElement(children: .combine)
  }
}

@main
struct NoraFeedWidget: Widget {
  var body: some WidgetConfiguration {
    // The kind is also in NoraFeedWidgetStore.swift.
    AppIntentConfiguration(kind: "NoraFeedWidget", intent: FeedWidgetIntent.self, provider: FeedProvider()) { entry in
      FeedWidgetView(entry: entry)
    }
    .configurationDisplayName("Feed")
    .description("New posts of the sources you watch")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
  }
}
