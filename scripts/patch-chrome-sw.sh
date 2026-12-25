#!/usr/bin/env bash
# Extension.js 2.1 emits a Rspack runtime that reads document.baseURI.
# Chrome MV3 service workers have no document, so patch that read after build.
set -euo pipefail
SW="${1:-dist/chrome/background/service_worker.js}"
if [[ ! -f "$SW" ]]; then
  echo "Service worker not found: $SW" >&2
  exit 1
fi
python3 - "$SW" <<'PY'
from pathlib import Path
import sys
path = Path(sys.argv[1])
text = path.read_text()
old = "document.baseURI"
new = '(typeof document<"u"?document.baseURI:self.location.href)'
if old not in text:
    print("No document.baseURI reference to patch")
else:
    path.write_text(text.replace(old, new))
    print(f"Patched {path} for service worker document.baseURI")
PY

# The bundler also emits hashed copies of the ONNX wasm and factory next to
# the service worker. Runtime loads public/ort wasm, and the factory is already
# inlined, so drop the unused copies from the Chrome package.
DIST_DIR="$(dirname "$(dirname "$SW")")"
rm -f "$DIST_DIR"/*.wasm "$DIST_DIR"/*.mjs
echo "Removed unused hashed ONNX assets from $DIST_DIR"
