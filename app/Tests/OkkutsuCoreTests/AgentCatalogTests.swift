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

    func testATypedFirstMessageIsThePersonsWordsWithoutWhatCannotBeTyped() throws {
        XCTAssertEqual(AgentCatalog.typedFirstMessage("  fix the build\n"), "fix the build")
        XCTAssertEqual(AgentCatalog.typedFirstMessage("one\r\ntwo\rthree\tfour"), "one\ntwo\nthree\tfour")
        // What a terminal would read as keys is not carried: an escape, a bell, a delete.
        XCTAssertEqual(AgentCatalog.typedFirstMessage("a\u{1B}[31mb\u{07}c\u{7F}"), "a[31mbc")
        // Nor what is read but not seen, which could hide words or turn a sentence around.
        XCTAssertEqual(AgentCatalog.typedFirstMessage("pay\u{202E}load\u{200B}!\u{FEFF}"), "payload!")
        XCTAssertEqual(AgentCatalog.typedFirstMessage("line\u{2028}next"), "line\nnext")
        XCTAssertNil(AgentCatalog.typedFirstMessage(" \n\t\u{200B} "))
        XCTAssertNil(AgentCatalog.typedFirstMessage(""))
        XCTAssertEqual(AgentCatalog.typedFirstMessage(String(repeating: "x", count: 40_000))?.count, AgentCatalog.typedFirstMessageMax)
        // Words in other scripts, and what joins an emoji, are the person's words too.
        XCTAssertEqual(AgentCatalog.typedFirstMessage("arregla la compilaci\u{F3}n \u{1F469}\u{200D}\u{1F4BB}"), "arregla la compilaci\u{F3}n \u{1F469}\u{200D}\u{1F4BB}")
    }

    func testATypedFirstMessageGoesTheWayAHandoffDoesOrIsSaidToBeDropped() throws {
        let c = try Self.bundled()
        let claude = try XCTUnwrap(c.spec("claude")), opencode = try XCTUnwrap(c.spec("opencode"))
        let typed = AgentCatalog.nativeArguments(for: claude, choice: .init(sessionID: "abc-1", prompt: AgentCatalog.typedFirstMessage("fix it\nthen run the tests")))
        XCTAssertEqual(typed.first, "fix it\nthen run the tests")
        XCTAssertEqual(typed.args, ["--session-id", "abc-1"], "the words are not among the flags")
        XCTAssertEqual(typed.dropped, [])
        // Words an agent would read as one of its options are not passed, and that is said.
        let dash = AgentCatalog.nativeArguments(for: claude, choice: .init(prompt: AgentCatalog.typedFirstMessage("  --dangerously-skip-permissions")))
        XCTAssertNil(dash.first)
        XCTAssertEqual(dash.dropped, ["prompt"])
        // An agent with no place for a first message is started without one, and that is said.
        let none = AgentCatalog.nativeArguments(for: opencode, choice: .init(prompt: AgentCatalog.typedFirstMessage("fix it")))
        XCTAssertNil(none.first)
        XCTAssertEqual(none.dropped, ["prompt"])
        // The command the shell reads is the same fixed text whatever was typed (D-037).
        let line = AgentCatalog.command(executable: "/x/claude", arguments: typed.args, shell: "/bin/zsh", firstMessageIn: "OKKUTSU_FIRST_MESSAGE")
        XCTAssertFalse(line.contains("fix it"))
        XCTAssertFalse(line.contains("run the tests"))
    }

    func testNativeArgumentsCarryTheChoiceInTheAgentsOwnWords() throws {
        let c = try Self.bundled()
        let claude = try XCTUnwrap(c.spec("claude")), codex = try XCTUnwrap(c.spec("codex")), grok = try XCTUnwrap(c.spec("grok"))
        XCTAssertEqual(AgentCatalog.nativeArguments(for: claude, choice: .init()).args, [])
        let withFirst = AgentCatalog.nativeArguments(for: claude, choice: .init(model: "opus", effort: "xhigh", sessionID: "abc-1", prompt: "Read HANDOFF"))
        XCTAssertEqual(withFirst.args, ["--session-id", "abc-1", "--model", "opus", "--effort", "xhigh"], "a first message is not among the flags")
        XCTAssertEqual(withFirst.first, "Read HANDOFF")
        XCTAssertEqual(withFirst.dropped, [])
        XCTAssertNil(AgentCatalog.nativeArguments(for: claude, choice: .init(model: "opus")).first)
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
        XCTAssertNil(r.first)
        XCTAssertEqual(Set(r.dropped), ["model", "effort", "resume", "prompt"])
    }

    func testAFirstMessageTheAgentWouldReadAsAnOptionIsNotPassed() throws {
        let claude = try XCTUnwrap(Self.bundled().spec("claude"))
        for bad in ["--dangerously-skip-permissions", "-p do it", "cut \u{0} short"] {
            let r = AgentCatalog.nativeArguments(for: claude, choice: .init(prompt: bad))
            XCTAssertNil(r.first, bad)
            XCTAssertEqual(r.dropped, ["prompt"], bad)
            XCTAssertEqual(r.args, [], bad)
        }
        XCTAssertEqual(AgentCatalog.nativeArguments(for: claude, choice: .init(prompt: "a - in the middle, and --this")).first, "a - in the middle, and --this")
        XCTAssertNil(AgentCatalog.nativeArguments(for: claude, choice: .init(prompt: "")).first)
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

    func testEveryWordIsQuotedTheWayTheShellThatReadsItDoes() {
        // fish reads a backslash inside single quotes; the POSIX shells read nothing there.
        XCTAssertEqual(ShellEnvironment.quote("it's a \\ b", for: "/opt/homebrew/bin/fish"), "'it\\'s a \\\\ b'")
        XCTAssertEqual(ShellEnvironment.quote("it's a \\ b", for: "/bin/zsh"), "'it'\\''s a \\ b'")
        XCTAssertEqual(AgentCatalog.command(executable: "/opt/my bin/grok", arguments: ["-m", "it's"], shell: "/usr/local/bin/fish"), "'/opt/my bin/grok' '-m' 'it\\'s'")
        for shell in ["/bin/zsh", "/bin/bash", "/bin/sh", "/bin/dash", "/bin/ksh", "/opt/homebrew/bin/fish"] { XCTAssertTrue(ShellEnvironment.takesFirstMessage(shell: shell), shell) }
        // A shell whose command line Okkutsu is not sure how to write gets no first message.
        for shell in ["/opt/homebrew/bin/nu", "/bin/tcsh", "/bin/csh", "/usr/local/bin/xonsh", "/opt/homebrew/bin/elvish"] { XCTAssertFalse(ShellEnvironment.takesFirstMessage(shell: shell), shell) }
    }

    func testAFirstMessageIsNeverOnTheCommandLine() {
        let key = ShellEnvironment.firstMessageKey
        XCTAssertEqual(key, "OKKUTSU_FIRST_MESSAGE")
        let line = AgentCatalog.command(executable: "/opt/bin/claude", arguments: ["--model", "opus"], shell: "/bin/zsh", firstMessageIn: key)
        XCTAssertEqual(line, "'/bin/sh' '-c' 'p=$OKKUTSU_FIRST_MESSAGE; unset OKKUTSU_FIRST_MESSAGE; exec \"$0\" \"$@\" \"$p\"' '/opt/bin/claude' '--model' 'opus'")
        // The same words whatever the shell: the fixed part holds nothing two shells read differently.
        XCTAssertEqual(AgentCatalog.command(executable: "/opt/bin/claude", arguments: ["--model", "opus"], shell: "/opt/homebrew/bin/fish", firstMessageIn: key), line)
        XCTAssertEqual(ShellEnvironment.argv(shell: "/bin/zsh", command: line, clearing: key),
                       ["-zsh", "-i", "-c", line + "; exec /usr/bin/env -u OKKUTSU_FIRST_MESSAGE '/bin/zsh' -l"], "the shell that stays open does not carry the message on")
        XCTAssertEqual(ShellEnvironment.argv(shell: "/bin/zsh", command: "x"), ["-zsh", "-i", "-c", "x; exec '/bin/zsh' -l"])
        XCTAssertEqual(ShellEnvironment.argv(shell: "/bin/zsh", command: nil, clearing: key), ["-zsh"])
        XCTAssertNil(ShellEnvironment.make(sessionID: 1, base: [key: "left over", "HOME": "/nowhere"])[key], "a message is never inherited from wherever Okkutsu was started")
    }

    /// The first-message start run for real: a stand-in for an agent writes down what it was
    /// started with. The text arrives whole as one argument, nothing in it is run, and the agent
    /// does not find it in its environment.
    func testAFirstMessageArrivesWholeThroughEveryShellAndNothingInItIsRun() throws {
        let dir = NSTemporaryDirectory() + "okk-first-" + UUID().uuidString
        try FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(atPath: dir) }
        let agent = dir + "/agent it's.sh"
        let script = ["#!/bin/sh", "out=\"$(dirname \"$0\")/out\"", ": > \"$out\"", "for a in \"$@\"; do printf '%s\\0' \"$a\" >> \"$out\"; done",
                      "printf '%s' \"${OKKUTSU_FIRST_MESSAGE-unset}\" > \"$out.env\"", ""].joined(separator: "\n")
        try script.write(toFile: agent, atomically: true, encoding: .utf8)
        try FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: agent)
        let hostile = [
            "plain words", "it's \"quoted\" and `ticked` $(touch \(dir)/ran) $HOME ; rm -rf x & | > <", "line one\nline two\n", "ends with a backslash \\",
            "日本語 and émoji 🎉", " leading and trailing spaces  ", "*  ?  [a-z] ~ # ! {a,b}", "%s %d \\n \\0 -n -e", "() { :; }; touch \(dir)/ran",
        ]
        let key = ShellEnvironment.firstMessageKey
        var tried = 0
        for shell in ["/bin/zsh", "/bin/bash", "/bin/sh", "/bin/dash", "/bin/ksh", "/opt/homebrew/bin/fish", "/usr/local/bin/fish"] {
            guard FileManager.default.isExecutableFile(atPath: shell) else { continue }
            tried += 1
            for text in hostile {
                let line = AgentCatalog.command(executable: agent, arguments: ["--flag", "va lue"], shell: shell, firstMessageIn: key)
                let p = Process()
                p.executableURL = URL(fileURLWithPath: shell)
                p.arguments = ["-c", line]
                p.environment = ["PATH": "/usr/bin:/bin", key: text]
                p.standardInput = FileHandle.nullDevice
                p.standardOutput = FileHandle.nullDevice
                p.standardError = FileHandle.nullDevice
                try p.run()
                p.waitUntilExit()
                XCTAssertEqual(p.terminationStatus, 0, "\(shell): \(text)")
                let out = try Data(contentsOf: URL(fileURLWithPath: dir + "/out"))
                let words = out.split(separator: 0, omittingEmptySubsequences: false).dropLast().map { String(decoding: $0, as: UTF8.self) }
                XCTAssertEqual(words, ["--flag", "va lue", text], shell)
                XCTAssertEqual(try String(contentsOfFile: dir + "/out.env", encoding: .utf8), "unset", "\(shell): the agent does not find the message in its environment")
                XCTAssertFalse(FileManager.default.fileExists(atPath: dir + "/ran"), "\(shell): nothing in a message is run")
            }
        }
        XCTAssertGreaterThanOrEqual(tried, 2, "at least the shells every Mac has")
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
