import Foundation

/// Takes out of a text what looks like a secret, before the text is shown for a handoff. It errs
/// on the side of removing: the person reads the result and can put back what was not a secret.
/// It is a safety net, not a guarantee (SECURITY.md).
public enum Redactor {
    public static let marker = "[removed]"

    private static func regex(_ pattern: String, _ options: NSRegularExpression.Options = []) -> NSRegularExpression {
        // The patterns are fixed text in this file: one that does not compile is a bug found by the tests.
        (try? NSRegularExpression(pattern: pattern, options: options)) ?? NSRegularExpression()
    }

    /// A whole match is a secret.
    private static let whole: [NSRegularExpression] = [
        regex("-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\\s\\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|\\z)"),
        regex("\\bsk-ant-[A-Za-z0-9_-]{16,}"),
        regex("\\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}"),
        regex("\\bxai-[A-Za-z0-9]{20,}"),
        regex("\\bgh[pousr]_[A-Za-z0-9]{30,}"),
        regex("\\bgithub_pat_[A-Za-z0-9_]{30,}"),
        regex("\\bglpat-[A-Za-z0-9_-]{16,}"),
        regex("\\b(?:AKIA|ASIA)[0-9A-Z]{16}\\b"),
        regex("\\bAIza[0-9A-Za-z_-]{35}"),
        regex("\\bya29\\.[A-Za-z0-9_-]{20,}"),
        regex("\\bxox[abeoprs]-[A-Za-z0-9-]{10,}"),
        regex("\\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}"),
        regex("\\bnpm_[A-Za-z0-9]{30,}"),
        regex("\\bhf_[A-Za-z0-9]{30,}"),
        regex("\\beyJ[A-Za-z0-9_-]{8,}\\.eyJ[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}"),
    ]

    /// The last group of a match is the secret; what comes before it stays.
    private static let valued: [NSRegularExpression] = [
        // A name and password inside an address: https://name:password@host
        regex("[A-Za-z][A-Za-z0-9+.-]*://([^\\s/:@]+:[^\\s/@]+)@"),
        regex("\\b(?:bearer|basic)\\s+([A-Za-z0-9._~+/=-]{16,})", [.caseInsensitive]),
        // PASSWORD=…, "api_key": "…", client-secret: …
        regex("\\b[A-Za-z0-9_.-]*(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|credential)s?[\"']?\\s*[:=]\\s*[\"']?([^\\s\"',;]{8,})",
              [.caseInsensitive]),
    ]

    private static let email = regex("\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)*\\.[A-Za-z]{2,}\\b(?!:)")

    /// The text with secrets taken out, and how many were. `home` is written as `~`: a path
    /// under it names the person's account.
    public static func redact(_ text: String, home: String = "") -> (text: String, removed: Int) {
        var out = text
        var removed = 0
        for r in whole { removed += replace(&out, r, group: 0, with: marker) }
        for r in valued { removed += replace(&out, r, group: 1, with: marker) }
        removed += replace(&out, email, group: 0, with: "[address removed]")
        if home.count > 1 {
            out = out.replacingOccurrences(of: home + "/", with: "~/")
            if out.hasSuffix(home) { out = String(out.dropLast(home.count)) + "~" }
            out = out.replacingOccurrences(of: home + "\n", with: "~\n").replacingOccurrences(of: home + " ", with: "~ ")
        }
        return (out, removed)
    }

    /// How many things in a text look like secrets.
    public static func count(_ text: String) -> Int { redact(text).removed }

    private static func replace(_ text: inout String, _ r: NSRegularExpression, group: Int, with word: String) -> Int {
        let ns = text as NSString
        let matches = r.matches(in: text, range: NSRange(location: 0, length: ns.length))
        guard !matches.isEmpty else { return 0 }
        let result = NSMutableString(string: text)
        var count = 0
        for m in matches.reversed() {
            let range = m.range(at: group)
            guard range.location != NSNotFound, range.length > 0 else { continue }
            let found = ns.substring(with: range)
            // Already taken out by an earlier rule.
            if found.hasPrefix("[removed") || found.hasPrefix("[address") { continue }
            result.replaceCharacters(in: range, with: word)
            count += 1
        }
        text = result as String
        return count
    }
}

