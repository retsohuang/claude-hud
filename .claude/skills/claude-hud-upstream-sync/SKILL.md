---
name: claude-hud-upstream-sync
description: >-
  Run an Upstream sync of Retso's claude-hud fork (github retsohuang/claude-hud, a fork
  of jarrodwatts/claude-hud): merge upstream's newest "Release vX.Y.Z" commit into the
  fork's main, resolve the conflicts, run the checks, and show every resolution in one
  review question before anything is pushed. Use this whenever Retso says "sync upstream",
  "take the new claude-hud release", "merge upstream", "update the fork to v0.x",
  "upstream-sync", or types /claude-hud-upstream-sync, and when an Upstream Watch report
  says a newer release exists. Never rebases and never force-pushes. Not for releasing or
  installing work that is already on the fork's main.
---

# claude-hud-upstream-sync

An Upstream sync moves the fork onto upstream's newest release by merging that release's
commit into local `main` (ADR-0001). It never rebases and never force-pushes, so every
`-retso.N` version stays in `main`'s history. The Upstream Watch runs the same test merge
weekly (`.github/upstream-watch/watch.sh`), so its report predicts what this skill hits.

Upstream has no release tags after v0.15.0. A release is a `Release vX.Y.Z` commit on its
`main`, and commits after it are not released yet, so merge the release commit, never
`upstream/main` itself.

The skill takes no argument. Nothing is pushed before Retso answers the review question in
step 6.

Run every command from the checkout the session is in (`git rev-parse --show-toplevel`).
Each Bash call starts a fresh shell, so `START`, `REL`, `NEW` and `MERGE` below do not carry
over. Note each value when you compute it and write it into later commands as a literal.

## 1. Preconditions

Refuse to start, naming the failed check, unless all of these hold:

```bash
git status --short                      # empty
git branch --show-current               # main
git remote get-url origin               # retsohuang/claude-hud, over ssh or https
git fetch origin main
git rev-list --count main..origin/main  # 0: local main is not behind origin/main
git fetch --no-tags https://github.com/jarrodwatts/claude-hud.git '+refs/heads/main:refs/remotes/upstream/main'
```

Local commits ahead of `origin/main` are fine; they are synced along. A wrong `origin`
means this is not the fork, so a merge here would land in the wrong history.

Record where `main` is; abort returns to it: `START=$(git rev-parse HEAD)`.

## 2. Find the release

```bash
.github/upstream-watch/latest-release.sh upstream/main   # prints "<REL> <NEW>"
jq -r .version package.json                              # the fork's version
```

If the script fails, upstream changed how it marks releases. Stop and report its message;
do not pick a commit by hand.

`NEW` must be newer than the fork's version without its `-retso.N` part (compare with
`sort -V`). If it is not, say there is no newer release and stop. When several releases are
newer, merge only the newest.

## 3. Merge

```bash
git merge --no-commit --no-ff "$REL"
```

Keep the merge uncommitted while conflicts are resolved and the questions are asked.

## 4. Conflicts

List them with `git diff --name-only --diff-filter=U`.

- `package.json`, `package-lock.json`, `.claude-plugin/plugin.json` and
  `.claude-plugin/marketplace.json` conflict on their version lines on almost every sync,
  because both sides change them at each release. Take upstream's version there.
- Resolve every other conflict yourself. Keep what upstream changed and what the fork's
  features add (the list under "About this fork" in the README).
- `tests/golden/expected.txt` is generated. Resolve the code first, then run
  `npm run test:update-snapshots` and read its diff: only the fork's own features may
  explain a difference from upstream's file.
- `git add` each resolved file. Then `git diff --name-only --diff-filter=U` prints nothing,
  `git diff --cached --check` reports no conflict marker, and all four version files
  hold `NEW`.
- Run `.github/upstream-watch/validate.sh`.

Note one line per conflicted file on how you resolved it, and the validate result. If
validate fails, put that in the review question instead of looping on fixes.

## 5. Fork features upstream now has

`.github/upstream-watch/checks.tsv` has one row per fork feature: name, file, pattern, fork
commit subjects (separated by ` | `), with tabs between the four columns. Upstream has the
feature when its release contains the pattern:

```bash
git grep -q -F -e "$pattern" "$REL" -- "$file"
```

For each such feature, ask Retso (AskUserQuestion) whether to drop the fork's version. Name
the feature, the file and the pattern. Options: drop (revert the fork's commits for it and
remove its `checks.tsv` row and README entry) or keep. If upstream has none of them, go to
step 6.

A drop needs the merge as a commit:

1. `git commit -m "Merge upstream v$NEW"`, then `MERGE=$(git rev-parse HEAD)`.
2. `git revert --no-edit` the feature's commits, newest first. Find each by its exact
   subject in `git log --no-merges --format='%H %s' "$REL..$START"`. If a subject matches no
   commit or a revert conflicts, `git revert --abort`, go back with
   `git reset --hard "$MERGE"`, and ask Retso whether to keep the feature or drop it by hand.
3. Check that the reverts removed no line upstream has. When both sides added the same
   line, the merge keeps one copy and the revert deletes it:

   ```bash
   git diff --name-only "$MERGE" HEAD | while IFS= read -r f; do
     git diff -U0 --no-color "$MERGE" HEAD -- "$f" | sed -n '/^@@/,$p' | grep '^-' | cut -c2- |
       grep '[[:alnum:]]' | while IFS= read -r line; do
         git show "$REL:$f" 2>/dev/null | grep -Fxq -- "$line" && echo "HIT $f: $line"
       done
   done
   ```

   Any `HIT` means the revert is unsafe: `git reset --hard "$MERGE"` and ask as in 2.
4. One commit that removes the feature's `checks.tsv` row and README entry:
   `chore(fork): drop <feature>, now in upstream`.
5. Run `.github/upstream-watch/validate.sh` again.

## 6. The review question

Ask one AskUserQuestion that stands alone: the versions (from, to), each conflicted file
with its resolution, any dropped feature, and the validate result. Options:

- commit and push: commit the merge on local `main`, then push `main` to `origin`
- commit only: commit the merge and push nothing
- abort: put `main` back where it was

Then:

- **abort**: `git merge --abort` while the merge is uncommitted. If step 5 committed it,
  `git reset --hard <START>` with the literal SHA from step 1.
- **commit only / commit and push**: `git commit -m "Merge upstream v$NEW"` if step 5 did
  not commit it already.
- **commit and push**: `git push origin main`, with the remote and branch named and never
  `--force`. The answer covers this one push; a retry after a failure asks again.

## 7. After the sync

The merge leaves upstream's plain version, for example `0.24.0`. Do not bump it here: the
fork's release turns it into `0.24.0-retso.1`. If a `claude-hud-fork-release` skill is
available, offer it. Otherwise report that the sync is done and that nothing was released
or installed.
