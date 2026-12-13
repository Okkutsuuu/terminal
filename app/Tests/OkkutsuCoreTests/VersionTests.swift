import XCTest
@testable import OkkutsuCore

final class VersionTests: XCTestCase {
    /// The version is written in two places: the bundle's (config/branding.json) and the one
    /// sessions are told (TERM_PROGRAM_VERSION). They have to agree.
    func testTheVersionSessionsSeeIsTheBundleVersion() throws {
        let app = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let data = try Data(contentsOf: app.appendingPathComponent("config/branding.json"))
        let branding = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        XCTAssertEqual(branding["version"] as? String, ShellEnvironment.version)
    }

    func testEveryAgentHasItsOwnIdAndStatusName() {
        XCTAssertEqual(Set(AgentCatalog.all.map(\.id)).count, AgentCatalog.all.count)
        XCTAssertEqual(Set(AgentCatalog.all.map(\.statusApp)).count, AgentCatalog.all.count)
        XCTAssertEqual(AgentCatalog.spec(statusApp: "grok")?.name, "Grok Build")
        XCTAssertEqual(AgentCatalog.command(for: AgentCatalog.spec("grok")!, executable: "/opt/bin/grok", resume: true), "'/opt/bin/grok' --continue")
    }
}
