# The Linux of SDD-90 §4.2.1: Debian with Node, Chromium, Firefox and, with NSS=1, the NSS tools
# (`certutil`). Built from the root of the repo by run.sh, once with NSS=1 and once with NSS=0.
FROM node:22-bookworm

ARG NSS=1
RUN apt-get update \
  && apt-get install -y --no-install-recommends chromium firefox-esr curl ca-certificates \
  && if [ "$NSS" = "1" ]; then apt-get install -y --no-install-recommends libnss3-tools; fi \
  && rm -rf /var/lib/apt/lists/*

RUN corepack enable
WORKDIR /repo
COPY . .
RUN chown -R node:node /repo
USER node
ENV CI=1
RUN pnpm install --frozen-lockfile \
  && pnpm --filter "@fudic/cli..." --filter "@fudic/example-basic..." build

ENV NSS=${NSS}
CMD ["bash", "scripts/https-cert/check.sh"]
