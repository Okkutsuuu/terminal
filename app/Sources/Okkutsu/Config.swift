import Foundation
import OkkutsuCore

/// Bundled configuration: branding, Stage platforms and the command table. Read once, from the
/// app bundle, and handed to the interface as-is.
struct Config {
    let webRoot: URL
    let branding: [String: Any]
    let platforms: [[String: Any]]
    let commands: [[String: Any]]

    init(resources: URL) {
        webRoot = resources.appendingPathComponent("web")
        let dir = webRoot.appendingPathComponent("config")
        func load<T>(_ name: String, _ fallback: T) -> T {
            guard let data = try? Data(contentsOf: dir.appendingPathComponent(name)),
                  let obj = try? JSONSerialization.jsonObject(with: data) as? T else { return fallback }
            return obj
        }
        branding = load("branding.json", [:])
        platforms = load("platforms.json", [])
        commands = load("commands.json", [])
    }

    var appName: String { branding["appName"] as? String ?? "Okkutsu" }
    var version: String { branding["version"] as? String ?? "0.1.0" }

    func platform(id: String) -> [String: Any]? { platforms.first { $0["id"] as? String == id } }

    /// The platform a page belongs to (`Platforms.match`).
    func platform(for url: URL?) -> [String: Any]? { Platforms.match(platforms, url: url) }

    /// What has been verified for a platform: "playback", "pause", "mute".
    func tested(_ platform: [String: Any]?, _ what: String) -> Bool {
        (platform?["tested"] as? [String: Any])?[what] as? Bool ?? false
    }
}

/// Where Okkutsu keeps its files on this Mac.
enum Storage {
    static var directory: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return base.appendingPathComponent("Okkutsu", isDirectory: true)
    }
    static var settings: URL { directory.appendingPathComponent("settings.json") }
    static var state: URL { directory.appendingPathComponent("state.json") }
    /// One small file per project (CONTINUITY.md).
    static var continuity: URL { directory.appendingPathComponent("continuity", isDirectory: true) }
    /// One small file per project that has a run (ORCHESTRATION.md).
    static var orchestration: URL { directory.appendingPathComponent("orchestration", isDirectory: true) }
    /// Working copies made for a run's tasks. Outside the app's own folder, on a path without
    /// spaces: build scripts break on them.
    static var worktrees: URL { FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".okkutsu/worktrees", isDirectory: true) }
}
