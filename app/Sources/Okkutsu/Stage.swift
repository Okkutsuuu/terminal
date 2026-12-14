import AppKit
import WebKit
import CoreImage

/// The unprivileged side of the security boundary. Websites run here, in their own web view,
/// with their own persistent website data, no message handlers in the page's world and no path
/// to the terminal. Okkutsu's control script runs in an isolated world the page cannot see.
/// Okkutsu sends play, pause and mute; the page's state comes back as title, playing, muted and
/// the video's shape. Nothing else crosses.
final class StageController: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    static let world = WKContentWorld.world(name: "okkutsu-stage")
    /// The Stage's own website data store, apart from the interface and from any browser.
    static let storeID = UUID(uuidString: "6F6B6B75-7473-7500-5354-414745000001")!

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
    /// The page the person last opened in their own browser. While the Stage still shows it,
    /// the interface says that what plays there is outside Okkutsu.
    private(set) var openedOutside: URL?
    private(set) var blockedNavigations: [String] = []
    private var lastPlatformURL: URL?
    private var lastCrash: TimeInterval = -100
    var onChange: (() -> Void)?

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
        try { webkit.messageHandlers.stage.postMessage({
          title: document.title || '', url: location.href,
          mediaTitle: m ? (m.title || '') : '', artist: m ? (m.artist || '') : '',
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
      document.addEventListener('play', (e) => { if (hold) { hold = false; e.target.pause(); } keep(e); post(); }, true);
      document.addEventListener('volumechange', (e) => { keep(e); post(); }, true);
      for (const ev of ['pause', 'ended', 'loadedmetadata', 'emptied']) document.addEventListener(ev, post, true);
      setInterval(post, 1000);
      window.__okk = {
        play() { const v = main(); if (v) return v.play().then(() => true, () => false); return false; },
        mute(on) { muted = on; for (const e of document.querySelectorAll('video, audio')) e.muted = on; post(); return true; },
        hold() { hold = true; },
        report: post,
      };
    })();
    """

    /// Lets go of the web view for good: nothing of it keeps loading or playing, nothing of it
    /// reaches this controller again, and its data store has no user left.
    func close() {
        onChange = nil
        webView.stopLoading()
        webView.pauseAllMediaPlayback(completionHandler: nil)
        webView.navigationDelegate = nil
        webView.uiDelegate = nil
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
        webView.load(URLRequest(url: url))
        if holdPlayback {
            // A restored page shows paused: it never starts making sound at launch.
            Task { try? await Task.sleep(nanoseconds: 300_000_000); _ = await isolated("window.__okk && window.__okk.hold()") }
        }
        onChange?()
    }

    var currentURL: URL? { webView.url }
    /// Set only by the self-test: its neutral local clip counts as a platform where pause and mute
    /// are tested, so Smart Focus can be checked without any website.
    var testPlatform: [String: Any]?
    var platform: [String: Any]? {
        if let t = testPlatform, webView.url?.host == SelfTest.neutralHost { return t }
        return config.platform(for: webView.url)
    }

    /// The state the interface draws.
    var state: [String: Any] {
        let p = platform
        var title = (report["mediaTitle"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? (report["title"] as? String ?? "")
        if let suffix = p?["titleSuffix"] as? String, title.hasSuffix(suffix) { title = String(title.dropLast(suffix.count)) }
        let w = report["w"] as? Double ?? 0, h = report["h"] as? Double ?? 0
        let shape = w > 0 && h > 0 ? (h > w ? "vertical" : "landscape") : (p?["shape"] as? String ?? "landscape")
        return [
            "url": webView.url?.absoluteString ?? "",
            "loaded": webView.url != nil,
            "platform": p?["id"] as? String ?? "",
            "title": title,
            "artist": report["artist"] as? String ?? "",
            "playing": (report["playing"] as? Bool ?? false) && !suspended,
            "muted": report["muted"] as? Bool ?? false,
            "suspended": suspended,
            "loading": loading,
            "shape": shape,
            "signinBlocked": signinBlocked,
            "windowRefused": windowRefused,
            "outside": openedOutside != nil && openedOutside == webView.url,
            "canPause": config.tested(p, "pause"),
            "canMute": config.tested(p, "mute"),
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

    /// The page now showing, to open in the person's own browser. The Stage's copy stops
    /// playing so the two do not play over each other; what plays in the browser is the
    /// browser's, and Okkutsu neither sees nor controls it.
    func openOutside() -> URL? {
        guard let u = webView.url, ["https", "http"].contains(u.scheme?.lowercased() ?? "") else { return nil }
        openedOutside = u
        if !suspended { webView.pauseAllMediaPlayback(completionHandler: nil) }
        onChange?()
        return u
    }

    /// The person read a note in the Stage and closed it.
    func dismissNotes() {
        windowRefused = false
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
        let keys: Set<String> = ["title", "url", "mediaTitle", "artist", "playing", "muted", "w", "h", "vx", "vy", "vw", "vh"]
        let next = body.filter { keys.contains($0.key) }
        let changed = !NSDictionary(dictionary: next).isEqual(to: report)
        report = next
        if changed { onChange?() }
    }

    // MARK: Navigation policy

    /// Only web pages load in the Stage. file:, okkutsu: and every other scheme never do.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        let scheme = url?.scheme?.lowercased() ?? ""
        guard ["https", "http", "about", "blob", "data"].contains(scheme) else {
            blockedNavigations.append(url?.absoluteString ?? "?")
            decisionHandler(.cancel); return
        }
        if action.targetFrame?.isMainFrame ?? true, let url, Self.isRefusedSignIn(url) {
            signinBlocked = true
            onChange?()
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
        if action.navigationType == .linkActivated, let url = action.request.url, ["https", "http"].contains(url.scheme ?? "") {
            webView.load(URLRequest(url: url))
        } else if !windowRefused {
            windowRefused = true
            onChange?()
        }
        return nil
    }

    /// Another page: the notes about the last one no longer apply.
    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        guard windowRefused || (openedOutside != nil && openedOutside != webView.url) else { return }
        windowRefused = false
        if openedOutside != webView.url { openedOutside = nil }
        onChange?()
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) { loading = true; onChange?() }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { loading = false; onChange?() }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { loading = false; onChange?() }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { loading = false; onChange?() }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        report = [:]
        suspended = false
        // Reloaded once. A page that brings its process down again within ten seconds is left
        // unloaded, so it cannot keep the Mac busy reloading it.
        let now = ProcessInfo.processInfo.systemUptime
        if now - lastCrash > 10 { webView.reload() }
        lastCrash = now
        onChange?()
    }

    // MARK: Permissions

    /// A site in the Stage never gets the camera, the microphone or the screen. Okkutsu asks for
    /// none of them itself, so there is nothing to pass on.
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
    private let shadow = NSView()
    private let clip = NSView()
    /// Where the docked media is, in the window's content view, while it is on screen.
    var dockedFrame: CGRect? { mode == .docked && shadow.superview != nil && !shadow.isHidden ? shadow.frame : nil }
    private(set) var mode = Mode.hidden
    /// True while a panel or menu is open over the workspace. Carried over when another
    /// profile's web view takes this one's place, so it does not appear above that panel.
    var covered = false
    let panel: FloatingStagePanel

    init(controller: StageController, window: NSWindow, panel: FloatingStagePanel) {
        self.controller = controller
        self.window = window
        self.panel = panel
        shadow.wantsLayer = true
        shadow.layer?.masksToBounds = false
        shadow.layer?.shadowOpacity = 1
        clip.wantsLayer = true
        clip.layer?.cornerRadius = 16
        clip.layer?.cornerCurve = .continuous
        clip.layer?.masksToBounds = true
        shadow.addSubview(clip)
    }

    /// Light: 0 18px 44px rgba(34,35,38,0.18). Dark: 0 20px 50px rgba(0,0,0,0.5).
    func applyAppearance(dark: Bool) {
        guard let l = shadow.layer else { return }
        l.shadowColor = dark ? NSColor.black.cgColor : NSColor(srgbRed: 34/255, green: 35/255, blue: 38/255, alpha: 1).cgColor
        l.shadowOpacity = dark ? 0.5 : 0.18
        l.shadowRadius = dark ? 25 : 22
        l.shadowOffset = CGSize(width: 0, height: dark ? -20 : -18)
        clip.layer?.backgroundColor = NSColor.black.cgColor
        panel.applyAppearance(dark: dark)
    }

    /// `rect` is in the interface's coordinates: points from the top left of the content view.
    func set(mode: Mode, rect: CGRect?, above: NSView) {
        guard let window, let content = window.contentView else { return }
        let web = controller.webView
        switch mode {
        case .hidden:
            web.removeFromSuperview()
            shadow.removeFromSuperview()
            panel.orderOut(nil)
        case .docked:
            panel.orderOut(nil)
            if shadow.superview !== content { content.addSubview(shadow, positioned: .above, relativeTo: above) }
            if web.superview !== clip { web.removeFromSuperview(); clip.addSubview(web) }
            if let rect {
                let f = CGRect(x: rect.minX, y: content.bounds.height - rect.maxY, width: rect.width, height: rect.height)
                shadow.frame = f
                clip.frame = shadow.bounds
                web.frame = clip.bounds
                web.autoresizingMask = [.width, .height]
                shadow.layer?.shadowPath = CGPath(roundedRect: shadow.bounds, cornerWidth: 16, cornerHeight: 16, transform: nil)
            }
            shadow.isHidden = covered
        case .floating:
            shadow.removeFromSuperview()
            panel.host(web)
            panel.orderFront(nil)
        }
        self.mode = mode
    }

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
        if !on { shadow.isHidden = false; return nil }
        let image = try? await controller.webView.takeSnapshot(configuration: nil)
        if covered { shadow.isHidden = true }
        guard let image, let tiff = image.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff),
              let jpeg = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.8]) else { return nil }
        return "data:image/jpeg;base64," + jpeg.base64EncodedString()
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
