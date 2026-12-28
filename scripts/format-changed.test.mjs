import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('checks and formats branch and working-tree changes while preserving parity inputs', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'ori-format-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd });
  const script = fileURLToPath(new URL('./format-changed.mjs', import.meta.url));
  const run = (...args) =>
    spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });
  const write = (path, text) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), text);
  };
  const read = (path) => readFileSync(join(cwd, path), 'utf8');

  git('init', '--quiet');
  git('config', 'user.name', 'Formatting test');
  git('config', 'user.email', 'format@example.invalid');
  git('config', 'commit.gpgSign', 'false');
  for (const config of ['.prettierrc.json', '.prettierignore', '.gitignore']) {
    copyFileSync(new URL(`../${config}`, import.meta.url), join(cwd, config));
  }
  const bad = 'export const message="hi"';
  const good = "export const message = 'hi';\n";
  write('legacy.ts', bad);
  write('removed.ts', bad);
  write('edited.ts', good);
  git('add', '.');
  git('commit', '--quiet', '-m', 'Base');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');

  write('branch.ts', bad);
  git('add', 'branch.ts');
  git('commit', '--quiet', '-m', 'Branch change');
  git('rm', '--quiet', 'removed.ts');
  write('edited.ts', bad);
  write('staged.ts', bad);
  git('add', 'staged.ts');
  write('new file [1].ts', bad);
  const excluded = [
    'third_party/upstream.js',
    'apps/web/src/generated/bindings.ts',
    'apps/web/src/keys.generated.ts',
    'tests/fixtures/sample.js',
    'sample.fold',
    'package-lock.json',
  ];
  for (const path of excluded) write(path, bad);

  const check = run('--check');
  assert.equal(check.status, 1, check.stderr);
  const changed = ['branch.ts', 'edited.ts', 'staged.ts', 'new file [1].ts'];
  for (const path of changed) {
    assert.ok(check.stdout.split('\n').includes(path), check.stdout);
    assert.equal(read(path), bad);
  }
  const fix = run('--write');
  assert.equal(fix.status, 0, fix.stderr);
  for (const path of changed) assert.equal(read(path), good);
  for (const path of ['legacy.ts', ...excluded]) assert.equal(read(path), bad);
  assert.equal(run('--check').status, 0);
  const audit = run('--check', '--all');
  assert.equal(audit.status, 1);
  assert.ok(audit.stdout.split('\n').includes('legacy.ts'), audit.stdout);

  write('branch.ts', bad);
  assert.equal(run('--check', 'HEAD').status, 0); // identical to the committed content
  assert.equal(run('--check').status, 1); // still part of the branch diff
});
