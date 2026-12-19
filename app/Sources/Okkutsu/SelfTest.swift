import AppKit
import Darwin
import WebKit
import OkkutsuCore

/// The app's own end-to-end check (TESTING.md). The interface drives itself through the real
/// controls (web/js/selftest.js) and asks the host for what only the host can do: snapshots of
/// the window, the neutral test clip, media state. Results go to results.json with the snapshots.
@MainActor
final class SelfTest {
    static let neutralHost = "neutral.okkutsu.invalid"
    /// The website data store of the profile a self-test run adds: always this one, never one
    /// of the person's, so at most one store of the tests' own can ever be left on a Mac.
    static let profileStore = UUID(uuidString: "6F6B6B75-7473-7500-5354-455354000001")!
    /// Records interface errors, including ones that stop the page from loading at all.
    static let errorScript = """
    window.addEventListener('error', (e) => { try { webkit.messageHandlers.okkutsu.postMessage({ type: 'test.error', message: String(e.message) + ' @ ' + (e.filename || '') + ':' + (e.lineno || 0) }); } catch (x) {} });
    window.addEventListener('unhandledrejection', (e) => { try { webkit.messageHandlers.okkutsu.postMessage({ type: 'test.error', message: 'unhandled: ' + String(e.reason && (e.reason.stack || e.reason.message) || e.reason) }); } catch (x) {} });
    """

    /// The stand-in agent of the tests, as a catalog entry. It is run with Node, so `node` is the
    /// program looked for on the PATH. Only a run started with --selftest ever has it.
    /// `state` is a folder where it keeps its conversations, so they can be loaded again.
    nonisolated static func fakeAgent(script: String, state: String) -> AgentSpec? {
        guard FileManager.default.isReadableFile(atPath: script) else { return nil }
        var levels = [String: [String]]()
        for key in ["authentication", "models", "reasoning", "sessionCreate", "sessionRestore", "modelSwitch", "agentSwitch",
                    "permissions", "attachments", "streaming", "lifecycle", "cancel", "recovery"] { levels[key] = ["yes", ""] }
        levels["accountSelection"] = ["no", "The stand-in has no accounts"]
        levels["usage"] = ["partial", "What the stand-in reports"]
        let spec: [String: Any] = [
            "id": "fake", "binary": "node", "name": "Fake Agent", "vendor": "Okkutsu tests", "statusApp": "fake", "checkedWith": "test",
            "version": ["--version"], "billingEnv": [String](), "efforts": ["low", "medium", "high", "xhigh"], "native": [String: Any](),
            "models": ["kind": "catalog", "note": "The stand-in's own list.", "list": [
                ["id": "fake-small", "name": "Fake Small", "efforts": ["low", "medium"]] as [String: Any],
                ["id": "fake-large", "name": "Fake Large", "isDefault": true] as [String: Any],
                ["id": "fake-huge", "name": "Fake Huge"] as [String: Any],
            ]] as [String: Any],
            "unified": ["args": [script, "--state", state], "savedSignIn": "fake-token"] as [String: Any], "unifiedWhy": "",
            "capabilities": ["unified": levels],
        ]
        guard let data = try? JSONSerialization.data(withJSONObject: spec) else { return nil }
        return try? JSONDecoder().decode(AgentSpec.self, from: data)
    }

    private unowned let app: AppController
    private let dir: URL
    private var results: [String: Any] = [:]
    private var errors: [String] = []
    private var booted = false
    private var finished = false
    private var crashed = false
    /// A port of this run's own that takes connections and never answers (`test.stageHang`).
    private var silent: (fd: Int32, port: Int)?

    init(app: AppController) {
        self.app = app
        dir = app.options.results ?? URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("okkutsu-selftest")
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        results["started"] = ISO8601DateFormatter().string(from: Date())
        results["system"] = Self.system()
        DispatchQueue.main.asyncAfter(deadline: .now() + 25) { [weak self] in
            guard let self, !self.booted else { return }
            self.results["fatal"] = "The interface did not boot."
            self.finish()
        }
        // The acceptance run waits on real agents doing real work, so it gets longer.
        DispatchQueue.main.asyncAfter(deadline: .now() + (app.options.testAcceptance != nil ? 1800 : 600)) { [weak self] in
            guard let self, !self.finished else { return }
            self.results["fatal"] = "Timed out."
            self.finish()
        }
    }

    func interfaceBooted() {
        guard !booted else { return }
        booted = true
        results["ms_to_interface_boot"] = Int((ProcessInfo.processInfo.systemUptime - app.launchedAt) * 1000)
    }

