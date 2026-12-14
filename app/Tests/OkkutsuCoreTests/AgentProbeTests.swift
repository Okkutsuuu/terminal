import XCTest
@testable import OkkutsuCore

/// What each agent says about itself, read from its own command line's answers. The answers
/// used here are the shapes captured from the real programs (PROVIDERS.md), with made-up values.
final class AgentProbeTests: XCTestCase {
    private func spec(_ id: String) throws -> AgentSpec { try XCTUnwrap(AgentCatalogTests.bundled().spec(id)) }

    /// What the script would print, built by hand.
    private func output(nonce: String = "n1", path: String = "/opt/bin/agent", sections: [(String, String, Int)], env: [String] = []) -> String {
        var s = "motd from the shell\n\n@@\(nonce) begin\n@@\(nonce) path \(path)\n"
        for (name, text, code) in sections { s += "\n@@\(nonce) \(name)\n\(text)\n\n@@\(nonce) end \(code)\n" }
        for e in env { s += "@@\(nonce) env \(e)\n" }
        return s + "\n@@\(nonce) done\n"
    }

    func testTheScriptAsksOnlyTheAgentsOwnCommandsAndOnlyNamesOfVariables() throws {
        let s = AgentProbe.script(for: try spec("claude"), nonce: "n1")
        XCTAssertTrue(s.contains("command -v 'claude'"))
        XCTAssertTrue(s.contains("sec version \"$bin\" '--version'"))
        XCTAssertTrue(s.contains("sec auth \"$bin\" 'auth' 'status' '--json'"))
        XCTAssertFalse(s.contains("sec identity"), "the same question is not asked twice")
        XCTAssertTrue(s.contains("${ANTHROPIC_API_KEY+set}"), "only whether it is set")
        XCTAssertFalse(s.contains("$ANTHROPIC_API_KEY"), "a value is never read")
        XCTAssertFalse(s.contains(".credentials"), "an agent's files are never read")
        let g = AgentProbe.script(for: try spec("grok"), nonce: "n1")
        XCTAssertTrue(g.contains("sec identity \"$bin\" '--help'"))
        XCTAssertTrue(g.contains("sec auth \"$bin\" 'models'"))
        XCTAssertFalse(g.contains("sec models"), "the model list and the sign-in are one question for Grok Build")
        XCTAssertFalse(g.contains("stdio"), "a conversation is never started to find something out")
    }

    func testClaudeSignedInWithASubscription() throws {
        let json = #"{"loggedIn": true, "authMethod": "claude.ai", "apiProvider": "firstParty", "email": "someone@example.com", "orgName": "Example", "subscriptionType": "max"}"#
        let st = AgentProbe.parse(output(sections: [("version", "2.1.346 (Claude Code)", 0), ("auth", json, 0)]), spec: try spec("claude"), nonce: "n1")
        XCTAssertEqual(st.path, "/opt/bin/agent")
        XCTAssertEqual(st.version, "2.1.346")
        XCTAssertTrue(st.genuine)
        XCTAssertEqual(st.signedIn, true)
        XCTAssertEqual(st.billing, .subscription)
        XCTAssertEqual(st.account, "Claude Max subscription")
        XCTAssertFalse(st.account.contains("example"), "the account's address is not kept")
        XCTAssertEqual(st.models.map(\.id), ["fable", "opus", "sonnet", "haiku"])
        XCTAssertFalse(st.modelsFromAgent)
    }

    func testClaudeWithAnApiKeyIsLabelledApiBilled() throws {
        let json = #"{"loggedIn": true, "authMethod": "api_key", "apiProvider": "firstParty", "apiKeySource": "ANTHROPIC_API_KEY"}"#
        let st = AgentProbe.parse(output(sections: [("version", "2.1.346 (Claude Code)", 0), ("auth", "a warning line\n" + json, 0)], env: ["ANTHROPIC_API_KEY"]),
                                  spec: try spec("claude"), nonce: "n1")
        XCTAssertEqual(st.billing, .api)
        XCTAssertEqual(st.account, "Anthropic API key (ANTHROPIC_API_KEY)")
        XCTAssertEqual(st.env, ["ANTHROPIC_API_KEY"])
    }

