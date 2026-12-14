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
    /// The website data store the main profile has always used. No other profile may name it.
    public static let mainStore = UUID(uuidString: "6F6B6B75-7473-7500-5354-414745000001")!

    /// A stored id as the name of a profile's own website data store: a UUID, written one
    /// way. Nil for anything else, for the main profile's store, and for the values WebKit
    /// takes for no store at all (given one of those it stops the app).
    public static func storeID(_ text: String) -> String? {
        guard let id = UUID(uuidString: text), id != mainStore else { return nil }
        let bytes = withUnsafeBytes(of: id.uuid) { Array($0) }
        let zeros = bytes.filter { $0 == 0 }.count
        if zeros == 16 || (zeros == 15 && (bytes[0] == 1 || bytes[15] == 1)) { return nil }
        return id.uuidString
    }

    public let url: URL?
    private var doc = Document()

    public init(url: URL?) {
        self.url = url
        let dec = JSONDecoder()
        dec.dateDecodingStrategy = .iso8601
        guard let url, let data = try? Data(contentsOf: url) else { return }
        if let d = try? dec.decode(Document.self, from: data) {
            doc = d
        } else if !data.isEmpty {
            // A file that cannot be read is not written over by the next save: it is kept
            // beside the new one, so what it held (the profiles, for one) is not lost for good.
            let aside = url.appendingPathExtension("unreadable")
            try? FileManager.default.removeItem(at: aside)
            try? FileManager.default.moveItem(at: url, to: aside)
        }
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
    /// id is "main" or a store's id that a profile may have (`storeID`), a name is one that
    /// could have been typed here.
    public var stageProfiles: [StageProfile] {
        var seen = Set<String>()
        var main = StageProfile(id: Self.mainProfile, name: "Main")
        var others: [StageProfile] = []
        for p in doc.profiles ?? [] {
            let name = Self.profileName(p.name) ?? "Profile"
            if p.id == Self.mainProfile { main.name = name; continue }
            guard let id = Self.storeID(p.id), seen.insert(id).inserted else { continue }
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
        let kept = text.unicodeScalars.filter { !Pictures.control($0.value) && !Pictures.unseen($0.value) && !blank($0.value) }
        let clean = String(String.UnicodeScalarView(kept)).trimmingCharacters(in: .whitespaces)
        // Counted as the person sees it, and as it is stored: marks piled on a letter do not
        // make a long name short.
        return clean.isEmpty || clean.count > maxProfileName || clean.unicodeScalars.count > maxProfileName * 2 ? nil : clean
    }

    /// More that shows as nothing, or only turns the text around: with these two names could
    /// look the same, or a name could look empty.
    private static func blank(_ v: UInt32) -> Bool {
        switch v {
        case 0x200C...0x200F, 0x061C, 0x115F, 0x1160, 0x180E, 0x2800, 0x3164, 0xFFA0: return true
        default: return false
        }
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
        return (doc.staleStores ?? []).compactMap { Self.storeID($0) }.filter { !live.contains($0) && seen.insert($0).inserted }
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
