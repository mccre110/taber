#!/usr/bin/env bash
# Build Chrome and Firefox release packages for Taber.
# Usage: scripts/package-release.sh [tag]
# When a tag is given (v1.2.3 or 1.2.3), stamp that version into the built manifests.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

TAG="${1:-}"
VERSION=""
MANIFEST_VERSION=""
ORIGINAL_MANIFEST=""

restore_manifest() {
  if [[ -n "$ORIGINAL_MANIFEST" && -f "$ORIGINAL_MANIFEST" ]]; then
    mv "$ORIGINAL_MANIFEST" manifest.json
  fi
}
trap restore_manifest EXIT

if [[ -n "$TAG" ]]; then
  VERSION="${TAG#v}"
  if [[ ! "$VERSION" =~ ^[0-9]+(\.[0-9]+){0,3}([.-][0-9A-Za-z.-]+)?$ ]]; then
    echo "Tag '$TAG' is not a version tag (expected v1.2.3 or 1.2.3)." >&2
    exit 1
  fi
  MANIFEST_VERSION="$(printf '%s' "$VERSION" | grep -oE '^[0-9]+(\.[0-9]+){0,3}')"
else
  VERSION="$(node -p "require('./package.json').version")"
  MANIFEST_VERSION="$(node -p "require('./manifest.json').version")"
fi

if [[ -z "$MANIFEST_VERSION" ]]; then
  echo "Could not determine a Chrome-compatible manifest version from '$TAG'." >&2
  exit 1
fi

if [[ -n "$TAG" ]]; then
  ORIGINAL_MANIFEST="$(mktemp)"
  cp manifest.json "$ORIGINAL_MANIFEST"
  node -e "
    const fs = require('fs');
    const manifest = JSON.parse(fs.readFileSync('manifest.json', 'utf8'));
    manifest.version = process.argv[1];
    fs.writeFileSync('manifest.json', JSON.stringify(manifest, null, 2) + '\n');
  " "$MANIFEST_VERSION"
fi

rm -rf dist release-assets
npm run package:chrome
npm run package:firefox

chrome_pkg="$(find dist/chrome -maxdepth 1 -type f -name '*.zip' | head -n 1)"
firefox_pkg="$(find dist/firefox -maxdepth 1 -type f \( -name '*.xpi' -o -name '*.zip' \) | head -n 1)"

if [[ -z "$chrome_pkg" || ! -f "$chrome_pkg" ]]; then
  echo "Chrome package was not produced under dist/chrome." >&2
  exit 1
fi
if [[ -z "$firefox_pkg" || ! -f "$firefox_pkg" ]]; then
  echo "Firefox package was not produced under dist/firefox." >&2
  exit 1
fi

mkdir -p release-assets
cp "$chrome_pkg" "release-assets/taber-chrome-${VERSION}.zip"
firefox_ext="${firefox_pkg##*.}"
cp "$firefox_pkg" "release-assets/taber-firefox-${VERSION}.${firefox_ext}"

echo "Release packages:"
ls -l release-assets
