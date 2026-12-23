#!/usr/bin/env bash
# Points the Home Assistant app at a released ZETA version. Home Assistant
# offers an update when this version changes, so the image must exist first.
# Usage: set-home-assistant-version.sh <version>
set -euo pipefail
file=$(dirname "$0")/../../deploy/home-assistant/config.yaml
sed -i -E "s/^version: .*/version: \"$1\"/" "$file"
grep -qx "version: \"$1\"" "$file" || { echo "version not set in $file"; exit 1; }
