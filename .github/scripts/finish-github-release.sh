#!/usr/bin/env bash
# Adds the Docker image to the GitHub release's notes. Safe to run again: if the
# release itself is missing (semantic-release tagged main, then GitHub's API
# failed), it is made first, from CHANGELOG.md.
# Usage: finish-github-release.sh <version>
# Needs: GH_TOKEN, IMAGE, DIGEST
set -euo pipefail
version=$1
tag=v$version

git fetch --tags --force origin
git rev-parse -q --verify "refs/tags/$tag" >/dev/null \
  || { echo "::error::No tag $tag: main moved after the image was built, so nothing was released. The next push to main will release."; exit 1; }

if ! gh release view "$tag" --json tagName >/dev/null 2>&1; then
  # This version's section: from its heading to the next version's.
  notes=$(git show "$tag:CHANGELOG.md" | awk -v heading="## [$version]" 'index($0, "## [") == 1 { on = index($0, heading) == 1; next } on')
  gh release create "$tag" --verify-tag --title "ZETA $version" --notes "$notes"
fi

body=$(gh release view "$tag" --json body -q .body)
grep -qF "$DIGEST" <<< "$body" && { echo "The notes already name the image."; exit; }
# shellcheck disable=SC2016 # the backticks are Markdown
docker_block=$(printf 'Docker image (amd64 + arm64):\n\n```sh\ndocker pull %s:%s\n```\n\nDigest: `%s`' "$IMAGE" "$version" "$DIGEST")
gh release edit "$tag" --title "ZETA $version" --notes "$(printf '%s\n\n%s' "$body" "$docker_block")"
