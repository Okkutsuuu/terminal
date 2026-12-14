import Foundation

/// The git commands of orchestration that change something (ORCHESTRATION.md, D-048). Reading a
/// repository stays in `Git.read`; this is the separately reviewed path beside it.
///
/// What it may do, and nothing else: make a working copy (a worktree on a new branch named
/// `okkutsu/<run>/<task>`), commit what is in one to that branch, stage such a branch's changes
/// in the project's folder without committing, remove a working copy that holds nothing
/// uncommitted, and delete such a branch. Every name and path is made by Okkutsu. Nothing here
/// takes a word from an agent, pushes, fetches, resets, rebases, forces, or commits to a branch
/// that is not Okkutsu's own. A repository's hooks never run (`Git.guards`), and filter
/// programs that only the repository names stay off, as when reading (D-033).
public enum GitWork {
    public struct Failure: Error, Equatable, Sendable {
        /// Why, in Okkutsu's words or in git's own. Not yet filtered for the interface.
        public let why: String
        public init(_ why: String) { self.why = why }
    }

    /// Commits Okkutsu makes on its own branches carry its name, are not signed, and ask nothing.
    static let identity = ["-c", "user.name=Okkutsu Terminal", "-c", "user.email=okkutsu@localhost.invalid", "-c", "commit.gpgsign=false"]

    struct Out {
        var status: Int32
        var text: String
    }

    static func call(_ git: String, in directory: String, _ arguments: [String], path: String, off: [String: String] = [:],
                     timeout: TimeInterval = 120) -> Out? {
        guard let a = Git.launch(git, in: directory, Git.guards + arguments, path: path, extra: off, limit: 4 << 20, timeout: timeout, errors: true) else { return nil }
        return Out(status: a.status, text: String(decoding: a.data, as: UTF8.self))
    }

    /// What git said, short enough to show.
    static func said(_ out: Out?, _ fallback: String) -> Failure {
        guard let out else { return Failure("Git gave no answer in time.") }
        let lines = out.text.split(whereSeparator: \.isNewline).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        let text = lines.prefix(6).joined(separator: " ")
        return Failure(text.isEmpty ? fallback : String(text.prefix(600)))
    }

    /// Why a call did not end well. Nil when it did.
    static func failed(_ out: Out?, _ fallback: String) -> Failure? {
        if let out, out.status == 0 { return nil }
        return said(out, fallback)
    }

    static func isOID(_ s: String) -> Bool {
        let u = s.utf8
        return (u.count == 40 || u.count == 64) && u.allSatisfy { ($0 >= 48 && $0 <= 57) || ($0 >= 97 && $0 <= 102) }
    }

