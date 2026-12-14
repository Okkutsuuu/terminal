import Foundation

/// The Stage's platforms (config/platforms.json): which one a page belongs to.
public enum Platforms {
    /// The platform a page belongs to, by host. A platform that names paths (YouTube Shorts,
    /// Instagram Reels) is the page's platform only on those paths; the rest of the site
    /// belongs to the platform that names none.
    public static func match(_ platforms: [[String: Any]], url: URL?) -> [String: Any]? {
        guard let url, let host = url.host?.lowercased() else { return nil }
        let path = url.path.lowercased()
        var whole: [String: Any]?
        for p in platforms {
            guard (p["hosts"] as? [String] ?? []).contains(where: { host == $0 || host.hasSuffix("." + $0) }) else { continue }
            let paths = p["paths"] as? [String] ?? []
            if paths.isEmpty { whole = whole ?? p; continue }
            if paths.contains(where: { path == $0 || path.hasPrefix($0 + "/") }) { return p }
        }
        return whole
    }

    /// Where the Stage goes when another profile takes over: the front page of the platform
    /// that was showing, or of the site. Never the address itself, which can carry something
    /// that belongs to the account that was signed in (a sign-in in progress, a private page).
    public static func frontPage(of url: URL, in platforms: [[String: Any]]) -> URL? {
        if let home = (match(platforms, url: url)?["home"] as? String).flatMap({ URL(string: $0) }) { return home }
        guard let scheme = url.scheme?.lowercased(), ["https", "http"].contains(scheme), let host = url.host else { return nil }
        var c = URLComponents()
        c.scheme = scheme
        c.host = host
        c.port = url.port
        c.path = "/"
        return c.url
    }
}
