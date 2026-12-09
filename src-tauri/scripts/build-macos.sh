#!/bin/sh
# Universal macOS release: build the app, re-sign it, then pack it into a .dmg.
# The .dmg is made here with hdiutil, because Tauri's dmg bundler would rebuild the app without the
# re-signing (and opens Finder windows).
# Signing with an Apple Developer ID later: give Tauri its APPLE_* variables (it then signs and
# notarises the app itself) and drop the resign step.
set -e
cd "$(dirname "$0")/../.."
# Updater files are signed with this key. CI passes it in the environment; on this Mac it sits outside the repo.
if [ -z "$TAURI_SIGNING_PRIVATE_KEY" ] && [ -f "$HOME/.tauri/keyduck.key" ]; then
  TAURI_SIGNING_PRIVATE_KEY=$(cat "$HOME/.tauri/keyduck.key")
  TAURI_SIGNING_PRIVATE_KEY_PASSWORD=$(cat "$HOME/.tauri/keyduck.key.password")
  export TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PASSWORD
fi
OUT=src-tauri/target/universal-apple-darwin/release/bundle
pnpm tauri build --target universal-apple-darwin --bundles app
sh src-tauri/scripts/resign-macos.sh "$OUT/macos/Keyduck.app"
# The updater file is made from the re-signed app (Tauri's own copy was packed before the re-signing).
# COPYFILE_DISABLE: macOS tar would add ._ metadata entries, which the updater cannot unpack.
COPYFILE_DISABLE=1 tar -czf "$OUT/macos/Keyduck.app.tar.gz" -C "$OUT/macos" Keyduck.app
pnpm tauri signer sign "$OUT/macos/Keyduck.app.tar.gz"
VERSION=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$OUT/macos/Keyduck.app/Contents/Info.plist")
rm -rf "$OUT/dmg"
mkdir -p "$OUT/dmg/root"
cp -R "$OUT/macos/Keyduck.app" "$OUT/dmg/root/"
ln -s /Applications "$OUT/dmg/root/Applications"
hdiutil create -volname Keyduck -srcfolder "$OUT/dmg/root" -format UDZO "$OUT/dmg/Keyduck_${VERSION}_universal.dmg"
rm -rf "$OUT/dmg/root"