    /// The commit a folder is on. Nil when there is none yet, or git gave no answer.
    public static func head(git: String, repo: String, path: String) -> String? {
        guard let o = call(git, in: repo, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], path: path, timeout: 8), o.status == 0 else { return nil }
        let line = o.text.trimmingCharacters(in: .whitespacesAndNewlines)
        return isOID(line) ? line : nil
    }

    /// The branch a folder is on. Nil when it is on none, or git gave no answer.
    public static func branch(git: String, folder: String, path: String) -> String? {
        guard let o = call(git, in: folder, ["symbolic-ref", "--quiet", "--short", "HEAD"], path: path, timeout: 8), o.status == 0 else { return nil }
        let line = o.text.trimmingCharacters(in: .whitespacesAndNewlines)
        return line.isEmpty ? nil : line
    }

    /// Where a project's working copies are kept under `base`: a folder named after the project,
    /// with a few characters made from its path so that two projects of one name stay apart.
    public static func home(for root: String, under base: URL) -> URL {
        let name = (root as NSString).lastPathComponent.unicodeScalars.map { c -> Character in
            let ok = (c.value >= 48 && c.value <= 57) || (c.value >= 65 && c.value <= 90) || (c.value >= 97 && c.value <= 122) || c == "." || c == "_" || c == "-"
            return ok ? Character(c) : "-"
        }
        var word = String(String(name).prefix(40))
        if word.isEmpty || word.hasPrefix(".") || word.hasPrefix("-") { word = "project" + word }
        return base.appendingPathComponent(word + "-" + String(ContinuityStore.fileName(root: root).prefix(8)))
    }

    /// Whether `folder` lies inside `base` (and is not `base` itself), with links followed.
    /// The folder itself need not exist yet: its parent is what is followed.
    public static func inside(_ folder: String, _ base: URL) -> Bool {
        let b = base.resolvingSymlinksInPath().path.lowercased()
        let u = URL(fileURLWithPath: folder).standardizedFileURL
        let last = u.lastPathComponent
        guard !last.isEmpty, last != ".", last != "..", last != "/" else { return false }
        let f = u.deletingLastPathComponent().resolvingSymlinksInPath().appendingPathComponent(last).path.lowercased()
        return !b.isEmpty && b != "/" && f.hasPrefix(b + "/") && f.count > b.count + 1
    }

    /// Makes a working copy of `repo` at `folder`, on the new branch `branch`, from the commit
    /// the repository's folder is on. The person's own folder is not touched: this writes in the
    /// repository's `.git` and in `folder`.
    public static func make(git: String, repo: String, folder: String, branch: String, under base: URL, path: String) -> Result<String, Failure> {
        guard OrchRun.ownBranch(branch) else { return .failure(Failure("That is not a branch name of Okkutsu's own.")) }
        guard let start = head(git: git, repo: repo, path: path) else {
            return .failure(Failure("This repository has no commit yet, so there is nothing to make a working copy from."))
        }
        // Asked before anything is made, by the words of the path alone, and again once the
        // folders exist, with links followed.
        let wanted = URL(fileURLWithPath: folder).standardizedFileURL.path, top = base.standardizedFileURL.path
        guard wanted.hasPrefix(top + "/"), !wanted.contains("/../") else { return .failure(Failure("That is not a place for one of Okkutsu's working copies.")) }
        let parent = URL(fileURLWithPath: folder).deletingLastPathComponent()
        do {
            try FileManager.default.createDirectory(at: base, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
            try FileManager.default.createDirectory(at: parent, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        } catch {
            return .failure(Failure("The folder for working copies could not be made."))
        }
        guard inside(folder, base) else { return .failure(Failure("That is not a place for one of Okkutsu's working copies.")) }
        guard !FileManager.default.fileExists(atPath: folder) else { return .failure(Failure("A folder is already there.")) }
        guard let off = Git.filtersOff(git: git, root: repo, path: path) else { return .failure(Failure("Git gave no answer in time.")) }
        let out = call(git, in: repo, ["worktree", "add", "-b", branch, folder, start], path: path, off: off, timeout: 600)
        if let f = failed(out, "Git could not make the working copy.") { return .failure(f) }
        return .success(start)
    }

    /// Commits everything in a working copy to its own branch. True when there was something
    /// to commit. Refused when the folder is no longer on `branch`: an agent that changed
    /// branch there must not have its work committed somewhere else.
    public static func snapshot(git: String, area: String, branch: String, message: String, path: String) -> Result<Bool, Failure> {
        guard OrchRun.ownBranch(branch) else { return .failure(Failure("That is not a branch name of Okkutsu's own.")) }
        guard self.branch(git: git, folder: area, path: path) == branch else {
            return .failure(Failure("The working copy is no longer on its own branch (\(branch)), so nothing was committed."))
        }
        guard let off = Git.filtersOff(git: git, root: area, path: path) else { return .failure(Failure("Git gave no answer in time.")) }
        let added = call(git, in: area, ["add", "-A"], path: path, off: off, timeout: 600)
        if let f = failed(added, "Git could not take the changes in.") { return .failure(f) }
        guard let staged = call(git, in: area, ["diff", "--cached", "--quiet", "--no-ext-diff"], path: path, off: off, timeout: 120) else { return .failure(Failure("Git gave no answer in time.")) }
        if staged.status == 0 { return .success(false) }
        let line = HandoffDraft.flat(String(message.prefix(120)))
        let done = call(git, in: area, identity + ["commit", "--quiet", "--no-verify", "-m", line.isEmpty ? "Okkutsu Terminal" : line], path: path, off: off, timeout: 300)
        if let f = failed(done, "Git could not commit the changes.") { return .failure(f) }
        return .success(true)
    }

    public struct FileChange: Equatable, Sendable {
        public var path: String
        /// Lines added and removed. Nil for a file git does not count lines in.
        public var added: Int?
        public var deleted: Int?
    }

    /// "HEAD", or a commit by its own name: the only things a comparison is made up to.
    static func isEnd(_ s: String) -> Bool { s == "HEAD" || isOID(s) }

    /// The commit one of Okkutsu's own branches is on. Nil when the branch is gone, or git gave no answer.
    public static func tip(git: String, repo: String, branch: String, path: String) -> String? {
        guard OrchRun.ownBranch(branch),
              let o = call(git, in: repo, ["rev-parse", "--verify", "--quiet", "refs/heads/\(branch)^{commit}"], path: path, timeout: 8), o.status == 0 else { return nil }
        let line = o.text.trimmingCharacters(in: .whitespacesAndNewlines)
        return isOID(line) ? line : nil
    }

    /// The files that differ between the commit `base` and `to`: what `folder` is on ("HEAD"),
    /// or another commit. Nil when git gave no answer.
    public static func changes(git: String, area folder: String, base: String, to: String = "HEAD", path: String) -> [FileChange]? {
        guard isOID(base), isEnd(to), let off = Git.filtersOff(git: git, root: folder, path: path),
              let data = Git.run(git, in: folder, Git.guards + ["diff", "--numstat", "-z", "--no-renames", "--no-ext-diff", "--no-textconv", base, to, "--"], path: path, extra: off, timeout: 30) else { return nil }
        var out = [FileChange]()
        for record in data.split(separator: 0, omittingEmptySubsequences: true) {
            let parts = String(decoding: record, as: UTF8.self).split(separator: "\t", maxSplits: 2, omittingEmptySubsequences: false)
            guard parts.count == 3 else { continue }
            out.append(FileChange(path: String(parts[2]), added: Int(parts[0]), deleted: Int(parts[1])))
        }
        return out
    }

    /// How many commits lie between `base` and `to`. Nil when git gave no answer.
    public static func commits(git: String, area folder: String, base: String, to: String = "HEAD", path: String) -> Int? {
        guard isOID(base), isEnd(to), let data = Git.run(git, in: folder, Git.guards + ["rev-list", "--count", "\(base)..\(to)"], path: path, timeout: 15) else { return nil }
        return Int(String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines))
    }

    /// The changes themselves, as text. Nil when git gave no answer or they are larger than `limit`.
    public static func diff(git: String, area folder: String, base: String, to: String = "HEAD", path: String, limit: Int = 400_000) -> String? {
        guard isOID(base), isEnd(to), let off = Git.filtersOff(git: git, root: folder, path: path),
              let data = Git.run(git, in: folder, Git.guards + ["diff", "--no-color", "--no-renames", "--no-ext-diff", "--no-textconv", base, to, "--"], path: path, extra: off, limit: limit, timeout: 30) else { return nil }
        return String(decoding: data, as: UTF8.self)
    }

    public enum Merge: Equatable, Sendable {
        /// The branch's changes fit what the project's folder is on.
        case clean
        /// These files were changed on both sides in ways git cannot combine.
        case conflicts([String])
        /// The repository names merge programs of its own, by these names. They are not run.
        case programs([String])
        /// Git could not say (a git older than 2.38 cannot).
        case unknown
    }

    /// The merge programs that only this repository names (`merge.<name>.driver` in its own
    /// settings, not in the person's). Git would run one where a file set up for it was
    /// changed on both sides. Okkutsu runs no program a repository names (D-033), and such a
    /// program cannot be switched off without making the merge wrong, so a repository that
    /// has one is not merged by Okkutsu at all. Nil when git gave no usable answer.
    static func mergePrograms(git: String, repo: String, path: String) -> [String]? {
        let list = Git.guards + ["config", "--show-scope", "-z", "--get-regexp", "^merge\\..*\\.driver$"]
        guard let a = Git.launch(git, in: repo, list, path: path, timeout: 4) else { return nil }
        if a.status == 1 { return [] }          // git's way of saying there are none
        guard a.status == 0 else { return nil }
        return mergePrograms(listing: a.data)
    }

    /// Reads `git config --show-scope -z --get-regexp`: "scope", NUL, "key", line end, "value", NUL.
    static func mergePrograms(listing: Data) -> [String] {
        let parts = listing.split(separator: 0, omittingEmptySubsequences: false).map { String(decoding: $0, as: UTF8.self) }
        var own = Set<String>()                 // "key\nvalue" as the person's own settings have them
        var named: [(name: String, entry: String)] = []
        var i = 0
        while i + 1 < parts.count {
            let scope = parts[i], entry = parts[i + 1]
            i += 2
            let key = entry.split(separator: "\n", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? entry
            guard key.hasPrefix("merge."), key.hasSuffix(".driver"), key.count > 13 else { continue }
            let name = String(key.dropFirst(6).dropLast(7))
            if scope == "system" || scope == "global" { own.insert(entry) } else { named.append((name, entry)) }
        }
        var names = [String]()
        for n in named where !own.contains(n.entry) && !names.contains(n.name) { names.append(n.name) }
        return names
    }

    /// What the person is told when a repository names a merge program of its own.
    public static func programsFailure(_ names: [String], _ branch: String) -> Failure {
        let list = names.prefix(3).map { GitState.display($0) }.joined(separator: ", ")
        return Failure("This repository names a merge program of its own (\(list)). Okkutsu Terminal does not run programs a repository names, "
            + "so it does not bring these changes in. You can do it yourself in the project's folder: git merge --squash \(branch)")
    }

    /// Whether `branch` would merge into the commit the project's folder is on. No folder and
    /// no index is touched: git works the answer out in its object store.
    public static func wouldMerge(git: String, repo: String, branch: String, path: String) -> Merge {
        guard OrchRun.ownBranch(branch), let programs = mergePrograms(git: git, repo: repo, path: path) else { return .unknown }
        guard programs.isEmpty else { return .programs(programs) }
        guard let off = Git.filtersOff(git: git, root: repo, path: path),
              let a = Git.launch(git, in: repo, Git.guards + ["merge-tree", "--write-tree", "--name-only", "-z", "--no-messages", "HEAD", branch], path: path, extra: off, timeout: 60) else { return .unknown }
        if a.status == 0 { return .clean }
        guard a.status == 1 else { return .unknown }
        let records = a.data.split(separator: 0, omittingEmptySubsequences: true).map { String(decoding: $0, as: UTF8.self) }
        // The first record is the tree git made; the rest name the files.
        return .conflicts(Array(records.dropFirst().prefix(200)))
    }

    /// Brings a branch's changes into the project's folder staged and uncommitted
    /// (`git merge --squash`). Git refuses, and changes nothing, when that would overwrite
    /// uncommitted work there. No commit is made. `repo` has to be the top folder git itself
    /// names for it: a repository whose settings put its files somewhere else is not written to.
    public static func stage(git: String, repo: String, branch: String, path: String) -> Result<Void, Failure> {
        guard OrchRun.ownBranch(branch) else { return .failure(Failure("That is not a branch name of Okkutsu's own.")) }
        guard Git.root(git: git, folder: repo, path: path).map({ same($0, repo) }) == true else {
            return .failure(Failure("Git does not name this folder as the top of its repository, so nothing was brought in."))
        }
        guard let programs = mergePrograms(git: git, repo: repo, path: path) else { return .failure(Failure("Git gave no answer in time.")) }
        guard programs.isEmpty else { return .failure(programsFailure(programs, branch)) }
        guard let off = Git.filtersOff(git: git, root: repo, path: path) else { return .failure(Failure("Git gave no answer in time.")) }
        let out = call(git, in: repo, ["merge", "--squash", "--quiet", branch], path: path, off: off, timeout: 600)
        if let f = failed(out, "Git could not bring the changes in.") { return .failure(f) }
        return .success(())
    }

    /// Whether two paths name one place, with links followed.
    public static func same(_ a: String, _ b: String) -> Bool {
        URL(fileURLWithPath: a).resolvingSymlinksInPath().path == URL(fileURLWithPath: b).resolvingSymlinksInPath().path
    }

    /// The folders git lists as working copies of a repository. Nil when git gave no answer.
    public static func listed(git: String, repo: String, path: String) -> [String]? {
        guard let data = Git.run(git, in: repo, Git.guards + ["worktree", "list", "--porcelain"], path: path, timeout: 15) else { return nil }
        return String(decoding: data, as: UTF8.self).split(separator: "\n").filter { $0.hasPrefix("worktree ") }.map { String($0.dropFirst(9)) }
    }

    /// How many files in a working copy git ignores (build output, installed packages). They are
    /// on no branch, so they go with the folder when it is removed. Nil when git gave no answer.
    public static func ignored(git: String, area: String, path: String) -> Int? {
        guard let off = Git.filtersOff(git: git, root: area, path: path),
              let data = Git.run(git, in: area, Git.guards + ["status", "--porcelain=v1", "-z", "--ignored=traditional", "--untracked-files=normal", "--ignore-submodules=all"],
                                 path: path, extra: off, timeout: 30) else { return nil }
        return data.split(separator: 0, omittingEmptySubsequences: true).filter { $0.starts(with: Array("!! ".utf8)) }.count
    }

    /// Removes a working copy. Never forced: git refuses when it holds anything uncommitted,
    /// so what is in it has to be on its branch first (`snapshot`). Only a folder under `base`
    /// that git itself lists for this repository is removed, and never the repository's own.
    public static func remove(git: String, repo: String, folder: String, under base: URL, path: String) -> Result<Void, Failure> {
        guard inside(folder, base), !same(folder, repo), let all = listed(git: git, repo: repo, path: path), all.contains(where: { same($0, folder) }) else {
            return .failure(Failure("That is not one of this project's working copies."))
        }
        let out = call(git, in: repo, ["worktree", "remove", folder], path: path, timeout: 300)
        if let f = failed(out, "Git could not remove the working copy.") { return .failure(f) }
        return .success(())
    }

    /// Forgets working copies whose folders are no longer on the disk (`git worktree prune`).
    /// Nothing of anyone's work is touched: only git's own notes about folders that are gone.
    public static func prune(git: String, repo: String, path: String) {
        _ = call(git, in: repo, ["worktree", "prune"], path: path, timeout: 30)
    }

    /// How many commits `branch` holds that the project's folder is not on. Nil when git gave no answer.
    public static func ahead(git: String, repo: String, branch: String, path: String) -> Int? {
        guard OrchRun.ownBranch(branch), let data = Git.run(git, in: repo, Git.guards + ["rev-list", "--count", "HEAD..\(branch)"], path: path, timeout: 15) else { return nil }
        return Int(String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines))
    }

    /// Deletes one of Okkutsu's own branches. Git refuses while a working copy is on it.
    public static func deleteBranch(git: String, repo: String, branch: String, path: String) -> Result<Void, Failure> {
        guard OrchRun.ownBranch(branch) else { return .failure(Failure("That is not a branch of Okkutsu's own.")) }
        let out = call(git, in: repo, ["branch", "-D", branch], path: path, timeout: 60)
        if let f = failed(out, "Git could not delete the branch.") { return .failure(f) }
        return .success(())
    }
}
