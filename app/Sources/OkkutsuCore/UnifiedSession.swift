import Foundation

/// One conversation with an agent over the Agent Client Protocol: Unified Mode.
///
/// It keeps the conversation as a list of items (messages, tool calls, plans, permission
/// requests) that the interface draws, and it keeps that list itself, so an interface that starts
/// over can show it again (D-022). Nothing here answers an agent on the person's behalf: a
/// permission request is answered only through `answer`, and a turn that is cancelled answers
/// every open request with "cancelled".
///
/// Okkutsu advertises no file-system or terminal capability, so the agent reads, writes and runs
/// with its own tools and its own permission rules. Call everything on the main queue.
public final class UnifiedSession {
    public enum Phase: String { case starting, signIn, ready, working, failed, closed }

    public enum Activity: Equatable { case idle, working, needsYou(String), done, failed }

    public struct Launch {
        public var executable: String
        public var arguments: [String]
        public var environment: [String: String]
        public var directory: String
        public var agentName: String
        public var clientVersion: String
        /// The agent's own id of a conversation to reopen.
        public var resume: String?
        public var model: String?
        public var effort: String?
        /// A sign-in method that only uses what the agent's own login saved earlier (PROVIDERS.md).
        public var savedSignIn: String?

        public init(executable: String, arguments: [String], environment: [String: String], directory: String,
                    agentName: String, clientVersion: String, resume: String? = nil, model: String? = nil,
                    effort: String? = nil, savedSignIn: String? = nil) {
            self.executable = executable; self.arguments = arguments; self.environment = environment
            self.directory = directory; self.agentName = agentName; self.clientVersion = clientVersion
            self.resume = resume; self.model = model; self.effort = effort; self.savedSignIn = savedSignIn
        }
    }

    public struct Image {
        public let name: String
        public let mimeType: String
        public let data: Data
        /// A small preview as a `data:` address, kept with the message so it can be shown again.
        public let thumb: String?
        public init(name: String, mimeType: String, data: Data, thumb: String? = nil) {
            self.name = name; self.mimeType = mimeType; self.data = data; self.thumb = thumb
        }
    }

    public struct Turn {
        /// Files the agent reported changing, in tool calls that completed.
        public var files: [String]
        /// The agent's plan as it stood at the end: (text, status).
        public var plan: [(String, String)]
        public var stopReason: String
        /// What the person wrote to start the turn.
        public var asked = ""
        /// The agent's last message of the turn, as it wrote it.
        public var said = ""
    }

    /// Changes for the interface: see `snapshot` for the shapes.
    public var onEvent: (([String: Any]) -> Void)?
    public var onActivity: ((Activity) -> Void)?
    /// The agent's own id for this conversation, once known. Its resume needs it.
    public var onSessionID: ((String) -> Void)?
    public var onTurn: ((Turn) -> Void)?

    public static let maxItems = 1500
    public static let maxText = 512 * 1024

    /// Conversations this app closed a moment ago, by the agent's own id, and when. The agent's
    /// process that had one takes a few seconds to end (ACPConnection.close), and until it has,
    /// an agent may refuse to open that conversation again: Grok Build 2.0.21 does, with
    /// "Invalid request". One that is asked for within `releaseTime` of its closing is therefore
    /// asked for again, a second apart, before it is given up for a new conversation.
    private static var closedAt: [String: Date] = [:]
    static var releaseTime: TimeInterval = 10

    public private(set) var phase: Phase = .starting
    public private(set) var sessionID: String?
    public private(set) var acceptsImages = false
    public private(set) var options: [[String: Any]] = []
    /// The agent has asked for a permission and the person has not answered yet.
    public var waitingForAnswer: Bool { !permissions.isEmpty }
    /// The agent's own process, once it runs. Only the self-test asks.
    public var processIdentifier: pid_t? {
        guard let pid = connection?.processIdentifier, pid > 0 else { return nil }
        return pid
    }

