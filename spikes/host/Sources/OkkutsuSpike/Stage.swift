import AppKit
import WebKit

/// The unprivileged side of the security boundary.
/// Remote sites run here, in their own web view, with their own website data store and no
/// message handlers in the page's world. Okkutsu's own control script runs in an isolated
/// content world that the page's scripts cannot see.
final class StageController: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    static let world = WKContentWorld.world(name: "okkutsu-stage")
    let webView: WKWebView
    /// Last report from the isolated control script: title, playing, video shape.
    private(set) var lastReport: [String: Any] = [:]
    private(set) var blockedNavigations: [String] = []
    private(set) var popupRequests: [String] = []

    init(muteForTesting: Bool) {
        let config = WKWebViewConfiguration()
        // A separate, non-persistent store for the spike. Production would use
        // WKWebsiteDataStore(forIdentifier:) so Stage sign-ins persist apart from everything else.
        config.websiteDataStore = .nonPersistent()
        config.mediaTypesRequiringUserActionForPlayback = []
        config.preferences.isElementFullscreenEnabled = true
        config.preferences.javaScriptCanOpenWindowsAutomatically = false

        let ucc = WKUserContentController()
        // Control script: isolated world only. It reports state; it cannot reach the host.
        let control = """
        (() => {
          const post = () => {
            const v = document.querySelector('video');
            try { webkit.messageHandlers.stage.postMessage({
              title: document.title, url: location.href,
              playing: !!v && !v.paused, muted: !!v && v.muted,
              w: v ? v.videoWidth : 0, h: v ? v.videoHeight : 0 }); } catch (e) {}
          };
          \(muteForTesting ? "document.addEventListener('play', e => { e.target.muted = true; }, true);" : "")
          for (const ev of ['play','pause','loadedmetadata','volumechange']) document.addEventListener(ev, post, true);
          setInterval(post, 1000);
        })();
        """
        ucc.addUserScript(WKUserScript(source: control, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: Self.world))
        config.userContentController = ucc
        webView = WKWebView(frame: .zero, configuration: config)
        super.init()
        ucc.add(self, contentWorld: Self.world, name: "stage")
        webView.navigationDelegate = self
        webView.uiDelegate = self
    }

    func load(_ url: URL) { webView.load(URLRequest(url: url)) }

    // Isolated world → host. Only these fields are read; nothing else crosses.
    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.world == Self.world, let body = message.body as? [String: Any] else { return }
        lastReport = body.filter { ["title", "url", "playing", "muted", "w", "h"].contains($0.key) }
    }

    /// Only web pages load in the Stage. Other schemes (file:, custom app schemes, okkutsu:) never do.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let scheme = action.request.url?.scheme?.lowercased() ?? ""
        if ["https", "http", "about", "blob", "data"].contains(scheme) { decisionHandler(.allow); return }
        blockedNavigations.append(action.request.url?.absoluteString ?? "?")
        decisionHandler(.cancel)
    }

    /// Pop-ups (target=_blank, window.open) never create new privileged windows.
    func webView(_ webView: WKWebView, createWebViewWith config: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        popupRequests.append(action.request.url?.absoluteString ?? "?")
        return nil
    }

    // MARK: Media control through WebKit's own API (works for any site)

    func playbackState() async -> String {
        switch await webView.requestMediaPlaybackState() {
        case .none: return "none"
        case .playing: return "playing"
        case .paused: return "paused"
        case .suspended: return "suspended"
        @unknown default: return "unknown"
        }
    }

    func pauseAll() async { await webView.pauseAllMediaPlayback() }
    func suspend(_ on: Bool) async { await webView.setAllMediaPlaybackSuspended(on) }

    /// Run a script in the isolated world (the page cannot observe or tamper with it).
    func isolated(_ js: String) async -> Any? {
        try? await webView.callAsyncJavaScript(js, arguments: [:], in: nil, contentWorld: Self.world)
    }

    /// Run a script in the page's own world, as the site's scripts would see things.
    func pageWorld(_ js: String) async -> Any? {
        try? await webView.callAsyncJavaScript(js, arguments: [:], in: nil, contentWorld: .page)
    }
}
