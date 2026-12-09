#!/bin/sh
# Universal macOS release: build the app (or, with PREBUILT=1, join the two per-CPU binaries and bundle), re-sign it, then pack it into a .dmg.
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
if [ -n "$PREBUILT" ]; then
  # CI compiles each CPU in its own job (src-tauri/target/<triple>/release/desktrace); join them and only bundle.
  mkdir -p src-tauri/target/universal-apple-darwin/release
  lipo -create -output src-tauri/target/universal-apple-darwin/release/desktrace \
    src-tauri/target/aarch64-apple-darwin/release/desktrace src-tauri/target/x86_64-apple-darwin/release/desktrace
  # Artifacts lose the execute bit, and lipo keeps the input's mode: without this the app cannot start.
  chmod +x src-tauri/target/universal-apple-darwin/release/desktrace
  pnpm tauri bundle --target universal-apple-darwin --bundles app
else
  pnpm tauri build --target universal-apple-darwin --bundles app
fi
sh src-tauri/scripts/resign-macos.sh "$OUT/macos/Keyduck.app"
# The updater file is made from the re-signed app (Tauri's own copy was packed before the re-signing).
# COPYFILE_DISABLE: macOS tar would add ._ metadata entries, which the updater cannot unpack.
COPYFILE_DISABLE=1 tar -czf "$OUT/macos/Keyduck.app.tar.gz" -C "$OUT/macos" Keyduck.app
pnpm tauri signer sign "$OUT/macos/Keyduck.app.tar.gz"
rm -rf "$OUT/dmg"
mkdir -p "$OUT/dmg/root"
cp -R "$OUT/macos/Keyduck.app" "$OUT/dmg/root/"
ln -s /Applications "$OUT/dmg/root/Applications"
hdiutil create -volname Keyduck -srcfolder "$OUT/dmg/root" -format UDZO "$OUT/dmg/Keyduck_macOS.dmg"
rm -rf "$OUT/dmg/root"
