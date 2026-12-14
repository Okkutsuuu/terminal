import Foundation

/// Who pays for an agent's work, as far as the agent itself says.
public enum Billing: String, Sendable {
    /// The person's subscription or account plan with the vendor.
    case subscription
    /// Metered API usage: an API key, or a cloud account.
    case api
    /// A model running on this Mac.
    case local
    /// The agent gives no way to tell.
    case unknown
}

/// What one agent on this Mac says about itself: asked through its own command line, never read
/// from its files. No token, key or account name is kept, only what kind of sign-in it is.
public struct AgentStatus: Equatable, Sendable {
    public var path: String?
    public var version = ""
    /// False when a program with the agent's name is something else.
    public var genuine = true
    /// Nil: this agent has no way to ask.
    public var signedIn: Bool?
    public var billing: Billing = .unknown
    /// One line for the person: "Claude Max subscription".
    public var account = ""
    /// Names (never values) of environment variables in the person's shell that change who pays.
    public var env: [String] = []
    public var models: [AgentSpec.Model] = []
    /// The model list came from the agent itself, not from Okkutsu's catalog.
    public var modelsFromAgent = false

    public init() {}

    public var installed: Bool { path != nil && genuine }
}

public enum AgentProbe {
    /// A script for /bin/sh that asks one agent about itself. Each answer is printed between
    /// marker lines carrying `nonce`, so nothing an agent prints can be mistaken for a marker.
    /// Every command gets ten seconds.
    public static func script(for spec: AgentSpec, nonce: String) -> String {
        func words(_ args: [String]) -> String { args.map(ShellEnvironment.shellQuote).joined(separator: " ") }
        var s = """
        run() { "$@" </dev/null 2>&1 & p=$!; ( sleep 10; kill "$p" 2>/dev/null ) >/dev/null 2>&1 & w=$!; wait "$p" 2>/dev/null; r=$?; kill "$w" 2>/dev/null; return $r; }
        sec() { n=$1; shift; printf '\\n@@\(nonce) %s\\n' "$n"; run "$@"; printf '\\n@@\(nonce) end %s\\n' "$?"; }
        printf '\\n@@\(nonce) begin\\n'
        bin=$(command -v \(ShellEnvironment.shellQuote(spec.binary)) 2>/dev/null) || bin=
        printf '@@\(nonce) path %s\\n' "$bin"
        if [ -n "$bin" ]; then

        """
        var asked = [[String]: String]()   // the same question is asked once
        func section(_ name: String, _ args: [String]?) {
            guard let args, asked[args] == nil else { return }
            asked[args] = name
            s += "sec \(name) \"$bin\" \(words(args))\n"
        }
        section("version", spec.version)
        section("identity", spec.identity?.args)
        section("auth", spec.auth?.args)
        if spec.models.kind != "catalog" { section("models", spec.models.args) }
        s += ":\nfi\n"
        for name in spec.billingEnv where name.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "_") }) {
            s += "[ -n \"${\(name)+set}\" ] && printf '@@\(nonce) env \(name)\\n'\n"
        }
        s += "printf '\\n@@\(nonce) done\\n'\n"
        return s
    }

    /// Which section answers a question, given that the same arguments are only run once.
    static func sectionNames(for spec: AgentSpec) -> [String: String] {
        var asked = [[String]: String](), names = [String: String]()
        for (name, args) in [("version", spec.version), ("identity", spec.identity?.args), ("auth", spec.auth?.args),
                             ("models", spec.models.kind != "catalog" ? spec.models.args : nil)] {
            guard let args else { continue }
            if let first = asked[args] { names[name] = first } else { asked[args] = name; names[name] = name }
        }
        return names
    }

    /// Reads what the script printed.
    public static func parse(_ output: String, spec: AgentSpec, nonce: String) -> AgentStatus {
        var status = AgentStatus()
        let mark = "@@\(nonce) "
        var sections = [String: (text: String, code: Int)]()
        var current: String?, lines = [Substring](), began = false
        for line in output.split(separator: "\n", omittingEmptySubsequences: false) {
            guard line.hasPrefix(mark) else {
                if current != nil { lines.append(line) }
                continue
            }
            let rest = line.dropFirst(mark.count)
            if rest == "begin" { began = true; continue }
            guard began else { continue }
            if rest.hasPrefix("path ") {
                let p = String(rest.dropFirst(5))
                status.path = p.hasPrefix("/") ? p : nil
            } else if rest.hasPrefix("env ") {
                status.env.append(String(rest.dropFirst(4)))
            } else if rest.hasPrefix("end ") {
                if let name = current {
                    // The script adds one line break before each marker.
                    if lines.last == "" { lines.removeLast() }
                    sections[name] = (lines.joined(separator: "\n"), Int(rest.dropFirst(4)) ?? -1)
                }
                current = nil
            } else if rest == "done" {
                break
            } else {
                current = String(rest)
                lines = []
            }
        }
        guard status.path != nil else { return status }
        let names = sectionNames(for: spec)
        func answer(_ what: String) -> (text: String, code: Int)? { names[what].flatMap { sections[$0] } }

        if let v = answer("version") { status.version = version(in: v.text) }
        if let want = spec.identity, let got = answer("identity") {
            status.genuine = want.contains.isEmpty || got.text.range(of: want.contains, options: .caseInsensitive) != nil
        }
        guard status.genuine else { return status }

        status.models = spec.models.list
        if let m = answer("models") {
            let found: [AgentSpec.Model]
            switch spec.models.kind {
            case "codex": found = codexModels(m.text)
            case "grok": found = grokModels(m.text)
            default: found = []
            }
            if !found.isEmpty { status.models = found; status.modelsFromAgent = true }
        }
        if let kind = spec.auth?.kind, let a = answer("auth") {
            switch kind {
            case "claude": claude(a.text, into: &status)
            case "codex": codex(a.text, into: &status)
            case "grok": grok(a.text, into: &status)
            default: break
            }
        }
        return status
    }

    /// Asks one agent. Blocks for as long as the agent takes to answer: call it off the main thread.
    public static func run(spec: AgentSpec, shell: String, environment: [String: String]? = nil) -> AgentStatus {
        let nonce = UUID().uuidString.replacingOccurrences(of: "-", with: "").prefix(12).lowercased()
        guard let out = LoginShell.run(shell: shell, script: script(for: spec, nonce: nonce), timeout: 45, until: "@@\(nonce) done",
                                       environment: environment) else { return AgentStatus() }
        return parse(out, spec: spec, nonce: nonce)
    }

    // MARK: Reading each agent's answer

    /// The first thing that looks like a version number: "2.1.346 (Claude Code)" → "2.1.346".
    static func version(in text: String) -> String {
        for word in text.split(whereSeparator: { $0 == " " || $0 == "\n" || $0 == "\t" || $0 == "(" || $0 == ")" || $0 == "," }) {
            let w = word.hasPrefix("v") ? word.dropFirst() : word
            let parts = w.split(separator: ".", omittingEmptySubsequences: false)
            if parts.count >= 2, parts.count <= 4, parts.prefix(2).allSatisfy({ !$0.isEmpty && $0.allSatisfy(\.isNumber) }) {
                return String(w.prefix(24))
            }
        }
        return ""
    }

    /// `claude auth status --json`. Only the kind of sign-in is read; the account's address and
    /// organisation in the same answer are not kept.
    static func claude(_ text: String, into s: inout AgentStatus) {
        guard let a = text.firstIndex(of: "{"), let b = text.lastIndex(of: "}"), a < b,
              let obj = try? JSONSerialization.jsonObject(with: Data(text[a...b].utf8)) as? [String: Any],
              let loggedIn = obj["loggedIn"] as? Bool else { return }
        s.signedIn = loggedIn
        guard loggedIn else { s.account = "Not signed in"; return }
        let method = obj["authMethod"] as? String ?? ""
        let provider = obj["apiProvider"] as? String ?? "firstParty"
        if provider != "firstParty" {
            s.billing = .api
            s.account = "Billed through your \(cloudName(provider)) account"
            return
        }
        switch method {
        case "claude.ai":
            s.billing = .subscription
            let plan = (obj["subscriptionType"] as? String ?? "").trimmingCharacters(in: .whitespaces)
            s.account = plan.isEmpty || plan.count > 24 ? "Claude subscription" : "Claude \(plan.prefix(1).uppercased() + plan.dropFirst()) subscription"
        case "oauth_token":
            s.billing = .subscription
            s.account = "Claude subscription, through a token in your shell's environment"
        case "api_key", "api_key_helper":
            s.billing = .api
            let source = obj["apiKeySource"] as? String ?? ""
            let named = !source.isEmpty && source.count <= 40 && source.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "_") }
            s.account = named ? "Anthropic API key (\(source))" : "Anthropic API key"
        case "third_party":
            s.billing = .api
            s.account = "Billed through another provider's account"
        default:
            s.billing = .unknown
            s.account = "Signed in"
        }
    }

    static func cloudName(_ provider: String) -> String {
        switch provider.lowercased() {
        case "bedrock": return "Amazon Bedrock"
        case "vertex": return "Google Vertex AI"
        case "foundry": return "Microsoft Foundry"
        default: return "cloud"
        }
    }

    /// `codex login status`: one line of words. An API key's first characters may follow; they
    /// are not kept.
    static func codex(_ text: String, into s: inout AgentStatus) {
        let t = text.lowercased()
        if t.contains("not logged in") {
            s.signedIn = false
            s.account = "Not signed in"
        } else if t.contains("logged in") {
            s.signedIn = true
            if t.contains("chatgpt") { s.billing = .subscription; s.account = "ChatGPT plan" }
            else if t.contains("api key") { s.billing = .api; s.account = "OpenAI API key" }
            else { s.billing = .unknown; s.account = "Signed in" }
        }
    }

    /// `grok models` says "You are not authenticated." when there is no sign-in. With a sign-in it
    /// lists the account's models. An `XAI_API_KEY` in the environment also counts as signed in
    /// for Grok Build and is billed as API usage, so with one present the billing is not claimed.
    static func grok(_ text: String, into s: inout AgentStatus) {
        let t = text.lowercased()
        if t.contains("not authenticated") || t.contains("not logged in") || t.contains("not signed in") {
            s.signedIn = false
            s.account = "Not signed in"
        } else if !grokModels(text).isEmpty {
            s.signedIn = true
            if s.env.contains("XAI_API_KEY") {
                s.billing = .unknown
                s.account = "Signed in, or using the API key in your shell's environment"
            } else {
                s.billing = .subscription
                s.account = "Your Grok account's plan"
            }
        }
    }

    /// "  * grok-4.7 (default)" and "  - grok-4.6".
    static func grokModels(_ text: String) -> [AgentSpec.Model] {
        var out = [AgentSpec.Model]()
        for line in text.split(separator: "\n") {
            let t = line.trimmingCharacters(in: .whitespaces)
            guard t.hasPrefix("* ") || t.hasPrefix("- ") else { continue }
            let words = t.dropFirst(2).split(separator: " ")
            guard let id = words.first.map(String.init), AgentCatalog.validModel(id), !out.contains(where: { $0.id == id }) else { continue }
            out.append(AgentSpec.Model(id: id, name: id, isDefault: t.hasPrefix("* ") || t.contains("(default)") ? true : nil))
            if out.count >= 400 { break }
        }
        return out
    }

    /// `codex debug models --bundled`: Codex's own catalog as JSON. Only the models Codex lists
    /// in its picker are taken, each with the reasoning levels it offers.
    static func codexModels(_ text: String) -> [AgentSpec.Model] {
        guard let a = text.firstIndex(of: "{"), let b = text.lastIndex(of: "}"), a < b,
              let obj = try? JSONSerialization.jsonObject(with: Data(text[a...b].utf8)) as? [String: Any],
              let list = obj["models"] as? [[String: Any]] else { return [] }
        var out = [AgentSpec.Model]()
        for m in list.prefix(400) {
            guard let id = m["slug"] as? String, AgentCatalog.validModel(id),
                  (m["visibility"] as? String ?? "list") == "list" else { continue }
            let levels = (m["supported_reasoning_levels"] as? [[String: Any]] ?? []).compactMap { $0["effort"] as? String }
                .filter { AgentCatalog.validModel($0) }
            out.append(AgentSpec.Model(id: id, name: String((m["display_name"] as? String ?? id).prefix(80)),
                                       efforts: levels.isEmpty ? nil : levels))
        }
        return out
    }
}
