#!/bin/sh
# Test build for `pnpm e2e`: debug profile, no bundle, the `e2e` feature (embedded WebDriver server) and
# tauri.e2e.conf.json (own identifier, so its own data folder). Never shipped. Silent unless it fails.
set -e
cd "$(dirname "$0")/../.."
export CARGO_TARGET_DIR="$PWD/src-tauri/target/e2e"
export VITE_DEV_PANEL=1 # the dev-only motion panel, so it can be tested
log=$(mktemp)
pnpm tauri build --debug --no-bundle --features e2e --config src-tauri/tauri.e2e.conf.json >"$log" 2>&1 || { tail -40 "$log"; exit 1; }
rm -f "$log"