/// A handoff being prepared: the parts the person reads, edits and switches on or off before
/// anything is sent. Building it sends nothing.
public struct HandoffDraft: Equatable, Sendable {
    public struct Section: Equatable, Sendable {
        public var id: String
        public var title: String
        /// "checked": read by Okkutsu just now. "yours": the person's own notes. "reported":
        /// what an agent said, which nobody has checked.
        public var kind: String
        public var text: String
        public var on: Bool

        public init(id: String, title: String, kind: String, text: String, on: Bool = true) {
            self.id = id; self.title = title; self.kind = kind; self.text = text; self.on = on
        }
    }

    /// The session the project is handed over from.
    public struct Source: Equatable, Sendable {
        public var agentName: String
        public var mode: String
        public var model: String
        public var hasSessionID: Bool
        public var asked: [String]
        public var said: String
        public var files: [String]

        public init(agentName: String, mode: String, model: String = "", hasSessionID: Bool = false, asked: [String] = [], said: String = "", files: [String] = []) {
            self.agentName = agentName; self.mode = mode; self.model = model; self.hasSessionID = hasSessionID
            self.asked = asked; self.said = said; self.files = files
        }
    }

    public var intro: String
    public var closing: String
    public var sections: [Section]
    /// How many things that looked like secrets were taken out.
    public var removed: Int

    public static let maxListed = 40

