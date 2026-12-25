#!/usr/bin/env bash
# Test-merge an upstream release commit into the fork's main and print a Markdown report on stdout.
# Works in a temporary detached worktree; never pushes, tags, or moves a branch.
# Usage: watch.sh --commit <upstream release commit>
set -euo pipefail

# Every release rewrites the version in these files, on both sides.
MANIFESTS=(package.json package-lock.json .claude-plugin/plugin.json .claude-plugin/marketplace.json)

usage() {
  echo "usage: $0 --commit <upstream release commit>" >&2
  exit 2
}

COMMIT=""
while [ $# -gt 0 ]; do
  case "$1" in
    --commit) COMMIT="${2:-}"; shift; [ $# -eq 0 ] || shift ;;
    *) usage ;;
  esac
done
[ -n "$COMMIT" ] || usage

ROOT=$(git rev-parse --show-toplevel)
CHECKS="$ROOT/.github/upstream-watch/checks.tsv"

COMMIT=$(git -C "$ROOT" rev-parse -q --verify "$COMMIT^{commit}") \
  || { echo "upstream commit not found; fetch upstream main first" >&2; exit 1; }
NEW=$(git -C "$ROOT" show "$COMMIT:package.json" | jq -r .version)
PUBLISHED=$(git -C "$ROOT" log -1 --format=%cs "$COMMIT")
VERSION=$(git -C "$ROOT" show main:package.json | jq -r .version)
BASE="${VERSION%-retso.*}"

WT=$(mktemp -d "${TMPDIR:-/tmp}/upstream-watch.XXXXXX")
LOG=$(mktemp "${TMPDIR:-/tmp}/upstream-watch-log.XXXXXX")
cleanup() {
  git -C "$ROOT" worktree remove --force "$WT" >/dev/null 2>&1 || true
  rm -rf "$WT" "$LOG"
  git -C "$ROOT" worktree prune
}
trap cleanup EXIT

git -C "$ROOT" worktree add --detach "$WT" main >&2

wtgit() {
  git -C "$WT" -c user.name=upstream-watch -c user.email=upstream-watch@users.noreply.github.com \
    -c commit.gpgsign=false "$@"
}

# Take the fork's version suffix off first. Otherwise the version lines conflict on every
# release and the checks below never run.
if [ "$VERSION" != "$BASE" ]; then
  for f in "${MANIFESTS[@]}"; do
    [ -f "$WT/$f" ] || continue
    sed "s/\"version\": \"$VERSION\"/\"version\": \"$BASE\"/" "$WT/$f" >"$LOG"
    cat "$LOG" >"$WT/$f"
  done
  wtgit commit -q --no-verify -am "test merge: drop the fork version suffix" >&2
fi

MERGE_STATUS=0
wtgit merge --no-commit --no-ff "$COMMIT" >"$LOG" 2>&1 || MERGE_STATUS=$?
CONFLICT_FILES=$(git -C "$WT" diff --name-only --diff-filter=U)
if [ "$MERGE_STATUS" -ne 0 ] && [ -z "$CONFLICT_FILES" ]; then
  cat "$LOG" >&2
  echo "merge of v$NEW failed without conflicts" >&2
  exit 1
fi
CONFLICTS=0
CONFLICT_LINES=""
if [ -n "$CONFLICT_FILES" ]; then
  CONFLICTS=$(printf '%s\n' "$CONFLICT_FILES" | wc -l | tr -d ' ')
  CONFLICT_LINES=$(printf '%s\n' "$CONFLICT_FILES" | sed 's/.*/- `&`/')
fi

VALIDATE="not run (the merge conflicted)"
RESULT="$CONFLICTS files conflict"
if [ "$CONFLICTS" -eq 0 ]; then
  if "$WT/.github/upstream-watch/validate.sh" >"$LOG" 2>&1; then
    VALIDATE="passed"
    RESULT="clean merge, validate passed"
  else
    VALIDATE=$'failed — last 50 lines:\n\n```\n'"$(tail -n 50 "$LOG")"$'\n```'
    RESULT="clean merge, validate failed"
  fi
fi

CARRIED=""
if [ -f "$CHECKS" ]; then
  while IFS=$'\t' read -r dname fpath pattern subjects; do
    [ -n "$dname" ] || continue
    if git -C "$ROOT" grep -q -F -e "$pattern" "$COMMIT" -- "$fpath"; then
      CARRIED="$CARRIED- **$dname** — \`$fpath\` now contains \`$pattern\`. Fork commits: $subjects"$'\n'
    fi
  done <"$CHECKS"
fi

echo "## Upstream v$NEW (released $PUBLISHED)"
echo
echo "**Result:** $RESULT"
echo
echo "### Merge"
echo
echo "Fork version \`$VERSION\`; test merge of \`${COMMIT:0:8}\` into \`main\`: $CONFLICTS conflicting files."
if [ -n "$CONFLICT_LINES" ]; then
  echo
  printf '%s\n' "$CONFLICT_LINES"
fi
echo
echo "### Validate"
echo
echo "$VALIDATE"
echo
echo "### Fork features upstream now carries"
echo
if [ -n "$CARRIED" ]; then
  printf '%s' "$CARRIED"
else
  echo "None."
fi
