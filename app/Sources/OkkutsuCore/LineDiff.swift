import Foundation

/// A line-by-line comparison of a file before and after an agent's edit, for the summary shown
/// in Unified Mode. It reports what the agent said it changed; it does not read the disk.
public enum LineDiff {
    public struct Line: Equatable {
        /// "+" added, "-" removed, " " unchanged, "…" lines left out.
        public let sign: String
        public let text: String
    }

    public struct Summary: Equatable {
        public var added = 0
        public var removed = 0
        /// The changed lines with a little of what is around them. Empty when the texts were too
        /// long to compare line by line; the counts are then only the change in length.
        public var preview: [Line] = []
        public var exact = true
    }

    /// Beyond this many lines in both texts together the comparison is not attempted.
    public static let maxLines = 6000

    public static func summary(old: String?, new: String, context: Int = 2, maxPreview: Int = 120) -> Summary {
        let o = split(old ?? ""), n = split(new)
        var s = Summary()
        guard o.count + n.count <= maxLines else {
            s.exact = false
            s.added = max(0, n.count - o.count)
            s.removed = max(0, o.count - n.count)
            return s
        }
        var removed = Set<Int>(), inserted = Set<Int>()
        for change in n.difference(from: o) {
            switch change {
            case .remove(let offset, _, _): removed.insert(offset)
            case .insert(let offset, _, _): inserted.insert(offset)
            }
        }
        s.added = inserted.count
        s.removed = removed.count
        var script = [Line]()
        script.reserveCapacity(o.count + inserted.count)
        var i = 0, j = 0
        while i < o.count || j < n.count {
            if i < o.count, removed.contains(i) { script.append(Line(sign: "-", text: String(o[i]))); i += 1 }
            else if j < n.count, inserted.contains(j) { script.append(Line(sign: "+", text: String(n[j]))); j += 1 }
            else if i < o.count { script.append(Line(sign: " ", text: String(o[i]))); i += 1; j += 1 }
            else { break }
        }
        // Keep each change and `context` lines either side of it.
        var keep = [Bool](repeating: false, count: script.count)
        for (k, line) in script.enumerated() where line.sign != " " {
            for m in max(0, k - context)...min(script.count - 1, k + context) { keep[m] = true }
        }
        var gap = false
        for (k, line) in script.enumerated() {
            if s.preview.count >= maxPreview { s.preview.append(Line(sign: "…", text: "")); break }
            if keep[k] {
                if gap, !s.preview.isEmpty { s.preview.append(Line(sign: "…", text: "")) }
                gap = false
                s.preview.append(Line(sign: line.sign, text: String(line.text.prefix(400))))
            } else { gap = true }
        }
        return s
    }

    private static func split(_ text: String) -> [Substring] {
        if text.isEmpty { return [] }
        var lines = text.split(separator: "\n", omittingEmptySubsequences: false)
        if lines.last == "" { lines.removeLast() }   // a final line end is not an extra line
        return lines
    }
}
