/**
 * Tests for what is pure in the Insert corpus check (`fold-insert-corpus.mjs`):
 * which files a run reads, where X goes on a path and along which lines, the
 * summary — counts only, never a file or a step named — and, over a stand-in
 * app and engine, that a sequence that throws ends only itself and what an
 * insert left of the engine's states. The run itself needs the Fold wasm and
 * a corpus, and is run by hand.
 *
 * Run with `npm run test:scripts`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  brokenFields,
  chosenFiles,
  DELETED_BUCKETS,
  fileRows,
  FOLD_TOOLS,
  FOLDED_FOLD_VARIANTS,
  FOLDED_VARIANTS,
  insertPositions,
  inventory,
  REPEAT_VARIANT,
  runFailed,
  sheetLines,
  stateCounts,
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
  unchecked: 0,
  stops: false,
  offPathBroken: 0,
  offPathDiffers: 0,
  offPathUnchecked: 0,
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
    violations: [],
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
    violations: [],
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
    'relative check in shadow: 2 steps landed before and after'
  );
  assert.equal(
    line('  judged by the absolute check'),
    '  judged by the absolute check: 2; the relative check agrees 1, disagrees 1'
  );
  assert.equal(line('    walk differs'), '    walk differs, relative same: 1 (squash 1)');
  assert.equal(
    line('  judged by the relative check'),
    '  judged by the relative check itself, so agreeing by construction: 0; agrees 0, disagrees 0'
  );
  assert.equal(
    line('differs after a folded step'),
    'differs after a folded step that the relative check calls the same: 1 (squash 1)'
  );
  assert.equal(
    line('reports of walked inserts'),
    'reports of walked inserts (one can show several): clean 1, differs 1, broken 1, stops 0, off-path changes 0, unchecked 0, off-path unchecked 0'
  );
  assert.ok(line('repeats under X').includes('D4 rebuilds 1 (repeat_choice 1)'));
  assert.ok(line('repeats under X').includes('repeat_choice refusals 1'));
  assert.equal(line('steps over 200 ms'), 'steps over 200 ms: 1 (repeat 1)');
  assert.equal(line('  under 50'), '  under 50: n 1, p50 2.0, p90 2.0, p99 2.0, max 2.0');
  assert.equal(
    line('leaks'),
    'leaks: 1 inserts held 2 states; 0 inserts released 0 states they did not land'
  );
  assert.equal(
    line('mismatches'),
    'mismatches: 1 in 1 inserts; by op kind squash 1; by position third 1; by what predicted 1'
  );
  assert.equal(
    line('D9 violations'),
    'D9 violations: 0 in 0 of 2 inserts written as Insert anyway writes them; by op kind none; by position none; by what none'
  );
  assert.equal(line('time'), 'time: 12 s wall, 2 jobs');
});

test('an insert with a step it could not check is counted apart, never as clean (D8)', () => {
  const walked = (report) =>
    at({
      kind: 'insert',
      position: 'sheet',
      variant: 'diag',
      status: 'walked',
      segments: 1,
      nodes: 1,
      report: { ...cleanReport, ...report },
      mismatches: [],
      leak: 0,
      ms: 1,
    });
  const rows = [...ROWS, walked({ unchecked: 2 }), walked({ offPathUnchecked: 1 })];
  assert.equal(
    summaryLines(rows, { files: 1, found: 3, seconds: 1, jobs: 1 }).find((each) =>
      each.startsWith('reports of walked inserts')
    ),
    'reports of walked inserts (one can show several): clean 1, differs 1, broken 1, stops 0, off-path changes 0, unchecked 1, off-path unchecked 1'
  );
});

test('the summary never names a file, a sequence or a step', () => {
  for (const line of summaryLines(ROWS, { files: 1, found: 3, seconds: 1, jobs: 1 }))
    assert.ok(!line.includes('secret'), line);
});

test('a run fails on a mismatch, a D9 violation, a leak or an error, and only then', () => {
  assert.equal(runFailed(ROWS), true);
  const clean = ROWS.filter((row) => row.kind !== 'error' && !(row.mismatches?.length > 0));
  assert.equal(runFailed(clean), false);
  assert.equal(runFailed([...clean, { ...ROWS[2], leak: 1 }]), true);
  assert.equal(runFailed([...clean, { kind: 'error', file: FILE, error: 'x' }]), true);
  const notOk = { what: 'not_ok', step: 'secret-step-1', op: 'valley', now: 'changed' };
  assert.equal(runFailed([...clean, { ...ROWS[2], violations: [notOk] }]), true);
});

test('an insert that let go of a state it did not land fails the run, and is counted apart from one that held states', () => {
  const clean = ROWS.filter((row) => row.kind !== 'error' && !(row.mismatches?.length > 0));
  const overReleased = { ...ROWS[2], leak: -1 };
  assert.equal(runFailed([...clean, overReleased]), true);
  const lines = summaryLines([...clean, overReleased, { ...ROWS[2], leak: 3 }], {
    files: 1,
    found: 1,
    seconds: 1,
    jobs: 1,
  });
  assert.equal(
    lines.find((each) => each.startsWith('leaks')),
    'leaks: 1 inserts held 3 states; 1 inserts released 1 states they did not land'
  );
});

/** The engine's states as the run reads them: how many it holds, and a summary only of one it holds. */
const heldStates = (held) => ({
  live: () => held.size,
  summary: (state) => {
    if (!held.has(state)) throw { code: 'unknown_state', message: `unknown state ${state}` };
    return {};
  },
});

