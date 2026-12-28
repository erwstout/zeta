#!/usr/bin/env bash
# Runs a command up to 5 times, waiting longer after each failure. For registry
# calls: GHCR sometimes can't find an image right after it was pushed.
# Usage: retry.sh <command> [args...]
set -euo pipefail
for wait in 3 6 12 24; do
  # Only the output of the try that worked: gh api prints error bodies to stdout.
  out=$("$@") && { printf '%s\n' "$out"; exit; }
  echo "Failed, trying again in ${wait}s: $*" >&2
  sleep "$wait"
done
exec "$@"
