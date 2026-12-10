#!/usr/bin/env bash
# Creates (or reuses) an example project that consumes the repo's packages straight from their
# `dist`, through `link:` overrides: rebuilding a package is enough, no pack, no install.
#
#   bash ejemplo.sh <repo> <dir> [tutorial-slug]
#
# With a slug, the project starts as a copy of `tutorials/<slug>/`; without one, as `fudic new`.
# It is reused as it is when <dir> already has node_modules.
set -euo pipefail
repo=$(cd "$1" && (pwd -W 2>/dev/null || pwd))
dir=$2
slug=${3:-}

if [ -d "$dir/node_modules" ]; then
  echo "reused: $dir"
  exit 0
fi

parent=$(dirname "$dir")
mkdir -p "$parent"
if [ -n "$slug" ]; then
  cp -r "$repo/tutorials/$slug" "$dir"
else
  (cd "$parent" && node "$repo/packages/cli/dist/bin.js" new "$(basename "$dir")" --no-install --no-git >/dev/null)
fi

cd "$dir"
{
  echo "overrides:"
  for pkg in "$repo"/packages/*/package.json; do
    name=$(node -p "require(process.argv[1]).name" "$pkg")
    case "$name" in @fudic/*) echo "  '$name': 'link:$(dirname "$pkg")'" ;; esac
  done
  # vitest and happy-dom from the repo too: @fudic/testing, linked, imports the repo's vitest, and
  # a second copy in the project would be another `expect` without the matchers it registers.
  for dep in vitest happy-dom; do
    real=$(cd "$repo/packages/testing/node_modules/$dep" && (pwd -P -W 2>/dev/null || pwd -P))
    echo "  '$dep': 'link:$real'"
  done
} > pnpm-workspace.yaml
# happy-dom is the environment the project's vitest loads, so the project has to see it.
node - <<'JS'
const fs = require('fs');
const p = JSON.parse(fs.readFileSync('package.json', 'utf8'));
p.devDependencies = { ...p.devDependencies, 'happy-dom': '0.0.0' };
fs.writeFileSync('package.json', JSON.stringify(p, null, 2) + String.fromCharCode(10));
JS
pnpm install --silent
# Kept: without it a later `pnpm install` would undo the links. The CLI may then believe it is in
# a workspace; for these examples that does not matter.
echo "ready: $dir"
