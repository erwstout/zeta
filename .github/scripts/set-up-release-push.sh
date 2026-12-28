#!/usr/bin/env bash
# Makes git (and so semantic-release) push with the release deploy key, the only
# one the rule on main lets through. Fails while nothing is public yet if the key
# is not safe or can't push: later, the image would already have its tags.
# Without a key (e.g. a fork) git keeps the job's token.
# It can't see whether the rule lets deploy keys through: only an admin's token can.
# Usage: set-up-release-push.sh
# Needs: GH_TOKEN (actions: read), GITHUB_REPOSITORY, RUNNER_TEMP, RELEASE_DEPLOY_KEY (may be empty)
set -euo pipefail
retry=$(dirname "$0")/retry.sh

fail() {
  echo "::error::$1 See \"Protecting main\" in docs/releasing.md, then re-run the failed jobs."
  exit 1
}

if [ -z "$RELEASE_DEPLOY_KEY" ]; then
  rules=$("$retry" gh api "repos/$GITHUB_REPOSITORY/rules/branches/main" --jq '.[].type') \
    || fail "The rules on main could not be read."
  if grep -qxE 'pull_request|required_status_checks' <<< "$rules"; then
    fail "main refuses direct pushes, and the RELEASE_DEPLOY_KEY secret is missing."
  fi
  echo "No release key: pushing with the job's token."
  exit
fi

# GitHub creates a missing environment by itself, open to every branch.
environment=repos/$GITHUB_REPOSITORY/environments/release-push
custom=$("$retry" gh api "$environment" --jq '.deployment_branch_policy.custom_branch_policies == true') \
  || fail "The release-push environment could not be read."
[ "$custom" = true ] || fail "The release-push environment must allow only the branch main."
allowed=$("$retry" gh api "$environment/deployment-branch-policies" --jq '[.branch_policies[] | "\(.type // "branch") \(.name)"] | join(", ")') \
  || fail "The branches that release-push allows could not be read."
[ "$allowed" = "branch main" ] || fail "The release-push environment must allow only the branch main (now: ${allowed:-nothing})."

key=$RUNNER_TEMP/release-key
hosts=$RUNNER_TEMP/release-known-hosts
(umask 077; printf '%s\n' "$RELEASE_DEPLOY_KEY" | tr -d '\r' > "$key")
"$retry" gh api meta --jq '.ssh_keys[] | "github.com \(.)"' > "$hosts" || fail "GitHub's SSH host keys could not be read."
git config --local core.sshCommand "ssh -i '$key' -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile='$hosts'"
git remote set-url origin "git@github.com:$GITHUB_REPOSITORY.git"

# Not main: when that has moved on (a re-run after a half-finished release), a
# push is refused whatever the key. A dry run creates nothing.
git push --dry-run origin HEAD:refs/heads/release-push-check \
  || fail "RELEASE_DEPLOY_KEY can't push: its deploy key is missing or has no write access."
echo "Pushing with the release key."
