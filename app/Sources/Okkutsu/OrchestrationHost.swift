import AppKit
import OkkutsuCore

/// Runs of several agents on one project, for the interface (ORCHESTRATION.md). Lives on the
/// main thread; git and the disk are asked on a queue of its own.
///
/// The interface keeps a run and applies its rules. What is here is what does not depend on
/// it: where working copies are and what git is asked to do with them, the text of a brief,
/// how often a task was started and how many agents are at work, reading an agent's report
/// from the disk, and running the person's own test command. Nothing here types into an agent
/// or answers one, and no name, path or command is taken from what an agent wrote.
final class OrchestrationHost {
    let store: OrchestrationStore
    private let continuity: ContinuityHost
    /// Where working copies are made.
    let base: URL
    private let home = NSHomeDirectory()
    private let queue = DispatchQueue(label: "okkutsu.orchestration", qos: .userInitiated)

    /// The person's PATH, for finding git. Set once their login shell has been asked.
    var searchPath = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin" { didSet { queue.async { self.gitLooked = false } } }
    /// Where git is, once looked for. Both are only touched on `queue`.
    private var git: String?
    private var gitLooked = false

    /// Something happened to a task that the interface did not ask about: its agent wrote its
    /// report, or its tests ended.
    var push: (([String: Any]) -> Void)?
    var sessionAlive: ((Int) -> Bool)?
    /// The agents the person allowed runs to start (the setting `orchestration.allowed`).
    /// Not set, nothing is allowed.
    var allowedAgents: (() -> [String])?
    /// Starts a command in a terminal session of its own that ends with it.
    var runCommand: ((_ command: String, _ folder: String, _ cols: Int, _ rows: Int) -> (id: Int, shell: String)?)?

    private struct Place {
        let root: String
        let run: String
        let task: String
        let folder: String
        /// The agent the brief was written for.
        var agent = ""
        /// The file this attempt reports in. Empty for a test run, which has none.
        var report = ""
    }
    /// A brief that is kept (by its token) → the task it is for.
    private var briefs: [String: Place] = [:]
    /// A session that was started with a brief → its task. `resting` once its agent has stopped.
    private var links: [Int: (place: Place, resting: Bool)] = [:]
    /// A session that runs a task's tests.
    private var tests: [Int: (place: Place, command: String, began: Date)] = [:]
    /// What the project's folder looked like when a task that is to change nothing there began.
    private var prints: [String: [String]] = [:]
    /// Run and task → the file its last started attempt reports in. Only that name is read.
    private var reportFiles: [String: String] = [:]
    /// Run and task → a report that was read from the disk, until its work has been checked:
    /// the interface is told when it is read, and can ask again if it was not listening.
    private var unread: [String: String] = [:]

    private struct Seen {
        let root: String
        let key: String
        let tip: String
        let head: String
        /// What staging would put in the folder: the tree git made of the two. Nil when they do not fit.
        let tree: String?
    }
    /// The changes of a working copy as the person was last shown them, by a token.
    private var seen: [String: Seen] = [:]
    private var seenOrder: [String] = []

    private struct Stat: Equatable {
        let size: Int64
        let time: Int64
    }
    private var timer: Timer?
    /// How each watched report file looked at the last look. Only touched on `queue`.
    private var stats: [Int: Stat] = [:]

    static let maxReport = 64 * 1024

    init(store: OrchestrationStore, continuity: ContinuityHost, base: URL) {
        self.store = store
        self.continuity = continuity
        self.base = base
    }

    /// Git's place on this Mac, looked for once per PATH. Call on `queue`.
    private func program(_ path: String) -> String? {
        if !gitLooked {
            git = Git.locate(path: path)
            gitLooked = true
        }
        return git
    }

    private func short(_ s: String) -> String { Redactor.tilde(s, home: home) }
    private static func key(_ run: String, _ task: String) -> String { "\(run)/\(task)" }

    // MARK: Limits kept here

    // What these hold against: a mistake in the interface's own rules, and anything an agent
    // wrote reaching them. They are counted from what this process did (the briefs it kept,
    // the sessions it started for them), not from what the run says. What they do not claim:
    // the interface is Okkutsu's own code and is trusted to say when an agent has stopped
    // (`orch.report`), and outside a run it can still have an agent started with a handoff the
    // person approves, which is not counted here (SECURITY.md, "Orchestration").

