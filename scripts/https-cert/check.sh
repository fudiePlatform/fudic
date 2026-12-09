#!/usr/bin/env bash
# Runs inside the image of Dockerfile (SDD-90 §4.2.1, criterion 15). NSS=1: Chromium, Firefox and
# curl open the page after `fudic cert --trust`. NSS=0: FUD1603, and curl still trusts it. Then
# `--clean` leaves everything as it was.
set -euo pipefail

cli=/repo/packages/cli/dist/bin.js
fudic() { node "$cli" "$@"; }
here=/repo/scripts/https-cert
url=https://localhost:4173/
trust_dir="$HOME/.fudic/https/trust"

# A Firefox profile with its NSS database, as a user who has opened Firefox once has.
profile="$HOME/.mozilla/firefox/test.default"
mkdir -p "$profile"
timeout 30 firefox-esr --headless --no-remote --profile "$profile" --screenshot /tmp/blank.png about:blank >/dev/null 2>&1 || true

echo "== fudic cert --trust"
fudic cert --trust | tee /tmp/trust.log
if [ "$NSS" = "1" ]; then
  if grep -q FUD1603 /tmp/trust.log; then echo "FUD1603 with certutil installed"; exit 1; fi
else
  grep -q FUD1603 /tmp/trust.log
fi

export SSL_CERT_DIR="/etc/ssl/certs:$trust_dir"
echo "== fudic cert --check"
if [ "$NSS" = "1" ]; then fudic cert --check; else ! fudic cert --check; fi

echo "== fudic preview --https"
cd /repo/examples/basic
fudic preview --https > /tmp/preview.log 2>&1 &
preview=$!
trap 'kill $preview 2>/dev/null || true' EXIT
for _ in $(seq 1 60); do grep -q "ready in" /tmp/preview.log && break; sleep 1; done
cat /tmp/preview.log

echo "== curl"
curl -sSf --http2 -o /dev/null -w "%{http_version} %{http_code}\n" "$url"

if [ "$NSS" = "1" ]; then
  echo "== Chromium and Firefox"
  node "$here/browser.mjs" chrome "$(command -v chromium)" "$url"
  node "$here/browser.mjs" firefox "$(command -v firefox-esr)" "$url" "$profile"
fi

echo "== fudic cert --clean"
fudic cert --clean
kill $preview 2>/dev/null || true
test ! -e "$HOME/.fudic/https"
if curl -sS -o /dev/null "$url" 2>/dev/null; then echo "curl still trusts it after --clean"; exit 1; fi
if [ "$NSS" = "1" ]; then
  for db in "$HOME/.pki/nssdb" "$profile"; do
    if certutil -d "sql:$db" -L -n fudic-localhost >/dev/null 2>&1; then echo "still in $db"; exit 1; fi
  done
fi
echo "== passed (NSS=$NSS)"
