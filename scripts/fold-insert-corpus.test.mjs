/**
 * Tests for what is pure in the Insert corpus check (`fold-insert-corpus.mjs`):
 * which files a run reads, where X goes on a path, the sheet's four lines,
 * and the summary — counts only, never a file or a step named. The run
 * itself needs the Fold wasm and a corpus, and is run by hand.
 *
 * Run with `npm run test:scripts`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  chosenFiles,
  insertPositions,
  inventory,
  runFailed,
  sheetLines,
  summaryLines,
} from './fold-insert-corpus.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const steps = (n) => Array.from({ length: n }, (_, k) => ({ id: `s${k + 1}` }));

test('X goes after the sheet, and after the steps a third and two thirds along', () => {
  assert.deepEqual(insertPositions(steps(6)), [
    { position: 'sheet', after: null },
    { position: 'third', after: 's2' },
    { position: 'two_thirds', after: 's4' },
  ]);
  assert.deepEqual(
    insertPositions(steps(3)).map(({ after }) => after),
    [null, 's1', 's2']
  );
  assert.deepEqual(
    insertPositions(steps(9)).map(({ after }) => after),
    [null, 's3', 's6']
  );
});

test('a position with no step, or the step the one before it named, is skipped', () => {
  assert.deepEqual(insertPositions([]), [
    { position: 'sheet', after: null },
    { position: 'third', after: null, skip: 'no_step' },
    { position: 'two_thirds', after: null, skip: 'no_step' },
  ]);
  for (const n of [1, 2]) {
    const [, third, twoThirds] = insertPositions(steps(n));
    assert.deepEqual(third, { position: 'third', after: 's1' });
    assert.deepEqual(twoThirds, { position: 'two_thirds', after: 's1', skip: 'same_step' });
  }
});

/** Whether `p` lies on the line through `a` and `b`. */
const onLine = (p, [a, b]) =>
  Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) < 1e-12;

test("the sheet's lines are its diagonals and middles, each through two points on the paper", () => {
  const square = sheetLines([
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ]);
  assert.deepEqual(
    square.map(({ variant }) => variant),
    ['diag', 'anti', 'midV', 'midH']
  );
  const [diag, anti, midV, midH] = square.map(({ through }) => through);
  assert.ok(onLine([0, 0], diag) && onLine([1, 1], diag));
  assert.ok(onLine([0, 1], anti) && onLine([1, 0], anti));
  assert.ok(onLine([0.5, 0], midV) && onLine([0.5, 1], midV));
  assert.ok(onLine([0, 0.5], midH) && onLine([1, 0.5], midH));
  for (const [p, q] of [diag, anti, midV, midH]) {
    assert.ok(Math.abs(Math.hypot(q[0] - p[0], q[1] - p[1]) - 0.5) < 1e-12);
    for (const [x, y] of [p, q]) assert.ok(x > 0 && x < 1 && y > 0 && y < 1);
  }
  const [wide] = sheetLines([
    [0, 0],
    [2, 0],
    [2, 1],
    [0, 1],
  ]);
  assert.ok(onLine([0, 0], wide.through) && onLine([2, 1], wide.through));
});

test('a run reads files sorted by name, filtered, then every k-th', () => {
  const files = ['b/2.osf', 'a/1.osf', 'b/1.osf', 'a/2.osf', 'c/x.osf'].map((name) => ({
    name,
    path: `/somewhere/${name}`,
  }));
  assert.deepEqual(
    chosenFiles(files, {}).map(({ name }) => name),
    ['a/1.osf', 'a/2.osf', 'b/1.osf', 'b/2.osf', 'c/x.osf']
  );
  assert.deepEqual(
    chosenFiles(files, { sample: 2 }).map(({ name }) => name),
    ['a/1.osf', 'b/1.osf', 'c/x.osf']
  );
  assert.deepEqual(
    chosenFiles(files, { only: 'b/', sample: 2 }).map(({ name }) => name),
    ['b/1.osf']
  );
});

test('every .osf under a folder is named from the folder named; a file by its own name', () => {
  const folder = path.join(REPO, 'tests/fixtures/fold-examples');
  const found = inventory(folder);
  assert.ok(found.length > 0);
  for (const { name, path: at } of found) {
    assert.ok(name.startsWith(`fold-examples${path.sep}`) && name.endsWith('.osf'));
    assert.equal(path.join(path.dirname(folder), name), at);
  }
  const names = found.map(({ name }) => name);
  assert.deepEqual(
    names,
    [...names].sort((a, b) => a.localeCompare(b))
  );
  const [first] = found;
  assert.deepEqual(inventory(first.path), [{ path: first.path, name: path.basename(first.path) }]);
  assert.deepEqual(inventory(path.join(REPO, 'package.json')), []);
});

