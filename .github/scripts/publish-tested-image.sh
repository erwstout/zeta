#!/usr/bin/env bash
# Gives the tested image its public tags, then points the Home Assistant app and
# the Render demo at the new version. semantic-release runs this (.releaserc.json)
# right after it has checked that main hasn't moved, and just before it commits
# and tags. So a version number never ends up on an image that isn't released.
# Usage: publish-tested-image.sh <version>
# Needs: VERSION (what the image was built as), IMAGE, DIGEST, TAGS (one per line)
set -euo pipefail
cd "$(dirname "$0")/../.."
[ "$1" = "$VERSION" ] || { echo "::error::The image was built as $VERSION, but this release is $1."; exit 1; }

args=()
while read -r tag; do [ -z "$tag" ] || args+=(-t "$tag"); done <<< "$TAGS"
# One source: a carbon copy, so the tags keep the tested (and attested) digest.
.github/scripts/retry.sh docker buildx imagetools create "${args[@]}" "$IMAGE@$DIGEST"
tagged=$(.github/scripts/retry.sh docker buildx imagetools inspect "$IMAGE:$1" --format '{{json .Manifest.Digest}}' | tr -d '"')
[ "$tagged" = "$DIGEST" ] || { echo "::error::$IMAGE:$1 points at $tagged, not $DIGEST"; exit 1; }

# Home Assistant offers an update when its version changes, so the image has to exist first.
home_assistant=deploy/home-assistant/config.yaml
render=deploy/render/Dockerfile
sed -i -E "s|^version: .*|version: \"$1\"|" "$home_assistant"
sed -i -E "s|^(ARG ZETA_IMAGE=.*:).*|\1$1|" "$render"
grep -qx "version: \"$1\"" "$home_assistant" || { echo "::error::Version not set in $home_assistant"; exit 1; }
grep -qx "ARG ZETA_IMAGE=.*:$1" "$render" || { echo "::error::Version not set in $render"; exit 1; }