test("an insert that let go of one of the old replay's states is seen though a state it forgot to release brings the count back", () => {
  // The old replay holds 1, 2 and 3; the insert let 2 go and kept its own 7.
  const counts = stateCounts(heldStates(new Set([1, 3, 7])), 3, [1, 2, 3]);
  assert.deepEqual(counts, { leak: 0, freed: 1 });
  const clean = ROWS.filter((row) => row.kind !== 'error' && !(row.mismatches?.length > 0));
  const hidden = { ...ROWS[2], ...counts };
  assert.equal(runFailed(clean), false);
  assert.equal(runFailed([...clean, hidden]), true);
  assert.equal(
    summaryLines([...clean, hidden], { files: 1, found: 1, seconds: 1, jobs: 1 }).find((each) =>
      each.startsWith('leaks')
    ),
    'leaks: 1 inserts held 1 states; 1 inserts released 1 states they did not land'
  );
  // Nothing let go and nothing kept: nothing to count.
  assert.deepEqual(stateCounts(heldStates(new Set([1, 2, 3])), 3, [1, 2, 3]), {
    leak: 0,
    freed: 0,
  });
});

test('what the engine throws for any other reason than a state it does not hold is thrown on', () => {
  const broken = {
    live: () => 1,
    summary: () => {
      throw { code: 'invalid_input', message: 'no' };
    },
  };
  assert.throws(() => stateCounts(broken, 1, [1]), { code: 'invalid_input' });
});

