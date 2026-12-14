import Foundation

/// What Okkutsu remembers between launches, apart from settings: recent projects, agent sessions
/// that can be resumed, and the layout of the last workspaces. Never terminal contents.
public final class AppStateStore {
    public struct Project: Codable, Equatable, Sendable {
        public var path: String
        public var openedAt: Date
    }

    /// An agent session the agent itself can continue, with the last title it gave its terminal.
    public struct Resumable: Codable, Equatable, Sendable {
        public var agent: String      // catalog id: "claude", "codex"
        public var path: String
        public var title: String
        public var stoppedAt: Date
    }

    /// A choice made in the Switch: which agent, in which mode, with which model and level.
    /// An empty model or effort means the agent's own choice.
    public struct Choice: Codable, Equatable, Sendable {
        public var agent: String
        public var mode: String       // "native" or "unified"
        public var model: String
        public var effort: String
        public init(agent: String, mode: String, model: String, effort: String) {
            self.agent = agent; self.mode = mode; self.model = model; self.effort = effort
        }
    }

    struct Document: Codable {
        var recents: [Project] = []
        var resumables: [Resumable] = []
        /// The interface's own description of the open workspaces, stored as given.
        var workspaces: String?
        /// Favourite models, as "agent/model". Optional so a file written by v0.1 still reads.
        var favorites: [String]?
        /// The Switch's recent choices, newest first.
        var choices: [Choice]?
    }

    public static let maxRecents = 20
    public static let maxResumables = 10
    public static let maxFavorites = 60
    public static let maxChoices = 24

    public let url: URL?
    private var doc = Document()

    public init(url: URL?) {
        self.url = url
        let dec = JSONDecoder()
        dec.dateDecodingStrategy = .iso8601
        if let url, let data = try? Data(contentsOf: url), let d = try? dec.decode(Document.self, from: data) { doc = d }
    }

    public var recents: [Project] { doc.recents }
    public var resumables: [Resumable] { doc.resumables }
    public var workspaces: String? { doc.workspaces }
    public var favorites: [String] { doc.favorites ?? [] }
    public var choices: [Choice] { doc.choices ?? [] }

    /// Marks a model as a favourite, or takes the mark away. The newest favourite is first.
    public func setFavorite(_ key: String, on: Bool) {
        guard !key.isEmpty, key.utf8.count <= 200 else { return }
        var list = favorites.filter { $0 != key }
        if on { list.insert(key, at: 0) }
        doc.favorites = Array(list.prefix(Self.maxFavorites))
        save()
    }

    /// Remembers a choice the person started a session with. One entry per agent and model.
    public func used(_ choice: Choice) {
        var list = choices.filter { !($0.agent == choice.agent && $0.model == choice.model) }
        list.insert(choice, at: 0)
        doc.choices = Array(list.prefix(Self.maxChoices))
        save()
    }

    public func opened(_ path: String, at date: Date = Date()) {
        doc.recents.removeAll { $0.path == path }
        doc.recents.insert(Project(path: path, openedAt: date), at: 0)
        if doc.recents.count > Self.maxRecents { doc.recents.removeLast(doc.recents.count - Self.maxRecents) }
        save()
    }

    /// Drop recent projects whose folder no longer exists.
    public func pruneMissing(exists: (String) -> Bool) {
        let before = doc.recents.count
        doc.recents.removeAll { !exists($0.path) }
        if doc.recents.count != before { save() }
    }

    public func stopped(agent: String, path: String, title: String, at date: Date = Date()) {
        doc.resumables.removeAll { $0.agent == agent && $0.path == path }
        doc.resumables.insert(Resumable(agent: agent, path: path, title: title, stoppedAt: date), at: 0)
        if doc.resumables.count > Self.maxResumables { doc.resumables.removeLast(doc.resumables.count - Self.maxResumables) }
        save()
    }

    public func forgetResumable(agent: String, path: String) {
        doc.resumables.removeAll { $0.agent == agent && $0.path == path }
        save()
    }

    public func setWorkspaces(_ json: String?) {
        doc.workspaces = json
        save()
    }

    /// Privacy: forget recent projects, resumable sessions and the Switch's recent choices.
    /// Favourites are kept: they are marks the person made, not a record of what they did.
    public func forgetHistory() {
        doc.recents = []
        doc.resumables = []
        doc.choices = nil
        save()
    }

    private func save() {
        guard let url else { return }
        let enc = JSONEncoder()
        enc.dateEncodingStrategy = .iso8601
        enc.outputFormatting = [.prettyPrinted, .sortedKeys]
        guard let data = try? enc.encode(doc) else { return }
        try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? data.write(to: url, options: .atomic)
    }
}