    func testClaudeThroughACloudAccountAndSignedOut() throws {
        let cloud = #"{"loggedIn": true, "authMethod": "third_party", "apiProvider": "bedrock"}"#
        var st = AgentProbe.parse(output(sections: [("version", "2.1.346 (Claude Code)", 0), ("auth", cloud, 0)]), spec: try spec("claude"), nonce: "n1")
        XCTAssertEqual(st.billing, .api)
        XCTAssertEqual(st.account, "Billed through your Amazon Bedrock account")
        let out = #"{"loggedIn": false, "authMethod": "none", "apiProvider": "firstParty"}"#
        st = AgentProbe.parse(output(sections: [("version", "2.1.346 (Claude Code)", 0), ("auth", out, 1)]), spec: try spec("claude"), nonce: "n1")
        XCTAssertEqual(st.signedIn, false)
        XCTAssertEqual(st.billing, .unknown)
        // An answer that cannot be read claims nothing.
        st = AgentProbe.parse(output(sections: [("version", "2.1.346 (Claude Code)", 0), ("auth", "error: unknown command", 1)]), spec: try spec("claude"), nonce: "n1")
        XCTAssertNil(st.signedIn)
        XCTAssertEqual(st.billing, .unknown)
    }

    func testCodexSignInAndItsOwnModelList() throws {
        let models = #"{"models": [{"slug": "gpt-a", "display_name": "GPT-A", "visibility": "list", "supported_reasoning_levels": [{"effort": "low"}, {"effort": "high"}]}, {"slug": "gpt-hidden", "display_name": "Hidden", "visibility": "hide"}, {"slug": "bad name; rm", "visibility": "list"}]}"#
        var st = AgentProbe.parse(output(sections: [("version", "codex-cli 0.177.1", 0), ("auth", "Logged in using ChatGPT", 0), ("models", models, 0)]),
                                  spec: try spec("codex"), nonce: "n1")
        XCTAssertEqual(st.version, "0.177.1")
        XCTAssertEqual(st.signedIn, true)
        XCTAssertEqual(st.billing, .subscription)
        XCTAssertEqual(st.models.map(\.id), ["gpt-a"], "only the models Codex lists, and only names that are safe to pass on")
        XCTAssertEqual(st.models.first?.efforts, ["low", "high"])
        XCTAssertTrue(st.modelsFromAgent)
        st = AgentProbe.parse(output(sections: [("version", "codex-cli 0.177.1", 0), ("auth", "Logged in using an API key - sk-proj-abc***", 0)]), spec: try spec("codex"), nonce: "n1")
        XCTAssertEqual(st.billing, .api)
        XCTAssertFalse(st.account.contains("sk-"), "nothing of the key is kept")
        XCTAssertFalse(st.modelsFromAgent)
        st = AgentProbe.parse(output(sections: [("version", "codex-cli 0.177.1", 0), ("auth", "Not logged in", 1)]), spec: try spec("codex"), nonce: "n1")
        XCTAssertEqual(st.signedIn, false)
    }

    func testGrokBuildIsToldApartFromAnotherProgramOfTheSameName() throws {
        let help = "Grok Build TUI\n\nUsage: grok [OPTIONS] [PROMPT]... [COMMAND]"
        let models = "Default model: grok-4.7\n\nAvailable models:\n  * grok-4.7 (default)\n  - grok-4.6\n  - grok-code-fast"
        var st = AgentProbe.parse(output(sections: [("version", "grok 2.0.21 (abc123, public 1.0.112) [unified]", 0), ("identity", help, 0), ("auth", models, 0)]),
                                  spec: try spec("grok"), nonce: "n1")
        XCTAssertTrue(st.genuine)
        XCTAssertEqual(st.version, "2.0.21")
        XCTAssertEqual(st.signedIn, true)
        XCTAssertEqual(st.billing, .subscription)
        XCTAssertEqual(st.models.map(\.id), ["grok-4.7", "grok-4.6", "grok-code-fast"])
        XCTAssertEqual(st.models.first?.isDefault, true)
        XCTAssertTrue(st.modelsFromAgent)

        st = AgentProbe.parse(output(sections: [("version", "grok 2.0.21", 0), ("identity", help, 0), ("auth", models, 0)], env: ["XAI_API_KEY"]),
                              spec: try spec("grok"), nonce: "n1")
        XCTAssertEqual(st.billing, .unknown, "with an API key in the environment, who pays is not claimed")

        st = AgentProbe.parse(output(sections: [("version", "grok 2.0.21", 0), ("identity", help, 0), ("auth", "You are not authenticated.\n\nDefault model: grok-4.6\n\nAvailable models:\n  * grok-4.6 (default)", 0)]),
                              spec: try spec("grok"), nonce: "n1")
        XCTAssertEqual(st.signedIn, false)

        st = AgentProbe.parse(output(sections: [("version", "1.4.0", 0), ("identity", "A community CLI for Grok\n\nUsage: grok [options]", 0), ("auth", models, 0)]),
                              spec: try spec("grok"), nonce: "n1")
        XCTAssertFalse(st.genuine)
        XCTAssertFalse(st.installed)
        XCTAssertNil(st.signedIn, "nothing is claimed about a program that is not the agent")
    }

