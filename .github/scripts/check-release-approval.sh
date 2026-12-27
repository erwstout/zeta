#!/usr/bin/env bash
# Fails unless the "release" environment waits for the repository owner's approval.
# GitHub creates a missing environment by itself, without any rule, so naming it
# in release.yml is not enough: without this check a release would go straight out.
# Usage: check-release-approval.sh
# Needs: GH_TOKEN (actions: read), GITHUB_REPOSITORY, GITHUB_REPOSITORY_OWNER
set -euo pipefail

fail() {
  echo "::error::$1 Nothing is released until it is: see \"Approving a release\" in docs/releasing.md."
  exit 1
}

environment=$("$(dirname "$0")/retry.sh" gh api "repos/$GITHUB_REPOSITORY/environments/release") \
  || fail "The release environment could not be read. It must exist and have $GITHUB_REPOSITORY_OWNER as its required reviewer."

# Any one reviewer can approve, so the owner has to be the only one.
reviewers=$(jq -r '[.protection_rules[]? | select(.type == "required_reviewers") | .reviewers[].reviewer | .login // .slug] | join(" ")' <<< "$environment")
[ "${reviewers,,}" = "${GITHUB_REPOSITORY_OWNER,,}" ] \
  || fail "The release environment's only required reviewer must be $GITHUB_REPOSITORY_OWNER (now: ${reviewers:-nobody})."
echo "Releases wait for $reviewers."
