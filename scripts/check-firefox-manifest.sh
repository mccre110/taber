#!/usr/bin/env bash
# Firefox add-on validation requires gecko.data_collection_permissions.
# Taber keeps browsing data on the device, so the declared value is none.
set -euo pipefail

MANIFEST="${1:-dist/firefox/manifest.json}"

if [[ ! -f "$MANIFEST" ]]; then
  echo "Firefox manifest not found: $MANIFEST" >&2
  exit 1
fi

node -e '
const fs = require("fs");
const manifestPath = process.argv[1];
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const permissions =
  manifest?.browser_specific_settings?.gecko?.data_collection_permissions;

if (permissions == null || typeof permissions !== "object") {
  console.error(
    manifestPath +
      " is missing browser_specific_settings.gecko.data_collection_permissions"
  );
  process.exit(1);
}

if (!Array.isArray(permissions.required) || permissions.required.length === 0) {
  console.error(
    manifestPath +
      " must declare browser_specific_settings.gecko.data_collection_permissions.required"
  );
  process.exit(1);
}

console.log(
  "Firefox data_collection_permissions present in " +
    manifestPath +
    ": " +
    JSON.stringify(permissions)
);
' "$MANIFEST"
