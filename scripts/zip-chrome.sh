#!/usr/bin/env bash
# Zip the already-built and patched Chrome extension.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIST="$ROOT/dist/chrome"
if [[ ! -f "$DIST/manifest.json" ]]; then
  echo "Chrome build not found: $DIST" >&2
  exit 1
fi
rm -f "$DIST"/*.zip
(
  cd "$DIST"
  zip -qr taber-chrome.zip . -x '*.zip' '*.map'
)
echo "Wrote $DIST/taber-chrome.zip"
