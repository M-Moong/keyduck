#!/bin/sh
# Cargo runner (see .cargo/config.toml). macOS gives Input Monitoring to whoever launched a bare binary
# (iTerm, cargo), so `pnpm tauri dev` wraps the dev binary in its own small app with a fixed identity
# and opens that: the grant then belongs to "Keyduck Dev" and survives rebuilds.
case "$1" in
  */debug/desktrace) ;;
  *) exec "$@" ;;
esac
bin="$1"; shift
app="$(dirname "$bin")/Keyduck Dev.app"
mkdir -p "$app/Contents/MacOS"
cp "$bin" "$app/Contents/MacOS/desktrace"
cat >"$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>com.desktrace.app.dev</string>
<key>CFBundleName</key><string>Keyduck Dev</string>
<key>CFBundleExecutable</key><string>desktrace</string>
<key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>
PLIST
codesign --force -s - -r='designated => identifier "com.desktrace.app.dev"' "$app" 2>/dev/null
out=/dev/null; tty -s && out=$(tty)
trap 'pkill -f "$app/Contents/MacOS/desktrace"' INT TERM EXIT
open -n -W --stdout "$out" --stderr "$out" "$app" --args "$@"