    func message(_ type: String, _ b: [String: Any], _ reply: @escaping (Any?, String?) -> Void) {
        switch type {
        case "test.error":
            if errors.count < 50 { errors.append(b["message"] as? String ?? "?") }
            reply(nil, nil)
        case "test.options":
            // A folder of the run's own, for the stand-in agent to work in.
            let scratch = dir.appendingPathComponent("scratch")
            try? FileManager.default.createDirectory(at: scratch, withIntermediateDirectories: true)
            reply(["testAgents": app.options.testAgents, "testSites": app.options.testSites, "testMedia": app.options.testMedia != nil,
                   "testRestore": app.options.testRestore?.path ?? NSNull(),
                   "crashPhase": crashed ? "check" : (app.options.testCrash ? "run" : ""),
                   "fakeAgent": app.catalog.spec("fake") != nil,
                   "acceptance": app.options.testAcceptance?.path ?? NSNull(),
                   "acceptanceRun": app.options.testAcceptanceRun,
                   "scratch": scratch.path], nil)
        case "test.result":
            if let k = b["key"] as? String { results[k] = b["value"] ?? NSNull() }
            reply(nil, nil)
        case "test.snap":
            let name = (b["name"] as? String ?? "snap").filter { $0.isLetter || $0.isNumber || $0 == "-" }
            let real = b["real"] as? Bool == true
            Task { reply(await self.snapshot(name, real: real), nil) }
        case "test.activate":
            // Kept above other windows for the run, so what it draws is what it checks.
            app.window.level = .floating
            // The acceptance run takes minutes on a Mac its owner may be using: its window also
            // follows to whichever desktop is in front, where the system allows that.
            if app.options.testAcceptance != nil { app.window.collectionBehavior.formUnion([.canJoinAllSpaces, .fullScreenAuxiliary]) }
            NSApp.activate(ignoringOtherApps: true)
            app.window.makeKeyAndOrderFront(nil)
            reply(["key": app.window.isKeyWindow], nil)
        case "test.inSight":
            // Whether any of the window can be seen. WebKit stops drawing in one that cannot, and
            // pauses what plays there: a full-screen app on another desktop hides it whatever its level.
            reply(["visible": app.window.occlusionState.contains(.visible), "active": NSApp.isActive], nil)
        case "test.stageClip":
            reply(["ok": loadNeutralClip()], nil)
        case "test.crash":
            // Ends the interface's own process, as a crash would. WebKit has no public call for
            // that, so its process id is looked up by name, and only in a run started with
            // --test-crash. (WebKit's own _killWebContentProcess is accepted on macOS 27.2 but
            // leaves the process running.)
            let pid = app.web.responds(to: NSSelectorFromString("_webProcessIdentifier"))
                ? (app.web.value(forKey: "_webProcessIdentifier") as? Int32 ?? 0) : 0
            guard app.options.testCrash, !crashed, pid > 0 else { reply(["ok": false], nil); return }
            crashed = true
            reply(["ok": true], nil)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { _ = kill(pid, SIGKILL) }
        case "test.flow":
            // How often a session's reading was held back, what is waiting, and this process's size.
            let f = app.sessions.entries[b["id"] as? Int ?? -1]?.pty.flow
            reply(["pauses": f?.pauses ?? -1, "waiting": f?.waiting ?? -1, "host_mb": Self.residentMB(),
                   "descriptors": Self.openDescriptors()], nil)
        case "test.load":
            // Processor time used so far by this process and by the two of WebKit's that draw the
            // interface, where WebKit says which they are (-1 where it does not). The interface
            // turns two readings into a share of one core. Nothing is read of any other process.
            func pid(_ o: NSObject?, _ name: String) -> Int32 {
                guard let o, o.responds(to: NSSelectorFromString(name)) else { return 0 }
                return o.value(forKey: name) as? Int32 ?? 0
            }
            let made = app.web.configuration
            let pool: NSObject? = made.responds(to: NSSelectorFromString("processPool")) ? (made.value(forKey: "processPool") as? NSObject) : nil
            let web = pid(app.web, "_webProcessIdentifier")
            let gpu = max(pid(pool, "_gpuProcessIdentifier"), pid(app.web, "_gpuProcessIdentifier"))
            func ms(_ p: Int32) -> Double { p > 0 ? (PTYSession.processorMilliseconds(of: p) ?? -1) : -1 }
            reply(["at_ms": ProcessInfo.processInfo.systemUptime * 1000, "host_ms": ms(getpid()), "web_ms": ms(web), "gpu_ms": ms(gpu),
                   "low_power": ProcessInfo.processInfo.isLowPowerModeEnabled], nil)
        case "test.isolation":
            // Run in the Stage's page world, where a remote site's own scripts run.
            Task {
                guard let w = self.app.stageController?.webView else { reply(["error": "no Stage"], nil); return }
                let js = """
                const mh = window.webkit && window.webkit.messageHandlers;
                let f, cap;
                try { await fetch('okkutsu://app/index.html'); f = 'reached'; } catch (e) { f = 'blocked: ' + e.message; }
                try {
                  await Promise.race([navigator.mediaDevices.getUserMedia({ audio: true }),
                                      new Promise((_, no) => setTimeout(() => no({ name: 'no answer in 4 s' }), 4000))]);
                  cap = 'granted';
                } catch (e) { cap = 'denied: ' + (e && e.name); }
                // Whether a page here is offered screen sharing at all. Only looked at, never called:
                // calling it would put macOS's own question on the screen.
                const md = navigator.mediaDevices;
                return { okkutsu: mh && mh.okkutsu ? 'visible' : 'absent', stage: mh && mh.stage ? 'visible' : 'absent',
                         controls: typeof window.__okk, fetchApp: f, capture: cap,
                         screenShare: md ? typeof md.getDisplayMedia : 'no mediaDevices' };
                """
                let r = try? await w.callAsyncJavaScript(js, arguments: [:], in: nil, contentWorld: .page)
                reply(r ?? NSNull(), nil)
            }
        case "test.stage":
            Task {
                guard let s = self.app.stageController else { reply(["state": "none"], nil); return }
                let probe = await s.isolated("const v = document.querySelector('video'); return v ? {paused: v.paused, t: v.currentTime, muted: v.muted} : null")
                reply(["state": await s.playbackState(), "probe": probe ?? NSNull(), "panelVisible": self.app.floatPanel.isVisible,
                       "opacity": self.app.stageHost?.opacity ?? -1, "fades": self.app.stageHost?.fades ?? -1,
                       "docked": self.app.stageHost?.dockedFrame.map { [$0.minX, $0.minY, $0.width, $0.height] } ?? NSNull()], nil)
            }
        case "test.sites":
            Task { reply(await self.sites(), nil) }
        case "test.stagePage":
            // A plain page of the run's own in the Stage, on the neutral host: somewhere to keep
            // a mark in a profile's website data without any website.
            // `path` makes it a page inside the site, to see that only the front page comes back.
            // `history` makes it a page the Stage can go back to: WebKit keeps a page made from
            // a string out of a web view's history unless it is given as the answer to a request.
            let s = app.ensureStage()
            let asked = (b["path"] as? String ?? "/").filter { $0.isLetter || $0 == "/" }
            let path = asked.hasPrefix("/") ? asked : "/"
            let html = "<!doctype html><title>Neutral page</title><body style=\"margin:0;background:#1B2436\"></body>"
            if b["history"] as? Bool == true, let url = URL(string: "https://\(Self.neutralHost)\(path)") {
                _ = s.webView.loadSimulatedRequest(URLRequest(url: url), responseHTML: html)
            } else {
                s.webView.loadHTMLString(html, baseURL: URL(string: "https://\(Self.neutralHost)\(path)"))
            }
            reply(nil, nil)
        case "test.stageStep":
            // As a site does that shows another of its pages without loading one: a new entry
            // in the Stage's history, on the run's own page. Nothing is asked of the network.
            let named = (b["path"] as? String ?? "/").filter { $0.isLetter || $0 == "/" }
            let step = named.hasPrefix("/") ? named : "/"
            Task {
                guard let s = self.app.stageController else { reply(["error": "no Stage"], nil); return }
                let r = await s.pageWorld("history.pushState(null, '', '\(step)'); return { path: location.pathname, entries: history.length };")
                reply(r ?? NSNull(), nil)
            }
        case "test.stageMark":
            // Reads, and with `set` first writes, a mark in the page's own storage. It lives in
            // the website data store of the profile in use.
            Task {
                guard let s = self.app.stageController else { reply(["error": "no Stage"], nil); return }
                let js = """
                try {
                  if (typeof mark === 'string') localStorage.setItem('okk-mark', mark);
                  return { host: location.hostname, path: location.pathname, mark: localStorage.getItem('okk-mark') };
                } catch (e) { return { error: String(e) }; }
                """
                let r = try? await s.webView.callAsyncJavaScript(js, arguments: ["mark": b["set"] as? String ?? NSNull()], in: nil, contentWorld: .page)
                reply(r ?? NSNull(), nil)
            }
        case "test.stageWindow":
            // As a page's button does when it opens a window of its own (a "Continue with…"
            // sign-in). The Stage opens none; the check is that it says so.
            Task {
                guard let s = self.app.stageController else { reply(["error": "no Stage"], nil); return }
                let r = await s.pageWorld("const w = window.open('https://\(Self.neutralHost)/sign-in', '_blank', 'width=480,height=640'); return { opened: !!w };")
                reply(r ?? NSNull(), nil)
            }
        case "test.stageHang":
            // As a page does that sends the Stage somewhere that never answers: here, a port on
            // this Mac that takes the connection and then says nothing. The check is that the
            // Stage goes on naming the page that is showing (D-045).
            if silent == nil { silent = Self.silentPort() }
            guard let port = silent?.port, let s = app.stageController else { reply(["error": "no port, or no Stage"], nil); return }
            Task {
                _ = await s.pageWorld("setTimeout(() => { location.href = 'https://127.0.0.1:\(port)/never'; }, 0); return true")
                reply(["port": port], nil)
            }
        case "test.stageStores":
            // Whether WebKit holds the run's own profile store, and this run's removed
            // profiles' stores still to be taken away. The names of the person's own stores
            // stay out of the results.
            let stale = app.appState.staleStores
            WKWebsiteDataStore.fetchAllDataStoreIdentifiers { ids in
                reply(["own": ids.contains(Self.profileStore), "count": ids.count, "stale": stale], nil)
            }
        case "test.git":
            reply(Self.makeRepository(dir.appendingPathComponent("repo")), nil)
        case "test.fakeNext":
            // How the stand-in agent's next start goes: "fail" (it stops at once), "signIn" (its
            // saved sign-in is refused), "noImages" (it says it takes no images), anything else
            // for a normal start.
            let state = dir.appendingPathComponent("fake-state")
            try? FileManager.default.createDirectory(at: state, withIntermediateDirectories: true)
            let how = b["how"] as? String ?? ""
            for (name, wanted) in [("fail-next-start", how == "fail"), ("sign-in-expired", how == "signIn"), ("no-images", how == "noImages")] {
                let file = state.appendingPathComponent(name)
                if wanted { try? Data().write(to: file) } else { try? FileManager.default.removeItem(at: file) }
            }
            reply(nil, nil)
        case "test.paste":
            // A paste, from a pasteboard of this run's own: the person's clipboard is never
            // touched. `what`: "picture" (a drawn PNG, as a screenshot is), "photo" (a large one
            // that nothing compresses), "text", "junk" (bytes that claim to be a PNG and are
            // not), "file" (a picture file, as copied in Finder), "shot" (a picture this run
            // took of its own window with `test.snap`, by its name: the file's bytes as they
            // are, the way a screenshot arrives).
            let pb = NSPasteboard.withUniqueName()
            pb.clearContents()
            switch b["what"] as? String ?? "" {
            case "picture": if let png = Self.picture() { pb.setData(png, forType: .png) }
            case "photo": if let png = Self.photo() { pb.setData(png, forType: .png) }
            case "junk": pb.setData(Data("this only claims to be a picture".utf8), forType: .png)
            case "file": if let url = pictureFile() { pb.writeObjects([url as NSURL]) }
            case "shot":
                let name = (b["name"] as? String ?? "").filter { $0.isLetter || $0.isNumber || $0 == "-" }
                if let png = try? Data(contentsOf: dir.appendingPathComponent("\(name).png")) { pb.setData(png, forType: .png) }
            default: pb.setString(b["text"] as? String ?? "", forType: .string)
            }
            app.edit("paste", from: pb)
            reply(nil, nil)
            DispatchQueue.main.asyncAfter(deadline: .now() + 20) { pb.releaseGlobally() }
        case "test.drop":
            // As if these had just been dropped on the window: a picture file and, with
            // `other`, a file that is no picture and has a space in its name.
            var urls: [URL] = []
            if let url = pictureFile() { urls.append(url) }
            if b["other"] as? Bool == true {
                let other = dir.appendingPathComponent("scratch").appendingPathComponent("some notes.txt")
                try? FileManager.default.createDirectory(at: other.deletingLastPathComponent(), withIntermediateDirectories: true)
                try? Data("notes\n".utf8).write(to: other)
                urls.append(other)
            }
            app.web.pretendDrop(urls)
            reply(["paths": urls.map { $0.path }], nil)
        case "test.attach":
            // As if the person had chosen the picture file in "Attach an Image" for a session.
            let id = b["id"] as? Int ?? -1
            if let url = pictureFile() {
                let app = self.app
                app.images.give(.files([url]), to: id, redraw: true) { r in app.js("okk.pictures(id, r)", ["id": id, "r": r]) }
            }
            reply(nil, nil)
        case "test.images":
            reply(app.images.report(), nil)
        case "test.stageWatch":
            // The acceptance run: something real playing in the Stage beside the work, muted.
            Task { reply(await self.watch(), nil) }
        case "test.agentKill":
            // Ends one conversation's own agent process, as a crash of the agent would.
            reply(["ok": app.unified.testKill(b["id"] as? Int ?? -1)], nil)
        case "test.agentHome":
            // The acceptance run: the next starts of one agent's conversations get an empty
            // home folder of this run's own, where the agent has no sign-in. With `on` false
            // it gets the person's own home again. The person's sign-in is never touched.
            guard let agent = b["agent"] as? String, app.options.testAcceptance != nil else { reply(["ok": false], nil); return }
            if b["on"] as? Bool == true {
                let home = dir.appendingPathComponent("empty-home")
                try? FileManager.default.createDirectory(at: home, withIntermediateDirectories: true)
                app.unified.testHome[agent] = home.path
            } else {
                app.unified.testHome[agent] = nil
            }
            reply(["ok": true], nil)
        case "test.done":
            finish()
            reply(nil, nil)
        default:
            reply(nil, "unknown test message")
        }
    }

