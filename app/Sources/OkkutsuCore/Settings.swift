import Foundation

/// Persistent settings: a flat document of keys, read and written whole as JSON.
/// Every key has a default and a rule; a stored value that breaks its rule is ignored.
public final class SettingsStore {
    public enum Rule {
        case choice([String])
        case bool
        case int(ClosedRange<Int>)
        case double(ClosedRange<Double>)
        case string(maxLength: Int)
        case stringList([String])
        /// A list of short names, such as agent ids: lowercase letters, digits, `.`, `_`, `-`.
        case names(max: Int)
        case shortcuts
    }

    /// The ids in config/platforms.json, in its order. A test keeps the two the same.
    public static let stagePlatforms = ["youtube", "youtube-shorts", "instagram", "instagram-reels", "tiktok", "twitch", "x", "reddit", "spotify"]

    public static let schema: [String: (default: Any, rule: Rule)] = [
        "general.startup": ("restore", .choice(["restore", "launchpad", "fresh"])),
        "general.shell": ("", .string(maxLength: 512)),
        "general.confirmClose": (true, .bool),

        "appearance.interface": ("system", .choice(["system", "light", "dark"])),
        "appearance.themeLight": ("paper", .choice(["paper", "ink", "midnight", "graphite"])),
        "appearance.themeDark": ("ink", .choice(["paper", "ink", "midnight", "graphite"])),
        "appearance.textSize": ("default", .choice(["small", "default", "large"])),
        "appearance.motion": ("system", .choice(["system", "reduced", "full"])),

        "terminal.font": ("jetbrains", .choice(["jetbrains", "sfmono", "menlo"])),
        "terminal.fontSize": (14, .int(9...32)),
        "terminal.lineHeight": (1.57, .double(1.0...2.2)),
        "terminal.cursor": ("block", .choice(["block", "bar", "underline"])),
        "terminal.cursorBlink": (true, .bool),
        "terminal.scrollback": (10000, .int(1000...200000)),
        "terminal.optionAsMeta": (false, .bool),
        "terminal.bell": ("notice", .choice(["notice", "sound", "off"])),

        "stage.side": ("right", .choice(["right", "left"])),
        "stage.platforms": (stagePlatforms, .stringList(stagePlatforms)),
        "stage.pauseWhenHidden": (false, .bool),
        "stage.minColumns": (80, .int(0...200)),
        "stage.widthLandscape": (560, .int(400...2000)),
        "stage.widthVertical": (360, .int(270...1200)),
        "stage.preferredMode": ("docked", .choice(["docked", "floating"])),
        "stage.floatFrame": ("", .string(maxLength: 80)),

        "smartFocus.mode": ("pause", .choice(["pause", "mute", "notify", "off"])),
        "smartFocus.lastMediaMode": ("pause", .choice(["pause", "mute"])),
        "smartFocus.resume": (false, .bool),
        "smartFocus.onPermission": (true, .bool),
        "smartFocus.onQuestion": (true, .bool),
        "smartFocus.onError": (true, .bool),
        "smartFocus.onBell": (true, .bool),
        "smartFocus.onFinish": (false, .bool),
        "smartFocus.systemNotifications": (false, .bool),

        "continuity.enabled": (true, .bool),

        // Runs of several agents (ORCHESTRATION.md). `allowed` is the agents a run may start:
        // none until the person names them. The two numbers are what a new run begins with.
        "orchestration.allowed": ([String](), .names(max: 32)),
        "orchestration.agents": (2, .int(1...4)),
        "orchestration.attempts": (2, .int(1...5)),

        "shortcuts": ([String: String](), .shortcuts),
    ]

    public let url: URL?
    public private(set) var values: [String: Any] = [:]
    public var onChange: ((String) -> Void)?

