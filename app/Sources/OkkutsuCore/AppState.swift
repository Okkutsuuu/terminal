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

    /// A Stage profile: a name the person gave, and the website data store that goes with it,
    /// so two accounts of one site can each stay signed in.
    public struct StageProfile: Codable, Equatable, Sendable {
        /// "main", or the UUID of the profile's own website data store.
        public var id: String
        public var name: String
        public init(id: String, name: String) { self.id = id; self.name = name }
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
        /// The Stage's profiles, and the one in use. Absent until the person adds a profile.
        var profiles: [StageProfile]?
        var profile: String?
        /// Website data stores of removed profiles that could not be taken away at the time.
        /// They are empty; a later launch tries again.
        var staleStores: [String]?
    }

    public static let maxRecents = 20
    public static let maxResumables = 10
    public static let maxFavorites = 60
    public static let maxChoices = 24
    /// The profile every installation starts with. Its store is the one the Stage always had.
    public static let mainProfile = "main"
    public static let maxProfiles = 6
    public static let maxProfileName = 32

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

    // MARK: Stage profiles

    /// Every profile, the main one included. What a stored file says is not taken on trust: an
    /// id is "main" or a UUID, a name is one that could have been typed here.
    public var stageProfiles: [StageProfile] {
        var seen = Set<String>()
        var main = StageProfile(id: Self.mainProfile, name: "Main")
        var others: [StageProfile] = []
        for p in doc.profiles ?? [] {
            let name = Self.profileName(p.name) ?? "Profile"
            if p.id == Self.mainProfile { main.name = name; continue }
            guard let id = UUID(uuidString: p.id)?.uuidString, seen.insert(id).inserted else { continue }
            others.append(StageProfile(id: id, name: name))
        }
        return [main] + others.prefix(Self.maxProfiles - 1)
    }

    /// The profile in use.
    public var stageProfile: String {
        let id = doc.profile ?? Self.mainProfile
        return stageProfiles.contains { $0.id == id } ? id : Self.mainProfile
    }

    /// A profile's name as it is kept: one line, nothing that is read but not seen, no space
    /// at either end, 1 to 32 characters. Nil for anything else.
    public static func profileName(_ text: String) -> String? {
        let kept = text.unicodeScalars.filter { !Pictures.control($0.value) && !Pictures.unseen($0.value) }
        let clean = String(String.UnicodeScalarView(kept)).trimmingCharacters(in: .whitespaces)
        return clean.isEmpty || clean.count > maxProfileName ? nil : clean
    }

    private func nameTaken(_ name: String, except id: String? = nil) -> Bool {
        stageProfiles.contains { $0.id != id && $0.name.caseInsensitiveCompare(name) == .orderedSame }
    }

    /// A new profile with a website data store of its own. Nil when the name will not do, when
    /// another profile has it, or when there are six already. `id` names the store; it is
    /// random, except in a self-test run, which uses one store of its own every time.
    @discardableResult
    public func addStageProfile(_ text: String, id: UUID = UUID()) -> StageProfile? {
        let list = stageProfiles
        guard list.count < Self.maxProfiles, let name = Self.profileName(text), !nameTaken(name),
              !list.contains(where: { $0.id == id.uuidString }) else { return nil }
        let p = StageProfile(id: id.uuidString, name: name)
        doc.profiles = list + [p]
        save()
        return p
    }

    @discardableResult
    public func renameStageProfile(_ id: String, to text: String) -> Bool {
        var list = stageProfiles
        guard let i = list.firstIndex(where: { $0.id == id }), let name = Self.profileName(text), !nameTaken(name, except: id) else { return false }
        list[i].name = name
        doc.profiles = list
        save()
        return true
    }

    @discardableResult
    public func useStageProfile(_ id: String) -> Bool {
        guard stageProfiles.contains(where: { $0.id == id }) else { return false }
        doc.profile = id
        save()
        return true
    }

    /// Takes a profile off the list; the main one stays. Removing its website data store is
    /// the caller's work. The store is remembered until `storeRemoved` says it is gone, so a
    /// later launch can finish what this one could not.
    @discardableResult
    public func removeStageProfile(_ id: String) -> Bool {
        var list = stageProfiles
        guard id != Self.mainProfile, let i = list.firstIndex(where: { $0.id == id }) else { return false }
        list.remove(at: i)
        doc.profiles = list
        if doc.profile == id { doc.profile = Self.mainProfile }
        doc.staleStores = Array(((doc.staleStores ?? []).filter { $0 != id } + [id]).suffix(32))
        save()
        return true
    }

    /// Stores still to be removed. Never one a profile on the list uses.
    public var staleStores: [String] {
        let live = Set(stageProfiles.map(\.id))
        var seen = Set<String>()
        return (doc.staleStores ?? []).compactMap { UUID(uuidString: $0)?.uuidString }.filter { !live.contains($0) && seen.insert($0).inserted }
    }

    public func storeRemoved(_ id: String) {
        guard let gone = UUID(uuidString: id), doc.staleStores?.contains(where: { UUID(uuidString: $0) == gone }) == true else { return }
        doc.staleStores?.removeAll { UUID(uuidString: $0) == gone }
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
