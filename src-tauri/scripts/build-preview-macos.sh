#!/bin/sh
# Fast build to try a change on this Mac: this CPU only, less optimised, no installer or updater files.
# It has its own target folder, so release builds keep their cache. Releases use build-macos.sh.
set -e
cd "$(dirname "$0")/../.."
export CARGO_TARGET_DIR="$PWD/src-tauri/target/preview"
export CARGO_PROFILE_RELEASE_LTO=off CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16 CARGO_PROFILE_RELEASE_INCREMENTAL=true CARGO_PROFILE_RELEASE_OPT_LEVEL=1
pnpm tauri build --bundles app --config '{"bundle":{"createUpdaterArtifacts":false}}'
sh src-tauri/scripts/resign-macos.sh "$CARGO_TARGET_DIR/release/bundle/macos/Keyduck.app"
