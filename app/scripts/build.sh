#!/bin/zsh
# Builds build/Okkutsu.app: a real, ad-hoc signed macOS application. Needs Command Line Tools
# (Swift 6) and Node. Pass --dmg to also make build/Okkutsu-<version>.dmg, --debug for a debug
# build with the web inspector enabled.
set -euo pipefail
cd "${0:A:h}/.."

CONF=release
DMG=0
for a in "$@"; do
  case $a in
    --debug) CONF=debug ;;
    --dmg) DMG=1 ;;
  esac
done

# Exactly the versions in package-lock.json. They are installed again whenever the lock file
# is newer than what is installed (npm's own record of it): a checkout that still holds an
# earlier version's packages would otherwise build without the ones added since.
[[ -e node_modules/.package-lock.json && ! package-lock.json -nt node_modules/.package-lock.json ]] || npm ci --no-audit --no-fund
swift build -c $CONF

NAME=$(python3 -c 'import json;print(json.load(open("config/branding.json"))["appName"])')
BUNDLE_ID=$(python3 -c 'import json;print(json.load(open("config/branding.json"))["bundleId"])')
VERSION=$(python3 -c 'import json;print(json.load(open("config/branding.json"))["version"])')

APP="build/$NAME.app"
WEB="$APP/Contents/Resources/web"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$WEB/vendor" "$WEB/fonts/jetbrains" "$WEB/fonts/hanken" "$WEB/fonts/fragment" "$WEB/config"
cp ".build/$CONF/Okkutsu" "$APP/Contents/MacOS/$NAME"

# The interface: its own files, the terminal engine, fonts and configuration.
cp web/index.html "$WEB/"
cp -R web/js web/css "$WEB/"
cp config/*.json "$WEB/config/"
X=node_modules/@xterm
cp $X/xterm/lib/xterm.js $X/xterm/css/xterm.css $X/addon-webgl/lib/addon-webgl.js \
   $X/addon-unicode11/lib/addon-unicode11.js $X/addon-search/lib/addon-search.js \
   $X/addon-web-links/lib/addon-web-links.js "$WEB/vendor/"
# The interface's two faces (css/app.css names these files), and Geist as a font file the
# floating Stage's own bar can load: that bar is drawn by AppKit, which reads no woff2.
HG=node_modules/@fontsource-variable/hanken-grotesk
cp $HG/files/hanken-grotesk-latin-wght-normal.woff2 $HG/files/hanken-grotesk-latin-ext-wght-normal.woff2 "$WEB/fonts/hanken/"
FM=node_modules/@fontsource/fragment-mono
cp $FM/files/fragment-mono-latin-400-normal.woff2 $FM/files/fragment-mono-latin-ext-400-normal.woff2 "$WEB/fonts/fragment/"
G=node_modules/geist/dist/fonts/geist-sans
cp $G/Geist-Regular.ttf $G/Geist-Medium.ttf "$WEB/fonts/"
J=node_modules/@fontsource/jetbrains-mono
cp $J/files/jetbrains-mono-*-{400,700}-normal.woff2 "$WEB/fonts/jetbrains/"
# Fontsource's stylesheets, pointed at the copied files, woff2 only.
cat $J/400.css $J/700.css | sed -e 's#url(./files/#url(./jetbrains/#g' -e 's#, url([^)]*\.woff) format(.woff.)##g' > "$WEB/fonts/jetbrains-mono.css"
cp node_modules/geist/LICENSE.txt "$WEB/fonts/Geist-LICENSE.txt" 2>/dev/null || true
cp $J/LICENSE "$WEB/fonts/JetBrainsMono-LICENSE.txt" 2>/dev/null || true
cp $HG/LICENSE "$WEB/fonts/HankenGrotesk-LICENSE.txt" 2>/dev/null || true
cp $FM/LICENSE "$WEB/fonts/FragmentMono-LICENSE.txt" 2>/dev/null || true
cp $X/xterm/LICENSE "$WEB/vendor/xterm-LICENSE.txt" 2>/dev/null || true

# The icon, from the brand package.
cp ../design/brand/Okkutsu-Final/macOS/Okkutsu.icns "$APP/Contents/Resources/AppIcon.icns"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>$BUNDLE_ID</string>
  <key>CFBundleName</key><string>$NAME</string>
  <key>CFBundleDisplayName</key><string>$NAME</string>
  <key>CFBundleExecutable</key><string>$NAME</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>${VERSION%%-*}</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.developer-tools</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSSupportsAutomaticTermination</key><false/>
  <key>NSSupportsSuddenTermination</key><false/>
</dict></plist>
PLIST
codesign --force --sign - "$APP"
echo "built $APP ($(du -sh "$APP" | cut -f1))"

if (( DMG )); then
  STAGE=build/dmg
  rm -rf "$STAGE" "build/$NAME-$VERSION.dmg"
  mkdir -p "$STAGE"
  cp -R "$APP" "$STAGE/"
  ln -s /Applications "$STAGE/Applications"
  hdiutil create -quiet -volname "$NAME" -srcfolder "$STAGE" -ov -format UDZO "build/$NAME-$VERSION.dmg"
  rm -rf "$STAGE"
  echo "built build/$NAME-$VERSION.dmg ($(du -sh "build/$NAME-$VERSION.dmg" | cut -f1))"
fi