    /// Why a task may not be started now, in words for the person. Nil when it may.
    private func refusal(root: String, run: OrchRun, task: String, record: OrchRecord) -> String? {
        guard run.state == "going" else { return "This run is not going, so nothing is started." }
        // Only an agent the person named in Settings is ever started by a run.
        guard let agent = run.task(task)?.agent, allowedAgents?().contains(agent) == true else {
            return "\(task)'s agent is not among the agents you allowed runs to start. Allow it in Settings, under Agents."
        }
        let most = min(run.limits.attempts, OrchRun.maxAttempts)
        if record.started(run.id, task) >= most {
            return "\(task) has been started \(most) \(most == 1 ? "time" : "times"), which is this run's limit for a task."
        }
        let working = links.filter { $0.value.place.root == root && !$0.value.resting && sessionAlive?($0.key) != false }.count
        if working >= min(run.limits.agents, OrchRun.maxAgents) {
            return "\(working) \(working == 1 ? "agent is" : "agents are") at work on this run, which is its limit."
        }
        return nil
    }

    /// Asked before a kept text is handed to an agent. Nil for a text that is not a brief, and
    /// for a brief whose task may start; otherwise the reason it may not.
    func refusal(_ token: String) -> String? {
        guard let b = briefs[token] else { return nil }
        let record = store.load(b.root)
        guard let run = record.run, run.id == b.run, let task = run.task(b.task) else { return "That task is no longer in this project's run." }
        // The brief was written for one agent, and that agent's being allowed is what was asked.
        guard task.agent == b.agent else { return "\(b.task) was given to another agent after this brief was written. Read its brief again." }
        // An agent is never started somewhere else because its task's folder has gone.
        var isFolder: ObjCBool = false
        guard FileManager.default.fileExists(atPath: b.folder, isDirectory: &isFolder), isFolder.boolValue else {
            return "The folder \(b.task) works in is no longer there."
        }
        return refusal(root: b.root, run: run, task: b.task, record: record)
    }

    /// Where the agent a brief is for has to start: its task's working area, whatever the interface says.
    func folder(of token: String) -> String? { briefs[token]?.folder }

    /// A session was started with a brief. Counted here, where the interface cannot uncount it.
    func started(_ token: String, session: Int) {
        guard let b = briefs.removeValue(forKey: token) else { return }
        store.update(b.root) { r in r.starts[b.run, default: [:]][b.task, default: 0] += 1 }
        let key = Self.key(b.run, b.task)
        reportFiles[key] = b.report
        unread[key] = nil
        links[session] = (b, false)
        watch()
    }

    func sessionEnded(_ id: Int, code: Int32) {
        links[id] = nil
        if let t = tests.removeValue(forKey: id) {
            // Ended by a signal (its tab was closed, say): there is no result to speak of.
            push?(["root": t.place.root, "run": t.place.run, "task": t.place.task, "kind": "tested", "command": t.command,
                   "exit": code >= 0 ? Int(code) as Any : NSNull(), "seconds": Int(Date().timeIntervalSince(t.began).rounded())])
        }
    }

    /// Whether an agent or a test run is in a folder now.
    private func busy(_ folder: String, working: Bool = false) -> Bool {
        links.contains { $0.value.place.folder == folder && sessionAlive?($0.key) != false && (!working || !$0.value.resting) }
            || tests.contains { $0.value.place.folder == folder }
    }

    // MARK: The report an agent leaves

    private static func look(_ path: String) -> Stat? {
        var st = stat()
        guard lstat(path, &st) == 0, (st.st_mode & S_IFMT) == S_IFREG else { return nil }
        return Stat(size: Int64(st.st_size), time: Int64(st.st_mtimespec.tv_sec) * 1000 + Int64(st.st_mtimespec.tv_nsec / 1_000_000))
    }

    /// Reads a report and takes it out of the folder. Only a plain file is read, never what a
    /// link points at, and no more than `maxReport` bytes of it. Nil when there is none.
    static func takeReport(_ path: String) -> String? {
        let fd = open(path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC)
        guard fd >= 0 else { return nil }
        defer { close(fd) }
        var st = stat()
        guard fstat(fd, &st) == 0, (st.st_mode & S_IFMT) == S_IFREG else { return nil }
        var data = Data()
        var buffer = [UInt8](repeating: 0, count: 16 * 1024)
        while data.count < maxReport {
            let n = read(fd, &buffer, min(buffer.count, maxReport - data.count))
            if n <= 0 { break }
            data.append(contentsOf: buffer[0..<n])
        }
        unlink(path)
        return String(decoding: data, as: UTF8.self)
    }

    /// Report files left at the top of a working copy are taken away before its work is
    /// committed. An attempt's report is read and removed when it is written, so one that is
    /// still there belongs to no attempt, and it is not part of the work.
    private static func sweepReports(_ folder: String) {
        guard let names = try? FileManager.default.contentsOfDirectory(atPath: folder) else { return }
        // A file or a link goes (a link itself, never what it points at); a folder is left.
        for name in names where OrchRun.isReportFile(name) { unlink(folder + "/" + name) }
    }

