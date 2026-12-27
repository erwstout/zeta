# Hosted demo on Render

For showing ZETA to others, not for your real library.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/erwstout/zeta)

[`render.yaml`](../render.yaml) sets up one web service on the Starter plan with a 1 GB disk, about $7 a month. It runs the newest release through [`deploy/render/Dockerfile`](../deploy/render/Dockerfile).

> [!IMPORTANT]
> Set a password in Settings right after the first deploy. Login starts off and the demo answers on any host name, so until then anyone with the URL could set one and lock you out.

- **Locked out?** Add `ZETA_RESET_LOGIN=1` in Render's Environment, redeploy, set your password, then remove the variable.
- **Visitors** need the password, so share it with the people you want to show ZETA to. They can't change it, turn login off or log out other devices: the demo sets `ZETA_LOCK_LOGIN=1`.
- **To change the password**, add `ZETA_LOCK_LOGIN=0` in Render's Environment, redeploy, change it in Settings, then remove the variable.
- **Your IGDB key**, once added, is used for every visitor's searches. Exports leave it out; backups include it.

The project's own demo also gets release candidates: see [Releasing](releasing.md#trying-a-release-first).