    /// Puts a draft together from what is known. `folder` is where the new agent will start;
    /// `instructionFiles` are the instruction files found in the repository's top folder.
    public static func build(context: ProjectContext?, git: GitState?, folder: String, source: Source?,
                             instructionFiles: [String], home: String) -> HandoffDraft {
        var sections = [Section]()
        var removed = 0
        func clean(_ s: String) -> String {
            let r = Redactor.redact(s, home: home)
            removed += r.removed
            return r.text
        }
        let root = git?.root ?? context?.root ?? folder
        func relative(_ p: String) -> String { p.hasPrefix(root + "/") ? String(p.dropFirst(root.count + 1)) : p }

        // What git says, read just now.
        var lines = [String]()
        if let git {
            if let b = git.branch { lines.append("Branch: \(b)") }
            else if let h = git.head { lines.append("No branch is checked out. The commit is \(h.prefix(12)).") }
            if let h = git.head, git.branch != nil { lines.append("Last commit: \(h.prefix(12))") }
            if git.head == nil { lines.append("There is no commit yet.") }
            if let up = git.upstream {
                lines.append("Follows \(up): \(git.ahead) ahead, \(git.behind) behind.")
            }
            if git.linkedWorktree { lines.append("This folder is one of several working folders of the repository (a git worktree).") }
            if folder != git.root, folder.hasPrefix(git.root + "/") { lines.append("You start in the folder \(relative(folder)) inside the repository.") }
            if git.changes.isEmpty {
                lines.append("There are no uncommitted changes.")
            } else {
                lines.append("Uncommitted changes (\(git.changes.count)\(git.truncated ? " or more" : "")), as git status prints them:")
                for c in git.changes.prefix(maxListed) {
                    lines.append("  \(c.code) \(c.path)" + (c.from.map { " (was \($0))" } ?? ""))
                }
                if git.changes.count > maxListed { lines.append("  and \(git.changes.count - maxListed) more") }
            }
        } else {
            lines.append("This folder is not a git repository, or git gave no answer.")
        }
        sections.append(Section(id: "git", title: "The repository now", kind: "checked", text: clean(lines.joined(separator: "\n"))))

        if !instructionFiles.isEmpty {
            sections.append(Section(id: "files", title: "Instructions in the repository", kind: "checked",
                                    text: "The top folder holds \(list(instructionFiles)). Read \(instructionFiles.count == 1 ? "it" : "them") before you start."))
        }

        if let context, context.enabled {
            for s in ProjectContext.sections {
                guard let text = context.notes[s.id]?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else { continue }
                sections.append(Section(id: s.id, title: s.title, kind: "yours", text: clean(text)))
            }
            if !context.tasks.isEmpty {
                var out = [String]()
                for t in context.tasks.prefix(60) {
                    var line = t.state == "done" ? "- [x] " : "- [ ] "
                    line += t.text
                    if t.state == "current" { line += " (in progress)" }
                    if t.by != "you" { line += " (from \(t.by)'s plan)" }
                    out.append(line)
                }
                let own = context.tasks.allSatisfy { $0.by == "you" }
                sections.append(Section(id: "tasks", title: "Tasks", kind: own ? "yours" : "reported", text: clean(out.joined(separator: "\n"))))
            }
        }

        if let source {
            var out = ["\(source.agentName) worked here before you, in \(source.mode == "unified" ? "a conversation in Okkutsu" : "its own terminal interface")"
                + (source.model.isEmpty ? "." : ", with the model \(source.model).")]
            if source.hasSessionID { out.append("Its session is kept, and the person can return to it.") }
            if !source.asked.isEmpty {
                out.append("The person's last messages to it:")
                for a in source.asked.suffix(3) { out.append("> " + shorten(a, 600).replacingOccurrences(of: "\n", with: "\n> ")) }
            }
            if !source.files.isEmpty {
                let files = source.files.map(relative)
                out.append("Files it said it changed: \(files.prefix(30).joined(separator: ", "))" + (files.count > 30 ? " and \(files.count - 30) more." : "."))
            }
            if !source.said.isEmpty {
                out.append("Its last reply, which nobody has checked:")
                out.append("> " + shorten(source.said, 1500).replacingOccurrences(of: "\n", with: "\n> "))
            }
            sections.append(Section(id: "session", title: "The earlier session", kind: "reported", text: clean(out.joined(separator: "\n"))))
        }

        let next = source.map { $0.asked.isEmpty ? "Tell me in a few lines what you found, then wait for my next message." : "Continue the task described above." }
            ?? "Tell me in a few lines what you found, then wait for my next message."
        sections.append(Section(id: "next", title: "What to do next", kind: "yours", text: next))

        let intro = (source.map { "You are taking over work in this folder from \($0.agentName). " } ?? "Here is the background of the project in this folder. ")
            + "Okkutsu Terminal put this note together, and the person you work for read and approved it. It is a summary, not the earlier conversation, and it can be out of date."
        let closing = "Before you change anything, look at the repository yourself: check the branch, read the uncommitted changes and open the files named above. "
            + "Trust what you find over this note. Keep the uncommitted changes: do not reset, stash or discard them unless the person asks."
        return HandoffDraft(intro: intro, closing: closing, sections: sections, removed: removed)
    }

    /// The text that is sent: the opening, the parts that are switched on, the closing.
    public func composed() -> String {
        var out = [intro]
        for s in sections where s.on {
            let text = s.text.trimmingCharacters(in: .whitespacesAndNewlines)
            if !text.isEmpty { out.append("## \(s.title)\n\(text)") }
        }
        out.append(closing)
        // Only text goes out: a control character has no place in a first message, and a NUL
        // would cut short the argument a Native Mode agent is started with.
        let scalars = out.joined(separator: "\n\n").unicodeScalars.filter { c in
            c == "\n" || c == "\t" || !(c.value < 0x20 || (0x7F...0x9F).contains(c.value))
        }
        return String(String.UnicodeScalarView(scalars))
    }

    private static func list(_ words: [String]) -> String {
        words.count <= 1 ? words.joined() : words.dropLast().joined(separator: ", ") + " and " + (words.last ?? "")
    }

    private static func shorten(_ s: String, _ max: Int) -> String {
        let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
        return t.count > max ? String(t.prefix(max)) + " […]" : t
    }
}
