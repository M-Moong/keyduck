#!/bin/sh
# Test build for `pnpm e2e`: debug profile, no bundle, the `e2e` feature (embedded WebDriver server) and
# tauri.e2e.conf.json (own identifier, so its own data folder). Never shipped. Silent unless it fails.
set -e
cd "$(dirname "$0")/../.."
export CARGO_TARGET_DIR="$PWD/src-tauri/target/e2e"
export VITE_E2E=1 # the page lets the tests reach the stage
log=$(mktemp)
pnpm tauri build --debug --no-bundle --features e2e --config src-tauri/tauri.e2e.conf.json >"$log" 2>&1 || { tail -40 "$log"; exit 1; }
rm -f "$log"
