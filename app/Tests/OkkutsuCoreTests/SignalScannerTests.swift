import XCTest
@testable import OkkutsuCore

final class SignalScannerTests: XCTestCase {
    private func scan(_ chunks: [String]) -> (signals: [SignalScanner.Signal], replies: [String]) {
        var s = SignalScanner(), signals = [SignalScanner.Signal](), replies = [String]()
        for c in chunks {
            let r = s.feed(Data(c.utf8))
            signals += r.signals
            if let d = r.reply { replies.append(String(decoding: d, as: UTF8.self)) }
        }
        return (signals, replies)
    }

    func testStatusWithBase64Message() {
        let msg = Data("Run npm test?".utf8).base64EncodedString()
        let r = scan(["\u{1b}]7501;state=blocked:app=codex:kind=permission:msg=\(msg)\u{07}"])
        XCTAssertEqual(r.signals, [.status(["state": "blocked", "app": "codex", "kind": "permission", "msg": "Run npm test?"])])
    }

    func testSequenceSplitAcrossChunks() {
        let r = scan(["out\u{1b}]75", "01;state=wor", "king\u{1b}", "\\more"])
        XCTAssertEqual(r.signals, [.status(["state": "working"])])
    }

    func testCapabilityQueryIsAnsweredWithTheSameTerminator() {
        XCTAssertEqual(scan(["\u{1b}]7501;?\u{07}"]).replies, ["\u{1b}]7501;?\u{07}"])
        XCTAssertEqual(scan(["\u{1b}]7501;?\u{1b}\\"]).replies, ["\u{1b}]7501;?\u{1b}\\"])
    }

    func testNotificationsTitlesAndBell() {
        let r = scan(["\u{1b}]9;Build finished\u{07}", "\u{1b}]777;notify;Codex;Done\u{07}", "\u{1b}]2;my title\u{07}", "\u{07}"])
        XCTAssertEqual(r.signals, [.notify(code: 9, body: "Build finished"), .notify(code: 777, body: "Codex: Done"), .title("my title"), .bell])
    }

    func testProgressReportIsNotANotification() {
        XCTAssertEqual(scan(["\u{1b}]9;4;1;50\u{07}"]).signals, [])
    }

    func testBelInsideASequenceEndsItInsteadOfRinging() {
        XCTAssertEqual(scan(["\u{1b}]0;title\u{07}"]).signals, [.title("title")])
    }

    func testCancelAbortsASequence() {
        XCTAssertEqual(scan(["\u{1b}]7501;state=working\u{18}\u{07}"]).signals, [.bell])
    }

    func testAnOverlongSequenceIsSkippedWholeAndTheNextOneIsRead() {
        let long = String(repeating: "a", count: SignalScanner.maxSequence * 2)
        // Cut short, the first title would be read as if it were complete. It is dropped instead.
        let r = scan(["\u{1b}]2;\(long)\u{07}", "\u{1b}]2;short\u{07}"])
        XCTAssertEqual(r.signals, [.title("short")])
        // The same for a status report whose message would be cut in the middle.
        let msg = String(repeating: "QUJD", count: SignalScanner.maxSequence)
        XCTAssertEqual(scan(["\u{1b}]7501;state=blocked:msg=\(msg)\u{1b}\\"]).signals, [])
    }
}

final class PresenceTests: XCTestCase {
    func testBlockedRaisesANoticeAndWorkingClearsIt() {
        var m = PresenceMachine()
        m.handle(.status(["state": "blocked", "app": "claude", "kind": "permission", "msg": "Bash: rm -rf build"]))
        XCTAssertEqual(m.presence.state, .needs)
        XCTAssertTrue(m.presence.notice)
        XCTAssertEqual(m.presence.reason, "Wants to run a command")
        XCTAssertEqual(m.presence.agent, "claude")
        m.handle(.status(["state": "working"]))
        XCTAssertEqual(m.presence.state, .working)
        XCTAssertFalse(m.presence.notice)
    }

    func testTouchDismissesTheNoticeButNotTheWaitingAgent() {
        var m = PresenceMachine()
        m.handle(.status(["state": "blocked", "kind": "question"]))
        m.touched()
        XCTAssertFalse(m.presence.notice)
        XCTAssertEqual(m.presence.state, .needs)
        // The same request again does not bring the notice back.
        m.handle(.status(["state": "blocked", "kind": "question"]))
        XCTAssertFalse(m.presence.notice)
    }

    func testBellIsIgnoredWhileTheProgramReportsItsOwnStatus() {
        var m = PresenceMachine()
        m.handle(.status(["state": "working"]))
        m.handle(.bell)
        XCTAssertEqual(m.presence.state, .working)
    }

    func testBellIsIgnoredInTheFocusedSession() {
        var m = PresenceMachine()
        m.setFocused(true)
        m.handle(.bell)
        XCTAssertEqual(m.presence.state, .idle)
    }

    func testFinishedClearsWhenFocused() {
        var m = PresenceMachine()
        m.handle(.status(["state": "done"]))
        XCTAssertEqual(m.presence.state, .done)
        m.setFocused(true)
        XCTAssertEqual(m.presence.state, .idle)
    }

    func testQuietCauseChangesStateWithoutANotice() {
        var m = PresenceMachine(speaking: [.permission])
        m.handle(.status(["state": "error"]))
        XCTAssertEqual(m.presence.state, .needs)
        XCTAssertFalse(m.presence.notice)
    }

    func testClearForgetsTheAgent() {
        var m = PresenceMachine()
        m.handle(.status(["state": "working", "app": "codex"]))
        m.handle(.status(["state": "clear"]))
        XCTAssertNil(m.presence.agent)
        XCTAssertFalse(m.presence.reporting)
    }
}
