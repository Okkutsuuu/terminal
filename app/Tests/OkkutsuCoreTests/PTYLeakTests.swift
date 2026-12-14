import XCTest
@testable import OkkutsuCore

/// Every session holds one descriptor for its terminal and must give it back when it ends,
/// whichever comes first: the process ending or the terminal reaching its end.
final class PTYLeakTests: XCTestCase {
    private func openDescriptors() -> Int {
        (try? FileManager.default.contentsOfDirectory(atPath: "/dev/fd").count) ?? -1
    }

    private func runSessions(_ n: Int) {
        var sessions = [Int: PTYSession]()
        let all = expectation(description: "all exited")
        all.expectedFulfillmentCount = n
        for i in 0..<n {
            // Every other shell leaves something running that keeps the terminal open after the
            // shell has gone, so the terminal never reports its end.
            let script = i % 2 == 0 ? "echo hi" : "sleep 3 & echo hi"
            guard let s = PTYSession(id: i, path: "/bin/sh", argv: ["sh", "-c", script], env: ["PATH": "/usr/bin:/bin"],
                                     cwd: nil, cols: 80, rows: 24) else { XCTFail("spawn failed"); all.fulfill(); continue }
            s.onExit = { _ in sessions[i] = nil; all.fulfill() }
            sessions[i] = s
        }
        wait(for: [all], timeout: 30)
        XCTAssertTrue(sessions.isEmpty)
    }

    private func settle(_ seconds: TimeInterval) {
        let done = expectation(description: "settled")
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { done.fulfill() }
        wait(for: [done], timeout: seconds + 5)
    }

    func testEndedSessionsLeaveNoDescriptorsBehind() {
        runSessions(2)          // anything opened once on first use is in the baseline
        settle(1)
        let before = openDescriptors()
        runSessions(40)
        settle(1)               // descriptors are closed off the main queue
        XCTAssertEqual(openDescriptors(), before, "descriptors left open after 40 sessions ended")
    }
}
