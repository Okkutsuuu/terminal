import XCTest
@testable import OkkutsuCore

final class PTYSessionTests: XCTestCase {
    private func spawn(_ script: String, replay: Int = ReplayBuffer.defaultCapacity) -> PTYSession? {
        PTYSession(id: 1, path: "/bin/sh", argv: ["sh", "-c", script], env: ["PATH": "/usr/bin:/bin", "TERM": "xterm-256color"],
                   cwd: NSTemporaryDirectory(), cols: 80, rows: 24, replayCapacity: replay)
    }

    private func text(_ d: Data) -> String { String(decoding: d, as: UTF8.self) }

    /// Runs the main run loop until `condition` holds or `timeout` passes.
    @discardableResult
    private func waitUntil(_ timeout: TimeInterval = 10, _ condition: () -> Bool) -> Bool {
        let end = Date().addingTimeInterval(timeout)
        while !condition() && Date() < end { RunLoop.main.run(until: Date().addingTimeInterval(0.02)) }
        return condition()
    }

    func testTheLastOutputArrivesBeforeTheExitIsReported() {
        guard let s = spawn("printf 'first\\n'; printf 'last-line'; exit 3") else { return XCTFail("spawn failed") }
        var out = Data(), code: Int32?, outputAtExit = ""
        s.onData = { [weak s] d in out.append(d); s?.consumed(d.count) }
        s.onExit = { c in code = c; outputAtExit = String(decoding: out, as: UTF8.self) }
        XCTAssertTrue(waitUntil { code != nil })
        XCTAssertEqual(code, 3)
        XCTAssertTrue(outputAtExit.contains("first"))
        XCTAssertTrue(outputAtExit.contains("last-line"), outputAtExit)
        XCTAssertTrue(s.exited)
    }

    func testAShellThatLeavesSomethingRunningStillReportsItsExit() {
        guard let s = spawn("sleep 5 & echo started") else { return XCTFail("spawn failed") }
        var code: Int32?
        s.onData = { [weak s] d in s?.consumed(d.count) }
        s.onExit = { code = $0 }
        XCTAssertTrue(waitUntil(3) { code != nil }, "the exit must not wait for the background job")
        XCTAssertEqual(code, 0)
    }

    func testWritesReachTheProgramAndNothingBreaksAfterTheEnd() {
        guard let s = spawn("read line; echo got-$line") else { return XCTFail("spawn failed") }
        var out = Data(), code: Int32?
        s.onData = { [weak s] d in out.append(d); s?.consumed(d.count) }
        s.onExit = { code = $0 }
        s.write(Data("ping\n".utf8))
        XCTAssertTrue(waitUntil { self.text(out).contains("got-ping") })
        XCTAssertTrue(waitUntil { code != nil })
        // The terminal is closed now. None of this may crash, block or touch another descriptor.
        s.write(Data("late".utf8))
        s.resize(cols: 100, rows: 30)
        s.redraw()
        s.hangUp()
        XCTAssertEqual(s.foregroundGroup, -1)
        XCTAssertTrue(s.foregroundIsShell)
        XCTAssertNil(s.foregroundProgram)
        XCTAssertNil(s.currentDirectory)
        waitUntil(0.2) { false }
    }

    func testReadingStopsWhileOutputIsNotConsumedAndStartsAgainAfter() {
        guard let s = spawn("yes 0123456789012345678901234567890123456789") else { return XCTFail("spawn failed") }
        var received = 0, code: Int32?
        s.onData = { received += $0.count }
        s.onExit = { code = $0 }
        // Nothing is consumed, so reading has to stop at the high mark.
        XCTAssertTrue(waitUntil { s.flow.pauses > 0 }, "reading was never held back")
        waitUntil(0.4) { false }
        let held = received
        XCTAssertGreaterThanOrEqual(held, PTYSession.highWater)
        XCTAssertLessThanOrEqual(held, PTYSession.highWater + 65536)
        waitUntil(0.4) { false }
        XCTAssertEqual(received, held, "more was read while the consumer was behind")
        XCTAssertEqual(s.flow.waiting, held)
        // Consuming it lets the reading go on.
        s.consumed(held)
        XCTAssertTrue(waitUntil { received > held })
        s.hangUp()
        XCTAssertTrue(waitUntil { code != nil })
    }

