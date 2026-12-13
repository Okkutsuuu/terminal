import AppKit
import WebKit

let launchUptime = ProcessInfo.processInfo.systemUptime

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate {
    var window: NSWindow!
    var ui: WKWebView!
    var bridge: UIBridge!
    var stage: StageController!
    var selfTest: SelfTest?
    var activity: NSObjectProtocol?
    var smartFocus: SmartFocus!

    func applicationDidFinishLaunching(_ note: Notification) {
        let args = CommandLine.arguments
        let testing = args.contains("--selftest")
        func arg(_ name: String) -> String? { args.firstIndex(of: name).flatMap { args.indices.contains($0 + 1) ? args[$0 + 1] : nil } }

        let webRoot = Bundle.main.resourceURL!.appendingPathComponent("web")
        if testing { selfTest = SelfTest(resultsDir: URL(fileURLWithPath: arg("--results") ?? NSTemporaryDirectory()),
                                         scratchDir: arg("--scratch") ?? NSTemporaryDirectory()) }
        selfTest?.recordWebKitBaseline()
        if testing && !args.contains("--allow-app-nap") {
            // The self-test usually runs behind other windows; keep App Nap from coalescing timers
            // so latency numbers describe Okkutsu's pipeline rather than power management.
            activity = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .latencyCritical], reason: "Okkutsu self-test")
        }

        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 800),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                          backing: .buffered, defer: false)
        window.title = "Okkutsu spike"
        window.titlebarAppearsTransparent = true
        window.center()
        window.delegate = self

        // Privileged interface web view.
        bridge = UIBridge(webRoot: webRoot)
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(bridge, forURLScheme: UIBridge.scheme)
        config.websiteDataStore = .nonPersistent()
        config.userContentController.addScriptMessageHandler(bridge, contentWorld: .page, name: "okkutsu")
        if !args.contains("--default-scheduling") { config.preferences.inactiveSchedulingPolicy = .none }
        ui = WKWebView(frame: window.contentView!.bounds, configuration: config)
        ui.autoresizingMask = [.width, .height]
        ui.navigationDelegate = bridge
        ui.isInspectable = true
        bridge.webView = ui
        window.contentView!.addSubview(ui)

        // Unprivileged Stage, a native sibling placed over the interface's media column.
        stage = StageController(muteForTesting: testing)
        let b = window.contentView!.bounds
        stage.webView.frame = NSRect(x: b.width - 496, y: b.height - 52 - 279, width: 480, height: 270)
        stage.webView.autoresizingMask = [.minXMargin, .minYMargin]
        window.contentView!.addSubview(stage.webView)

        smartFocus = SmartFocus(stage: stage)
        selfTest?.smartFocusLog = { [weak self] in self?.smartFocus.log ?? [] }
        bridge.onSignal = { [weak self] sig in self?.selfTest?.signal(sig); self?.smartFocus.handle(sig) }
        bridge.onMessage = { [weak self] type, body in
            guard let self else { return }
            switch type {
            case "ready":
                guard let t = self.selfTest else { return }
                t.uiReady(at: ProcessInfo.processInfo.systemUptime - launchUptime, info: body)
                // Stage first (bounded, ~50 s), then hand over to the terminal checks in the page.
                Task { @MainActor in
                    await t.runStage(self.stage, window: self.window, bridge: self.bridge)
                    t.write()
                    _ = try? await self.ui.callAsyncJavaScript("runSelfTest(window.selfTestSpawnAt); return true",
                                                               arguments: [:], in: nil, contentWorld: .page)
                }
            case "check":
                if let name = body["name"] as? String { self.selfTest?.check(name, body["value"] ?? NSNull()); self.selfTest?.write() }
            case "progress":
                if let step = body["step"] as? String {
                    self.selfTest?.progress(step, active: NSApp.isActive,
                                            visible: self.window.occlusionState.contains(.visible))
                }
            case "terminal-results":
                guard let t = self.selfTest else { return }
                t.terminalResults(body)
                t.write()
                self.bridge.hangUpAll()
                NSApp.terminate(nil)
            case "stage-neutral":
                self.selfTest?.loadNeutral(self.stage)
            case "snapshot":
                if let t = self.selfTest, let name = body["name"] as? String {
                    Task { @MainActor in _ = await t.snapshot(self.ui, name: name) }
                }
            default: break
            }
        }
        if let t = selfTest {
            // Never hang: after five minutes record the screen and whatever was gathered, then quit.
            DispatchQueue.main.asyncAfter(deadline: .now() + 300) { [weak self] in
                guard let self else { return }
                Task { @MainActor in
                    t.note("timed out after 300 s")
                    if let text = try? await self.ui.callAsyncJavaScript("return window.dumpViewport ? dumpViewport() : ''",
                                                                       arguments: [:], in: nil, contentWorld: .page) as? String {
                        t.check("viewport_at_timeout", text)
                    }
                    _ = await t.snapshot(self.ui, name: "ui-at-timeout.png")
                    t.write(); self.bridge.hangUpAll(); NSApp.terminate(nil)
                }
            }
        }

        var url = "okkutsu://app/index.html"
        if testing, let scratch = arg("--scratch") {
            url += "?selftest=1&cwd=" + (scratch.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "")
        }
        ui.load(URLRequest(url: URL(string: url)!))
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ note: Notification) { bridge?.hangUpAll() }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
