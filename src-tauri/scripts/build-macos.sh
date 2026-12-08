#!/bin/sh
# Universal macOS release: build the app, re-sign it, then pack it into a .dmg.
# The .dmg is made here with hdiutil, because Tauri's dmg bundler would rebuild the app without the
# re-signing (and opens Finder windows).
# Signing with an Apple Developer ID later: give Tauri its APPLE_* variables (it then signs and
# notarises the app itself) and drop the resign step.
set -e
cd "$(dirname "$0")/../.."
OUT=src-tauri/target/universal-apple-darwin/release/bundle
pnpm tauri build --target universal-apple-darwin --bundles app
sh src-tauri/scripts/resign-macos.sh "$OUT/macos/Keyduck.app"
VERSION=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$OUT/macos/Keyduck.app/Contents/Info.plist")
rm -rf "$OUT/dmg"
mkdir -p "$OUT/dmg/root"
cp -R "$OUT/macos/Keyduck.app" "$OUT/dmg/root/"
ln -s /Applications "$OUT/dmg/root/Applications"
hdiutil create -volname Keyduck -srcfolder "$OUT/dmg/root" -format UDZO "$OUT/dmg/Keyduck_${VERSION}_universal.dmg"
rm -rf "$OUT/dmg/root"
