#!/usr/bin/env node
/**
 * Two runs of `scripts/repeat-before-after.mjs`, compared row for row
 * (`implementation-plans/fold-3d-repeat.md`, Validation 1).
 *
 * A row is one question: a Repeat prepared (its file, sequence, range and
 * axis), the relation of a step and the step it folds from, a sequence the
 * reader skipped, a file that threw. Steps are named by their ids, so a step
 * on a branch is the same question in both runs. Two rows are identical when
 * everything but the time taken and an error's stack is the same JSON text:
 * status, code, step, refusal, every entry's op, choices and expect,
 * `matched`. Key order is part of that text, as it is of a saved file; a
 * change of key order alone is reported as such.
 *
 *   node scripts/repeat-before-after-compare.mjs <base.jsonl> <after.jsonl>
 *
 * Prints, per kind of row, how many are identical, changed, only in the base
 * run and only in the after run, then the first of each; and the rows that
 * touch a 3D state (`placed`), by status, on each side. Exits 1 unless every
 * row is identical.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** What a row is asked: its kind, file, sequence and, per kind, its range and axis or its steps, by step id. */
function keyOf(row) {
  switch (row.kind) {
    case 'repeat':
      return `repeat ${row.file} #${row.sequence} steps ${row.first}..${row.last} axis ${row.axis.n.join(',')};${row.axis.d}`;
    case 'relation':
      return `relation ${row.file} #${row.sequence} steps ${row.first},${row.second}`;
    case 'sequence':
      return `sequence ${row.file} #${row.sequence}`;
    default:
      return `${row.kind} ${row.file}`;
  }
}

/** Everything a row says but the time it took and an error's stack, which names the run's own bundle. */
function verdict(row) {
  const { ms: _ms, stack: _stack, ...said } = row;
  return JSON.stringify(said);
}

/** A value with its keys sorted at every depth: to tell a change of key order alone. */
function sorted(value) {
  if (Array.isArray(value)) return value.map(sorted);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sorted(value[key])]),
    );
  return value;
}

export function readRun(file) {
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

/** Rows by question; a question asked twice in one run (two inputs naming one file alike) counts its asks. */
function byQuestion(rows) {
  const found = new Map();
  for (const row of rows) {
    let key = keyOf(row);
    for (let n = 2; found.has(key); n++) key = `${keyOf(row)} (${n})`;
    found.set(key, row);
  }
  return found;
}

export function compareRuns(baseRows, afterRows) {
  const [base, after] = [byQuestion(baseRows), byQuestion(afterRows)];
  const kinds = new Map();
  const tally = (row) => {
    if (!kinds.has(row.kind)) kinds.set(row.kind, { identical: 0, changed: 0, onlyBase: 0, onlyAfter: 0 });
    return kinds.get(row.kind);
  };
  const changed = [];
  const onlyBase = [];
  const onlyAfter = [];
  for (const [key, row] of base) {
    const other = after.get(key);
    if (!other) {
      tally(row).onlyBase++;
      onlyBase.push(key);
    } else if (verdict(row) === verdict(other)) {
      tally(row).identical++;
    } else {
      tally(row).changed++;
      const keyOrderOnly = JSON.stringify(sorted(JSON.parse(verdict(row)))) === JSON.stringify(sorted(JSON.parse(verdict(other))));
      changed.push({ key, base: verdict(row), after: verdict(other), keyOrderOnly });
    }
  }
  for (const [key, row] of after)
    if (!base.has(key)) {
      tally(row).onlyAfter++;
      onlyAfter.push(key);
    }
  const placed = (rows) => {
    const statuses = new Map();
    for (const row of rows.values())
      if (row.kind === 'repeat' && row.placed) {
        const status = row.status === 'blocked' ? `blocked ${row.code}` : row.status;
        statuses.set(status, (statuses.get(status) ?? 0) + 1);
      }
    return statuses;
  };
  const errors = [...base.values(), ...after.values()].filter((row) => row.kind === 'error' || row.error);
  return {
    identical: changed.length === 0 && onlyBase.length === 0 && onlyAfter.length === 0,
    rows: { base: base.size, after: after.size },
    kinds,
    changed,
    onlyBase,
    onlyAfter,
    errors,
    placed: { base: placed(base), after: placed(after) },
  };
}

export function compareRunFiles(baseFile, afterFile) {
  return compareRuns(readRun(baseFile), readRun(afterFile));
}

export function printComparison(comparison, shown = 20) {
  const list = (title, items) => {
    if (!items.length) return;
    console.log(`\n${title} (${items.length}):`);
    for (const item of items.slice(0, shown)) console.log(`  ${item}`);
    if (items.length > shown) console.log(`  … and ${items.length - shown} more`);
  };
  list(
    'CHANGED',
    comparison.changed.map(
      (c) => `${c.key}${c.keyOrderOnly ? ' (key order only)' : ''}\n    base:  ${c.base.slice(0, 400)}\n    after: ${c.after.slice(0, 400)}`,
    ),
  );
  list('ONLY IN THE BASE RUN', comparison.onlyBase);
  list('ONLY IN THE AFTER RUN', comparison.onlyAfter);
  list(
    'ERRORS (either run)',
    comparison.errors.map((row) => `${keyOf(row)}: ${String(row.error).split('\n')[0]}`),
  );
  console.log(`\nrows: ${comparison.rows.base} base, ${comparison.rows.after} after`);
  for (const [kind, t] of comparison.kinds)
    console.log(`  ${kind}: ${t.identical} identical, ${t.changed} changed, ${t.onlyBase} only in base, ${t.onlyAfter} only after`);
  for (const side of ['base', 'after']) {
    const statuses = [...comparison.placed[side]].map(([status, n]) => `${n} ${status}`).join(', ');
    console.log(`  touching 3D, ${side}: ${statuses || 'none'}`);
  }
  console.log(comparison.identical ? '\nEVERY ROW IDENTICAL' : '\nROWS DIFFER');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [baseFile, afterFile] = process.argv.slice(2);
  if (!baseFile || !afterFile) throw new Error('usage: repeat-before-after-compare.mjs <base.jsonl> <after.jsonl>');
  const comparison = compareRunFiles(baseFile, afterFile);
  printComparison(comparison);
  process.exitCode = comparison.identical ? 0 : 1;
}