    private let launch: Launch
    private var connection: ACPConnection?
    private var items: [[String: Any]] = []
    private var nextItem = 0
    private var methods: [[String: Any]] = []
    private var canLoad = false, canClose = false
    private var loading = false, loadFailed = false
    /// How many items there were when the earlier conversation was asked for.
    private var itemsBeforeLoad = 0
    private var signingIn = false
    private var problem = "", detail = ""
    private var usage: [String: Any]?
    private var permissions: [String: ACPConnection.Reply] = [:]
    private var toolItems: [String: String] = [:]
    private var toolFiles: [String: [String]] = [:]
    private var openText: (kind: String, message: String?, item: String)?
    private var turn = 0
    private var turnFiles: [String] = []
    private var turnAccepted = false
    private var turnUser: String?
    private var plan: [(String, String)] = []
    /// Asked for with a message: told once whether the agent took it.
    private var whenTaken: ((Bool, Bool) -> Void)?

    public init(_ launch: Launch) { self.launch = launch }

    deinit { whenTaken?(false, false) }

    /// Answers whoever sent the message that is on its way, once.
    private func tell(_ taken: Bool, signIn: Bool = false) {
        guard let f = whenTaken else { return }
        whenTaken = nil
        f(taken, signIn)
    }

    // MARK: Starting

    public func start() {
        let c = ACPConnection(executable: launch.executable, arguments: launch.arguments, environment: launch.environment,
                              directory: launch.directory)
        connection = c
        c.onNotification = { [weak self] method, params in self?.notification(method, params) }
        c.onRequest = { [weak self] method, params, reply in
            guard let self else { reply(.failure(ACPConnection.Failure(code: ACPConnection.Failure.closed, message: "Closed"))); return }
            self.request(method, params, reply)
        }
        c.onClose = { [weak self] status, tail in self?.agentStopped(status, tail) }
        do { try c.start() } catch {
            fail("\(launch.agentName) could not be started.", error.localizedDescription)
            return
        }
        let params: [String: Any] = [
            "protocolVersion": 1,
            "clientCapabilities": [String: Any](),
            "clientInfo": ["name": "okkutsu", "title": "Okkutsu", "version": launch.clientVersion],
        ]
        c.call("initialize", params, timeout: 30) { [weak self] r in self?.initialized(r) }
    }

    private func initialized(_ r: Result<[String: Any], ACPConnection.Failure>) {
        guard phase == .starting else { return }
        switch r {
        case .failure(let f):
            if f.code != ACPConnection.Failure.closed { fail("\(launch.agentName) did not answer.", Self.describe(f)) }
        case .success(let v):
            guard (v["protocolVersion"] as? Int) == 1 else {
                fail("This version of \(launch.agentName) speaks a protocol Okkutsu does not know yet.",
                     "Okkutsu speaks Agent Client Protocol version 1. Its own terminal interface still works: start it in Native Mode.")
                return
            }
            let caps = v["agentCapabilities"] as? [String: Any] ?? [:]
            acceptsImages = (caps["promptCapabilities"] as? [String: Any])?["image"] as? Bool ?? false
            canLoad = caps["loadSession"] as? Bool ?? false
            canClose = (caps["sessionCapabilities"] as? [String: Any])?["close"] != nil
            methods = (v["authMethods"] as? [[String: Any]] ?? []).compactMap { m -> [String: Any]? in
                guard let id = m["id"] as? String else { return nil }
                return ["id": id, "name": m["name"] as? String ?? id, "description": m["description"] as? String ?? "",
                        "terminal": (m["type"] as? String) == "terminal", "args": m["args"] as? [String] ?? []]
            }
            openSession(trySaved: true)
        }
    }

