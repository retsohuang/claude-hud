import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('../.github/upstream-watch/', import.meta.url));
const MANIFESTS = ['package.json', '.claude-plugin/plugin.json'];
const skip = process.platform === 'win32' ? 'bash scripts' : false;

function run(command, args, cwd, env = {}) {
  return spawnSync(command, args, { cwd, encoding: 'utf8', env: { ...process.env, ...env } });
}

function git(cwd, ...args) {
  const result = run('git', args, cwd);
  assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function commit(repo, message, files) {
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(repo, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, { mode: file.endsWith('.sh') ? 0o755 : 0o644 });
  }
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', message);
  return git(repo, 'rev-parse', 'HEAD');
}

const manifests = (version) =>
  Object.fromEntries(MANIFESTS.map((file) => [file, `{\n  "name": "fixture",\n  "version": "${version}"\n}\n`]));

// A fork at 1.0.0-retso.1 and an upstream branch with one release after 1.0.0.
function fixture(t, { upstream = {}, checks = '', validateExit = 0, subject = 'Release v1.1.0', version = '1.1.0' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'upstream-watch-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const repo = path.join(root, 'repo');
  const log = path.join(root, 'validate.log');
  fs.mkdirSync(repo);
  git(repo, 'init', '-q', '-b', 'main');
  for (const [key, value] of [['user.name', 'fixture'], ['user.email', 'fixture@example.com'], ['commit.gpgsign', 'false']]) {
    git(repo, 'config', key, value);
  }
  commit(repo, 'Release v1.0.0', { ...manifests('1.0.0'), 'shared.txt': 'base\n' });
  git(repo, 'checkout', '-q', '-b', 'upstream');
  const release = commit(repo, subject, { ...manifests(version), ...upstream });
  commit(repo, 'work after the release', { 'unreleased.txt': 'x\n' });
  git(repo, 'checkout', '-q', 'main');
  const main = commit(repo, 'fork work', {
    ...manifests('1.0.0-retso.1'),
    'shared.txt': 'fork edit\n',
    '.github/upstream-watch/checks.tsv': checks,
    '.github/upstream-watch/validate.sh': `#!/usr/bin/env bash\ncd "$(dirname "$0")/../.."\ncat package.json >> "${log}"\necho "validate output line"\nexit ${validateExit}\n`,
  });
  return { repo, log, release, main };
}

const watch = (f, ref) => run(path.join(DIR, 'watch.sh'), ['--commit', ref], f.repo);
const latest = (f, ref) => run(path.join(DIR, 'latest-release.sh'), [ref], f.repo);

function assertUntouched(f) {
  assert.equal(git(f.repo, 'rev-parse', 'main'), f.main);
  assert.equal(git(f.repo, 'status', '--porcelain'), '');
  assert.equal(git(f.repo, 'worktree', 'list').split('\n').length, 1);
}

test('latest-release finds the release commit and skips the work after it', { skip }, (t) => {
  const f = fixture(t);
  const result = latest(f, 'upstream');
  assert.equal(result.stdout, `${f.release} 1.1.0\n`, result.stderr);
});

test('latest-release accepts a subject with a pull request number', { skip }, (t) => {
  const f = fixture(t, { subject: 'Release v1.1.0 (#12)' });
  assert.equal(latest(f, 'upstream').stdout, `${f.release} 1.1.0\n`);
});

test('latest-release fails when the subject and package.json disagree', { skip }, (t) => {
  const f = fixture(t, { version: '1.2.0' });
  const result = latest(f, 'upstream');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /says v1\.1\.0, but its package\.json says 1\.2\.0/);
});

test('the version lines alone do not count as a conflict', { skip }, (t) => {
  const f = fixture(t, { upstream: { 'other.txt': 'new upstream file\n' } });
  const result = watch(f, f.release);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /\*\*Result:\*\* clean merge, validate passed/);
  assert.match(result.stdout, /None\./);
  assert.match(fs.readFileSync(f.log, 'utf8'), /"version": "1\.1\.0"/);
  assertUntouched(f);
});

test('a conflicting file is reported and validate does not run', { skip }, (t) => {
  const f = fixture(t, { upstream: { 'shared.txt': 'upstream edit\n' } });
  const result = watch(f, f.release);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /\*\*Result:\*\* 1 files conflict/);
  assert.match(result.stdout, /- `shared\.txt`/);
  assert.equal(fs.existsSync(f.log), false);
  assertUntouched(f);
});

test('a failing validate reports the end of its log', { skip }, (t) => {
  const f = fixture(t, { validateExit: 1 });
  const result = watch(f, f.release);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /\*\*Result:\*\* clean merge, validate failed/);
  assert.match(result.stdout, /validate output line/);
  assertUntouched(f);
});

test('a fork feature the release already has is listed as carried', { skip }, (t) => {
  const f = fixture(t, {
    upstream: { 'src/feature.ts': "export const key = 'timeLine';\n" },
    checks: "time line\tsrc/feature.ts\t'timeLine'\tfeat(usage): add the time line\n",
  });
  const result = watch(f, f.release);
  assert.match(result.stdout, /\*\*time line\*\*/);
  assert.match(result.stdout, /feat\(usage\): add the time line/);
  assertUntouched(f);
});

test('a commit with no shared history fails instead of reporting a clean merge', { skip }, (t) => {
  const f = fixture(t);
  git(f.repo, 'checkout', '-q', '--orphan', 'unrelated');
  const unrelated = commit(f.repo, 'unrelated', { 'unrelated.txt': 'x\n' });
  git(f.repo, 'checkout', '-q', 'main');
  const result = watch(f, unrelated);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /failed without conflicts/);
  assert.doesNotMatch(result.stdout, /Result/);
  assertUntouched(f);
});
