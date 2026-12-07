#!/bin/sh
# Packs the pictures in icons/source (made by tools/render.html) into the app icon files. macOS only: uses iconutil.
set -e
cd "$(dirname "$0")/../icons"
SET="$(mktemp -d)/icon.iconset"
mkdir "$SET"
for s in 16 32 128 256 512; do
  cp "source/mac-$s.png" "$SET/icon_${s}x$s.png"
  cp "source/mac-$((s * 2)).png" "$SET/icon_${s}x$s@2x.png"
done
iconutil -c icns -o icon.icns "$SET"
rm -r "$(dirname "$SET")"
cp source/mac-32.png 32x32.png
cp source/mac-128.png 128x128.png
cp source/mac-256.png 128x128@2x.png
# An .ico file is a small table of contents followed by the PNG files.
python3 - 256 64 48 32 24 16 <<'PY'
import struct, sys
sizes = [int(s) for s in sys.argv[1:]]
files = [open(f"source/win-{s}.png", "rb").read() for s in sizes]
at = 6 + 16 * len(files)
out = struct.pack("<HHH", 0, 1, len(files))
for s, data in zip(sizes, files):
    out += struct.pack("<BBBBHHII", s % 256, s % 256, 0, 0, 1, 32, len(data), at)
    at += len(data)
open("icon.ico", "wb").write(out + b"".join(files))
PY
