# ZETA for a hosted demo on Render (see render.yaml): the published image with
# one change. Render mounts its disk at /data owned by root, so the container
# starts as root, hands /data to the node user, then drops to it.
#
# The Release workflow keeps the version current. An exact one, because Render
# can keep using an old copy of `latest`. Release candidates (release/* branches)
# set it on the generated render-demo branch.
ARG ZETA_IMAGE=ghcr.io/erwstout/zeta:0.32.0-rc.44
FROM ${ZETA_IMAGE}

# Render's proxy calls from its private network (10.x). Visitors come through
# Cloudflare first, so the last X-Forwarded-For hop is Render's, not theirs:
# Cloudflare names them in CF-Connecting-IP, and refuses a request that brings its own.
# Here and not in render.yaml, so every deploy has them without a Blueprint sync.
ENV ZETA_TRUST_PROXY=1 \
    ZETA_TRUSTED_PROXIES=127.0.0.0/8,::1/128,10.0.0.0/8 \
    ZETA_CLIENT_IP_HEADER=CF-Connecting-IP

# Visitors share the demo's password: they can't change it, turn login off or log out other devices.
# To change it, set ZETA_LOCK_LOGIN=0 in Render's Environment for a while (docs/demo.md).
ENV ZETA_LOCK_LOGIN=1

USER root
# chown only when /data isn't node's yet (first boot), so restarts stay fast.
CMD ["sh", "-c", "mkdir -p /data && { [ \"$(stat -c %U /data)\" = node ] || chown -R node:node /data; } && exec setpriv --reuid=node --regid=node --init-groups node dist/index.js"]
