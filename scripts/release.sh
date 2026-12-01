#!/usr/bin/env bash
# Usage: scripts/release.sh 1.3.1
# Sets the version in manifest.json and package.json, runs the checks and tests, commits and
# creates the tag v<version>. Pushing is left to you: git push && git push origin v<version>
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION="${1:-}"
if [[ ! "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "Usage: scripts/release.sh X.Y.Z" >&2
  exit 1
fi
if [[ -n "$(git status --porcelain)" ]]; then
  echo "Working tree is not clean; commit or stash first." >&2
  exit 1
fi
if git rev-parse -q --verify "refs/tags/v$VERSION" >/dev/null; then
  echo "Tag v$VERSION already exists." >&2
  exit 1
fi

node -e '
  const fs = require("fs");
  for (const f of ["manifest.json", "package.json"]) {
    const data = JSON.parse(fs.readFileSync(f, "utf8"));
    data.version = process.argv[1];
    fs.writeFileSync(f, JSON.stringify(data, null, 2) + "\n");
  }
' "$VERSION"

node scripts/check.js --tag "v$VERSION"
npm test --silent

git add manifest.json package.json
git commit -m "chore: release v$VERSION"
git tag "v$VERSION"
echo "Created v$VERSION. Push with: git push && git push origin v$VERSION"
