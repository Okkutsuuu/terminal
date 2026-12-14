import XCTest
@testable import OkkutsuCore

/// The bundled catalog (config/agents.json) and the command lines built from it.
final class AgentCatalogTests: XCTestCase {
    static let capabilityKeys: Set<String> = [
        "authentication", "accountSelection", "models", "reasoning", "sessionCreate", "sessionRestore", "modelSwitch", "agentSwitch",
        "permissions", "attachments", "streaming", "lifecycle", "usage", "cancel", "recovery",
    ]

    static func bundled() throws -> AgentCatalog {
        let app = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        return try AgentCatalog.decode(Data(contentsOf: app.appendingPathComponent("config/agents.json")))
    }

    func testTheBundledCatalogReadsAndEveryAgentHasItsOwnIdAndStatusName() throws {
        let c = try Self.bundled()
        XCTAssertEqual(c.specs.map(\.id), ["claude", "codex", "grok", "opencode"])
        XCTAssertEqual(Set(c.specs.map(\.statusApp)).count, c.specs.count)
        XCTAssertEqual(Set(c.specs.map(\.binary)).count, c.specs.count)
        XCTAssertEqual(c.spec(statusApp: "grok")?.name, "Grok Build")
        XCTAssertEqual(c.spec(binary: "claude")?.id, "claude")
        XCTAssertFalse(c.checked.isEmpty, "the catalog says when it was checked")
    }

    func testEveryModeAnAgentOffersDeclaresEveryCapability() throws {
        for spec in try Self.bundled().specs {
            XCTAssertEqual(Set(spec.capabilities["native"]?.keys.map { $0 } ?? []), Self.capabilityKeys, "\(spec.id) native")
            XCTAssertEqual(spec.capabilities["unified"] != nil, spec.unified != nil, "\(spec.id): Unified is declared exactly where it is offered")
            if spec.unified == nil { XCTAssertFalse(spec.unifiedWhy.isEmpty, "\(spec.id) says why Unified Mode is not offered") }
            for (mode, caps) in spec.capabilities {
                XCTAssertEqual(Set(caps.keys), Self.capabilityKeys, "\(spec.id) \(mode)")
                for (key, value) in caps {
                    XCTAssertEqual(value.count, 2, "\(spec.id) \(mode) \(key)")
                    XCTAssertTrue(["yes", "partial", "no"].contains(value.first ?? ""), "\(spec.id) \(mode) \(key)")
                    if value.first != "yes" { XCTAssertFalse(value.last?.isEmpty ?? true, "\(spec.id) \(mode) \(key) says what the limit is") }
                }
            }
        }
    }

    func testAControlIsOnlyDeclaredWhereTheAgentHasAFlagForIt() throws {
        for spec in try Self.bundled().specs {
            let native = spec.capabilities["native"] ?? [:]
            if spec.native.effort == nil { XCTAssertEqual(native["reasoning"]?.first, "no", spec.id) }
            if spec.native.model == nil { XCTAssertEqual(native["models"]?.first, "no", spec.id) }
            if spec.native.resumeLast == nil { XCTAssertEqual(native["sessionRestore"]?.first, "no", spec.id) }
            if spec.native.effort == nil { XCTAssertTrue(spec.efforts.isEmpty, spec.id) }
        }
    }

    func testOnlyGrokBuildIsOfferedInUnifiedMode() throws {
        // PROVIDERS.md: Anthropic's and OpenAI's terms keep Claude Code and Codex in Native Mode.
        XCTAssertEqual(try Self.bundled().specs.filter { $0.unified != nil }.map(\.id), ["grok"])
        XCTAssertEqual(try Self.bundled().spec("grok")?.unified?.args, ["agent", "stdio"])
    }

