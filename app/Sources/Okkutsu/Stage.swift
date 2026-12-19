import AppKit
import WebKit
import CoreImage
import OkkutsuCore

/// The unprivileged side of the security boundary. Websites run here, in their own web view,
/// with their own persistent website data, no message handlers in the page's world and no path
/// to the terminal. Okkutsu's control script runs in an isolated world the page cannot see.
/// Okkutsu sends play, pause and mute; the page's state comes back as title, playing, muted and
/// the video's shape. Nothing else crosses.
final class StageController: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    static let world = WKContentWorld.world(name: "okkutsu-stage")
    let webView: WKWebView
    private let config: Config
    private(set) var report: [String: Any] = [:]
    private(set) var loading = false
    private(set) var suspended = false
    /// Set when a sign-in page refuses to work inside an embedded view.
    private(set) var signinBlocked = false
    /// Set when the page asked for a window of its own after a click: often a sign-in window.
    /// The Stage opens none, and says so instead of leaving a button that seems to do nothing.
    private(set) var windowRefused = false
    /// Why the address the person last asked for did not load (`Platforms.failure`), until
    /// another page arrives or the note is closed. Only loads Okkutsu itself started are said.
    private(set) var failedLoad: String?
    private var asked: URL?
    /// The page the person last opened in their own browser. While the Stage still shows it,
    /// the interface says that what plays there is outside Okkutsu.
    private(set) var openedOutside: URL?
    /// Where the page was when it asked for a window: the note about it goes when the page does.
    private var refusedAt: URL?
    private var lastPlatformURL: URL?
    private var lastCrash: TimeInterval = -100
    /// A load has started and its page has not arrived yet (`arriving` is that load, where
    /// WebKit names it), and the address last known to be showing (see `currentURL`).
    private var pending = false
    private var arriving: WKNavigation?
    private var shown: URL?
    /// A link that asked for a window is being opened here instead, and its load has not
    /// started yet.
    private var following = false
    /// The load Okkutsu started last (`ours`) is to show paused once its page is there.
    private var holdNext = false
    private var ours: WKNavigation?
    /// The page was opened in the browser while Smart Focus held it: it stays paused on release.
    private var pauseOnRelease = false
    /// What the page reports is passed on at most ten times a second.
    private var lastTold: TimeInterval = 0
    private var tellQueued = false
    var onChange: (() -> Void)?

    /// Takes the place of this controller as the web view's delegate once the controller lets
    /// the web view go (`close`). A page that is still running then can go nowhere and is given
    /// nothing. Without a delegate WebKit would decide for itself, and it hands an address it
    /// cannot load to macOS to open in another app.
    private final class Refusing: NSObject, WKNavigationDelegate, WKUIDelegate {
        static let shared = Refusing()
        /// Only the empty page that `close` loads in the old page's place.
        private static func empty(_ url: URL?) -> Bool {
            guard let url, !url.absoluteString.isEmpty else { return true }
            return url.scheme?.lowercased() == "about"
        }
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            decisionHandler(Self.empty(action.request.url) ? .allow : .cancel)
        }
        func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
            decisionHandler(Self.empty(response.response.url) ? .allow : .cancel)
        }
        func webView(_ webView: WKWebView, createWebViewWith wc: WKWebViewConfiguration, for action: WKNavigationAction,
                     windowFeatures: WKWindowFeatures) -> WKWebView? { nil }
        func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo,
                     type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
            decisionHandler(.deny)
        }
    }

    /// `store` is the website data store of the profile in use. A web view keeps the store it
    /// was made with, so another profile means another controller.
    init(config: Config, store: WKWebsiteDataStore) {
        self.config = config
        let wc = WKWebViewConfiguration()
        wc.websiteDataStore = store
        wc.mediaTypesRequiringUserActionForPlayback = []
        wc.preferences.isElementFullscreenEnabled = true
        wc.preferences.javaScriptCanOpenWindowsAutomatically = false
        let ucc = WKUserContentController()
        ucc.addUserScript(WKUserScript(source: Self.controlScript, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: Self.world))
        wc.userContentController = ucc
        webView = StageWebView(frame: .zero, configuration: wc)
        webView.allowsBackForwardNavigationGestures = true
        webView.allowsMagnification = false
        super.init()
        ucc.add(self, contentWorld: Self.world, name: "stage")
        webView.navigationDelegate = self
        webView.uiDelegate = self
    }

    /// Runs in the isolated world only. It reads the page's media state and acts on the three
    /// commands; it has no route to anything but this controller.
    static let controlScript = """
    (() => {
      let hold = false;
      const main = () => {
        let best = null, area = 0;
        for (const v of document.querySelectorAll('video')) {
          const r = v.getBoundingClientRect(), a = r.width * r.height;
          if (a > area || (!v.paused && best && best.paused)) { best = v; area = a; }
        }
        return best;
      };
      const post = () => {
        const v = main();
        const media = [...document.querySelectorAll('video, audio')];
        const m = navigator.mediaSession && navigator.mediaSession.metadata;
        const r = v ? v.getBoundingClientRect() : null;
        const cut = (t) => String(t || '').slice(0, 300);
        try { webkit.messageHandlers.stage.postMessage({
          title: cut(document.title), url: String(location.href).slice(0, 2000),
          mediaTitle: cut(m && m.title), artist: cut(m && m.artist),
          playing: media.some(e => !e.paused && !e.ended), muted: !!v && v.muted,
          w: v ? v.videoWidth : 0, h: v ? v.videoHeight : 0,
          vx: r ? r.x : 0, vy: r ? r.y : 0, vw: r ? r.width : 0, vh: r ? r.height : 0 }); } catch (e) {}
      };
      // A mute from Okkutsu holds when the page's player puts back its own volume state (YouTube
      // does after a pause), but the person can still unmute with the page's own control.
      let muted = false, touched = 0;
      for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, (e) => { if (e.isTrusted) touched = Date.now(); }, true);
      const keep = (e) => {
        if (!muted || !(e.target instanceof HTMLMediaElement) || e.target.muted) return;
        if (Date.now() - touched < 1000) muted = false; else e.target.muted = true;
      };
      // A held page stays paused when it starts by itself. A play the person just asked for is theirs.
      document.addEventListener('play', (e) => { if (hold) { hold = false; if (Date.now() - touched > 1000) e.target.pause(); } keep(e); post(); }, true);
      document.addEventListener('volumechange', (e) => { keep(e); post(); }, true);
      for (const ev of ['pause', 'ended', 'loadedmetadata', 'emptied']) document.addEventListener(ev, post, true);
      // A site that goes back or forward among its own pages without loading one: said at
      // once, so the Stage's address and its back and forward controls follow the press.
      for (const ev of ['popstate', 'hashchange']) window.addEventListener(ev, post);
      setInterval(post, 1000);
      window.__okk = {
        play() { const v = main(); if (v) return v.play().then(() => true, () => false); return false; },
        mute(on) { muted = on; for (const e of document.querySelectorAll('video, audio')) e.muted = on; post(); return true; },
        hold() { hold = true; },
        report: post,
      };
    })();
    """

    /// Lets go of the web view for good: nothing of it keeps loading or playing, and nothing of
    /// it reaches this controller again. A page whose own script never pauses can stay alive in
    /// its process until it does; from here on it can go nowhere, open nothing and is not seen.
    func close() {
        onChange = nil
        webView.stopLoading()
        webView.pauseAllMediaPlayback(completionHandler: nil)
        webView.navigationDelegate = Refusing.shared
        webView.uiDelegate = Refusing.shared
        let ucc = webView.configuration.userContentController
        ucc.removeScriptMessageHandler(forName: "stage", contentWorld: Self.world)
        ucc.removeAllUserScripts()
        webView.removeFromSuperview()
        webView.loadHTMLString("", baseURL: nil)
    }

    // MARK: Loading

    func load(_ url: URL, holdPlayback: Bool = false) {
        guard ["https", "http"].contains(url.scheme?.lowercased() ?? "") else { return }
        signinBlocked = false
        windowRefused = false
        suspended = false
        pauseOnRelease = false
        // A load the person asked for may be named at once, whatever the page was doing.
        pending = false
        arriving = nil
        following = false
        shown = url
        failedLoad = nil
        asked = url
        // A restored page shows paused: it never starts making sound at launch. The hold is
        // set when this load's page arrives (`didCommit`).
        holdNext = holdPlayback
        ours = webView.load(URLRequest(url: url))
        onChange?()
    }

    // MARK: History

    /// Back and forward in the pages this Stage has shown, and loading the page again: the
    /// person's own, from the Stage's bar. Like a load they typed, it is Okkutsu's (`ours`), so
    /// a page that does not arrive is said. Unlike one, the page still showing keeps its name
    /// until the other has arrived: where it leads is the list's to say, not the person's.
    func goBack() {
        guard webView.canGoBack else { return }
        stepping(to: webView.backForwardList.backItem?.url) { webView.goBack() }
    }

    func goForward() {
        guard webView.canGoForward else { return }
        stepping(to: webView.backForwardList.forwardItem?.url) { webView.goForward() }
    }

    /// The page again. After a load that never arrived, that is the address that was asked for.
    func reload() {
        if failedLoad != nil, let asked { load(asked); return }
        guard let now = currentURL else { return }
        stepping(to: now) { webView.reload() }
    }

    private func stepping(to url: URL?, _ start: () -> WKNavigation?) {
        // The page showing now is known by its own address before the load starts.
        _ = currentURL
        signinBlocked = false
        windowRefused = false
        failedLoad = nil
        holdNext = false
        asked = url
        ours = start()
        onChange?()
    }

    /// A link that asked for a window opens here instead. The page asked for this load, so
    /// the page still showing keeps its name until the new one has arrived.
    private func follow(_ url: URL) {
        _ = currentURL
        pending = true
        following = true
        arriving = webView.load(URLRequest(url: url))
    }

    /// Tells the page that has just arrived to stay paused. Its control script may be a moment
    /// behind the page, so it is asked twice.
    private func hold() {
        Task { [weak self] in
            for _ in 0..<2 {
                let armed = await self?.isolated("if (window.__okk) { window.__okk.hold(); return true } return false") as? Bool
                if armed != false { return }
                try? await Task.sleep(nanoseconds: 300_000_000)
            }
        }
    }

    /// The address of the page that is showing. Not `webView.url` as it stands: WebKit names
    /// a page there as soon as a load starts, also a load the page itself started and that may
    /// never arrive, so a page could show another site's name over its own content. While a
    /// load is on its way this is the page still showing. The empty page is no page.
    var currentURL: URL? {
        if !pending { shown = webView.url }
        guard let u = shown, u.scheme?.lowercased() != "about" else { return nil }
        return u
    }

    /// The name of the site that is showing: a listed platform's name, or the site's own
    /// address without the page (`Platforms.host`). Never words the page chose.
    var place: String {
        if let name = platform?["name"] as? String, !name.isEmpty { return name }
        return Platforms.host(of: currentURL)
    }
    /// Set only by the self-test: its neutral local clip counts as a platform where pause and mute
    /// are tested, so Smart Focus can be checked without any website.
    var testPlatform: [String: Any]?
    var platform: [String: Any]? {
        let url = currentURL
        if let t = testPlatform, url?.host == SelfTest.neutralHost { return t }
        return config.platform(for: url)
    }

    /// The state the interface draws.
    var state: [String: Any] {
        let p = platform
        var title = (report["mediaTitle"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? (report["title"] as? String ?? "")
        if let suffix = p?["titleSuffix"] as? String, title.hasSuffix(suffix) { title = String(title.dropLast(suffix.count)) }
        let w = report["w"] as? Double ?? 0, h = report["h"] as? Double ?? 0
        let shape = w > 0 && h > 0 ? (h > w ? "vertical" : "landscape") : (p?["shape"] as? String ?? "landscape")
        let url = currentURL
        return [
            "url": url?.absoluteString ?? "",
            "loaded": url != nil,
            "platform": p?["id"] as? String ?? "",
            "place": place,
            "title": title,
            "artist": report["artist"] as? String ?? "",
            "playing": (report["playing"] as? Bool ?? false) && !suspended,
            "muted": report["muted"] as? Bool ?? false,
            "suspended": suspended,
            "loading": loading,
            "shape": shape,
            "signinBlocked": signinBlocked,
            "windowRefused": windowRefused,
            "failed": failedLoad ?? "",
            "outside": openedOutside != nil && openedOutside == url,
            "canOpenOutside": outsideURL != nil,
            "canPause": config.tested(p, "pause"),
            "canMute": config.tested(p, "mute"),
            "canBack": webView.canGoBack,
            "canForward": webView.canGoForward,
        ]
    }

    var isPlaying: Bool { (report["playing"] as? Bool ?? false) && !suspended }

    // MARK: Commands

    func play() async {
        if suspended { await suspend(false); return }
        _ = await isolated("return window.__okk ? await window.__okk.play() : false")
    }

    func pause() async { await webView.pauseAllMediaPlayback() }

    func mute(_ on: Bool) async { _ = await isolated("return window.__okk ? window.__okk.mute(\(on)) : false") }

    /// Smart Focus: hold every playing media element where it is. Releasing restarts only what
    /// was playing, so something the person paused stays paused.
    func suspend(_ on: Bool) async {
        await webView.setAllMediaPlaybackSuspended(on)
        suspended = on
        if !on, pauseOnRelease {
            pauseOnRelease = false
            await webView.pauseAllMediaPlayback()
        }
        onChange?()
    }

    func playbackState() async -> String {
        switch await webView.requestMediaPlaybackState() {
        case .none: return "none"
        case .playing: return "playing"
        case .paused: return "paused"
        case .suspended: return "suspended"
        @unknown default: return "unknown"
        }
    }

    func isolated(_ js: String) async -> Any? {
        try? await webView.callAsyncJavaScript(js, arguments: [:], in: nil, contentWorld: Self.world)
    }

    func pageWorld(_ js: String) async -> Any? {
        try? await webView.callAsyncJavaScript(js, arguments: [:], in: nil, contentWorld: .page)
    }

    /// The page now showing, if it is one a browser can be given: a web page and nothing else.
    var outsideURL: URL? {
        guard let u = currentURL, ["https", "http"].contains(u.scheme?.lowercased() ?? "") else { return nil }
        return u
    }

    /// The person's browser has been given this page. The Stage's copy stops playing so the
    /// two do not play over each other, also when Smart Focus lets go of it later; what plays
    /// in the browser is the browser's, and Okkutsu neither sees nor controls it. The note
    /// about a refused window has done its work and gives way to the one about the browser.
    func wentOutside(_ u: URL) {
        openedOutside = u
        windowRefused = false
        if suspended { pauseOnRelease = true } else { webView.pauseAllMediaPlayback(completionHandler: nil) }
        onChange?()
    }

    /// The person read a note in the Stage and closed it.
    func dismissNotes() {
        windowRefused = false
        failedLoad = nil
        openedOutside = nil
        onChange?()
    }

    /// Back to the platform's own page, signed out, after a refused sign-in.
    func keepWatchingSignedOut() {
        signinBlocked = false
        if let url = lastPlatformURL ?? (platform?["home"] as? String).flatMap(URL.init(string:)) { webView.load(URLRequest(url: url)) }
        onChange?()
    }

    // MARK: Isolated world → host

    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.world == Self.world, message.frameInfo.isMainFrame, let body = message.body as? [String: Any] else { return }
        // Only what is expected, of the kind expected, and no longer than a line of text: the
        // words come from the page, however they got here.
        var next: [String: Any] = [:]
        for key in ["title", "mediaTitle", "artist"] { if let t = body[key] as? String { next[key] = Platforms.line(t) } }
        if let t = body["url"] as? String { next["url"] = String(t.prefix(2000)) }
        for key in ["playing", "muted"] { if let v = body[key] as? Bool { next[key] = v } }
        for key in ["w", "h", "vx", "vy", "vw", "vh"] { if let v = body[key] as? Double, v.isFinite { next[key] = v } }
        var changed = !NSDictionary(dictionary: next).isEqual(to: report)
        report = next
        // A site that changes page without loading one: the notes about the last page go too.
        let now = currentURL
        if windowRefused, refusedAt != now { windowRefused = false; changed = true }
        if openedOutside != nil, openedOutside != now { openedOutside = nil; changed = true }
        if changed { pageChanged() }
    }

    /// The page reported something new. Passed on at once, or a moment later when the page
    /// reports faster than anyone can read: the interface is redrawn for each one.
    private func pageChanged() {
        let now = ProcessInfo.processInfo.systemUptime
        if now - lastTold >= 0.1 { lastTold = now; onChange?(); return }
        guard !tellQueued else { return }
        tellQueued = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in
            guard let self else { return }
            self.tellQueued = false
            self.lastTold = ProcessInfo.processInfo.systemUptime
            self.onChange?()
        }
    }

    // MARK: Navigation policy

    /// Only web pages load in the Stage. file:, okkutsu: and every other scheme never do. The
    /// page itself is always a web address (or the empty page): only a frame inside it may be
    /// made of the page's own data, so there is always a site to name.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        let scheme = url?.scheme?.lowercased() ?? ""
        let main = action.targetFrame?.isMainFrame ?? true
        // Asked before the load starts: the page still showing is known by its own address.
        let showing = currentURL
        // The empty page, also as the address of a window a script asks for before it names one.
        let blank = url == nil || url?.absoluteString.isEmpty == true || url?.absoluteString == "about:blank"
        var allowed = main ? (["https", "http"].contains(scheme) || blank)
                           : ["https", "http", "about", "blob", "data"].contains(scheme)
        // Okkutsu's own message for a refused sign-in is for the sites it lists and for
        // Google's own pages. Any other page that goes there gets Google's page, as it is.
        if allowed, main, let url, Self.isRefusedSignIn(url), platform != nil || Self.isGoogle(showing) {
            signinBlocked = true
            allowed = false
            onChange?()
        }
        guard allowed else {
            // A link's load that is refused never starts: nothing is on its way because of it.
            if main, following { following = false; pending = false; arriving = nil }
            decisionHandler(.cancel); return
        }
        if action.targetFrame?.isMainFrame ?? false, config.platform(for: url) != nil, !(url?.host ?? "").contains("accounts.") {
            lastPlatformURL = url
        }
        decisionHandler(.allow)
    }

    /// Never download anything into the Stage.
    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        decisionHandler(response.canShowMIMEType ? .allow : .cancel)
    }

    static func isGoogle(_ url: URL?) -> Bool {
        guard let host = url?.host?.lowercased(), url?.scheme?.lowercased() == "https" else { return false }
        return host == "google.com" || host.hasSuffix(".google.com")
    }

    /// Google's page for a refused embedded sign-in. Matching it shows Okkutsu's own message.
    static func isRefusedSignIn(_ url: URL) -> Bool {
        guard url.host?.lowercased() == "accounts.google.com" else { return false }
        let p = url.path.lowercased()
        return p.contains("/signin/rejected") || p.contains("deniedsigninrejected")
    }

    /// Links that ask for a new window open in the Stage itself. No new web views are created:
    /// a window a page opens by script (a "Continue with…" sign-in, for one) is not opened, and
    /// the interface says so, with the way out: the site's own sign-in form, or the browser.
    func webView(_ webView: WKWebView, createWebViewWith wc: WKWebViewConfiguration, for action: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        if action.navigationType == .linkActivated, let url = action.request.url, ["https", "http"].contains(url.scheme?.lowercased() ?? "") {
            follow(url)
        } else if !windowRefused {
            windowRefused = true
            refusedAt = currentURL
            onChange?()
        }
        return nil
    }

    /// Another page has arrived: it is the one showing now, the notes about the last one no
    /// longer apply, and a load that was to show paused is held.
    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        pending = false
        arriving = nil
        following = false
        let now = currentURL
        windowRefused = false
        failedLoad = nil
        if openedOutside != now { openedOutside = nil }
        if holdNext, ours == nil || ours === navigation { holdNext = false; ours = nil; hold() }
        onChange?()
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        pending = true
        arriving = navigation
        following = false
        loading = true
        onChange?()
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { loading = false; onChange?() }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { loading = false; onChange?() }
    /// A load that never arrived. One that gave way to a newer load says nothing about the
    /// newer one, which is still on its way.
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if arriving == nil || arriving === navigation { pending = false; arriving = nil }
        if let ours, ours === navigation {
            let e = error as NSError
            failedLoad = Platforms.failure(domain: e.domain, code: e.code, asked: asked)
        }
        if ours == nil || ours === navigation { holdNext = false; ours = nil }
        loading = false
        onChange?()
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        report = [:]
        suspended = false
        pending = false
        arriving = nil
        following = false
        holdNext = false
        ours = nil
        // Reloaded once. A page that brings its process down again within ten seconds is left
        // unloaded, so it cannot keep the Mac busy reloading it.
        let now = ProcessInfo.processInfo.systemUptime
        if now - lastCrash > 10 { webView.reload() }
        lastCrash = now
        onChange?()
    }

    // MARK: Permissions

    /// A site in the Stage never gets the camera or the microphone. Okkutsu asks for neither
    /// itself, so there is nothing to pass on. (Sharing the screen is not asked through here;
    /// the self-test records whether a page in the Stage is offered it at all.)
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo,
                 type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(.deny)
    }
}

