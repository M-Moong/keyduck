#!/bin/sh
# Cargo runner (see .cargo/config.toml): re-sign the dev app with a fixed requirement, then run it.
case "$1" in
  */debug/desktrace) codesign --force -s - -i com.desktrace.app.dev -r='designated => identifier "com.desktrace.app.dev"' "$1" 2>/dev/null ;;
esac
exec "$@"
