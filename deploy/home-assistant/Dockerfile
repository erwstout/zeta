# ZETA for Home Assistant: the published image plus a start script.
# Home Assistant builds this on install and passes the version in config.yaml
# as BUILD_VERSION. No RUN steps, so there is nothing to compile.
#
# This folder comes from main, so it can be newer than the image under it
# (before a release, or after restoring an old backup): keep run.mjs working
# with older images. Installed apps only get a change here with a release, so
# commit it as fix: or feat:.
ARG BUILD_VERSION
FROM ghcr.io/erwstout/zeta:${BUILD_VERSION}

ENV ZETA_DATA_DIR=/data/zeta \
    ZETA_HOME_ASSISTANT=1

COPY run.mjs /app/run.mjs

# Home Assistant's /data belongs to root. run.mjs hands ZETA its own folder in
# there, then switches to the node user before it starts ZETA.
USER root
CMD ["node", "/app/run.mjs"]