/// Where the Stage's web view sits: beside the terminal, in its floating window, or nowhere.
final class StageHost {
    enum Mode: String { case hidden, docked, floating }

    let controller: StageController
    private weak var window: NSWindow?
    private let holder = NSView()
    private let clip = NSView()
    /// Where the docked media is, in the window's content view, while it is on screen.
    var dockedFrame: CGRect? { mode == .docked && holder.superview != nil && !holder.isHidden ? holder.frame : nil }
    private(set) var mode = Mode.hidden
    /// True while a panel or menu is open over the workspace. Carried over when another
    /// profile's web view takes this one's place, so it does not appear above that panel.
    var covered = false
    let panel: FloatingStagePanel

    init(controller: StageController, window: NSWindow, panel: FloatingStagePanel) {
        self.controller = controller
        self.window = window
        self.panel = panel
        holder.wantsLayer = true
        clip.wantsLayer = true
        clip.layer?.masksToBounds = true
        holder.addSubview(clip)
    }

    /// Docked, the media is a plain rectangle on the page: no shadow and square corners
    /// (DESIGN.md 21). Black behind it, so a video's bars are black in both appearances.
    func applyAppearance(dark: Bool) {
        clip.layer?.backgroundColor = NSColor.black.cgColor
        panel.applyAppearance(dark: dark)
    }