    func testReplayGivesRecentOutputOnceAndNewOutputStillArrives() {
        guard let s = spawn("printf 'one\\n'; read x; printf 'two\\n'; read y") else { return XCTFail("spawn failed") }
        var out = Data(), code: Int32?
        s.onData = { [weak s] d in out.append(d); s?.consumed(d.count) }
        s.onExit = { code = $0 }
        XCTAssertTrue(waitUntil { self.text(out).contains("one") })
        XCTAssertTrue(text(s.replay()).contains("one"))
        out.removeAll()
        s.write(Data("\n".utf8))
        XCTAssertTrue(waitUntil { self.text(out).contains("two") })
        XCTAssertFalse(text(out).contains("one"))
        let again = text(s.replay())
        XCTAssertTrue(again.contains("one") && again.contains("two"))
        s.hangUp()
        XCTAssertTrue(waitUntil { code != nil })
    }

    func testReplayAfterAFloodStartsCleanAndKeepsTheModes() {
        // Bracketed paste is switched on, then far more is written than the replay keeps.
        guard let s = spawn("printf '\\033[?2004h'; i=0; while [ $i -lt 400 ]; do printf '%s\\n' 'abcdefghijklmnopqrstuvwxyz0123456789'; i=$((i+1)); done; printf 'END\\n'; read x",
                            replay: 4096) else { return XCTFail("spawn failed") }
        var out = Data(), code: Int32?
        s.onData = { [weak s] d in out.append(d); s?.consumed(d.count) }
        s.onExit = { code = $0 }
        XCTAssertTrue(waitUntil { self.text(out).contains("END") })
        let replay = text(s.replay())
        XCTAssertTrue(replay.hasPrefix("\u{1b}[?2004h"), String(replay.prefix(40)))
        XCTAssertTrue(replay.contains("END"))
        XCTAssertLessThanOrEqual(replay.utf8.count, 4096 + 16)
        s.hangUp()
        XCTAssertTrue(waitUntil { code != nil })
    }

    func testAShellThatIgnoresTheHangUpIsEndedAfterTheGracePeriod() {
        guard let s = spawn("trap '' HUP; echo ready; while :; do sleep 1; done") else { return XCTFail("spawn failed") }
        var out = Data(), code: Int32?
        s.onData = { [weak s] d in out.append(d); s?.consumed(d.count) }
        s.onExit = { code = $0 }
        XCTAssertTrue(waitUntil { self.text(out).contains("ready") })
        let t0 = Date()
        s.hangUp()
        XCTAssertTrue(waitUntil(6) { code != nil }, "the shell was never ended")
        XCTAssertEqual(code, -9)
        XCTAssertGreaterThan(Date().timeIntervalSince(t0), 1.5)
    }

    func testResizeReachesTheProgram() {
        guard let s = spawn("stty size; read x; stty size; read y") else { return XCTFail("spawn failed") }
        var out = Data(), code: Int32?
        s.onData = { [weak s] d in out.append(d); s?.consumed(d.count) }
        s.onExit = { code = $0 }
        XCTAssertTrue(waitUntil { self.text(out).contains("24 80") })
        s.resize(cols: 120, rows: 40)
        XCTAssertEqual(s.size.cols, 120)
        s.write(Data("\n".utf8))
        XCTAssertTrue(waitUntil { self.text(out).contains("40 120") })
        s.hangUp()
        XCTAssertTrue(waitUntil { code != nil })
    }

    /// The self-test measures what the app costs with this. It has to count real time: about a
    /// fifth of a second of work must read as that, not as a thousandth or a thousand of it.
    func testProcessorTimeOfAProcessIsCountedInMilliseconds() {
        guard let before = PTYSession.processorMilliseconds(of: getpid()) else { return XCTFail("no reading for this process") }
        XCTAssertGreaterThan(before, 0)
        let t0 = Date()
        var x = 0.0
        while Date().timeIntervalSince(t0) < 0.2 { for i in 0..<10_000 { x += Double(i).squareRoot() } }
        guard let after = PTYSession.processorMilliseconds(of: getpid()) else { return XCTFail("no second reading") }
        XCTAssertGreaterThan(x, 0)
        XCTAssertGreaterThan(after - before, 50)
        XCTAssertLessThan(after - before, 1500)
        XCTAssertNil(PTYSession.processorMilliseconds(of: -1))
    }
}
