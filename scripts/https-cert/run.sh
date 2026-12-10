#!/usr/bin/env bash
# SDD-90 §4.2.1, criterion 15: `fudic cert --trust` and `fudic preview --https` on Linux, in
# Docker, with the NSS tools (Chromium, Firefox and curl trust it) and without them (FUD1603, and
# curl still trusts it). `pnpm test:https-cert` from the root of the repo.
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
for nss in 1 0; do
  image="fudic-https-cert:nss${nss}"
  echo "== ${image}"
  docker build -f "${root}/scripts/https-cert/Dockerfile" --build-arg "NSS=${nss}" -t "${image}" "${root}"
  docker run --rm "${image}"
done
echo "== https-cert: both images passed"
