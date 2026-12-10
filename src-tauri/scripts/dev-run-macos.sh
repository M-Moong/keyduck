#!/bin/sh
# Cargo runner (see .cargo/config.toml). macOS gives Input Monitoring to whoever launched a bare binary
# (iTerm, cargo), so `pnpm tauri dev` wraps the dev binary in its own small app with a fixed identity
# and opens that. It has the installed app's signing identity (com.desktrace.app), so the grant given to Keyduck covers it, across rebuilds.
case "$1" in
  */debug/desktrace) ;;
  *) exec "$@" ;;
esac
bin="$1"; shift
# Only one Keyduck runs at a time (single-instance): close the installed one so the dev app does not exit at once.
app="$(dirname "$bin")/Keyduck Dev.app"
# On a rebuild tauri kills this script but not the app it opened, so close the previous dev app too.
pids=$(pgrep -f "/Applications/Keyduck.app/Contents/MacOS/|Keyduck Dev.app/Contents/MacOS/")
[ -n "$pids" ] && kill $pids && while pgrep -f "/Applications/Keyduck.app/Contents/MacOS/|Keyduck Dev.app/Contents/MacOS/" >/dev/null; do sleep 0.1; done
mkdir -p "$app/Contents/MacOS"
cp "$bin" "$app/Contents/MacOS/desktrace"
cat >"$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>com.desktrace.app</string>
<key>CFBundleName</key><string>Keyduck Dev</string>
<key>CFBundleExecutable</key><string>desktrace</string>
<key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>
PLIST
codesign --force -s - -r='designated => identifier "com.desktrace.app"' "$app" 2>/dev/null
out=/dev/null; tty -s && out=$(tty)
trap 'pkill -f "$app/Contents/MacOS/desktrace"' INT TERM EXIT
open -n -W --stdout "$out" --stderr "$out" "$app" --args "$@"
