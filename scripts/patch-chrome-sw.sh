#!/usr/bin/env bash
# Chrome MV3 service workers have no document. Extension.js 4 guards
# document.baseURI reads; keep the rewrite only when an unguarded read remains.
set -euo pipefail
SW="${1:-dist/chrome/background/service_worker.js}"
if [[ ! -f "$SW" ]]; then
  echo "Service worker not found: $SW" >&2
  exit 1
fi
python3 - "$SW" <<'PY'
from pathlib import Path
import re
import sys

path = Path(sys.argv[1])
text = path.read_text()
unguarded = [
    match.group(0)
    for match in re.finditer(r".{0,40}document\.baseURI.{0,40}", text)
    if "typeof document" not in match.group(0)
]
if not unguarded:
    print("No unguarded document.baseURI reference to patch")
else:
    old = "document.baseURI"
    new = '(typeof document<"u"?document.baseURI:self.location.href)'
    path.write_text(text.replace(old, new))
    print(f"Patched {path} for service worker document.baseURI")
PY

# The bundler emits hashed copies of the ONNX wasm and factory under assets/.
# Runtime loads public/ort wasm, and the factory is already inlined, so drop
# the unused copies from the Chrome package. Also drop any leftover root copies
# from older Extension.js output.
DIST_DIR="$(dirname "$(dirname "$SW")")"
rm -f "$DIST_DIR"/*.wasm "$DIST_DIR"/*.mjs
rm -f "$DIST_DIR"/assets/ort-wasm-*.wasm "$DIST_DIR"/assets/ort*.mjs
echo "Removed unused hashed ONNX assets from $DIST_DIR"