    /// A report as it is passed on: no longer than a report may be, with what looks like a
    /// secret taken out and the person's home folder not written out. It is an agent's words.
    private func passable(_ said: String) -> String { Redactor.bounded(said, max: 8000, home: home) }

    /// Looks every two seconds for the report of each agent that is at work. A file that looks
    /// the same twice is finished: it is read, taken out of the folder, and the interface is told.
    private func watch() {
        guard timer == nil else { return }
        timer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in self?.poll() }
    }

    private func poll() {
        let targets = links.filter { !$0.value.resting && sessionAlive?($0.key) != false }
            .map { (id: $0.key, file: $0.value.place.folder + "/" + $0.value.place.report) }
        guard !targets.isEmpty else {
            timer?.invalidate()
            timer = nil
            return
        }
        queue.async {
            for t in targets {
                guard let now = Self.look(t.file) else { self.stats[t.id] = nil; continue }
                guard self.stats[t.id] == now else { self.stats[t.id] = now; continue }
                self.stats[t.id] = nil
                guard let said = Self.takeReport(t.file) else { continue }
                DispatchQueue.main.async { self.reported(t.id, said) }
            }
        }
    }

    private func reported(_ session: Int, _ said: String) {
        guard let l = links[session] else { return }
        links[session]?.resting = true
        let text = passable(said)
        unread[Self.key(l.place.run, l.place.task)] = text
        push?(["root": l.place.root, "run": l.place.run, "task": l.place.task, "kind": "report", "said": text, "session": session])
    }

    // MARK: Messages from the interface

    func message(_ type: String, _ b: [String: Any], _ reply: @escaping (Any?, String?) -> Void) {
        switch type {
        case "orch.get": get(b, reply)
        case "orch.save": save(b, reply)
        case "orch.brief": brief(b, reply)
        case "orch.report": report(b, reply)
        case "orch.check": check(b, reply)
        case "orch.test": test(b, reply)
        case "orch.review": review(b, reply)
        case "orch.integrate": integrate(b, reply)
        case "orch.remove": remove(b, reply)
        default: reply(nil, "unknown")
        }
    }

    /// The project's top folder as the interface names it: one this process could have given it.
    private func projectRoot(_ b: [String: Any]) -> String? {
        guard let root = b["root"] as? String, root.hasPrefix("/"), root.utf8.count <= 1024 else { return nil }
        return root
    }

    /// The run that is kept for a project, and one of its tasks.
    private func named(_ b: [String: Any]) -> (root: String, record: OrchRecord, run: OrchRun, task: OrchRun.Task)? {
        guard let root = projectRoot(b), let id = b["task"] as? String else { return nil }
        let record = store.load(root)
        guard let run = record.run, let task = run.task(id) else { return nil }
        return (root, record, run, task)
    }

    /// The working copy a message names, by the run and the task it was made for.
    private func workingCopy(_ b: [String: Any]) -> (root: String, area: OrchArea)? {
        guard let root = projectRoot(b), let run = b["run"] as? String, let task = b["task"] as? String, OrchRun.validRun(run), OrchRun.validTask(task),
              let area = store.load(root).areas.first(where: { $0.run == run && $0.task == task }) else { return nil }
        return (root, area)
    }

    private func get(_ b: [String: Any], _ reply: @escaping (Any?, String?) -> Void) {
        let folder = SessionHost.folder(b["cwd"] as? String)
        let path = searchPath
        queue.async {
            var info: [String: Any] = ["root": folder, "git": false, "noAnswer": false, "changes": 0]
            let program = self.program(path)
            if let program {
                let r = Git.read(git: program, folder: folder, path: path)
                info["noAnswer"] = !r.answered
                if let s = r.state {
                    info["root"] = s.root
                    // A repository with no commit yet has nothing to make a working copy from.
                    info["git"] = s.head != nil
                    info["changes"] = s.changes.count
                    if let branch = s.branch { info["branch"] = branch }
                    if let head = s.head { info["head"] = String(head.prefix(12)) }
                    // Nor is one made where the repository names programs for its files that
                    // Okkutsu does not run: a run there works as in a plain folder, and says why.
                    if s.head != nil, let why = GitWork.noCopies(git: program, repo: s.root, path: path) {
                        info["git"] = false
                        info["noCopies"] = self.short(why)
                    }
                }
            }
            let read = info
            let root = read["root"] as? String ?? folder
            DispatchQueue.main.async {
                let record = self.store.load(root)
                let areas = record.areas
                let live = self.links.filter { $0.value.place.root == root && self.sessionAlive?($0.key) != false }
                let working = Set(live.map { $0.value.place.folder })
                // The sessions this process started for this project's tasks, and its test runs.
                // A run that was kept takes back only these, whatever number it remembers.
                let held = live.map { ["session": $0.key, "run": $0.value.place.run, "task": $0.value.place.task] as [String: Any] }
                let testing = self.tests.filter { $0.value.place.root == root }.map { ["session": $0.key, "run": $0.value.place.run, "task": $0.value.place.task] as [String: Any] }
                // Reports that were read while the interface was not listening.
                var waiting = [String: String]()
                if let run = record.run {
                    for t in run.tasks { if let said = self.unread[Self.key(run.id, t.id)] { waiting[t.id] = said } }
                }
                let reports = waiting
                self.queue.async {
                    let list = areas.map { self.describe($0, root: root, program: program, path: path, working: working.contains($0.path)) }
                    DispatchQueue.main.async {
                        var out = read
                        out["areas"] = list
                        out["testCommand"] = record.testCommand
                        out["limits"] = ["agents": OrchRun.maxAgents, "attempts": OrchRun.maxAttempts, "tasks": OrchRun.maxTasks]
                        if let json = record.runJSON, let run = try? JSONSerialization.jsonObject(with: json) { out["run"] = run }
                        // How often each task of the run was started, as counted here.
                        if let run = record.run { out["starts"] = record.starts[run.id] ?? [:] }
                        out["sessions"] = held
                        out["tests"] = testing
                        out["reports"] = reports
                        // Whether the briefs that are sent are kept in the project's context.
                        out["context"] = self.continuity.keeps(root)
                        reply(out, nil)
                    }
                }
            }
        }
    }

    /// One working copy, as the panel lists it. Call on `queue`.
    private func describe(_ a: OrchArea, root: String, program: String?, path: String, working: Bool) -> [String: Any] {
        var out: [String: Any] = ["run": a.run, "task": a.task, "path": short(a.path), "branch": a.branch, "base": String(a.base.prefix(12)),
                                  "there": a.state != "removed" && FileManager.default.fileExists(atPath: a.path), "working": working]
        guard let program else { return out }
        if let tip = GitWork.tip(git: program, repo: root, branch: a.branch, path: path) {
            out["commits"] = GitWork.commits(git: program, area: root, base: a.base, to: tip, path: path) ?? 0
            // "Staged in your folder" is said while it is so: not after it was unstaged or thrown away.
            var staged = false
            if a.integrated == tip, let tree = a.tree, let files = GitWork.changes(git: program, area: root, base: a.base, to: tip, path: path) {
                staged = GitWork.holds(git: program, repo: root, tree: tree, paths: files.map(\.path), path: path) == true
            }
            out["integrated"] = staged
        } else {
            out["branchGone"] = true
        }
        return out
    }

    private func save(_ b: [String: Any], _ reply: @escaping (Any?, String?) -> Void) {
        guard let root = projectRoot(b) else { reply(nil, "bad"); return }
        guard let run = b["run"] as? [String: Any] else {
            // No run: the one that was kept is forgotten. Working copies stay; they are on the disk.
            store.forgetRun(root)
            reply(["kept": true, "saved": !store.writeFailed], nil)
            return
        }
        guard JSONSerialization.isValidJSONObject(run), let json = try? JSONSerialization.data(withJSONObject: run) else { reply(nil, "bad"); return }
        let kept = store.keep(run: json, root: root)
        reply(["kept": kept, "saved": kept && !store.writeFailed], nil)
    }

    /// The folder a task works in: its working copy, or the project's own folder.
    private func place(_ record: OrchRecord, _ run: OrchRun, _ task: String, root: String) -> (folder: String, area: OrchArea?) {
        if let owner = run.owner(of: task), let area = record.area(run.id, owner) { return (area.path, area) }
        return (root, nil)
    }

    /// Makes the task's working copy if it has none yet, puts its brief together, and keeps the
    /// brief for the person to read. Nothing is sent, and no agent is started.
    private func brief(_ b: [String: Any], _ reply: @escaping (Any?, String?) -> Void) {
        guard let (root, record, run, task) = named(b) else { reply(nil, "That task is not in this project's run."); return }
        guard task.status == "brief" else { reply(nil, "That task is not waiting to start."); return }
        if let no = refusal(root: root, run: run, task: task.id, record: record) { reply(nil, no); return }
        let owner = run.owner(of: task.id)
        let existing = owner.flatMap { record.area(run.id, $0) }
        let path = searchPath, home = self.home, base = self.base
        let key = Self.key(run.id, task.id)
        // The file this attempt is to report in: a name of its own, told nowhere but in its brief.
        let file = OrchRun.reportFile(task.id, OrchRun.reportWord())
        queue.async {
            var area = existing
            var mark: String?
            var before: [String]?
            var problem: String?
            let program = self.program(path)
            if let owner {
                if let program {
                    if area == nil {
                        let folder = GitWork.home(for: root, under: base).appendingPathComponent("\(run.id)-\(owner.lowercased())").path
                        let branch = run.branch(for: owner)
                        if Git.root(git: program, folder: root, path: path).map({ GitWork.same($0, root) }) != true {
                            problem = "Git does not name this folder as the top of its repository, so no working copy was made."
                        } else {
                            switch GitWork.make(git: program, repo: root, folder: folder, branch: branch, under: base, path: path) {
                            case .success(let start): area = OrchArea(run: run.id, task: owner, path: folder, branch: branch, base: start)
                            case .failure(let f): problem = f.why
                            }
                        }
                    } else if let a = area, !Self.isFolder(a.path) {
                        problem = "Its working copy is no longer on the disk."
                    }
                    if problem == nil, let a = area {
                        // What is in the copy so far goes on its branch first, so what this
                        // attempt changes can be told apart from what was there.
                        Self.sweepReports(a.path)
                        switch GitWork.snapshot(git: program, area: a.path, branch: a.branch, message: "Okkutsu Terminal: before \(task.id)", path: path) {
                        case .success: mark = GitWork.head(git: program, repo: a.path, path: path)
                        case .failure(let f): problem = f.why
                        }
                    }
                } else {
                    problem = "Git was not found on this Mac."
                }
            } else if run.git, !task.writes, let program {
                before = Git.read(git: program, folder: root, path: path).state?.fingerprint()
            }
            let its = area, began = mark, looked = before, wrong = problem
            let folder = its?.path ?? root
            let made = existing == nil ? its : nil
            let draft = wrong == nil ? TaskBrief.build(run: run, task: task, folder: folder, area: its, report: file, home: home) : nil
            DispatchQueue.main.async {
                // A copy that was made is recorded whatever happened after: it is on the disk.
                if made != nil || began != nil {
                    self.store.update(root) { r in
                        if let made { r.areas.append(made) }
                        if let began { r.marks[run.id, default: [:]][task.id] = began }
                    }
                }
                self.prints[key] = looked
                guard let draft else { reply(nil, self.short(wrong ?? "The brief could not be put together.")); return }
                self.briefs = self.briefs.filter { self.continuity.folder(of: $0.key) != nil }
                self.continuity.keep(brief: draft, root: root, folder: folder, to: task.agent) { token, shown in
                    self.briefs[token] = Place(root: root, run: run.id, task: task.id, folder: folder, agent: task.agent, report: file)
                    var out = shown
                    out["task"] = task.id
                    out["where"] = self.short(folder)
                    out["made"] = made != nil
                    out["saved"] = !self.store.writeFailed
                    if let its { out["branch"] = its.branch }
                    reply(out, nil)
                }
            }
        }
    }

    /// The interface saw a task's agent stop (its session ended, or its turn did). Its report
    /// is read now if there is one. Either way the agent no longer counts as at work.
    private func report(_ b: [String: Any], _ reply: @escaping (Any?, String?) -> Void) {
        guard let (root, record, run, task) = named(b) else { reply(nil, "That task is not in this project's run."); return }
        for (id, l) in links where l.place.root == root && l.place.run == run.id && l.place.task == task.id { links[id]?.resting = true }
        let key = Self.key(run.id, task.id)
        // Only the file its last started attempt was told to write is read.
        let file = reportFiles[key].map { place(record, run, task.id, root: root).folder + "/" + $0 }
        queue.async {
            let found = file.flatMap { Self.takeReport($0) }
            DispatchQueue.main.async {
                if let found { self.unread[key] = self.passable(found) }
                // One that was read before, and that the interface did not hear about, is given now.
                let said = self.unread[key]
                reply(["found": said != nil, "said": said ?? ""], nil)
            }
        }
    }

    private static func isFolder(_ path: String) -> Bool {
        var isDir: ObjCBool = false
        return FileManager.default.fileExists(atPath: path, isDirectory: &isDir) && isDir.boolValue
    }

    /// What git says a task's attempt changed. Its work is committed to its working copy's own
    /// branch first; a task that was to change nothing is compared with how things were.
    private func check(_ b: [String: Any], _ reply: @escaping (Any?, String?) -> Void) {
        guard let (root, record, run, task) = named(b) else { reply(nil, "That task is not in this project's run."); return }
        for (id, l) in links where l.place.root == root && l.place.run == run.id && l.place.task == task.id { links[id]?.resting = true }
        let (folder, area) = place(record, run, task.id, root: root)
        let mark = record.marks[run.id]?[task.id]
        let attempt = record.started(run.id, task.id)
        let key = Self.key(run.id, task.id)
        let before = prints.removeValue(forKey: key)
        // Its report, if one was read, has reached the interface: that is what asks for this.
        unread[key] = nil
        let file = reportFiles[key]
        let path = searchPath, home = self.home
        queue.async {
            var out: [String: Any] = ["compared": false, "files": [[String: Any]](), "commits": 0, "outside": [String]()]
            // A report written late is taken out before anything is committed.
            if let file, let late = Self.takeReport(folder + "/" + file) { out["late"] = Redactor.bounded(late, max: 8000, home: home) }
            if let program = self.program(path) {
                if let area {
                    Self.sweepReports(area.path)
                    if !task.writes, let s = Git.read(git: program, folder: area.path, path: path).state {
                        // The copy held nothing uncommitted when this task began: what git lists now came since.
                        out["outside"] = s.changes.prefix(50).map { GitState.display($0.path) }
                        out["compared"] = true
                    }
                    switch GitWork.snapshot(git: program, area: area.path, branch: area.branch, message: "Okkutsu Terminal: \(task.id), attempt \(attempt)", path: path) {
                    case .failure(let f):
                        out["problem"] = self.short(f.why)
                    case .success:
                        if let files = GitWork.changes(git: program, area: area.path, base: mark ?? area.base, path: path) {
                            out["files"] = files.prefix(200).map { f -> [String: Any] in
                                ["path": GitState.display(f.path), "added": f.added.map { $0 as Any } ?? NSNull(), "deleted": f.deleted.map { $0 as Any } ?? NSNull()]
                            }
                            if task.writes { out["compared"] = true }
                        }
                        out["commits"] = GitWork.commits(git: program, area: area.path, base: area.base, path: path) ?? 0
                    }
                } else if run.git, !task.writes, let before, let now = Git.read(git: program, folder: root, path: path).state?.fingerprint() {
                    out["outside"] = GitState.differences(before, now).prefix(50).map { GitState.display($0) }
                    out["compared"] = true
                }
            }
            let found = out
            DispatchQueue.main.async { reply(found, nil) }
        }
    }

    /// Runs the project's test command in the task's working area, in a terminal of its own.
    /// The command is the person's own line, as the run holds it. How it ends is the result.
    private func test(_ b: [String: Any], _ reply: @escaping (Any?, String?) -> Void) {
        guard let (root, record, run, task) = named(b) else { reply(nil, "That task is not in this project's run."); return }
        guard task.status == "testing", task.tests, !run.testCommand.isEmpty else { reply(nil, "That task is not waiting for its tests."); return }
        let folder = place(record, run, task.id, root: root).folder
        // Its folder has to be there: the command is never run somewhere else instead.
        guard Self.isFolder(folder),
              let r = runCommand?(run.testCommand, folder, b["cols"] as? Int ?? 80, b["rows"] as? Int ?? 24) else {
            reply(nil, "The tests could not be started."); return
        }
        tests[r.id] = (Place(root: root, run: run.id, task: task.id, folder: folder), run.testCommand, Date())
        reply(["id": r.id, "shell": r.shell, "cwd": folder, "command": run.testCommand], nil)
    }

    // MARK: Looking at a working copy's changes, and bringing them in

    /// What a working copy's branch holds since it was made: the files, the text of the changes,
    /// and whether it fits the commit the project's folder is on now. Anything uncommitted in
    /// the copy is committed to its own branch first, so what is shown is all of it.
    private func review(_ b: [String: Any], _ reply: @escaping (Any?, String?) -> Void) {
        guard let (root, area) = workingCopy(b) else { reply(nil, "That working copy is not known."); return }
        guard !busy(area.path, working: true) else { reply(nil, "An agent is at work in this copy. Look at its changes when it has stopped."); return }
        let path = searchPath
        queue.async {
            guard let program = self.program(path) else { DispatchQueue.main.async { reply(nil, "Git was not found on this Mac.") }; return }
            var problem: String?
            let there = area.state != "removed" && FileManager.default.fileExists(atPath: area.path)
            if there, case .failure(let f) = GitWork.snapshot(git: program, area: area.path, branch: area.branch, message: "Okkutsu Terminal: before you looked", path: path) {
                problem = f.why
            }
            guard problem == nil, let tip = GitWork.tip(git: program, repo: root, branch: area.branch, path: path),
                  let head = GitWork.head(git: program, repo: root, path: path) else {
                let why = problem ?? "Its branch (\(area.branch)) is no longer in the repository."
                DispatchQueue.main.async { reply(nil, self.short(why)) }
                return
            }
            var out: [String: Any] = ["run": area.run, "task": area.task, "branch": area.branch, "base": String(area.base.prefix(12)), "tip": String(tip.prefix(12)),
                                      "head": String(head.prefix(12)), "there": there, "path": self.short(area.path)]
            let files = GitWork.changes(git: program, area: root, base: area.base, to: tip, path: path) ?? []
            // Staged before, and still there: not after the person unstaged or threw it away.
            var staged = false
            if area.integrated == tip, let tree = area.tree {
                staged = GitWork.holds(git: program, repo: root, tree: tree, paths: files.map(\.path), path: path) == true
            }
            out["integrated"] = staged
            out["files"] = files.prefix(500).map { f -> [String: Any] in
                ["path": GitState.display(f.path), "added": f.added.map { $0 as Any } ?? NSNull(), "deleted": f.deleted.map { $0 as Any } ?? NSNull()]
            }
            out["count"] = files.count
            out["commits"] = GitWork.commits(git: program, area: root, base: area.base, to: tip, path: path) ?? 0
            if let diff = GitWork.diff(git: program, area: root, base: area.base, to: tip, path: path) {
                out["diff"] = diff
                // A file kept with Git LFS changed: what git holds of it, and what is staged, is its pointer.
                if diff.contains("\n+version https://git-lfs.github.com/spec/v1\n") { out["lfs"] = true }
            } else { out["tooLarge"] = true }
            if let on = GitWork.branch(git: program, folder: root, path: path) { out["onto"] = on }
            if there, let ignored = GitWork.ignored(git: program, area: area.path, path: path) { out["ignored"] = ignored }
            var tree: String?
            switch GitWork.wouldMerge(git: program, repo: root, head: head, tip: tip, branch: area.branch, path: path) {
            case .clean(let made):
                out["merge"] = "clean"
                tree = made
            case .conflicts(let names):
                out["merge"] = "conflicts"
                out["conflicts"] = names.prefix(50).map { GitState.display($0) }
            case .refused(let f):
                out["merge"] = "programs"
                out["why"] = self.short(f.why)
            case .unknown: out["merge"] = "unknown"
            }
            let shown = out, fits = tree
            DispatchQueue.main.async {
                let token = UUID().uuidString
                self.seen[token] = Seen(root: root, key: area.key, tip: tip, head: head, tree: fits)
                self.seenOrder.append(token)
                while self.seenOrder.count > 8 { self.seen[self.seenOrder.removeFirst()] = nil }
                var all = shown
                all["seen"] = token
                reply(all, nil)
            }
        }
    }

    /// Stages a working copy's changes in the project's folder: only the changes the person
    /// was just shown, only when they fit, and never as a commit.
    private func integrate(_ b: [String: Any], _ reply: @escaping (Any?, String?) -> Void) {
        guard let root = projectRoot(b), let token = b["seen"] as? String, let s = seen.removeValue(forKey: token), s.root == root,
              let area = store.load(root).areas.first(where: { $0.key == s.key }) else {
            reply(["ok": false, "why": "Look at the changes again first: what you saw is no longer what is there."], nil); return
        }
        guard !busy(area.path, working: true) else { reply(["ok": false, "why": "An agent is at work in this copy."], nil); return }
        let path = searchPath
        queue.async {
            var why: String?
            var staged: String?
            if let program = self.program(path) {
                if GitWork.tip(git: program, repo: root, branch: area.branch, path: path) != s.tip || GitWork.head(git: program, repo: root, path: path) != s.head {
                    why = "The working copy or your folder changed since you looked. Look at the changes again."
                } else {
                    // Worked out again from the two commits the person was shown, by their own
                    // ids: what is staged is what they saw, whatever a name points at by now.
                    switch GitWork.wouldMerge(git: program, repo: root, head: s.head, tip: s.tip, branch: area.branch, path: path) {
                    case .clean(let tree):
                        if tree != s.tree {
                            why = "Git made something else of these changes than when you looked. Look at the changes again."
                        } else if case .failure(let f) = GitWork.stage(git: program, repo: root, head: s.head, tree: tree, path: path) { why = f.why } else { staged = tree }
                    case .conflicts(let names):
                        why = "These files were changed both in the working copy and in your folder's branch, and git cannot combine them: "
                            + names.prefix(8).map { GitState.display($0) }.joined(separator: ", ") + ". Nothing was brought in."
                    case .refused(let f): why = f.why
                    case .unknown: why = "Git could not say whether the changes fit your folder's branch (a git older than 2.38 cannot). Nothing was brought in."
                    }
                }
            } else {
                why = "Git was not found on this Mac."
            }
            let refused = why, tree = staged
            DispatchQueue.main.async {
                if let refused { reply(["ok": false, "why": self.short(refused)], nil); return }
                self.store.update(root) { r in
                    if let at = r.areas.firstIndex(where: { $0.key == area.key }) { r.areas[at].integrated = s.tip; r.areas[at].tree = tree }
                }
                reply(["ok": true, "saved": !self.store.writeFailed], nil)
            }
        }
    }

    /// Removes a working copy's folder, and its branch when asked. What is uncommitted in the
    /// folder goes on its branch first, so the folder takes no work with it; what git ignores
    /// there is on no branch, so the person is told how much of that goes and asked (`ignored`).
    /// The branch goes only when it holds no change, when its changes are still in the
    /// project's folder as they were staged, or when the person was told what would be lost
    /// and said yes (`lose`). A copy that the run still has work to do in is not removed.
    private func remove(_ b: [String: Any], _ reply: @escaping (Any?, String?) -> Void) {
        guard let (root, area) = workingCopy(b) else { reply(nil, "That working copy is not known."); return }
        guard !busy(area.path) else { reply(["ok": false, "why": "A session is still open in this copy. Close it first."], nil); return }
        if let run = store.load(root).run, run.id == area.run, run.state == "going" || run.state == "paused",
           run.tasks.contains(where: { $0.status != "done" && run.owner(of: $0.id) == area.task }) {
            reply(["ok": false, "why": "This run still has work to do in this copy. End the run first, or wait until its tasks there are done."], nil); return
        }
        let withBranch = b["branch"] as? Bool ?? false, lose = b["lose"] as? Bool ?? false, ignoredToo = b["ignored"] as? Bool ?? false
        let path = searchPath, base = self.base
        queue.async {
            guard let program = self.program(path) else { DispatchQueue.main.async { reply(["ok": false, "why": "Git was not found on this Mac."], nil) }; return }
            var out: [String: Any] = ["ok": true]
            var folderGone = area.state == "removed"
            var branchGone = false
            if !folderGone {
                if Self.isFolder(area.path) {
                    if !ignoredToo, let ignored = GitWork.ignored(git: program, area: area.path, path: path), ignored > 0 {
                        DispatchQueue.main.async { reply(["ok": false, "confirm": true, "ignored": ignored], nil) }
                        return
                    }
                    var why: String?
                    if case .failure(let f) = GitWork.snapshot(git: program, area: area.path, branch: area.branch, message: "Okkutsu Terminal: before the folder was removed", path: path) { why = f.why }
                    if why == nil, case .failure(let f) = GitWork.remove(git: program, repo: root, folder: area.path, under: base, path: path) { why = f.why }
                    if let why { out = ["ok": false, "why": self.short(why)] } else { folderGone = true }
                } else if FileManager.default.fileExists(atPath: area.path) {
                    out = ["ok": false, "why": "Something that is not a folder lies where this working copy was. Okkutsu Terminal does not touch it."]
                } else {
                    // Its folder was taken away by hand. Git's own note of that one folder goes;
                    // its branch is untouched, and so is every other working copy.
                    _ = GitWork.remove(git: program, repo: root, folder: area.path, under: base, path: path)
                    folderGone = true
                }
            }
            if folderGone, withBranch {
                if let tip = GitWork.tip(git: program, repo: root, branch: area.branch, path: path) {
                    let files = GitWork.changes(git: program, area: root, base: area.base, to: tip, path: path)
                    // Nothing is lost when the branch holds no change, or when its changes are
                    // still in the project's folder as they were staged (or committed since).
                    var safe = files?.isEmpty == true
                    if !safe, area.integrated == tip, let tree = area.tree, let files {
                        safe = GitWork.holds(git: program, repo: root, tree: tree, paths: files.map(\.path), path: path) == true
                    }
                    if safe || lose {
                        if case .failure(let f) = GitWork.deleteBranch(git: program, repo: root, branch: area.branch, path: path) {
                            out = ["ok": false, "why": self.short(f.why)]
                        } else { branchGone = true }
                    } else {
                        out = ["ok": false, "confirm": true, "files": files?.count ?? 0,
                               "commits": GitWork.commits(git: program, area: root, base: area.base, to: tip, path: path) ?? 0]
                    }
                } else {
                    branchGone = true
                }
            }
            out["folderGone"] = folderGone
            out["branchGone"] = branchGone
            let result = out, noFolder = folderGone, noBranch = branchGone
            DispatchQueue.main.async {
                self.store.update(root) { r in
                    guard let at = r.areas.firstIndex(where: { $0.key == area.key }) else { return }
                    if noBranch { r.areas.remove(at: at) } else if noFolder { r.areas[at].state = "removed" }
                }
                reply(result, nil)
            }
        }
    }
}