    /// `rect` is in the interface's coordinates: points from the top left of the content view.
    /// With `ease`, a view that was not in sight a moment ago fades in where it lands, in step
    /// with the interface's own change of layout (DESIGN.md 12). That is all that is animated
    /// here: the view is never moved or resized in steps, and one that leaves is gone at once.
    func set(mode: Mode, rect: CGRect?, above: NSView, ease: Bool = false) {
        guard let window, let content = window.contentView else { return }
        let web = controller.webView
        let arriving = ease && self.mode != mode
        switch mode {
        case .hidden:
            web.removeFromSuperview()
            holder.removeFromSuperview()
            panel.orderOut(nil)
        case .docked:
            panel.orderOut(nil)
            if holder.superview !== content { content.addSubview(holder, positioned: .above, relativeTo: above) }
            if web.superview !== clip { web.removeFromSuperview(); clip.addSubview(web) }
            if let rect {
                let f = CGRect(x: rect.minX, y: content.bounds.height - rect.maxY, width: rect.width, height: rect.height)
                holder.frame = f
                clip.frame = holder.bounds
                web.frame = clip.bounds
                web.autoresizingMask = [.width, .height]
            }
            holder.isHidden = covered
            // The interface lays out again while its own change eases, so this is called several
            // times during one fade. Only the call that brings the view starts it; the others
            // leave it running. What is set is always fully opaque: only what is shown fades.
            if arriving && !covered {
                fades += 1
                holder.alphaValue = 0
                NSAnimationContext.runAnimationGroup { ctx in
                    ctx.duration = 0.24
                    ctx.timingFunction = CAMediaTimingFunction(controlPoints: 0.2, 0, 0, 1)
                    holder.animator().alphaValue = 1
                }
            }
        case .floating:
            holder.removeFromSuperview()
            panel.host(web)
            if arriving {
                fades += 1
                panel.alphaValue = 0
                panel.orderFront(nil)
                NSAnimationContext.runAnimationGroup { ctx in
                    ctx.duration = 0.18
                    ctx.timingFunction = CAMediaTimingFunction(controlPoints: 0.2, 0, 0, 1)
                    panel.animator().alphaValue = 1
                }
            } else {
                panel.orderFront(nil)
            }
        }
        self.mode = mode
    }