test("a broken step's row holds the choices it stores, and for choice_broken the engine's sub-cause, asked again on the parent it was folded from", () => {
  const choices = {
    opening: [
      {
        upper: [
          [0.6, 0.1],
          [0.6, 0.4],
        ],
      },
    ],
  };
  const step = {
    id: 'secret-step',
    parent: 'secret-parent',
    op: { kind: 'outside-reverse' },
    choices,
  };
  const brokenAt = (code) => ({ at: 'secret-step', code });
  const asked = [];
  const refusing = {
    step: (state, op, given) => {
      asked.push([state, op, given]);
      return {
        status: 'refused',
        refusal: { code: 'choice_broken', broken: 'opening', opening: 0 },
        fixes: [],
        faces: [],
        vertices: [],
      };
    },
    release: () => assert.fail('nothing landed'),
  };
  assert.deepEqual(brokenFields(refusing, 7, step, brokenAt('choice_broken')), {
    choices,
    broken: { broken: 'opening', opening: 0 },
  });
  assert.deepEqual(asked, [[7, step.op, choices]]);
  // Any other code, no parent, or a step that stores no choices: nothing is asked.
  assert.deepEqual(brokenFields(refusing, 7, step, brokenAt('tuck_infeasible')), { choices });
  assert.deepEqual(brokenFields(refusing, null, step, brokenAt('choice_broken')), { choices });
  const bare = { id: step.id, parent: step.parent, op: step.op };
  assert.deepEqual(brokenFields(refusing, 7, bare, brokenAt('fan_ray_blocked')), {});
  assert.equal(asked.length, 1);
  // A locked step, or none: nothing.
  assert.deepEqual(
    brokenFields(refusing, 7, { ...step, unknown: {} }, brokenAt('choice_broken')),
    {}
  );
  assert.deepEqual(brokenFields(refusing, 7, undefined, brokenAt('choice_broken')), {});
  // A state it lands after all is let go, and adds nothing.
  const released = [];
  const landing = {
    step: () => ({ status: 'ok', state: 12, fingerprint: 'fs1:0' }),
    release: (states) => released.push(...states),
  };
  assert.deepEqual(brokenFields(landing, 7, step, brokenAt('choice_broken')), { choices });
  assert.deepEqual(released, [12]);
});

test("after a folded step X runs along each line and the segment through every layer, and on the top flap, the Precrease tool's default, each named apart", () => {
  assert.deepEqual(
    FOLDED_VARIANTS.map(({ variant, degrees, extent, seed }) => [variant, degrees, extent, seed]),
    [
      ['line_0', 0, 'whole', 'every-layer'],
      ['line_45', 45, 'whole', 'every-layer'],
      ['line_90', 90, 'whole', 'every-layer'],
      ['line_135', 135, 'whole', 'every-layer'],
      ['segment_45', 45, 'segment', 'every-layer'],
      ['line_0_top', 0, 'whole', 'top-flap'],
      ['line_45_top', 45, 'whole', 'top-flap'],
      ['line_90_top', 90, 'whole', 'top-flap'],
      ['line_135_top', 135, 'whole', 'top-flap'],
      ['segment_45_top', 45, 'segment', 'top-flap'],
    ]
  );
});

test('X is also a valley and a mountain fold through every layer along each whole line, named apart (D8)', () => {
  assert.deepEqual(FOLD_TOOLS, ['valley', 'mountain']);
  assert.deepEqual(
    FOLDED_FOLD_VARIANTS.map(({ variant, degrees, extent, seed, tool }) => [
      variant,
      degrees,
      extent,
      seed,
      tool,
    ]),
    [
      ['line_0_valley', 0, 'whole', 'every-layer', 'valley'],
      ['line_45_valley', 45, 'whole', 'every-layer', 'valley'],
      ['line_90_valley', 90, 'whole', 'every-layer', 'valley'],
      ['line_135_valley', 135, 'whole', 'every-layer', 'valley'],
      ['line_0_mountain', 0, 'whole', 'every-layer', 'mountain'],
      ['line_45_mountain', 45, 'whole', 'every-layer', 'mountain'],
      ['line_90_mountain', 90, 'whole', 'every-layer', 'mountain'],
      ['line_135_mountain', 135, 'whole', 'every-layer', 'mountain'],
    ]
  );
});

/** A real fold's row: `row` with X a `tool` fold along its line. */
const asFold = (row, tool = 'valley') => ({ ...row, variant: `${row.variant}_${tool}`, tool });
const META = { files: 1, found: 1, seconds: 1, jobs: 1 };