    /// `url` nil keeps settings in memory only (tests, self-test runs).
    public init(url: URL?) {
        self.url = url
        guard let url, let data = try? Data(contentsOf: url),
              let stored = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return }
        for (key, value) in stored where Self.schema[key] != nil {
            if let v = Self.validate(key, value) { values[key] = v }
        }
    }

    /// Defaults with stored values on top: what the interface reads.
    public var all: [String: Any] {
        var out = [String: Any]()
        for (key, spec) in Self.schema { out[key] = values[key] ?? spec.default }
        return out
    }

    public subscript(key: String) -> Any? { values[key] ?? Self.schema[key]?.default }
    public func string(_ key: String) -> String { self[key] as? String ?? "" }
    public func bool(_ key: String) -> Bool { self[key] as? Bool ?? false }
    public func int(_ key: String) -> Int { (self[key] as? NSNumber)?.intValue ?? 0 }
    public var shortcuts: [String: String] { self["shortcuts"] as? [String: String] ?? [:] }

    /// Set a value. Returns false (and changes nothing) when the key or value is not allowed.
    @discardableResult
    public func set(_ key: String, _ value: Any) -> Bool {
        guard let v = Self.validate(key, value) else { return false }
        values[key] = v
        save()
        onChange?(key)
        return true
    }

    public func reset(_ key: String) {
        values[key] = nil
        save()
        onChange?(key)
    }

    private static let nameBytes = Set("abcdefghijklmnopqrstuvwxyz0123456789._-".utf8)

    static func validate(_ key: String, _ value: Any) -> Any? {
        guard let spec = schema[key] else { return nil }
        switch spec.rule {
        case .choice(let options):
            guard let s = value as? String, options.contains(s) else { return nil }
            return s
        case .bool:
            // JSON numbers bridge to Bool too; accept only real booleans.
            guard let n = value as? NSNumber, CFGetTypeID(n) == CFBooleanGetTypeID() else { return nil }
            return n.boolValue
        case .int(let range):
            guard let n = value as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID() else { return nil }
            let d = n.doubleValue
            guard d.rounded() == d, range.contains(Int(d)) else { return nil }
            return Int(d)
        case .double(let range):
            guard let n = value as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID(), range.contains(n.doubleValue) else { return nil }
            return n.doubleValue
        case .string(let max):
            guard let s = value as? String, s.count <= max else { return nil }
            return s
        case .stringList(let allowed):
            guard let list = value as? [String], list.allSatisfy(allowed.contains) else { return nil }
            var seen = Set<String>()
            return list.filter { seen.insert($0).inserted }
        case .names(let max):
            guard let list = value as? [String], list.count <= max,
                  list.allSatisfy({ (1...40).contains($0.utf8.count) && $0.utf8.allSatisfy(nameBytes.contains) }) else { return nil }
            var seen = Set<String>()
            return list.filter { seen.insert($0).inserted }
        case .shortcuts:
            guard let map = value as? [String: String], map.count <= 200 else { return nil }
            guard map.allSatisfy({ $0.key.count <= 64 && (KeyCombo.parse($0.value) != nil || $0.value.isEmpty) }) else { return nil }
            return map
        }
    }

    private func save() {
        guard let url else { return }
        guard let data = try? JSONSerialization.data(withJSONObject: values, options: [.prettyPrinted, .sortedKeys]) else { return }
        try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? data.write(to: url, options: .atomic)
    }
}

/// A keyboard shortcut written as "shift+cmd+P", "cmd+\\", "alt+cmd+left".
public struct KeyCombo: Equatable, Sendable {
    public var cmd = false, shift = false, alt = false, ctrl = false
    public var key: String  // a single printable character (lowercased letters) or a named key

    public static let namedKeys: Set<String> = ["left", "right", "up", "down", "return", "tab", "space",
                                                 "escape", "delete", "home", "end", "pageup", "pagedown"]

    public static func parse(_ text: String) -> KeyCombo? {
        // A plus sign as the key itself is written "cmd++".
        var t = text
        var key: String
        if t.hasSuffix("++") { key = "+"; t.removeLast(2) }
        else {
            guard let last = t.split(separator: "+", omittingEmptySubsequences: false).last else { return nil }
            key = String(last); t = String(t.dropLast(last.count)); if t.hasSuffix("+") { t.removeLast() }
        }
        var combo = KeyCombo(key: "")
        for m in t.split(separator: "+") {
            switch m {
            case "cmd": combo.cmd = true
            case "shift": combo.shift = true
            case "alt": combo.alt = true
            case "ctrl": combo.ctrl = true
            default: return nil
            }
        }
        if key.count == 1 { key = key.lowercased() } else { guard namedKeys.contains(key.lowercased()) else { return nil }; key = key.lowercased() }
        combo.key = key
        // Okkutsu's own shortcuts always use Command, so unmodified keys stay with the terminal.
        guard combo.cmd else { return nil }
        return combo
    }
}
