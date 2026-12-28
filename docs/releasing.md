# Releasing

Merging a feature or a fix to `main` starts a release. The owner approves it before anything is published.

- [Which version comes next](#which-version-comes-next)
- [What a release does](#what-a-release-does)
- [Approving a release](#approving-a-release)
- [Protecting main](#protecting-main)
- [Trying a release first](#trying-a-release-first)

## Which version comes next

[semantic-release](https://semantic-release.org) reads the [commit messages](development.md#commit-messages) on `main` and picks the version:

| Commit | Release |
| --- | --- |
| `feat:` | Minor (0.1.0 → 0.2.0) |
| `fix:`, `perf:`, `revert:` | Patch (0.1.0 → 0.1.1) |
| `feat!:` or a `BREAKING CHANGE:` footer | Minor while ZETA is 0.x |
| `docs:`, `chore:`, `refactor:`, `test:`, `ci:` and others | None |

To ship 1.0, remove the `releaseRules` line in [`.releaserc.json`](../.releaserc.json) and merge a breaking change.

## What a release does

The [Release workflow](../.github/workflows/release.yml) runs on each push to `main` that calls for a release:

1. Runs CI.
2. Waits for the owner's approval.
3. Builds the image for amd64 and arm64, and smoke-tests both.
4. Tags the image (`0.1.0`, `0.1`, `latest`).
5. Updates `CHANGELOG.md` and the version that the Home Assistant app and the Render demo use.
6. Creates the `v0.1.0` git tag and a GitHub release with the notes.
7. Puts the version on the Render demo.

If it fails halfway, use **Re-run failed jobs**.

## Approving a release

GitHub notifies the owner when a run is waiting. Open the run → **Review deployments** → `release`, then:

- **Approve and deploy** to publish it.
- **Reject** to release nothing. The commits stay on `main`, so the next release includes them.

A later merge waits behind an unanswered run. Reject the older run, then approve the newer one, which releases both.

Release candidates need no approval.

**Setup, once:** in the repository's Settings → Environments, make an environment named `release`. Tick **Required reviewers** and add the owner as the only one. Leave **Prevent self-review** off, or the owner can't approve releases they started. The workflow fails if the reviewer is missing.

## Protecting main

`main` only takes pull requests with passing checks. The one exception is the release job, which pushes the changelog and version straight to `main` with a deploy key: a repository owned by a person can't make an exception for the job's own token.

**Setup, once,** in this order:

1. Make an SSH key pair without a passphrase: `ssh-keygen -t ed25519 -N "" -f release-key`.
2. In Settings → Deploy keys, add the public key and tick **Allow write access**. Every deploy key with write access gets past the rule, so keep this the only one.
3. In Settings → Environments, make an environment named `release-push` (or open it, if a release already created it). Under **Deployment branches and tags**, allow only the branch `main`. Add no reviewers. Add the private key as an **environment** secret named `RELEASE_DEPLOY_KEY`, not a repository secret: any branch can read those.
4. Delete both key files.
5. Release once with the old rule. This proves that the key works while nothing can block it. Check that the log of the step **Push with the release key** ends with "Pushing with the release key.": with a missing or misspelled secret, the release still succeeds without it.
6. In Settings → Rules → Rulesets, set the rule for the default branch to:

   | Setting | Value |
   | --- | --- |
   | Bypass list | **Deploy keys** only (remove Repository admin) |
   | Restrict deletions, Block force pushes | On |
   | Require a pull request before merging | On, 0 approvals, squash and rebase only |
   | Require status checks to pass | `Lint, typecheck, test, build`, `Docker image (amd64)`, `Docker image (arm64)`, `Conventional commit messages`, each with **GitHub Actions** as its source |
   | Require branches to be up to date before merging | Off |

7. Watch the next release, the first to use the bypass. If its push to `main` is refused, fix the bypass list and use **Re-run failed jobs** before merging anything else.

If a check is renamed in the workflows, rename it in the rule too, or no PR can merge.

**Replacing the key:** delete it under Deploy keys, then repeat steps 1 to 4. Do this right away if a release dependency is ever compromised, since those run while the key is on disk.

## Trying a release first

A release branch ships several PRs as one release, and puts them on the Render demo before that.

1. Create `release/<version>` from `main` (e.g. `release/0.22.0`). Change the PRs' base to it and squash-merge them there.
2. Each push to the branch runs CI, then deploys it to the demo as a release candidate (e.g. `0.22.0-rc.7`, shown in Settings → Updates). Nothing is released: `latest`, the changelog and Home Assistant stay as they are.
3. Open a PR from the branch to `main` and use **Rebase and merge**, so every change gets its own line in the changelog. Once approved, that publishes the version and moves the demo to it.

The commits decide the version, not the branch name. If they differ, the candidate's run fails and says which version it should be. To update the branch, rebase it on `main`.

### Database migrations

The demo keeps its data from candidate to release:

- Once a candidate has run a migration there, don't edit or drop that migration. Add a new one.
- If two PRs each add a migration, regenerate the one you merge last on the release branch. The demo skips migrations older than its newest one (a test checks their order).

### Hotfix from `main` meanwhile

The demo stays on the candidate. Rebase the release branch on `main` to pick up the fix.

### Dropping a release branch

1. Delete the `render-demo` branch too, or the demo stays on the candidate until a release passes its version.
2. If the candidate had upgraded the database, put back the demo's `zeta-before-…` backup ([how](updating.md#go-back-to-the-version-you-had)) or start over with a new disk.
3. Deploy `main` from Render.

### Set up the demo's deploys, once

1. On Render, copy the **Deploy Hook** URL from the service's Settings. It has `/deploy/srv-` in it; the Blueprint's own hook is a different one.
2. Save it as a repository secret named `RENDER_DEPLOY_HOOK_URL`.
3. If the service came from `render.yaml`, set **Auto Sync** to **No** in its Blueprint's Settings. Otherwise a later change to that file turns auto-deploy back on.

The first deploy through the hook turns off Render's own auto-deploy, so other merges to `main` leave the demo alone.

The `render-demo` branch is generated: don't edit it.
