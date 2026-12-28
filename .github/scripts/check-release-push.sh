#!/usr/bin/env bash
# Fails if the release job can't push its commit to main. semantic-release would
# only find out after the image has its public tags.
# It can't see whether the rule on main lets the deploy key through: only an
# admin's token can.
# Usage: check-release-push.sh
# Needs: GH_TOKEN, GITHUB_REPOSITORY, HAS_KEY (true when the checkout used the deploy key)
set -euo pipefail

fail() {
  echo "::error::$1 See \"Protecting main\" in docs/releasing.md, then re-run the failed jobs."
  exit 1
}

if [ "$HAS_KEY" = true ]; then
  # semantic-release falls back to the job's token, which the rule refuses, when the key can't push.
  git push --dry-run origin HEAD:main || fail "RELEASE_DEPLOY_KEY can't push: its deploy key needs write access."
  exit
fi

rules=$("$(dirname "$0")/retry.sh" gh api "repos/$GITHUB_REPOSITORY/rules/branches/main" --jq '.[].type') \
  || fail "The rules on main could not be read."
if grep -qx pull_request <<< "$rules"; then
  fail "main only takes pull requests, and the RELEASE_DEPLOY_KEY secret is missing."
fi