    /// How opaque the Stage's view is set to be where it is shown: 1 from the moment a fade
    /// starts, since only what is drawn fades. And how many fades were started. For the tests.
    var opacity: Double { mode == .floating ? Double(panel.alphaValue) : Double(holder.alphaValue) }
    private(set) var fades = 0

    /// Media quieted for an agent is drawn a little desaturated and dimmed, docked or floating.
    func setQuieted(_ on: Bool) {
        for v in [clip, panel.media] {
            v.wantsLayer = true
            v.layerUsesCoreImageFilters = true
            if on, let f = CIFilter(name: "CIColorControls") {
                f.setValue(0.55, forKey: kCIInputSaturationKey)
                f.setValue(-0.07, forKey: kCIInputBrightnessKey)
                v.contentFilters = [f]
            } else {
                v.contentFilters = []
            }
        }
    }

    /// While a panel or menu is open over the workspace, the docked Stage is replaced by a still
    /// picture of itself so the overlay can sit above it. Sound keeps playing.
    @MainActor
    func cover(_ on: Bool) async -> String? {
        covered = on
        guard mode == .docked else { return nil }
        if !on { holder.isHidden = false; return nil }
        let image = await Self.picture(of: controller.webView, within: 0.3)
        if covered { holder.isHidden = true }
        guard let image, let tiff = image.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff),
              let jpeg = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.8]) else { return nil }
        return "data:image/jpeg;base64," + jpeg.base64EncodedString()
    }
}