test("a real fold's rows are read apart, under their heading: every line before it is the precreases' and the repeats' as it was (D8)", () => {
  const brokeX = at({
    kind: 'insert',
    position: 'sheet',
    variant: 'diag',
    status: 'walked',
    ends: 'failed',
    cause: 'broken',
    segments: 1,
    nodes: 1,
    report: { ...cleanReport, broken: true, brokenCode: 'nothing_stays' },
    mismatches: [],
    leak: 0,
    ms: 2,
  });
  const broke = at({
    kind: 'node',
    position: 'sheet',
    variant: 'diag',
    step: 'secret-step-1',
    op: 'valley',
    outcome: 'broken',
    before: 'ok',
    code: 'nothing_stays',
    placed: false,
    ms: 250,
    faces: 10,
  });
  const unbuilt = at({
    kind: 'insert',
    position: 'third',
    variant: 'line_0',
    status: 'unbuilt',
    code: 'no_moving_side',
  });
  const folds = [asFold(brokeX), asFold(broke), asFold(unbuilt, 'mountain')];
  const before = summaryLines(ROWS, META);
  const lines = summaryLines([...ROWS, ...folds], META);
  const heading = lines.findIndex((each) => each.startsWith('real folds'));
  assert.ok(heading > 0);
  assert.deepEqual(lines.slice(0, heading), before.slice(0, heading));
  assert.deepEqual(lines.slice(heading, heading + 7), [
    "real folds, X a valley or a mountain fold through every layer along the same whole lines (_valley, _mountain; every line above is the precreases' and the repeats' only):",
    '  inserts: 1 walked; X not built 1 (no_moving_side 1); X refused 0; walk refused 0',
    '  walked by position: sheet 1; by variant: diag_valley 1',
    '  steps under X: 1: broken 1; newly broken 1',
    '    valley 1: broken 1',
    '  broken by: nothing_stays 1',
    '  steps over 200 ms: 1 (valley 1)',
  ]);
  assert.equal(
    lines[heading + 8],
    '  leaks: 0 inserts held 0 states; 0 inserts released 0 states they did not land'
  );
  // None of them puts a name in the summary, and a run puts in no real fold: no heading.
  for (const line of lines) assert.ok(!line.includes('secret'), line);
  assert.ok(!before.some((each) => each.startsWith('real folds')));
});

test("a real fold's mismatch or leak fails the run, and is counted under its heading", () => {
  const clean = ROWS.filter((row) => row.kind !== 'error' && !(row.mismatches?.length > 0));
  const parted = asFold(ROWS[5]);
  assert.equal(runFailed([...clean, parted]), true);
  assert.equal(runFailed([...clean, asFold({ ...ROWS[2], leak: 1 })]), true);
  const lines = summaryLines([...clean, parted], META);
  assert.equal(
    lines.find((each) => each.startsWith('  mismatches')),
    '  mismatches: 1 in 1 inserts; by op kind squash 1; by position third 1; by what predicted 1'
  );
  assert.equal(
    lines.find((each) => each.startsWith('mismatches')),
    'mismatches: 0 in 0 inserts; by op kind none; by position none; by what none'
  );
});

/** An insert's row, walked unless `extra` says otherwise, that the session would end as `ends`. */
const ended = (tool, ends, extra = {}) =>
  at({
    kind: 'insert',
    position: 'third',
    variant: 'line_0',
    tool,
    status: 'walked',
    ends,
    report: cleanReport,
    mismatches: [],
    violations: [],
    leak: 0,
    ms: 1,
    ...extra,
  });
const refused = (code) => ({ status: 'walk_refused', code });

