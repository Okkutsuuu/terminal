// swift-tools-version:5.10
import PackageDescription

let package = Package(
    name: "Okkutsu",
    platforms: [.macOS(.v14)],
    targets: [
        .target(name: "CPTY", path: "Sources/CPTY"),
        .target(name: "OkkutsuCore", dependencies: ["CPTY"], path: "Sources/OkkutsuCore"),
        .executableTarget(name: "Okkutsu", dependencies: ["OkkutsuCore"], path: "Sources/Okkutsu"),
        .testTarget(name: "OkkutsuCoreTests", dependencies: ["OkkutsuCore"], path: "Tests/OkkutsuCoreTests"),
    ]
)
