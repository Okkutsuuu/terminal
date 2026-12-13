#!/bin/zsh
# Builds build/OkkutsuSpike.app: a real, ad-hoc signed macOS bundle. Needs only Command Line Tools.
set -euo pipefail
cd "${0:A:h}"
[[ -d node_modules/@xterm/xterm ]] || npm install --no-audit --no-fund
swift build -c release
APP=build/OkkutsuSpike.app
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/web/vendor" "$APP/Contents/Resources/testmedia"
cp .build/release/OkkutsuSpike "$APP/Contents/MacOS/"
cp web/*.html web/*.js "$APP/Contents/Resources/web/"
cp node_modules/@xterm/xterm/lib/xterm.js node_modules/@xterm/xterm/css/xterm.css \
   node_modules/@xterm/addon-fit/lib/addon-fit.js node_modules/@xterm/addon-webgl/lib/addon-webgl.js \
   node_modules/@xterm/addon-unicode11/lib/addon-unicode11.js "$APP/Contents/Resources/web/vendor/"
# A six-second synthetic test clip, so media checks do not depend on any website.
if [[ ! -f build/test.mp4 ]]; then
  ffmpeg -loglevel error -f lavfi -i testsrc2=size=320x180:rate=30 -f lavfi -i sine=frequency=440 -t 6 \
    -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest -y build/test.mp4
fi
cp build/test.mp4 "$APP/Contents/Resources/testmedia/"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>dev.okkutsu.spike</string>
  <key>CFBundleName</key><string>OkkutsuSpike</string>
  <key>CFBundleExecutable</key><string>OkkutsuSpike</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>0.0.0</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
codesign --force --sign - "$APP"
echo "built $APP ($(du -sh "$APP" | cut -f1))"
