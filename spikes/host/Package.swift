// swift-tools-version:5.10
// Phase Zero spike: native macOS host (AppKit + WebKit) with a C PTY helper.
import PackageDescription

let package = Package(
    name: "OkkutsuSpike",
    platforms: [.macOS(.v14)],
    targets: [
        .target(name: "CPTY", path: "Sources/CPTY"),
        .executableTarget(name: "OkkutsuSpike", dependencies: ["CPTY"], path: "Sources/OkkutsuSpike"),
    ]
)
