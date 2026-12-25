---
name: claude-hud-fork-release
description: >-
  Release Retso's claude-hud fork (github retsohuang/claude-hud, a fork of
  jarrodwatts/claude-hud) and install it: move the four version files to the next
  `-retso.N` version, commit and tag it, push main and the tag, then update the Claude Code
  plugin on this machine. Asks before the push and before the install. Use this whenever
  Retso says "release claude-hud", "cut a fork release", "ship the HUD", "install the new
  claude-hud", "bump the fork version", types /claude-hud-fork-release, or asks whether
  finished HUD work is released and installed and wants it to be; when an Upstream sync has
  just finished and he wants it out; and when the `fork-release` sdd Stage at finish.after
  calls it. Not for taking upstream's releases into the fork: that is
  /claude-hud-upstream-sync.
---

# claude-hud-fork-release

The fork ships as a Claude Code plugin straight from its own `main`. Claude Code installs an
update only when the plugin's version changes, so a release is a version commit on `main`, and
pushing `main` is what publishes it. The fork has no npm package, Homebrew formula or GitHub
Release. "Releases" in `CONTRIBUTING.md` (a pull request with a `CHANGELOG.md` entry and no tag) is
upstream's process; the fork follows this skill instead.

The steps run in order, because each needs the one before it to be public or in place. If a
step fails, report its exact output and stop. Do not repair it, skip it or retry another way.

The skill takes no argument: the version comes from `package.json`. When Retso asks only to
install a release that is already pushed, for example on another Mac, run
`git fetch --tags origin main`, take the version from the first tag that
`git ls-remote --tags --sort=-v:refname origin 'v*-retso.*'` lists, and go to step 5. If it lists
none, there is no release to install: say so and stop.

Run every command from the checkout the session is in (`git rev-parse --show-toplevel`).
Each Bash call starts a fresh shell, so write `<prev>` and `<version>` below into later
commands as literals.

## 1. Preflight

Stop and name the failed check unless all of these hold:

```bash
git remote get-url origin               # retsohuang/claude-hud, over ssh or https
git status --short                      # empty
git branch --show-current               # main
git fetch --tags origin main
git rev-list --count main..origin/main  # 0: local main is not behind origin/main
.github/upstream-watch/validate.sh      # exits 0
```

A wrong `origin` means this is not the fork, so a release would tag the wrong history. Local
commits ahead of `origin/main` are fine; the release publishes them.

Then find what is being released. `<prev>` is the newest fork release:

```bash
git tag --list 'v*-retso.*' --sort=-v:refname | head -1
```

If that prints nothing, this is the first fork release, and `<prev>` is the commit of upstream's
newest release in `main`, which this prints as `<commit> Release vX.Y.Z`:

```bash
git log main -1 -E --grep='^Release v[0-9]+\.[0-9]+\.[0-9]+( \(#[0-9]+\))?$' --format='%H %s'
```

List the commits since it. `--first-parent` shows an Upstream sync as its one merge commit:

```bash
git log --oneline --first-parent <prev>..HEAD
```

An empty log means there is nothing to release: say so and stop. If the `<prev>` tag is not on
`origin` (`git ls-remote --tags origin refs/tags/<prev>` prints nothing), say too that an
earlier run kept that release local.

## 2. Pick the version

```bash
jq -r .version package.json
```

- `0.23.0-retso.1` → `0.23.0-retso.2`: same upstream version, N + 1.
- `0.24.0`, the plain version an Upstream sync leaves → `0.24.0-retso.1`.

Stop on any other form. The tag must not exist yet, so both of these print nothing; if either
prints a tag, stop:

```bash
git tag --list 'v<version>'
git ls-remote --tags origin 'refs/tags/v<version>'
```

## 3. Release commit and tag

Change only the version, in the four version files. `package-lock.json` holds it twice, at the
top and under `packages[""]`; every other `version` there belongs to a dependency.