    // MARK: Pictures for the Vision checks

    /// A 640 by 400 picture drawn here, as PNG: two colours and a see-through corner.
    static func picture() -> Data? {
        guard let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 640, pixelsHigh: 400, bitsPerSample: 8, samplesPerPixel: 4,
                                         hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0),
              let context = NSGraphicsContext(bitmapImageRep: rep) else { return nil }
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = context
        NSColor(red: 0.13, green: 0.25, blue: 0.5, alpha: 1).setFill()
        NSRect(x: 0, y: 0, width: 640, height: 400).fill()
        NSColor(red: 0.94, green: 0.75, blue: 0.25, alpha: 1).setFill()
        NSRect(x: 160, y: 100, width: 320, height: 200).fill()
        NSColor.clear.setFill()
        NSRect(x: 0, y: 0, width: 40, height: 40).fill(using: .copy)
        context.flushGraphics()
        NSGraphicsContext.restoreGraphicsState()
        return rep.representation(using: .png, properties: [:])
    }

    /// A 3072 by 2048 picture of noise, as PNG. Nothing compresses it, as with a photograph, so
    /// it has to come out smaller and as a JPEG. It is also about as many pixels as the helper
    /// ever gives back at once.
    static func photo() -> Data? {
        guard let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 3072, pixelsHigh: 2048, bitsPerSample: 8, samplesPerPixel: 3,
                                         hasAlpha: false, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0),
              let bytes = rep.bitmapData else { return nil }
        var x: UInt32 = 12345
        for i in 0..<(rep.bytesPerRow * rep.pixelsHigh) {
            x = x &* 1_103_515_245 &+ 12345
            bytes[i] = UInt8(truncatingIfNeeded: x >> 16)
        }
        return rep.representation(using: .png, properties: [:])
    }

    /// The same picture as a file in the run's own folder.
    private func pictureFile() -> URL? {
        let url = dir.appendingPathComponent("scratch").appendingPathComponent("a picture.png")
        try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        guard let png = Self.picture(), (try? png.write(to: url)) != nil else { return nil }
        return url
    }

    // MARK: A repository for the project context checks

    /// A git repository of the run's own: one commit, then one changed file and one new one.
    nonisolated static func makeRepository(_ url: URL) -> [String: Any] {
        let fm = FileManager.default
        try? fm.removeItem(at: url)
        let path = (ProcessInfo.processInfo.environment["PATH"] ?? "") + ":/opt/homebrew/bin:/usr/local/bin:/usr/bin"
        guard let git = Git.locate(path: path) else { return ["ok": false, "why": "git was not found"] }
        guard (try? fm.createDirectory(at: url, withIntermediateDirectories: true)) != nil else { return ["ok": false, "why": "no folder"] }
        func write(_ name: String, _ text: String) { try? Data(text.utf8).write(to: url.appendingPathComponent(name)) }
        func run(_ arguments: [String]) -> Bool {
            let own = ["-c", "user.name=Okkutsu self-test", "-c", "user.email=none", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null"]
            return Git.run(git, in: url.path, own + arguments) != nil
        }
        write("tracked.txt", "one\n")
        write("AGENTS.md", "# A project made for the self-test\n")
        // Something for git to ignore, so a working copy can hold a file that is on no branch.
        write(".gitignore", "*.log\n")
        let made = run(["init", "-q", "-b", "okk-main"]) && run(["add", "."]) && run(["commit", "-q", "-m", "first"])
        write("tracked.txt", "one\ntwo\n")
        write("notes.txt", "new\n")
        return ["ok": made, "path": url.path]
    }

    // MARK: Snapshots

    /// The interface with the docked Stage drawn where it sits, as the person sees the window,
    /// written into the results folder. `real`: with every pixel the display has for the
    /// window, as a screenshot has; the others have one to a point (half of that on most Macs),
    /// which is enough to look at. The picture an agent is asked to read is a real one: letters
    /// eleven pixels tall are not what a person's screenshot holds.
    private func snapshot(_ name: String, real: Bool = false) async -> [String: Any] {
        let web = app.web!
        // WebKit holds animation frames, and so the terminal's drawing, while the window is
        // covered: a picture taken then can be stale. Recorded so such a run is not taken as clean.
        var shots = results["snapshots_window_visible"] as? [String: Bool] ?? [:]
        shots[name] = app.window.occlusionState.contains(.visible)
        results["snapshots_window_visible"] = shots
        guard let ui = try? await web.takeSnapshot(configuration: nil) else { return ["error": "snapshot failed"] }
        var stage: NSImage?
        let frame = app.stageHost?.dockedFrame
        if frame != nil, let s = app.stageController { stage = try? await s.webView.takeSnapshot(configuration: nil) }
        let size = web.bounds.size
        let image = NSImage(size: size, flipped: false) { rect in
            ui.draw(in: rect)
            if let stage, let f = frame {
                NSGraphicsContext.saveGraphicsState()
                NSBezierPath(roundedRect: f, xRadius: 16, yRadius: 16).addClip()
                stage.draw(in: f)
                NSGraphicsContext.restoreGraphicsState()
            }
            return true
        }
        let url = dir.appendingPathComponent("\(name).png")
        if real {
            let scale = max(1, app.window.backingScaleFactor)
            guard let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int((size.width * scale).rounded()), pixelsHigh: Int((size.height * scale).rounded()),
                                             bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                                             colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0),
                  let context = NSGraphicsContext(bitmapImageRep: rep) else { return ["error": "encode failed"] }
            // A context made from a bitmap counts in the bitmap's pixels. It is scaled here to
            // count in points, as the window does, so the window fills all of it. (Without
            // this the window was drawn into one corner, one pixel to a point: seen on the
            // development Mac, 14 December.) WebKit's own pictures hold the display's pixels,
            // so they are drawn as they are, not through the one-to-a-point picture above.
            NSGraphicsContext.saveGraphicsState()
            NSGraphicsContext.current = context
            context.cgContext.scaleBy(x: scale, y: scale)
            ui.draw(in: NSRect(origin: .zero, size: size))
            if let stage, let f = frame {
                NSGraphicsContext.saveGraphicsState()
                NSBezierPath(roundedRect: f, xRadius: 16, yRadius: 16).addClip()
                stage.draw(in: f)
                NSGraphicsContext.restoreGraphicsState()
            }
            context.flushGraphics()
            NSGraphicsContext.restoreGraphicsState()
            // Whether something was drawn in each quarter of it: a picture of the right size
            // with the window in one corner is not a picture of the window.
            var drawn = true
            for qx in 0..<2 {
                for qy in 0..<2 {
                    var any = false
                    for i in 1...5 {
                        for j in 1...5 where !any {
                            let x = (qx * rep.pixelsWide + i * rep.pixelsWide / 6) / 2
                            let y = (qy * rep.pixelsHigh + j * rep.pixelsHigh / 6) / 2
                            if let c = rep.colorAt(x: x, y: y), c.alphaComponent > 0 { any = true }
                        }
                    }
                    if !any { drawn = false }
                }
            }
            guard let png = rep.representation(using: .png, properties: [:]) else { return ["error": "encode failed"] }
            do { try png.write(to: url) } catch { return ["error": "write failed"] }
            return ["file": url.lastPathComponent, "pixels": [rep.pixelsWide, rep.pixelsHigh], "scale": Double(scale), "drawn": drawn]
        }
        guard let tiff = image.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff),
              let png = rep.representation(using: .png, properties: [:]) else { return ["error": "encode failed"] }
        do { try png.write(to: url) } catch { return ["error": "write failed"] }
        return ["file": url.lastPathComponent]
    }

    // MARK: Media

    /// A six-second synthetic clip in a local page, so Smart Focus is checked without any website.
    private func loadNeutralClip() -> Bool {
        guard let path = app.options.testMedia, let mp4 = try? Data(contentsOf: path) else { return false }
        let s = app.ensureStage()
        s.testPlatform = ["id": "neutral", "name": "Test clip", "shape": "landscape",
                          "tested": ["playback": true, "pause": true, "mute": true, "signedIn": false]]
        let b64 = mp4.base64EncodedString()
        let html = """
        <!doctype html><title>Neutral test clip</title><body style="margin:0;background:#000;display:flex;align-items:center;height:100vh">
        <video id=v autoplay muted loop playsinline style="width:100%"></video>
        <script>const b=Uint8Array.from(atob("\(b64)"),c=>c.charCodeAt(0));
        document.getElementById('v').src=URL.createObjectURL(new Blob([b],{type:'video/mp4'}));</script>
        """
        s.webView.loadHTMLString(html, baseURL: URL(string: "https://\(Self.neutralHost)/"))
        return true
    }

    /// Optional (--test-sites): what pause, mute and suspension do on real pages that play
    /// without signing in. It records what happens; it never signs in or clicks anything on a
    /// page, and everything is loaded muted. The flags in config/platforms.json are set by hand
    /// from these records, never by this run. YouTube's record stays at the top, where earlier
    /// runs put it; the other sites are under "more".
    private func sites() async -> [String: Any] {
        guard app.options.testSites else { return ["skipped": true] }
        var r = await site("youtube", "https://www.youtube.com/watch?v=aqz-KE-bpKQ", host: "youtube.com")
        var more: [String: Any] = [:]
        for (id, url, host) in [("youtube-shorts", "https://www.youtube.com/shorts/", "youtube.com"),
                                ("tiktok", "https://www.tiktok.com/explore", "tiktok.com"),
                                ("twitch", "https://www.twitch.tv/", "twitch.tv")] {
            more[id] = await site(id, url, host: host)
        }
        more["plain_http"] = await plainHTTP()
        r["more"] = more
        return r
    }

    /// A fact for the record: whether a page that is not https loads in the Stage at all.
    /// macOS's own transport rules for the app decide that; Okkutsu sets no exception to them.
    private func plainHTTP() async -> [String: Any] {
        let s = app.ensureStage()
        s.testPlatform = nil
        s.load(URL(string: "http://example.com/")!)
        var page = ""
        for _ in 0..<8 {
            try? await Task.sleep(nanoseconds: 1_000_000_000)
            page = (await Self.within(4) { await s.isolated("return location.href") } as? String) ?? ""
            if page.contains("example.com") { break }
        }
        return ["asked": "http://example.com/", "page": page, "loaded_as_http": page.hasPrefix("http://example.com"), "named": s.place, "said": s.failedLoad ?? ""]
    }

    /// A port on this Mac, reachable from this Mac only, that takes a connection and never
    /// answers it.
    nonisolated static func silentPort() -> (fd: Int32, port: Int)? {
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        guard fd >= 0 else { return nil }
        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_addr.s_addr = inet_addr("127.0.0.1")
        var len = socklen_t(MemoryLayout<sockaddr_in>.size)
        let bound = withUnsafePointer(to: &addr) { p in p.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, len) } }
        guard bound == 0, listen(fd, 8) == 0 else { Darwin.close(fd); return nil }
        let named = withUnsafeMutablePointer(to: &addr) { p in p.withMemoryRebound(to: sockaddr.self, capacity: 1) { getsockname(fd, $0, &len) } }
        guard named == 0 else { Darwin.close(fd); return nil }
        return (fd, Int(UInt16(bigEndian: addr.sin_port)))
    }

    /// A YouTube page that plays without signing in, loaded muted and started: what the
    /// acceptance run has in the Stage while the agents work.
    private func watch() async -> [String: Any] {
        let s = app.ensureStage()
        s.testPlatform = nil
        func limit(_ op: @escaping @MainActor () async -> Any?) async -> Any { await Self.within(8, op) ?? NSNull() }
        s.load(URL(string: "https://www.youtube.com/watch?v=aqz-KE-bpKQ")!, holdPlayback: true)
        let began = Date()
        var found = false
        while Date().timeIntervalSince(began) < 30 {
            let ready = await limit { await s.isolated("return location.hostname.endsWith('youtube.com') && !!document.querySelector('video')") }
            if ready as? Bool == true { found = true; break }
            try? await Task.sleep(nanoseconds: 1_000_000_000)
        }
        guard found else { return ["video_found": false, "seconds_to_video": Int(Date().timeIntervalSince(began))] }
        try? await Task.sleep(nanoseconds: 2_000_000_000)
        _ = await limit { await s.mute(true); return true }
        _ = await limit { await s.play(); return true }
        try? await Task.sleep(nanoseconds: 3_000_000_000)
        return ["video_found": true, "seconds_to_video": Int(Date().timeIntervalSince(began)),
                "platform": s.state["platform"] ?? "", "state": await limit { await s.playbackState() }]
    }

    private func site(_ id: String, _ address: String, host: String) async -> [String: Any] {
        let s = app.ensureStage()
        s.testPlatform = nil
        func wait(_ sec: Double) async { try? await Task.sleep(nanoseconds: UInt64(sec * 1e9)) }
        func limit(_ op: @escaping @MainActor () async -> Any?) async -> Any { await Self.within(8, op) ?? NSNull() }
        let probe = "const v = [...document.querySelectorAll('video')].sort((a,b)=>b.clientWidth*b.clientHeight-a.clientWidth*a.clientHeight)[0]; return v ? {paused: v.paused, t: Math.round(v.currentTime*10)/10, muted: v.muted, w: v.videoWidth, h: v.videoHeight} : null"
        var r: [String: Any] = [:]
        // Loaded held and muted, so the check never makes a sound on the Mac it runs on.
        s.load(URL(string: address)!, holdPlayback: true)
        // The page's player can take a while on a slow network: wait for its video, up to 30 s.
        let loadStart = Date()
        var found = false
        while Date().timeIntervalSince(loadStart) < 30 {
            // Asked of the document itself: the web view's URL changes before the old page goes.
            let ready = await limit { await s.isolated("return location.hostname.endsWith('\(host)') && !!document.querySelector('video')") }
            if ready as? Bool == true { found = true; break }
            await wait(1)
        }
        r["seconds_to_video"] = Int(Date().timeIntervalSince(loadStart))
        r["video_found"] = found
        r["url"] = s.currentURL?.absoluteString ?? ""
        r["platform"] = s.state["platform"] ?? ""
        guard found else {
            // No video without signing in, or the site did not load here: that is the record.
            _ = await limit { await self.snapshot("site-\(id)") }
            return r
        }
        await wait(2)
        _ = await limit { await s.mute(true); return true }
        _ = await limit { await s.play(); return true }; await wait(4)
        r["title"] = s.state["title"] ?? ""
        r["shape"] = s.state["shape"] ?? ""
        r["after_load"] = ["state": await limit { await s.playbackState() }, "shown_as_playing": s.isPlaying, "video": await limit { await s.isolated(probe) }]
        // Mute: the element's own muted flag, set from Okkutsu's isolated world, holds while playing.
        _ = await limit { await s.mute(true); return true }; await wait(2)
        r["mute_holds_while_playing"] = ["state": await limit { await s.playbackState() }, "shown_as_playing": s.isPlaying, "video": await limit { await s.isolated(probe) }]
        _ = await limit { await s.pause(); return true }; await wait(1)
        let p1 = await limit { await s.isolated(probe) }; await wait(3); let p2 = await limit { await s.isolated(probe) }
        r["after_pause"] = ["state": await limit { await s.playbackState() }, "shown_as_playing": s.isPlaying, "t0": p1, "t3s": p2]
        _ = await limit { await s.play(); return true }; await wait(2)
        r["after_play"] = ["state": await limit { await s.playbackState() }, "shown_as_playing": s.isPlaying, "video": await limit { await s.isolated(probe) }]
        _ = await limit { await s.suspend(true); return true }; await wait(1)
        let q1 = await limit { await s.isolated(probe) }; await wait(1.5); let q2 = await limit { await s.isolated(probe) }
        r["while_suspended"] = ["state": await limit { await s.playbackState() }, "shown_as_playing": s.isPlaying, "t0": q1, "t1_5s": q2]
        _ = await limit { await s.suspend(false); return true }; await wait(2)
        r["after_release"] = ["state": await limit { await s.playbackState() }, "shown_as_playing": s.isPlaying, "video": await limit { await s.isolated(probe) }]
        _ = await limit { await self.snapshot("site-\(id)") }
        _ = await limit { await s.pause(); return true }; await wait(0.5)
        _ = await limit { await s.mute(false); return true }; await wait(0.5)
        r["unmute_while_paused"] = ["state": await limit { await s.playbackState() }, "shown_as_playing": s.isPlaying, "video": await limit { await s.isolated(probe) }]
        _ = await limit { await s.mute(true); return true }
        return r
    }

    /// The result of `op`, or nil if it has not finished within `sec` seconds. A page that never
    /// answers cannot stall the run.
    static func within(_ sec: Double, _ op: @escaping @MainActor () async -> Any?) async -> Any? {
        final class Once { var done = false }
        let once = Once()
        return await withCheckedContinuation { (c: CheckedContinuation<Any?, Never>) in
            Task { @MainActor in let v = await op(); if !once.done { once.done = true; c.resume(returning: v) } }
            Task { @MainActor in
                try? await Task.sleep(nanoseconds: UInt64(sec * 1e9))
                if !once.done { once.done = true; c.resume(returning: "timed out") }
            }
        }
    }

    // MARK: Finishing

    private func finish() {
        guard !finished else { return }
        finished = true
        results["interface_errors"] = errors
        results["rejected_messages"] = app.rejectedMessages
        results["finished"] = ISO8601DateFormatter().string(from: Date())
        if let data = try? JSONSerialization.data(withJSONObject: results, options: [.prettyPrinted, .sortedKeys]) {
            try? data.write(to: dir.appendingPathComponent("results.json"))
        }
        NSApp.terminate(nil)
    }

    /// The app is quitting before the run ended: someone quit it or closed its window. What the
    /// run had found until then is written, with a line that says so, instead of being lost.
    func quitting() {
        guard !finished else { return }
        finished = true
        results["interrupted"] = "The app was quit before the run ended."
        results["interface_errors"] = errors
        results["rejected_messages"] = app.rejectedMessages
        results["finished"] = ISO8601DateFormatter().string(from: Date())
        if let data = try? JSONSerialization.data(withJSONObject: results, options: [.prettyPrinted, .sortedKeys]) {
            try? data.write(to: dir.appendingPathComponent("results.json"))
        }
    }

    static func openDescriptors() -> Int {
        (try? FileManager.default.contentsOfDirectory(atPath: "/dev/fd").count) ?? -1
    }

    static func residentMB() -> Double {
        var info = mach_task_basic_info()
        var count = mach_msg_type_number_t(MemoryLayout<mach_task_basic_info>.size / MemoryLayout<natural_t>.size)
        let kr = withUnsafeMutablePointer(to: &info) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(MACH_TASK_BASIC_INFO), $0, &count) }
        }
        return kr == KERN_SUCCESS ? (Double(info.resident_size) / 1_048_576 * 10).rounded() / 10 : -1
    }

    /// The kind of Mac, without anything that identifies this one.
    private static func system() -> [String: Any] {
        func sysctl(_ name: String) -> String {
            var size = 0
            sysctlbyname(name, nil, &size, nil, 0)
            var buf = [CChar](repeating: 0, count: max(size, 1))
            sysctlbyname(name, &buf, &size, nil, 0)
            return String(cString: buf)
        }
        let v = ProcessInfo.processInfo.operatingSystemVersion
        return ["model": sysctl("hw.model"), "chip": sysctl("machdep.cpu.brand_string"),
                "memory_gb": Int(ProcessInfo.processInfo.physicalMemory / 1_073_741_824),
                "macos": "\(v.majorVersion).\(v.minorVersion).\(v.patchVersion)",
                "scale": NSScreen.main?.backingScaleFactor ?? 0]
    }
}
