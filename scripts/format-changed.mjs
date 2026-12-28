import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import * as prettier from 'prettier';

const [mode, base, ...extra] = process.argv.slice(2);
if (!['--check', '--write'].includes(mode) || extra.length) {
  throw new Error('Usage: node scripts/format-changed.mjs (--check|--write) [base-commit|--all]');
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
}

// CI supplies the exact base of the PR or push. Locally, include commits on
// this branch plus staged, unstaged and untracked work.
const tracked =
  base === '--all'
    ? git('ls-files', '-z')
    : git(
        'diff',
        '--name-only',
        '-z',
        '--diff-filter=ACMRT',
        '--end-of-options',
        base ?? git('merge-base', 'HEAD', 'origin/main').trim(),
        '--'
      );
const untracked = git('ls-files', '--others', '--exclude-standard', '-z');
const paths = new Set((tracked + untracked).split('\0').filter(Boolean));

let checked = 0;
for (const path of paths) {
  // The index can contain a locally deleted file, symlink or embedded repository.
  if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) continue;
  const info = await prettier.getFileInfo(path, { ignorePath: ['.gitignore', '.prettierignore'] });
  if (info.ignored || !info.inferredParser) continue;

  const source = readFileSync(path, 'utf8');
  const config = await prettier.resolveConfig(path, { editorconfig: true });
  const formatted = await prettier.format(source, { ...config, filepath: path });
  checked++;
  if (source === formatted) continue;
  console.log(path);
  if (mode === '--write') writeFileSync(path, formatted);
  else process.exitCode = 1;
}

console.log(`Prettier checked ${checked} file(s).`);
if (process.exitCode) {
  const command = base ? `npm run format -- ${base}` : 'npm run format';
  console.error(`Run ${command} to fix the files listed above.`);
}
