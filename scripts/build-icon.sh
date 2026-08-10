#!/bin/bash
# Build build/icon.icns from a 1024x1024 PNG.
set -euo pipefail
cd "$(dirname "$0")/.."

BUILD_DIR="build"
ICONSET="$BUILD_DIR/icon.iconset"
PNG="$BUILD_DIR/icon-1024.png"
ICNS="$BUILD_DIR/icon.icns"

echo "[icon] generating 1024 PNG..."
python3 scripts/make_icon.py

echo "[icon] building iconset..."
rm -rf "$ICONSET"
mkdir -p "$ICONSET"

# macOS iconset dimensions
sips -z 16 16     "$PNG" --out "$ICONSET/icon_16x16.png"     >/dev/null
sips -z 32 32     "$PNG" --out "$ICONSET/icon_16x16@2x.png"  >/dev/null
sips -z 32 32     "$PNG" --out "$ICONSET/icon_32x32.png"     >/dev/null
sips -z 64 64     "$PNG" --out "$ICONSET/icon_32x32@2x.png"  >/dev/null
sips -z 128 128   "$PNG" --out "$ICONSET/icon_128x128.png"   >/dev/null
sips -z 256 256   "$PNG" --out "$ICONSET/icon_128x128@2x.png" >/dev/null
sips -z 256 256   "$PNG" --out "$ICONSET/icon_256x256.png"   >/dev/null
sips -z 512 512   "$PNG" --out "$ICONSET/icon_256x256@2x.png" >/dev/null
sips -z 512 512   "$PNG" --out "$ICONSET/icon_512x512.png"   >/dev/null
cp "$PNG"              "$ICONSET/icon_512x512@2x.png"

echo "[icon] converting to icns..."
iconutil -c icns "$ICONSET" -o "$ICNS"
echo "[icon] done: $ICNS"
