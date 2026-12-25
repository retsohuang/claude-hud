#!/usr/bin/env bash
# Print "<commit> <version>" for the newest upstream release on a ref.
# Upstream stopped tagging at v0.15.0: a release is a "Release vX.Y.Z" commit on its main.
# Usage: latest-release.sh <ref>
set -euo pipefail

REF="${1:?usage: latest-release.sh <ref>}"

LINE=$(git log "$REF" --first-parent -1 -E --grep='^Release v[0-9]+\.[0-9]+\.[0-9]+( \(#[0-9]+\))?$' --format='%H %s')
[ -n "$LINE" ] || { echo "no release commit on $REF" >&2; exit 1; }
COMMIT="${LINE%% *}"
VERSION=$(sed -E 's/^[0-9a-f]+ Release v([0-9.]+).*/\1/' <<<"$LINE")
MANIFEST=$(git show "$COMMIT:package.json" | jq -r .version)
[ "$MANIFEST" = "$VERSION" ] \
  || { echo "release commit $COMMIT says v$VERSION, but its package.json says $MANIFEST" >&2; exit 1; }
echo "$COMMIT $VERSION"