```bash
jq -r .version package.json .claude-plugin/plugin.json
jq -r '.version, .packages[""].version' package-lock.json
jq -r .metadata.version .claude-plugin/marketplace.json
git diff --numstat
```

After the edit, the three `jq` commands print five lines, all `<version>`, and `git diff
--numstat` lists only the four files, with `2 2` for `package-lock.json` and `1 1` for the
others.

Leave `CHANGELOG.md` alone. Upstream edits its top in every release, so a fork entry there
would conflict at almost every Upstream sync.

Commit the four files, with a body of one or two sentences on what the release carries for
someone who uses the HUD, written from the log in step 1:

```
Release v<version>

<What changes for a user since the previous release.>
```

Then put a lightweight tag on that commit: `git tag v<version>`.

## 4. Push: ask first

Calling this skill is not a push request, so nothing is pushed before this answer. Ask one
AskUserQuestion that stands alone. It names the version, the tag, and the commits: the log from
step 1, the release commit, and any other commit in `git log --oneline --first-parent
origin/main..main`. It says that pushing `main` publishes the release. Options:

- push: push `main`, then the tag
- stop: push nothing; the commit and the tag stay local

On stop, go to the report. Do not offer the install, because Claude Code reads the plugin from
GitHub. On push:

```bash
git push origin main
git push origin v<version>
```

`main` goes first; push the tag only if that succeeded. Always name the remote and the ref, and
never force. The answer covers these two pushes once; a retry after a failure asks again.

## 5. Install: ask first

The install changes this machine, and neither the account nor the folder tells which machine
it is. Read both:

```bash
scutil --get ComputerName          # the computer's name
cat ~/.config/dotfiles/profile     # its dotfiles profile
```

Ask one AskUserQuestion that states both and the version. Options: install here, or skip the
install. On skip, go to the report.

Work in the main Claude home only. The ccs homes share its plugin records through links, and
a plugin command run with a ccs home as the config dir replaces that link with a private copy.

1. Check where the marketplace comes from. This prints the registered repository:

   ```bash
   jq -r '."claude-hud".source.repo' ~/.claude/plugins/known_marketplaces.json
   ```

   If it is not `retsohuang/claude-hud`, stop and say that `~/.claude/setup-plugins.sh` moves
   it. Do not register it here.

2. Note the checksum of the committed settings, then refresh and update:

   ```bash
   shasum ~/.dotfiles/claude/.claude/settings.json
   CLAUDE_CONFIG_DIR="$HOME/.claude" claude plugin marketplace update claude-hud
   CLAUDE_CONFIG_DIR="$HOME/.claude" claude plugin update claude-hud@claude-hud --scope user
   ```

3. Check the result. Report a failed check and never repair it:

   ```bash
   # one line per install record: scope, version, project path
   jq -r '.plugins["claude-hud@claude-hud"][] | [.scope, .version, .projectPath // ""] | @tsv' \
     ~/.claude/plugins/installed_plugins.json
   # the newest version folder, ordered as Retso's status line command orders them
   ls ~/.claude/plugins/cache/claude-hud/claude-hud | sort -t. -k1,1n -k2,2n -k3,3n -k4,4n | tail -1
   # one line per ccs home, each a link (starts with "l")
   ls -l ~/.ccs/instances/*/plugins/installed_plugins.json
   shasum ~/.dotfiles/claude/.claude/settings.json
   ```

   - The `user` record holds `<version>`.
   - The newest version folder is `<version>`.
   - Every ccs home's file is still a link.
   - The settings checksum is the one from before the update.

   A `project` record is not a failure: report its version and path, and leave it alone.

## 6. Report

- The version, the release commit and the tag, and whether they were pushed.
- The machine, and the result of each check in step 5, with any `project` record.
- After an install: restart running Claude Code sessions to load the new version.
- After a push: each other Mac installs the release by running step 5 of this skill there.
- If the run stopped, the step it stopped before and why, with the exact output of a failure.