/** One file's rows, every name in them one the summary must never print. */
const FILE = 'set/secret-file.osf';
const at = (row) => ({ file: FILE, sequence: 'secret-sequence-2', after: null, ...row });
const cleanReport = {
  broken: false,
  differs: 0,
  stops: false,
  offPathBroken: 0,
  offPathDiffers: 0,
};
const ROWS = [
  { kind: 'sequence', file: FILE, sequence: 'secret-sequence-1', skipped: 'read_only' },
  at({ kind: 'skip', after: 'secret-step-9', position: 'two_thirds', reason: 'same_step' }),
  at({
    kind: 'insert',
    position: 'sheet',
    variant: 'diag',
    status: 'walked',
    segments: 1,
    nodes: 2,
    report: cleanReport,
    mismatches: [],
    leak: 0,
    ms: 3,
  }),
  at({
    kind: 'node',
    position: 'sheet',
    variant: 'diag',
    step: 'secret-step-1',
    op: 'valley',
    outcome: 'same',
    before: 'ok',
    by: 'fingerprint',
    placed: true,
    relative: { outcome: 'same', ms: 1 },
    ms: 2,
    faces: 10,
  }),
  at({
    kind: 'node',
    position: 'sheet',
    variant: 'diag',
    step: 'secret-step-2',
    op: 'repeat',
    outcome: 'broken',
    before: 'ok',
    code: 'repeat_choice',
    placed: false,
    ms: 250,
    faces: 300,
    repeat: { walk: 'rebuild', code: 'repeat_choice' },
  }),
  at({
    kind: 'insert',
    after: 'secret-step-1',
    position: 'third',
    variant: 'line_45',
    status: 'walked',
    segments: 4,
    nodes: 1,
    report: { ...cleanReport, broken: true, brokenCode: 'squash_no_flap', differs: 1 },
    mismatches: [
      {
        what: 'predicted',
        step: 'secret-step-3',
        op: 'squash',
        expected: { status: 'ok', code: null },
        replayed: { status: 'broken', code: 'squash_no_flap' },
        parts: ['status', 'code'],
      },
    ],
    leak: 2,
    ms: 5,
  }),
  at({
    kind: 'node',
    after: 'secret-step-1',
    position: 'third',
    variant: 'line_45',
    step: 'secret-step-3',
    op: 'squash',
    outcome: 'differs',
    before: 'ok',
    code: 'placement',
    placed: false,
    relative: { outcome: 'same', ms: 2 },
    ms: 1,
    faces: 60,
  }),
  at({
    kind: 'insert',
    position: 'third',
    variant: 'segment_45',
    status: 'unbuilt',
    code: 'no_segment',
  }),
  at({
    kind: 'insert',
    position: 'third',
    variant: 'line_0',
    status: 'x_refused',
    code: 'near_miss',
  }),
  { kind: 'error', file: FILE, error: 'Error: secret-step-4 threw' },
];

test('the summary counts what the rows hold', () => {
  const lines = summaryLines(ROWS, { files: 1, found: 3, seconds: 12.4, jobs: 2 });
  assert.equal(
    lines[0],
    'files: 1 run of 3 found; sequences 2, skipped whole 1 (read_only 1); errors 1 (file 1)'
  );
  assert.equal(
    lines[1],
    'inserts: 2 walked; positions skipped 1 (same_step 1); X not built 1 (no_segment 1); X refused 1 (near_miss 1); walk refused 0'
  );
  const line = (start) => lines.find((each) => each.startsWith(start));
  assert.equal(
    line('steps under X'),
    'steps under X: 3: same 1, differs 1, broken 1; newly broken 1'
  );
  assert.equal(
    line('relative check in shadow'),
    'relative check in shadow: 2 steps landed before and after; agrees with the walk 1; disagrees 1'
  );
  assert.equal(line('  walk differs'), '  walk differs, relative same: 1 (squash 1)');
  assert.equal(
    line('differs after a folded step'),
    'differs after a folded step that the relative check calls the same: 1 (squash 1)'
  );
  assert.ok(line('repeats under X').includes('D4 rebuilds 1 (repeat_choice 1)'));
  assert.ok(line('repeats under X').includes('repeat_choice refusals 1'));
  assert.equal(line('steps over 200 ms'), 'steps over 200 ms: 1 (repeat 1)');
  assert.equal(line('  under 50'), '  under 50: n 1, p50 2.0, p90 2.0, p99 2.0, max 2.0');
  assert.equal(line('leaks'), 'leaks: 1 inserts, 2 states');
  assert.equal(
    line('mismatches'),
    'mismatches: 1 in 1 inserts; by op kind squash 1; by position third 1; by what predicted 1'
  );
  assert.equal(line('time'), 'time: 12 s wall, 2 jobs');
});

test('the summary never names a file, a sequence or a step', () => {
  for (const line of summaryLines(ROWS, { files: 1, found: 3, seconds: 1, jobs: 1 }))
    assert.ok(!line.includes('secret'), line);
});

test('a run fails on a mismatch, a leak or an error, and only then', () => {
  assert.equal(runFailed(ROWS), true);
  const clean = ROWS.filter((row) => row.kind !== 'error' && !(row.mismatches?.length > 0));
  assert.equal(runFailed(clean), false);
  assert.equal(runFailed([...clean, { ...ROWS[2], leak: 1 }]), true);
  assert.equal(runFailed([...clean, { kind: 'error', file: FILE, error: 'x' }]), true);
});
