// Compare what two `captures.mjs` runs stored: every scene byte for byte (by
// sha256), and every swept step's status, render, words and marks.
//
//   node scripts/perf-3d/diagram/compare.mjs <base.json> <after.json> [<base.json> <after.json> ...]
//
// Exits 1 when anything differs.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const files = process.argv.slice(2);
if (!files.length || files.length % 2)
  throw new Error('usage: node compare.mjs <base.json> <after.json> ...');
let compared = 0;
let differing = 0;
for (let i = 0; i < files.length; i += 2) {
  const [a, b] = [files[i], files[i + 1]].map((file) => JSON.parse(readFileSync(file, 'utf8')));
  const lines = [];
  const names = new Set([...Object.keys(a.scenes), ...Object.keys(b.scenes)]);
  for (const name of names) {
    compared += 1;
    if (a.scenes[name]?.sha256 !== b.scenes[name]?.sha256) {
      differing += 1;
      lines.push(
        `  scene ${name}: ${a.scenes[name]?.sha256?.slice(0, 12)} vs ${b.scenes[name]?.sha256?.slice(0, 12)}`
      );
    }
  }
  const sweepA = new Map((a.sweep ?? []).map((entry) => [entry.name, entry]));
  for (const entry of b.sweep ?? []) {
    compared += 1;
    const before = sweepA.get(entry.name);
    if (JSON.stringify(before) !== JSON.stringify(entry)) {
      differing += 1;
      lines.push(`  step ${entry.name}: ${JSON.stringify(before)} vs ${JSON.stringify(entry)}`);
    }
  }
  if ((a.sweep ?? []).length !== (b.sweep ?? []).length) {
    differing += 1;
    lines.push(`  sweep length ${(a.sweep ?? []).length} vs ${(b.sweep ?? []).length}`);
  }
  console.log(
    `${basename(files[i + 1])}: ${names.size} scenes, ${(b.sweep ?? []).length} swept, ${lines.length ? `${lines.length} differ` : 'identical'}`
  );
  for (const line of lines) console.log(line);
}
console.log(`compared ${compared}, differing ${differing}`);
if (differing) process.exitCode = 1;