    func testNativeArgumentsCarryTheChoiceInTheAgentsOwnWords() throws {
        let c = try Self.bundled()
        let claude = try XCTUnwrap(c.spec("claude")), codex = try XCTUnwrap(c.spec("codex")), grok = try XCTUnwrap(c.spec("grok"))
        XCTAssertEqual(AgentCatalog.nativeArguments(for: claude, choice: .init()).args, [])
        XCTAssertEqual(AgentCatalog.nativeArguments(for: claude, choice: .init(model: "opus", effort: "xhigh", sessionID: "abc-1", prompt: "Read HANDOFF")).args,
                       ["--session-id", "abc-1", "--model", "opus", "--effort", "xhigh", "Read HANDOFF"])
        XCTAssertEqual(AgentCatalog.nativeArguments(for: claude, choice: .init(resume: .session("abc-1"))).args, ["--resume", "abc-1"])
        XCTAssertEqual(AgentCatalog.nativeArguments(for: claude, choice: .init(resume: .last)).args, ["--continue"])
        XCTAssertEqual(AgentCatalog.nativeArguments(for: codex, choice: .init(model: "gpt-x", effort: "high")).args,
                       ["-m", "gpt-x", "-c", "model_reasoning_effort=high"])
        XCTAssertEqual(AgentCatalog.nativeArguments(for: codex, choice: .init(model: "gpt-x", resume: .last)).args, ["resume", "--last", "-m", "gpt-x"])
        XCTAssertEqual(AgentCatalog.nativeArguments(for: codex, choice: .init(sessionID: "abc")).args, [], "Codex takes no session id")
        XCTAssertEqual(AgentCatalog.nativeArguments(for: grok, choice: .init(model: "grok-4.7", effort: "low")).args,
                       ["-m", "grok-4.7", "--reasoning-effort", "low"])
    }

    func testAChoiceTheAgentHasNoFlagForIsDroppedAndSaid() throws {
        let opencode = try XCTUnwrap(Self.bundled().spec("opencode"))
        let r = AgentCatalog.nativeArguments(for: opencode, choice: .init(model: "x", effort: "high", resume: .last, prompt: "hello"))
        XCTAssertEqual(r.args, [])
        XCTAssertEqual(Set(r.dropped), ["model", "effort", "resume", "prompt"])
    }

    func testATypedModelNameCannotBecomeAFlagOrACommand() throws {
        let claude = try XCTUnwrap(Self.bundled().spec("claude"))
        for bad in ["--dangerously-skip-permissions", "opus; rm -rf ~", "a b", "$(id)", "`id`", "x\ny", "", String(repeating: "a", count: 121), "modèle"] {
            XCTAssertFalse(AgentCatalog.validModel(bad), bad)
            let r = AgentCatalog.nativeArguments(for: claude, choice: .init(model: bad, effort: bad))
            XCTAssertEqual(r.args, [], bad)
        }
        for good in ["opus", "claude-fable-5-2", "gpt-6.3-astra", "openrouter/x-ai/grok:free", "sonnet[1m]"] { XCTAssertTrue(AgentCatalog.validModel(good), good) }
        XCTAssertFalse(AgentCatalog.validSessionID("--last"))
        XCTAssertFalse(AgentCatalog.validSessionID("a b"))
        XCTAssertTrue(AgentCatalog.validSessionID("0b0e3f6e-8a64-4a7b-9c9e-2c2f0a3d7c11"))
    }

    func testTheCommandLineQuotesEveryWord() {
        XCTAssertEqual(AgentCatalog.command(executable: "/opt/my bin/claude", arguments: ["--model", "opus", "It's a \"test\"; rm -rf $HOME"]),
                       "'/opt/my bin/claude' '--model' 'opus' 'It'\\''s a \"test\"; rm -rf $HOME'")
    }

    func testAgentsAreFoundByTheirProgramNameOnThePath() throws {
        let dir = NSTemporaryDirectory() + "okk-agents-" + UUID().uuidString
        try FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(atPath: dir) }
        FileManager.default.createFile(atPath: dir + "/grok", contents: Data("#!/bin/sh\n".utf8), attributes: [.posixPermissions: 0o755])
        FileManager.default.createFile(atPath: dir + "/codex", contents: Data(), attributes: [.posixPermissions: 0o644])
        XCTAssertEqual(try Self.bundled().detect(path: "/nonexistent:" + dir), ["grok": dir + "/grok"], "a file that cannot be run is not an agent")
    }
}