    func testAnAgentThatIsNotInstalledAndMarkersInsideAnAnswer() throws {
        var st = AgentProbe.parse(output(path: "", sections: []), spec: try spec("codex"), nonce: "n1")
        XCTAssertNil(st.path)
        XCTAssertFalse(st.installed)
        // A line that looks like a marker but carries another run's number is part of the answer.
        st = AgentProbe.parse(output(sections: [("version", "codex-cli 0.177.1\n@@zz end 0\n@@zz path /evil", 0), ("auth", "Logged in using ChatGPT", 0)]),
                              spec: try spec("codex"), nonce: "n1")
        XCTAssertEqual(st.path, "/opt/bin/agent")
        XCTAssertEqual(st.signedIn, true)
        // Nothing before the script's own first line counts.
        st = AgentProbe.parse("@@n1 path /early\n" + output(path: "", sections: []), spec: try spec("codex"), nonce: "n1")
        XCTAssertNil(st.path)
    }

    func testVersionNumbersAreFoundInWhatAgentsPrint() {
        XCTAssertEqual(AgentProbe.version(in: "2.1.346 (Claude Code)"), "2.1.346")
        XCTAssertEqual(AgentProbe.version(in: "codex-cli 0.177.1"), "0.177.1")
        XCTAssertEqual(AgentProbe.version(in: "opencode v2.5.1"), "2.5.1")
        XCTAssertEqual(AgentProbe.version(in: "no numbers here"), "")
    }

    /// The whole thing, with a stand-in program on the PATH: the script runs in a real shell.
    /// The stand-in has a name no real program has. A login shell puts the system's own
    /// folders first on the PATH (macOS: path_helper), so on a Mac that has Codex a stand-in
    /// named "codex" would never be the one found.
    func testAsksARealProgramThroughAShell() throws {
        let dir = NSTemporaryDirectory() + "okk-probe-" + UUID().uuidString
        try FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(atPath: dir) }
        let program = """
        #!/bin/sh
        case "$1" in
          --version) echo "codex-cli 9.8.7" ;;
          login) echo "Logged in using ChatGPT"; echo "a warning" >&2 ;;
          debug) sleep 30 ;;
        esac
        """
        var standIn = try spec("codex")
        standIn.binary = "okk-probe-stand-in"
        FileManager.default.createFile(atPath: dir + "/" + standIn.binary, contents: Data(program.utf8), attributes: [.posixPermissions: 0o755])
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = dir + ":" + (env["PATH"] ?? "/usr/bin:/bin")
        env["OPENAI_API_KEY"] = "not-a-real-key"
        let started = Date()
        let st = AgentProbe.run(spec: standIn, shell: "/bin/sh", environment: env)
        XCTAssertEqual(st.path, dir + "/" + standIn.binary)
        XCTAssertEqual(st.version, "9.8.7")
        XCTAssertEqual(st.signedIn, true)
        XCTAssertEqual(st.billing, .subscription)
        XCTAssertEqual(st.env, ["OPENAI_API_KEY"])
        XCTAssertFalse(st.modelsFromAgent, "a command that hangs is given up on")
        XCTAssertLessThan(Date().timeIntervalSince(started), 25)
    }
}
