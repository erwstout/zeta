# ZETA for a hosted demo on Render (see render.yaml): the published image with
# one change. Render mounts its disk at /data owned by root, so the container
# starts as root, hands /data to the node user, then drops to it.
#
# The Release workflow keeps the version current. An exact one, because Render
# can keep using an old copy of `latest`. Release candidates (release/* branches)
# set it on the generated render-demo branch.
ARG ZETA_IMAGE=ghcr.io/erwstout/zeta:0.26.1-rc.14
FROM ${ZETA_IMAGE}

USER root
# chown only when /data isn't node's yet (first boot), so restarts stay fast.
CMD ["sh", "-c", "mkdir -p /data && { [ \"$(stat -c %U /data)\" = node ] || chown -R node:node /data; } && exec setpriv --reuid=node --regid=node --init-groups node dist/index.js"]