test("every insert's end is counted by X's kind, as the session would end it: at once, after its review, failed — Insert anyway deleting steps — and why, or not let in (D3, D9)", () => {
  const rows = [
    ended('mountain', 'failed', { cause: 'broken', deleted: 3 }),
    ended('precrease', 'clean'),
    ended('precrease', 'review'),
    ended('precrease', 'failed', { cause: 'broken', deleted: 1 }),
    ended('precrease', 'failed', {
      cause: 'refused',
      deleted: 4,
      ...refused('insert_not_insertable'),
    }),
    ended('repeat', 'blocked', refused('insert_target_moved')),
    at({ kind: 'insert', position: 'third', variant: 'line_0', tool: 'valley', status: 'unbuilt' }),
  ];
  assert.equal(
    summaryLines(rows, META).find((each) => each.startsWith("inserts by X's kind")),
    "inserts by X's kind, as the session would end them (D3, D9): precrease 4: clean 1, review 1, failed 2 (broken 1, refused 1); repeat 1: blocked 1; mountain 1: failed 1 (broken 1)"
  );
  assert.equal(
    summaryLines(ROWS, META).find((each) => each.startsWith("inserts by X's kind")),
    "inserts by X's kind, as the session would end them (D3, D9): none"
  );
});

test('the steps Insert anyway would delete are counted by X’s kind, each failed insert’s bucketed as `deleted_bucket` buckets them (D9)', () => {
  const failed = (tool, deleted) => ended(tool, 'failed', { cause: 'broken', deleted });
  const rows = [
    failed('valley', 1),
    failed('valley', 1),
    failed('valley', 4),
    failed('valley', 31),
    failed('valley', 640),
    failed('precrease', 2),
    // An insert that did not fail deletes nothing, and is not counted.
    ended('precrease', 'review'),
    ended('mountain', 'clean'),
  ];
  assert.equal(
    summaryLines(rows, META).find((each) => each.startsWith('steps Insert anyway would delete')),
    "steps Insert anyway would delete, by X's kind (D9; per failed insert, bucketed as deleted_bucket is): precrease 1 failed, 2 steps (<=5 1); valley 5 failed, 677 steps (<=1 2, <=5 1, <=50 1, >500 1)"
  );
  assert.equal(
    summaryLines(ROWS, META).find((each) => each.startsWith('steps Insert anyway would delete')),
    "steps Insert anyway would delete, by X's kind (D9; per failed insert, bucketed as deleted_bucket is): none"
  );
});

test('the steps Insert anyway deletes are bucketed as `fold insert ended` sends them', () => {
  const events = readFileSync(path.join(REPO, 'apps/web/src/analytics/events.ts'), 'utf8');
  const [, ladder] = events.match(/export const COUNT_BUCKETS = \[([^\]]*)\]/) ?? [];
  assert.ok(ladder, 'COUNT_BUCKETS is where the corpus check reads it');
  assert.deepEqual(DELETED_BUCKETS, ladder.split(',').map(Number));
});

/** A walked insert's row whose write as Insert anyway writes it broke D9's promise as `violations` say. */
const violating = (violations, extra = {}) =>
  ended('precrease', 'failed', {
    after: 'secret-step-1',
    cause: 'broken',
    deleted: 2,
    report: { ...cleanReport, broken: true, brokenCode: 'nothing_stays' },
    violations,
    ...extra,
  });

