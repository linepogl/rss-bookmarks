#!/bin/sh
# Renders the Chrome Web Store images into store/images/ with headless Chrome.
# The real reader and settings pages are used, running on made-up feeds (stub.js).
# Usage: sh store/make-images.sh
set -eu

STORE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(dirname "$STORE")
CHROME=${CHROME:-"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"}
OUT="$STORE/images"
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT

# Copy of the extension with stub.js loaded before the pages' own scripts.
mkdir -p "$STAGE/app" "$OUT"
cp -R "$ROOT"/*.html "$ROOT"/*.js "$ROOT"/*.css "$ROOT/icons" "$STAGE/app/"
cp "$STORE/stub.js" "$STAGE/app/"
for page in reader.html options.html; do
  sed -i.bak 's|<script src="theme.js">|<script src="stub.js"></script><script src="theme.js">|' "$STAGE/app/$page"
done
cp -R "$STORE/scenes" "$STAGE/scenes"

render() { # scene, width, height
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --allow-file-access-from-files \
    --force-device-scale-factor=1 --default-background-color=ffffffff --virtual-time-budget=4000 \
    --user-data-dir="$STAGE/profile" --window-size="$2,$3" \
    --screenshot="$OUT/$1.png" "file://$STAGE/scenes/$1.html" 2>/dev/null
  echo "$OUT/$1.png"
}

render screenshot-1-reader 1280 800
render screenshot-2-settings 1280 800
render screenshot-3-detect 1280 800
render screenshot-4-follow 1280 800
render screenshot-5-dark 1280 800
render promo-small 440 280
render promo-marquee 1400 560
