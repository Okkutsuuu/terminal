import Foundation

/// The Stage's platforms (config/platforms.json): which one a page belongs to.
public enum Platforms {
    /// The platform a page belongs to, by host. A platform that names paths (YouTube Shorts,
    /// Instagram Reels) is the page's platform only on those paths; the rest of the site
    /// belongs to the platform that names none.
    /// Only a page that came over https on the usual port: anything else at the same name is
    /// not known to be the platform's own, and gets neither its name nor its controls.
    public static func match(_ platforms: [[String: Any]], url: URL?) -> [String: Any]? {
        guard let url, url.scheme?.lowercased() == "https", url.port == nil || url.port == 443,
              let host = url.host?.lowercased() else { return nil }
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

    /// A site's own address as the Stage shows it where no platform's name applies: the host,
    /// with the port if it names one. A long one is cut at the front, since its end says
    /// whose site it is; one that is not https says so. Empty for anything that is no web page.
    public static func host(of url: URL?) -> String {
        guard let url, let scheme = url.scheme?.lowercased(), ["https", "http"].contains(scheme),
              var host = url.host?.lowercased(), !host.isEmpty else { return "" }
        if host.hasPrefix("www.") { host.removeFirst(4) }
        if let port = url.port { host += ":\(port)" }
        if host.count > 30 { host = "…" + host.suffix(29) }
        return scheme == "https" ? host : "http://" + host
    }

    /// A page's words as one line of text: nothing that breaks the line, nothing that is read
    /// but not seen or turns the text around, and no longer than a title.
    /// Why an address the person asked for did not load, in Okkutsu's own words: the site by its
    /// address, as everywhere else, and nothing of the system's or a page's wording. Nil when
    /// the load was only replaced by another.
    public static func failure(domain: String, code: Int, asked: URL?) -> String? {
        let site = host(of: asked)
        let name = site.isEmpty ? "That address" : site
        guard domain == NSURLErrorDomain else { return "\(name) did not load." }
        switch code {
        case NSURLErrorCancelled:
            return nil
        case NSURLErrorAppTransportSecurityRequiresSecureConnection:
            return "\(name) did not load: the Stage opens secure pages only, those whose address begins with https."
        case NSURLErrorCannotFindHost, NSURLErrorDNSLookupFailed:
            return "\(name) was not found. Check the address."
        case NSURLErrorNotConnectedToInternet, NSURLErrorNetworkConnectionLost:
            return "\(name) did not load: this Mac is not connected to the internet."
        case NSURLErrorTimedOut, NSURLErrorCannotConnectToHost:
            return "\(name) did not answer."
        case NSURLErrorSecureConnectionFailed, NSURLErrorServerCertificateUntrusted, NSURLErrorServerCertificateHasBadDate,
             NSURLErrorServerCertificateHasUnknownRoot, NSURLErrorServerCertificateNotYetValid:
            return "\(name) did not load: its secure connection could not be trusted."
        default:
            return "\(name) did not load."
        }
    }

    public static func line(_ text: String) -> String {
        let kept = text.unicodeScalars.prefix(1200).filter { !Pictures.control($0.value) && !Pictures.unseen($0.value) }
        return String(String(String.UnicodeScalarView(kept)).prefix(300))
    }
}