test('a D9 violation is counted beside the mismatches: a step OK before and Changed or Broken now, one Changed before and Broken now, or one deleted and still there (D9)', () => {
  const clean = ROWS.filter((row) => row.kind !== 'error' && !(row.mismatches?.length > 0));
  const twoParted = violating([
    { what: 'not_ok', step: 'secret-step-2', op: 'squash', now: 'broken' },
    { what: 'kept', step: 'secret-step-3', op: 'valley', now: 'brokenAbove' },
  ]);
  const rows = [
    ...clean,
    twoParted,
    violating(
      [
        { what: 'not_ok', step: 'secret-step-4', op: 'squash', now: 'changed' },
        { what: 'broken', step: 'secret-step-5', op: 'valley', now: 'broken' },
      ],
      { position: 'sheet', after: null }
    ),
    // A walk refused where X can only be the last step: its write is checked as any other.
    violating([], { ...refused('insert_not_insertable'), cause: 'refused' }),
  ];
  const lines = summaryLines(rows, META);
  assert.equal(
    lines.find((each) => each.startsWith('D9 violations')),
    'D9 violations: 4 in 2 of 4 inserts written as Insert anyway writes them; by op kind squash 2, valley 2; by position sheet 2, third 2; by what not_ok 2, broken 1, kept 1'
  );
  assert.equal(runFailed(rows), true);
  for (const line of lines) assert.ok(!line.includes('secret'), line);
  // A real fold's are counted under its heading, the precreases' line left as it was.
  const folds = summaryLines([...clean, asFold(twoParted)], META);
  assert.equal(
    folds.find((each) => each.startsWith('  D9 violations')),
    '  D9 violations: 2 in 1 of 1 inserts written as Insert anyway writes them; by op kind squash 1, valley 1; by position third 2; by what kept 1, not_ok 1'
  );
  assert.equal(
    folds.find((each) => each.startsWith('D9 violations')),
    'D9 violations: 0 in 0 of 1 inserts written as Insert anyway writes them; by op kind none; by position none; by what none'
  );
});

/** The summary's lines from the first that starts with `start`. */
const linesFrom = (lines, start) => lines.slice(lines.findIndex((each) => each.startsWith(start)));

/** An insert after a folded step, walked, and the one step under it. */
const afterFolded = (variant, segments, node) => [
  at({
    kind: 'insert',
    after: 'secret-step-1',
    position: 'third',
    variant,
    status: 'walked',
    segments,
    nodes: 1,
    report: cleanReport,
    mismatches: [],
    leak: 0,
    ms: 1,
  }),
  at({
    kind: 'node',
    after: 'secret-step-1',
    position: 'third',
    variant,
    step: 'secret-step-5',
    before: 'ok',
    placed: false,
    ms: 1,
    faces: 20,
    ...node,
  }),
];

test('the summary splits what X made by variant, and the inserts after a folded step by seed', () => {
  const rows = [
    ...ROWS.slice(2, 4),
    ...afterFolded('segment_45_top', 1, { op: 'valley', outcome: 'same', by: 'placement' }),
    ...afterFolded('line_45', 4, {
      op: 'repeat',
      outcome: 'broken',
      code: 'segment_not_on_a_face',
      repeat: { walk: 'rebuild', code: 'segment_not_on_a_face' },
    }),
    ...afterFolded('line_45_top', 2, {
      op: 'repeat',
      outcome: 'same',
      by: 'placement',
      rebuilt: true,
      repeat: { walk: 'rebuild' },
    }),
    ...afterFolded('segment_45', 7, { op: 'valley', outcome: 'same', by: 'fingerprint' }),
    ...afterFolded(REPEAT_VARIANT, 2, {
      op: 'repeat',
      outcome: 'broken',
      code: 'repeat_unsupported',
      repeat: { walk: 'rebuild', code: 'repeat_unsupported' },
    }),
  ];
  const lines = summaryLines(rows, { files: 1, found: 1, seconds: 1, jobs: 1 });
  assert.deepEqual(linesFrom(lines, "X's creases and marks").slice(0, 7), [
    "X's creases and marks, after the sheet: 1 1",
    "X's creases and marks, after a folded step, by variant (_top: on the top flap, else through every layer; repeat: a repeat of precreases):",
    '  line_45: 3-5 1',
    '  segment_45: 6+ 1',
    '  line_45_top: 2 1',
    '  segment_45_top: 1 1',
    '  repeat: 2 1',
  ]);
  assert.deepEqual(linesFrom(lines, 'after a folded step').slice(0, 3), [
    'after a folded step, through every layer: 2 inserts walked; steps under X 2: same 1, broken 1; newly broken 1; D4 rebuilds 1 (segment_not_on_a_face 1)',
    "after a folded step, on the top flap (the tool's default): 2 inserts walked; steps under X 2: same 2; newly broken 0; D4 rebuilds 1 (ok 1)",
    // A Repeat X inside a later Repeat's range: that one is never built again around it (D7).
    'after a folded step, a repeat of precreases: 1 inserts walked; steps under X 1: broken 1; newly broken 1; D4 rebuilds 1 (repeat_unsupported 1)',
  ]);
});

