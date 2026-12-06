#!/bin/sh
# Re-sign the built app so its code requirement is the bundle id, not the build hash.
# Without this, each rebuild changes the cdhash and macOS drops the Input Monitoring grant.
# shortcut: ad-hoc signing only (no Apple Developer ID on this Mac), upgrade by signing with a stable identity.
set -e
APP="${1:-$(dirname "$0")/../target/release/bundle/macos/Desktrace.app}"
codesign --force -s - -i com.desktrace.app -r='designated => identifier "com.desktrace.app"' "$APP"
codesign --verify --strict "$APP"
codesign -d -r- "$APP"