extension StageHost {
    /// A picture of the web view, or nil when its page has not given one in time. The picture
    /// is made by the page's own process, so a page that keeps itself busy could otherwise
    /// stay drawn over a menu, and keep hold of a web view that is being let go.
    @MainActor
    static func picture(of web: WKWebView, within seconds: Double) async -> NSImage? {
        final class Once { var done = false }
        let once = Once()
        return await withCheckedContinuation { (c: CheckedContinuation<NSImage?, Never>) in
            web.takeSnapshot(with: nil) { image, _ in
                if !once.done { once.done = true; c.resume(returning: image) }
            }
            Task { @MainActor in
                try? await Task.sleep(nanoseconds: UInt64(seconds * 1e9))
                if !once.done { once.done = true; c.resume(returning: nil) }
            }
        }
    }
}

/// The Stage shows other people's pages. A file dragged over the window is never meant for
/// them: dropped on a page, it would be handed to that site. So the Stage takes no file drops.
final class StageWebView: WKWebView {
    private func carriesFiles(_ sender: NSDraggingInfo) -> Bool {
        sender.draggingPasteboard.availableType(from: [.fileURL, NSPasteboard.PasteboardType("NSFilenamesPboardType")]) != nil
    }

    override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation {
        carriesFiles(sender) ? [] : super.draggingEntered(sender)
    }

    override func draggingUpdated(_ sender: NSDraggingInfo) -> NSDragOperation {
        carriesFiles(sender) ? [] : super.draggingUpdated(sender)
    }

    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        carriesFiles(sender) ? false : super.performDragOperation(sender)
    }
}