test("the walk's own relative judgements are counted apart from the absolute ones the shadow tests", () => {
  const node = (step, outcome, extra) =>
    at({
      kind: 'node',
      after: 'secret-step-1',
      position: 'third',
      variant: 'line_0',
      step,
      op: 'valley',
      outcome,
      before: 'ok',
      placed: false,
      ms: 1,
      faces: 10,
      ...extra,
    });
  const said = (outcome, code) => ({ outcome, ...(code ? { code } : {}), ms: 1 });
  const rows = [
    node('secret-a', 'same', { by: 'fingerprint', relative: said('same') }),
    node('secret-b', 'same', { by: 'placement', relative: said('differs', 'repeat_material') }),
    node('secret-c', 'differs', {
      code: 'moved_whole',
      relative: said('differs', 'repeat_material'),
    }),
    node('secret-d', 'same', { by: 'relative', relative: said('same') }),
    node('secret-e', 'differs', {
      code: 'repeat_creases',
      relative: said('differs', 'repeat_creases'),
    }),
    node('secret-f', 'unchecked', {
      code: 'repeat_limit',
      relative: said('unchecked', 'repeat_limit'),
    }),
    node('secret-g', 'differs', { code: 'repeat_order', relative: said('error', 'Error: #') }),
  ];
  const lines = summaryLines(rows, { files: 1, found: 1, seconds: 1, jobs: 1 });
  assert.deepEqual(linesFrom(lines, 'relative check in shadow').slice(0, 6), [
    'relative check in shadow: 7 steps landed before and after',
    '  judged by the absolute check: 3; the relative check agrees 2, disagrees 1',
    '    walk same (placement), relative differs: 1 (valley 1)',
    '  judged by the relative check itself, so agreeing by construction: 4; agrees 3, disagrees 1',
    '    walk differs, relative error: 1 (valley 1)',
    'differs after a folded step that the relative check calls the same: 0',
  ]);
});

test("a sequence that throws ends only itself: the file's other sequences still run, and the summary counts it", async () => {
  const opened = (id) => ({
    document: { id, steps: [] },
    reader: { activeChild: {} },
    readOnly: false,
  });
  const app = {
    openedFoldSequences: () => [
      opened('secret-sequence-1'),
      opened('secret-sequence-2'),
      opened('secret-sequence-3'),
    ],
    foldInsertBridge: () => ({ port: {} }),
    createFoldReplayer: () => ({
      run: async ({ sequence }) => {
        if (sequence.id === 'secret-sequence-1') throw new Error('the engine lost state 12');
        // The sheet did not land: the sequence is skipped whole, as a sequence that ran.
        return { done: true, sheet: { state: null } };
      },
      clear: () => {},
    }),
  };
  const wasm = {
    FoldEngine: class {
      free() {}
    },
  };
  const rows = await fileRows(app, wasm, { path: path.join(REPO, 'package.json'), name: FILE });
  assert.deepEqual(rows, [
    {
      kind: 'error',
      file: FILE,
      sequence: 'secret-sequence-1',
      error: 'Error: the engine lost state #',
    },
    { kind: 'sequence', file: FILE, sequence: 'secret-sequence-2', skipped: 'sheet' },
    { kind: 'sequence', file: FILE, sequence: 'secret-sequence-3', skipped: 'sheet' },
  ]);
  const [first] = summaryLines(rows, { files: 1, found: 1, seconds: 1, jobs: 1 });
  assert.equal(
    first,
    'files: 1 run of 1 found; sequences 3, skipped whole 2 (sheet 2); errors 1 (sequence 1)'
  );
});