    private func openSession(trySaved: Bool) {
        guard let c = connection else { return }
        let done: ACPConnection.Reply = { [weak self] r in self?.sessionOpened(r, trySaved: trySaved) }
        if let resume = launch.resume, canLoad, !loadFailed {
            loading = true
            itemsBeforeLoad = items.count
            sessionID = resume      // the earlier conversation arrives as updates before the answer
            c.call("session/load", ["sessionId": resume, "cwd": launch.directory, "mcpServers": [Any]()], timeout: 180, done)
        } else {
            c.call("session/new", ["cwd": launch.directory, "mcpServers": [Any]()], timeout: 180, done)
        }
    }

    private func sessionOpened(_ r: Result<[String: Any], ACPConnection.Failure>, trySaved: Bool) {
        guard phase == .starting else { return }
        switch r {
        case .failure(let f) where f.code == ACPConnection.Failure.closed:
            return      // agentStopped says why
        case .failure(let f) where f.code == ACPConnection.Failure.authRequired:
            if loading { loading = false; sessionID = nil }
            if trySaved, let saved = launch.savedSignIn, methods.contains(where: { ($0["id"] as? String) == saved }) {
                connection?.call("authenticate", ["methodId": saved], timeout: 60) { [weak self] a in
                    guard let self, self.phase == .starting else { return }
                    if case .success = a { self.openSession(trySaved: false) } else { self.askToSignIn() }
                }
            } else { askToSignIn() }
        case .failure(let f):
            // Closed here a moment ago, and nothing of it has arrived: its last process may still
            // be letting go of it. Ask again shortly.
            if loading, let resume = launch.resume, let closed = Self.closedAt[resume],
               Date().timeIntervalSince(closed) < Self.releaseTime, items.count == itemsBeforeLoad {
                DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
                    guard let self, self.phase == .starting, self.loading else { return }
                    self.openSession(trySaved: trySaved)
                }
                return
            }
            if loading {
                loading = false; loadFailed = true; sessionID = nil
                note("The earlier conversation could not be reopened (\(f.message)). This is a new one.", tone: "info")
                openSession(trySaved: trySaved)
            } else {
                fail("\(launch.agentName) could not start a conversation here.", Self.describe(f))
            }
        case .success(let v):
            let id = loading ? launch.resume : v["sessionId"] as? String
            guard let id, !id.isEmpty else { fail("\(launch.agentName) did not name the conversation.", ""); return }
            loading = false
            openText = nil
            sessionID = id
            options = Self.options(v["configOptions"])
            onSessionID?(id)
            applyChoice { [weak self] in
                guard let self, self.phase == .starting else { return }
                self.setPhase(.ready)
                self.report(.idle)
            }
        }
    }

    /// The model and reasoning level chosen in the Switch, where this agent offers them.
    private func applyChoice(_ then: @escaping () -> Void) {
        var wanted: [(String, String, String)] = []
        if let m = launch.model { wanted.append(("model", m, "model")) }
        if let e = launch.effort { wanted.append(("thought_level", e, "reasoning level")) }
        func next(_ i: Int) {
            guard i < wanted.count else { then(); return }
            let (category, value, word) = wanted[i]
            guard let option = options.first(where: { ($0["category"] as? String) == category }), let id = option["id"] as? String else {
                note("\(launch.agentName) does not offer a choice of \(word) here.", tone: "info")
                next(i + 1); return
            }
            if (option["value"] as? String) == value { next(i + 1); return }
            guard Self.offers(option, value) else {
                note("\(launch.agentName) does not offer the \(word) “\(value)” right now. It is using its own choice.", tone: "info")
                next(i + 1); return
            }
            setOption(id, value) { next(i + 1) }
        }
        next(0)
    }

    private func askToSignIn() {
        setPhase(.signIn)
        report(.needsYou("Needs you to sign in"))
    }

    /// The person chose one of the agent's own sign-in methods. The agent runs it; Okkutsu never
    /// sees a password or a token.
    public func signIn(_ methodID: String) {
        guard phase == .signIn, !signingIn, let c = connection,
              let m = methods.first(where: { ($0["id"] as? String) == methodID }), (m["terminal"] as? Bool) != true else { return }
        signingIn = true
        problem = ""
        emitState()
        c.call("authenticate", ["methodId": methodID], timeout: 600) { [weak self] r in
            guard let self, self.phase == .signIn else { return }
            self.signingIn = false
            switch r {
            case .success:
                if self.sessionID == nil { self.setPhase(.starting); self.openSession(trySaved: false) }
                else { self.setPhase(.ready); self.report(.idle) }
            case .failure(let f):
                self.problem = "Signing in did not finish: \(f.message)"
                self.emitState()
            }
        }
    }

    // MARK: A turn

    /// Sends the person's message. Returns false when it cannot be sent now. When it is sent,
    /// `taken` is called exactly once: with true as soon as the agent has shown it took the
    /// message (its first word about the turn, a request, or the turn's end), with false when
    /// the agent refused it or stopped first. Its second value says the refusal was about the
    /// agent's sign-in. Written to the agent is not the same as taken by it.
    @discardableResult
    public func prompt(_ text: String, images: [Image] = [], taken: ((Bool, Bool) -> Void)? = nil) -> Bool {
        guard phase == .ready, let c = connection, let sid = sessionID else { return false }
        let hasText = !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        guard hasText || !images.isEmpty, images.isEmpty || acceptsImages else { return false }
        var blocks: [[String: Any]] = []
        if hasText { blocks.append(["type": "text", "text": text]) }
        for i in images { blocks.append(["type": "image", "mimeType": i.mimeType, "data": i.data.base64EncodedString()]) }
        let id = newID()
        var item: [String: Any] = ["kind": "user", "id": id, "text": text]
        if !images.isEmpty {
            item["images"] = images.map { i -> [String: Any] in
                var shown: [String: Any] = ["name": i.name]
                if let t = i.thumb { shown["thumb"] = t }
                return shown
            }
            item["sent"] = "pending"
        }
        put(item)
        turn += 1
        turnFiles = []
        turnAccepted = false
        turnUser = id
        openText = nil
        whenTaken = taken
        setPhase(.working)
        report(.working)
        c.call("session/prompt", ["sessionId": sid, "prompt": blocks]) { [weak self] r in self?.turnEnded(r, user: id) }
        return true
    }

    private func turnEnded(_ r: Result<[String: Any], ACPConnection.Failure>, user: String) {
        guard phase == .working else { return }
        cancelPermissions()
        var reason = "error"
        switch r {
        case .success(let v):
            accepted()
            reason = v["stopReason"] as? String ?? "end_turn"
            switch reason {
            case "end_turn": break
            case "cancelled": note("Stopped.", tone: "info")
            case "max_tokens": note("The reply was cut off: the model reached its length limit.", tone: "info")
            case "max_turn_requests": note("\(launch.agentName) stopped after its limit of steps for one turn. Send a message to continue.", tone: "info")
            case "refusal": note("\(launch.agentName) declined to continue with this request.", tone: "info")
            default: note("The turn ended (\(reason)).", tone: "info")
            }
            setPhase(.ready)
            report(reason == "end_turn" ? .done : .idle)
        case .failure(let f) where f.code == ACPConnection.Failure.closed:
            return      // agentStopped says why
        case .failure(let f):
            if !turnAccepted, let at = position(user), items[at]["sent"] != nil { items[at]["sent"] = "no"; emit(["op": "item", "item": items[at]]) }
            tell(false, signIn: f.code == ACPConnection.Failure.authRequired)
            if f.code == ACPConnection.Failure.authRequired {
                note("\(launch.agentName) says its sign-in is no longer valid.", tone: "error")
                askToSignIn()
            } else {
                note("\(launch.agentName) reported an error: \(Self.describe(f))", tone: "error")
                setPhase(.ready)
                report(.failed)
            }
        }
        var done = Turn(files: turnFiles, plan: plan, stopReason: reason)
        if let at = position(user) {
            done.asked = items[at]["text"] as? String ?? ""
            if let reply = items[(at + 1)...].last(where: { ($0["kind"] as? String) == "agent" }) { done.said = reply["text"] as? String ?? "" }
        }
        onTurn?(done)
    }

    /// The agent has taken the message: anything sent with it has arrived.
    private func accepted() {
        guard !turnAccepted else { return }
        turnAccepted = true
        tell(true)
        if let id = turnUser, let at = position(id), (items[at]["sent"] as? String) == "pending" {
            items[at]["sent"] = "yes"
            emit(["op": "item", "item": items[at]])
        }
    }

    /// Asks the agent to stop the turn. Open permission requests are answered "cancelled", as
    /// the protocol requires; none is ever answered "allowed" by this.
    public func cancel() {
        guard phase == .working, let c = connection, let sid = sessionID else { return }
        cancelPermissions()
        c.notify("session/cancel", ["sessionId": sid])
    }

    /// The person's answer to a permission request: one of the options the agent offered.
    public func answer(_ id: String, option: String) {
        guard let reply = permissions[id], let at = position(id),
              (items[at]["options"] as? [[String: Any]] ?? []).contains(where: { ($0["id"] as? String) == option }) else { return }
        permissions[id] = nil
        items[at]["chosen"] = option
        emit(["op": "item", "item": items[at]])
        reply(.success(["outcome": ["outcome": "selected", "optionId": option]]))
        if permissions.isEmpty, phase == .working { report(.working) }
    }

    private func cancelPermissions() {
        for id in permissions.keys.sorted() {
            if let at = position(id) { items[at]["chosen"] = "cancelled"; emit(["op": "item", "item": items[at]]) }
            permissions[id]?(.success(["outcome": ["outcome": "cancelled"]]))
        }
        permissions.removeAll()
    }

    /// Changes a model, reasoning level or other option the agent offers for this conversation.
    public func setOption(_ id: String, _ value: Any, done: (() -> Void)? = nil) {
        guard let c = connection, let sid = sessionID, phase == .ready || phase == .starting,
              let option = options.first(where: { ($0["id"] as? String) == id }) else { done?(); return }
        var params: [String: Any] = ["sessionId": sid, "configId": id]
        if (option["type"] as? String) == "boolean" {
            guard let on = value as? Bool else { done?(); return }
            params["type"] = "boolean"
            params["value"] = on
        } else {
            guard let v = value as? String, Self.offers(option, v) else { done?(); return }
            params["value"] = v
        }
        c.call("session/set_config_option", params, timeout: 60) { [weak self] r in
            guard let self else { return }
            switch r {
            case .success(let v):
                if v["configOptions"] != nil { self.options = Self.options(v["configOptions"]) }
            case .failure(let f):
                if f.code != ACPConnection.Failure.closed { self.note("That could not be changed: \(f.message)", tone: "error") }
            }
            self.emit(["op": "options", "options": self.options])
            done?()
        }
    }

    public func close() {
        guard phase != .closed else { return }
        cancelPermissions()
        tell(false)
        let c = connection, sid = sessionID, polite = canClose && phase != .failed
        if let sid, c != nil {
            let now = Date()
            Self.closedAt = Self.closedAt.filter { now.timeIntervalSince($0.value) < 60 }
            Self.closedAt[sid] = now
        }
        setPhase(.closed)
        report(.idle)
        connection = nil
        guard let c else { return }
        if polite, let sid { c.call("session/close", ["sessionId": sid], timeout: 2) { _ in c.close() } } else { c.close() }
    }

    // MARK: From the agent

    private func notification(_ method: String, _ params: [String: Any]) {
        // Vendors add their own notifications (`_x.ai/…`); only the protocol's own are read.
        guard method == "session/update", let sid = sessionID, (params["sessionId"] as? String) == sid,
              let u = params["update"] as? [String: Any], let kind = u["sessionUpdate"] as? String else { return }
        // Only the agent's work on the turn shows that it took the message. Other updates
        // (usage, its list of commands) can come at any time and say nothing about it.
        if phase == .working, ["agent_message_chunk", "agent_thought_chunk", "tool_call", "tool_call_update", "plan"].contains(kind) { accepted() }
        switch kind {
        case "agent_message_chunk": text("agent", u)
        case "agent_thought_chunk": text("thought", u)
        case "user_message_chunk": if loading { text("user", u) }
        case "tool_call", "tool_call_update": tool(u)
        case "plan":
            plan = (u["entries"] as? [[String: Any]] ?? []).prefix(100).compactMap { e -> (String, String)? in
                guard let c = e["content"] as? String else { return nil }
                return (String(c.prefix(500)), e["status"] as? String ?? "pending")
            }
            put(["kind": "plan", "id": "plan-\(turn)", "entries": plan.map { ["text": $0.0, "status": $0.1] }])
        case "config_option_update":
            options = Self.options(u["configOptions"])
            emit(["op": "options", "options": options])
        case "usage_update":
            var out: [String: Any] = ["used": u["used"] as? Int ?? 0, "size": u["size"] as? Int ?? 0]
            if let cost = u["cost"] as? [String: Any], let amount = cost["amount"] as? Double, let currency = cost["currency"] as? String {
                out["cost"] = ["amount": amount, "currency": String(currency.prefix(8))]
            }
            usage = out
            emit(["op": "usage", "usage": out])
        default:
            break   // kinds this client does not know are skipped, as the protocol asks
        }
    }

    private func text(_ kind: String, _ u: [String: Any]) {
        guard let content = u["content"] as? [String: Any] else { return }
        let add: String
        switch content["type"] as? String {
        case "text": add = content["text"] as? String ?? ""
        case "image": add = "[image]"
        case "resource_link": add = "[\(content["name"] as? String ?? "link")]"
        default: add = ""
        }
        guard !add.isEmpty else { return }
        let message = u["messageId"] as? String
        if let open = openText, open.kind == kind, message == nil || open.message == nil || message == open.message,
           let at = position(open.item) {
            let now = items[at]["text"] as? String ?? ""
            guard now.utf8.count < Self.maxText else { return }
            items[at]["text"] = now + add
            emit(["op": "text", "id": open.item, "add": add])
            return
        }
        let id = newID()
        openText = (kind, message, id)
        put(["kind": kind, "id": id, "text": add])
    }

    private func tool(_ u: [String: Any]) {
        guard let call = u["toolCallId"] as? String else { return }
        let known = toolItems[call]
        let id = known ?? newID()
        toolItems[call] = id
        var item = position(id).map { items[$0] } ?? ["kind": "tool", "id": id, "title": "", "tool": "other", "status": "pending"]
        if let t = u["title"] as? String, !t.isEmpty { item["title"] = String(t.prefix(300)) }
        if let k = u["kind"] as? String { item["tool"] = k }
        if let s = u["status"] as? String { item["status"] = s }
        if let places = u["locations"] as? [[String: Any]] {
            item["paths"] = places.prefix(20).compactMap { $0["path"] as? String }.map { shown($0) }
        }
        if let content = u["content"] as? [[String: Any]] {
            var changes = [[String: Any]](), files = [String](), output = ""
            for c in content.prefix(50) {
                switch c["type"] as? String {
                case "diff":
                    guard let path = c["path"] as? String, let new = c["newText"] as? String else { continue }
                    let old = c["oldText"] as? String
                    let s = LineDiff.summary(old: old, new: new)
                    changes.append(["path": shown(path), "added": s.added, "removed": s.removed, "created": old == nil,
                                    "exact": s.exact, "lines": s.preview.map { [$0.sign, $0.text] }])
                    files.append(path)
                case "content":
                    if let b = c["content"] as? [String: Any], (b["type"] as? String) == "text", let t = b["text"] as? String { output += t }
                default:
                    break
                }
            }
            item["changes"] = changes
            toolFiles[call] = files
            if !output.isEmpty { item["text"] = String(output.prefix(8000)) }
        }
        if (item["status"] as? String) == "completed" {
            for f in toolFiles[call] ?? [] where !turnFiles.contains(f) { turnFiles.append(f) }
        }
        if known == nil { openText = nil }
        put(item)
    }

    private func request(_ method: String, _ params: [String: Any], _ reply: @escaping ACPConnection.Reply) {
        guard method == "session/request_permission", let sid = sessionID, (params["sessionId"] as? String) == sid,
              phase == .working else {
            reply(.failure(ACPConnection.Failure(code: ACPConnection.Failure.methodNotFound, message: "Okkutsu does not offer \(method)")))
            return
        }
        let offered: [[String: Any]] = (params["options"] as? [[String: Any]] ?? []).prefix(8).compactMap { o -> [String: Any]? in
            guard let id = o["optionId"] as? String else { return nil }
            return ["id": id, "name": String((o["name"] as? String ?? id).prefix(80)), "kind": o["kind"] as? String ?? ""]
        }
        guard !offered.isEmpty else { reply(.success(["outcome": ["outcome": "cancelled"]])); return }
        accepted()
        let call = params["toolCall"] as? [String: Any] ?? [:]
        if call["toolCallId"] is String { tool(call) }
        var about: [String: Any] = [:]
        if let callID = call["toolCallId"] as? String, let itemID = toolItems[callID], let at = position(itemID) { about = items[at] }
        let id = newID()
        var item: [String: Any] = ["kind": "permission", "id": id, "options": offered,
                                   "title": about["title"] as? String ?? "", "tool": about["tool"] as? String ?? "other"]
        if let paths = about["paths"] { item["paths"] = paths }
        if let tool = about["id"] { item["about"] = tool }
        permissions[id] = reply
        openText = nil
        put(item)
        report(.needsYou(Self.reason(item["tool"] as? String ?? "")))
    }

    private func agentStopped(_ status: Int32, _ tail: String) {
        guard phase != .closed, phase != .failed else { return }
        permissions.removeAll()
        for at in items.indices where (items[at]["kind"] as? String) == "permission" && items[at]["chosen"] == nil {
            items[at]["chosen"] = "cancelled"
            emit(["op": "item", "item": items[at]])
        }
        let lines = tail.split(whereSeparator: \.isNewline).suffix(6).joined(separator: "\n")
        fail("\(launch.agentName) stopped\(status == 0 ? "" : " (code \(status))").", lines)
    }

    // MARK: State for the interface

    /// Everything the interface needs to draw this conversation from nothing:
    /// `state` (see `state()`) and `items`, each with `kind` and `id`:
    /// user {text, images?, sent?} · agent {text} · thought {text} · notice {text, tone} ·
    /// tool {title, tool, status, paths?, changes?, text?} · plan {entries: [{text, status}]} ·
    /// permission {title, tool, paths?, options: [{id, name, kind}], chosen?}.
    public func snapshot() -> [String: Any] { ["state": state(), "items": items] }

    public func state() -> [String: Any] {
        var s: [String: Any] = [
            "phase": phase.rawValue, "agent": launch.agentName, "images": acceptsImages, "options": options,
            "problem": problem, "detail": detail, "signingIn": signingIn, "canReopen": canLoad && sessionID != nil,
        ]
        if phase == .signIn { s["signIn"] = methods }
        if let usage { s["usage"] = usage }
        return s
    }

    private func setPhase(_ p: Phase) {
        phase = p
        if p != .failed, p != .signIn { problem = ""; detail = "" }
        emitState()
    }

    private func emitState() { emit(["op": "state", "state": state()]) }
    private func emit(_ event: [String: Any]) { onEvent?(event) }
    private func report(_ a: Activity) { onActivity?(a) }

    private func fail(_ what: String, _ why: String) {
        guard phase != .closed else { return }
        // A message still on its way when the agent stopped: whether it arrived is not known,
        // and is not said either way.
        if !turnAccepted, let id = turnUser, let at = position(id), (items[at]["sent"] as? String) == "pending" {
            items[at]["sent"] = "unknown"
            emit(["op": "item", "item": items[at]])
        }
        tell(false)
        problem = what
        detail = String(why.prefix(2000))
        phase = .failed
        emitState()
        report(.failed)
        let c = connection
        connection = nil
        c?.close()
    }

    private func note(_ text: String, tone: String) {
        openText = nil
        put(["kind": "notice", "id": newID(), "text": text, "tone": tone])
    }

    private func newID() -> String { nextItem += 1; return "i\(nextItem)" }

    private func position(_ id: String) -> Int? { items.lastIndex { ($0["id"] as? String) == id } }

    /// Adds an item, or replaces the one with the same id.
    private func put(_ item: [String: Any]) {
        guard let id = item["id"] as? String else { return }
        if let at = position(id) { items[at] = item } else {
            items.append(item)
            if items.count > Self.maxItems { items.removeFirst(items.count - Self.maxItems) }
        }
        emit(["op": "item", "item": item])
    }

    /// A path as the person knows it: relative to the project when it is inside it.
    private func shown(_ path: String) -> String {
        let root = launch.directory.hasSuffix("/") ? launch.directory : launch.directory + "/"
        return path.hasPrefix(root) ? String(path.dropFirst(root.count)) : path
    }

    // MARK: Helpers

    /// The agent's session options in one plain shape:
    /// {id, name, category, type: "select", value, choices: [{value, name, group?}]} or
    /// {id, name, category, type: "boolean", value}. Kinds this client does not know are left out.
    public static func options(_ raw: Any?) -> [[String: Any]] {
        var out = [[String: Any]]()
        for o in (raw as? [[String: Any]] ?? []).prefix(40) {
            guard let id = o["id"] as? String, let name = o["name"] as? String else { continue }
            var entry: [String: Any] = ["id": id, "name": String(name.prefix(80)), "category": o["category"] as? String ?? ""]
            switch o["type"] as? String ?? "select" {
            case "boolean":
                entry["type"] = "boolean"
                entry["value"] = o["currentValue"] as? Bool ?? false
            case "select":
                entry["type"] = "select"
                entry["value"] = o["currentValue"] as? String ?? ""
                var choices = [[String: Any]]()
                for c in (o["options"] as? [[String: Any]] ?? []).prefix(2000) {
                    if let inner = c["options"] as? [[String: Any]] {
                        let group = String((c["name"] as? String ?? "").prefix(80))
                        for g in inner.prefix(2000) {
                            guard let v = g["value"] as? String else { continue }
                            choices.append(["value": v, "name": String((g["name"] as? String ?? v).prefix(120)), "group": group])
                        }
                    } else if let v = c["value"] as? String {
                        choices.append(["value": v, "name": String((c["name"] as? String ?? v).prefix(120))])
                    }
                }
                entry["choices"] = choices
            default:
                continue
            }
            out.append(entry)
        }
        return out
    }

    static func offers(_ option: [String: Any], _ value: String) -> Bool {
        (option["choices"] as? [[String: Any]] ?? []).contains { ($0["value"] as? String) == value }
    }

    static func describe(_ f: ACPConnection.Failure) -> String {
        f.detail.isEmpty || f.detail == f.message ? f.message : "\(f.message)\n\(f.detail)"
    }

    /// A few words for the notice on the tab, by the kind of tool that is waiting.
    public static func reason(_ toolKind: String) -> String {
        switch toolKind {
        case "edit", "delete", "move": return "Wants to change a file"
        case "execute": return "Wants to run a command"
        case "fetch": return "Wants to open a web page"
        case "read", "search": return "Wants to read files"
        default: return "Wants your permission"
        }
    }
}
