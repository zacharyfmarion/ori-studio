// Base and after, side by side: every browser run (browser.mjs) and the Node
// bench (engine.mjs, client.mjs) saved under artifacts/perf/<label>/.
//
//   node scripts/perf-3d/compare.mjs --base <label> [--after <label>] [--model bodo_slow] [--after-model <name>] [--engine chromium,webkit]
//
// Browser: each run's value is the median of its repetitions; a side shows
// the median of its runs, [min-max] of the runs, and the 1-minute load of
// each run, then the change of the medians and whether it is within noise:
// 'within' when the two sides' ranges over their runs overlap, 'beyond' when
// they do not (lib.mjs, `noise`). Compare only at a similar load. Node:
// medians as each script wrote them, and the exact counts, which do not
// depend on the machine.
// With --base alone it prints the base. --after-model reads the after side
// from another variant (say `bodo_slow-noshim` beside `bodo_slow`, with
// --after the same label as --base).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fmt, noise, options, perfDir, stats } from './lib.mjs';
import { frames3dWorst } from './rings.mjs';

const opt = options();
if (!opt.get('base'))
  throw new Error(
    'usage: node scripts/perf-3d/compare.mjs --base <label> [--after <label>] [--model <name>] [--after-model <name>] [--engine chromium,webkit]'
  );
const sides = [opt.get('base'), opt.get('after')].filter(Boolean);
const model = opt.get('model', 'bodo_slow');
const models = [model, opt.get('after-model', model)];
const engines = String(opt.get('engine', 'chromium,webkit')).split(',');

const median = (xs) => stats(xs).median;
const max = (xs) => {
  const v = xs.filter((x) => typeof x === 'number');
  return v.length ? Math.max(...v) : null;
};
const rows = (r, phase) => r.phases?.[phase]?.rows ?? [];
const diagram = (r) => r.phases?.diagram ?? {};
/** The diagram phase's roll rows and their control (none on a run from before them). */
const poseRoll = (r) => diagram(r).poseRoll ?? [];
const poseRollControl = (r) => diagram(r).poseRollControl ?? [];
/** Its ring drags in Pose and their control (none on a build without Turn Model). */
const poseRingDrag = (r) => diagram(r).poseRingDrag ?? [];
const poseRingDragControl = (r) => diagram(r).poseRingDragControl ?? [];
const perSecond = (row) => (row.frames ? (row.frames.during / row.activeMs) * 1000 : 0);
const glRow = (r, k) => rows(r, 'gl')[k];
/** The `rings` phase's rows of one kind: `noTool`, `orbit`, `ringDrag` or `hover` (none of the last two on a build without the rings). */
const rings = (r, kind) => r.phases?.rings?.[kind] ?? [];
const farTest = (r) => r.phases?.rings?.farTest;
/** One run's median of `f` over rows `a` less its median over rows `b`: what `a` adds to `b`. */
const less = (a, b, f) => {
  const x = median(a.map(f));
  const y = median(b.map(f));
  return x === null || y === null ? null : Math.round((x - y) * 100) / 100;
};
/** A row's main thread in blocks over 12 ms while it was active, ms a second. */
const blockedPerSecond = (row) => (row.main.blocksDuring.busyMs / row.activeMs) * 1000;
/** The frame sizes the rows presented, in device px (`present.size`). */
const sizes = (list) => {
  const seen = [...new Set(list.map((x) => x.present?.size?.join('x')).filter(Boolean))];
  return seen.length ? seen.join(', ') : null;
};

/**
 * [section, metric, unit, value of one run, options]. Options: `across: false`
 * for a row whose two builds show different things, printed without a change
 * or a noise verdict; `text` for a value that is words, not a number; `sum` for
 * a count added up over every run.
 */
const BROWSER = [
  [
    'Fold',
    'Open the 3D step: Fold click (or drop) to first frame',
    'ms',
    (r) => r.phases?.open?.firstFrameMs,
  ],
  [
    'Fold',
    'Open: longest main-thread block',
    'ms',
    (r) => max((r.phases?.open?.blocks ?? []).map((b) => b[1])),
  ],
  [
    'Fold',
    'Orbit: presented frames a second',
    'fps',
    (r) => median(rows(r, 'orbit').map((x) => x.present.fps)),
  ],
  [
    'Fold',
    'Orbit: worker frame (getPerfStats mean)',
    'ms',
    (r) => median(rows(r, 'orbit').map((x) => x.worker?.renderAvgMs)),
  ],
  [
    'Fold',
    'Orbit: worker frame p95 (first call to snapshot)',
    'ms',
    (r) => median(rows(r, 'orbit').map((x) => x.frames?.issueMs?.p95)),
  ],
  [
    'Fold',
    'Orbit: draws a frame',
    '',
    (r) => median(rows(r, 'orbit').map((x) => x.frames?.draws?.p50)),
  ],
  [
    'Fold',
    'Orbit: clears a frame',
    '',
    (r) => median(rows(r, 'orbit').map((x) => x.frames?.clears?.p50)),
  ],
  [
    'Fold',
    'Orbit: WebGL calls a frame (every call counted)',
    '',
    (r) => glRow(r, 0)?.frames?.calls?.p50,
  ],
  ['Fold', 'Orbit: GPU timer p50 (an upper bound)', 'ms', (r) => glRow(r, 1)?.frames?.gpuMs?.p50],
  [
    'Fold',
    'Orbit: worker frame with draws as no-ops',
    'ms',
    (r) => glRow(r, 2)?.frames?.issueMs?.p50,
  ],
  [
    'Fold',
    'Orbit: GPU wait after the last call (readback)',
    'ms',
    (r) => glRow(r, 3)?.frames?.syncMs?.p50,
  ],
  [
    'Fold',
    'Orbit: main-thread rAF gap p95',
    'ms',
    (r) => median(rows(r, 'orbit').map((x) => x.main.rafGapMs.p95)),
  ],
  [
    'Fold',
    'Orbit: longest main-thread block during the drag',
    'ms',
    (r) => median(rows(r, 'orbit').map((x) => x.main.blocksDuring.longestMs)),
  ],
  [
    'Fold',
    'Zoom: presented frames a second',
    'fps',
    (r) => median(rows(r, 'zoom').map((x) => x.present.fps)),
  ],
  [
    'Fold',
    'Zoom: worker frame',
    'ms',
    (r) => median(rows(r, 'zoom').map((x) => x.worker?.renderAvgMs)),
  ],
  [
    'Fold',
    'Pan: presented frames a second',
    'fps',
    (r) => median(rows(r, 'pan').map((x) => x.present.fps)),
  ],
  [
    'Fold',
    'Pan: worker frame',
    'ms',
    (r) => median(rows(r, 'pan').map((x) => x.worker?.renderAvgMs)),
  ],
  [
    'Fold',
    'Release off the paper: longest block after',
    'ms',
    (r) => median(rows(r, 'settle').map((x) => x.main.blocksAfter.longestMs)),
  ],
  // The release or the hover, whichever picks first, builds the index; some repetitions do not block at all.
  [
    'Fold',
    'First pick after an orbit: longest block, worst of 3',
    'ms',
    (r) => max(rows(r, 'pick').map((x) => x.longestMs)),
  ],
  [
    'Fold',
    'First pick after an orbit: repetitions over 50 ms, of 3',
    '',
    (r) => (rows(r, 'pick').length ? rows(r, 'pick').filter((x) => x.longestMs > 50).length : null),
  ],
  [
    'Fold',
    'Hover over the paper: 3D frames a second',
    '/s',
    (r) => median(rows(r, 'hover').map(perSecond)),
  ],
  [
    'Fold',
    'Hover over the paper: main thread in blocks over 12 ms',
    'ms/s',
    (r) => median(rows(r, 'hover').map(blockedPerSecond)),
  ],
  [
    'Fold',
    'Back to the 3D step: first frame',
    'ms',
    (r) =>
      median(
        rows(r, 'switch')
          .filter((x) => x.to === '3D step')
          .map((x) => x.firstPresentMs)
      ),
  ],
  [
    'Fold',
    'Back to the 3D step: longest block',
    'ms',
    (r) =>
      median(
        rows(r, 'switch')
          .filter((x) => x.to === '3D step')
          .map((x) => max(x.blocksOver50.map((b) => b[1])) ?? 0)
      ),
  ],
  // Rotate in hand (the `rings` phase), every row from one camera and one press point. The
  // control is the same orbit with no tool in hand, beside each orbit in hand. On a build with
  // the rings, in hand less the control is what the rings cost an orbit: read it on the main
  // thread and in the present gaps as well as in the worker, since in Chromium a frame can be
  // bound by the GPU process rather than the worker (trace.mjs). On a build without the rings,
  // Rotate in hand shows the model turned an eighth: another picture (on some models in another
  // frame too), so the rows in hand are not compared across the builds (`across: false`).
  [
    'Rotate in hand',
    'Control, no tool in hand: presented frames a second',
    'fps',
    (r) => median(rings(r, 'noTool').map((x) => x.present.fps)),
  ],
  [
    'Rotate in hand',
    'Control: worker frame',
    'ms',
    (r) => median(rings(r, 'noTool').map((x) => x.worker?.renderAvgMs)),
  ],
  [
    'Rotate in hand',
    'Control: a pointer move on the main thread (mean)',
    'ms',
    (r) => median(rings(r, 'noTool').map((x) => x.driver?.moveCost?.mean)),
  ],
  [
    'Rotate in hand',
    'Control: main thread in blocks over 12 ms',
    'ms/s',
    (r) => median(rings(r, 'noTool').map(blockedPerSecond)),
  ],
  [
    'Rotate in hand',
    'Control: present gap p95',
    'ms',
    (r) => median(rings(r, 'noTool').map((x) => x.present.gapMs?.p95)),
  ],
  [
    'Rotate in hand',
    'Control: frame presented',
    'px',
    (r) => sizes(rings(r, 'noTool')),
    { text: true },
  ],
  [
    'Rotate in hand',
    'Orbit in hand: presented frames a second',
    'fps',
    (r) => median(rings(r, 'orbit').map((x) => x.present.fps)),
    { across: false },
  ],
  [
    'Rotate in hand',
    'Orbit in hand: worker frame',
    'ms',
    (r) => median(rings(r, 'orbit').map((x) => x.worker?.renderAvgMs)),
    { across: false },
  ],
  [
    'Rotate in hand',
    'Orbit in hand: present gap p95',
    'ms',
    (r) => median(rings(r, 'orbit').map((x) => x.present.gapMs?.p95)),
    { across: false },
  ],
  [
    'Rotate in hand',
    'Orbit in hand: a pointer move on the main thread (mean)',
    'ms',
    (r) => median(rings(r, 'orbit').map((x) => x.driver?.moveCost?.mean)),
    { across: false },
  ],
  [
    'Rotate in hand',
    'Orbit in hand: main thread in blocks over 12 ms',
    'ms/s',
    (r) => median(rings(r, 'orbit').map(blockedPerSecond)),
    { across: false },
  ],
  [
    'Rotate in hand',
    'Orbit in hand: longest main-thread block during the drag',
    'ms',
    (r) => median(rings(r, 'orbit').map((x) => x.main.blocksDuring.longestMs)),
    { across: false },
  ],
  [
    'Rotate in hand',
    'Orbit in hand: frame presented',
    'px',
    (r) => sizes(rings(r, 'orbit')),
    { text: true },
  ],
  [
    'Rotate in hand',
    'Orbit, in hand less the control: frames a second',
    'fps',
    (r) => less(rings(r, 'orbit'), rings(r, 'noTool'), (x) => x.present.fps),
    { across: false },
  ],
  [
    'Rotate in hand',
    'Orbit, in hand less the control: worker frame',
    'ms',
    (r) => less(rings(r, 'orbit'), rings(r, 'noTool'), (x) => x.worker?.renderAvgMs),
    { across: false },
  ],
  [
    'Rotate in hand',
    'Orbit, in hand less the control: a pointer move (mean)',
    'ms',
    (r) => less(rings(r, 'orbit'), rings(r, 'noTool'), (x) => x.driver?.moveCost?.mean),
    { across: false },
  ],
  [
    'Rotate in hand',
    'Orbit, in hand less the control: main-thread blocks over 12 ms',
    'ms/s',
    (r) => less(rings(r, 'orbit'), rings(r, 'noTool'), blockedPerSecond),
    { across: false },
  ],
  [
    'Rotate in hand',
    'Orbit, in hand less the control: present gap p95',
    'ms',
    (r) => less(rings(r, 'orbit'), rings(r, 'noTool'), (x) => x.present.gapMs?.p95),
    { across: false },
  ],
  // A ring turns the model by whole degrees, so the steps set when a ring drag presents a frame:
  // its frames a second and its present gaps are not a frame's cost. A ring drag is set beside
  // its orbit by the worker's frame and a move's cost.
  [
    'Rotate in hand',
    'Ring drag: worker frame',
    'ms',
    (r) => median(rings(r, 'ringDrag').map((x) => x.worker?.renderAvgMs)),
  ],
  [
    'Rotate in hand',
    'Ring drag: a pointer move on the main thread (mean)',
    'ms',
    (r) => median(rings(r, 'ringDrag').map((x) => x.driver?.moveCost?.mean)),
  ],
  [
    'Rotate in hand',
    'Ring drag: main thread in blocks over 12 ms',
    'ms/s',
    (r) => median(rings(r, 'ringDrag').map(blockedPerSecond)),
  ],
  [
    'Rotate in hand',
    'Ring drag: longest main-thread block during the drag',
    'ms',
    (r) => median(rings(r, 'ringDrag').map((x) => x.main.blocksDuring.longestMs)),
  ],
  [
    'Rotate in hand',
    'Ring drag less the orbit in hand: worker frame',
    'ms',
    (r) => less(rings(r, 'ringDrag'), rings(r, 'orbit'), (x) => x.worker?.renderAvgMs),
  ],
  [
    'Rotate in hand',
    'Ring drag less the orbit in hand: a pointer move (mean)',
    'ms',
    (r) => less(rings(r, 'ringDrag'), rings(r, 'orbit'), (x) => x.driver?.moveCost?.mean),
  ],
  [
    'Rotate in hand',
    'Ring drag: frames a second (set by its whole-degree steps)',
    'fps',
    (r) => median(rings(r, 'ringDrag').map((x) => x.present.fps)),
  ],
  [
    'Rotate in hand',
    'Ring drag: present gap p95 (set by its whole-degree steps)',
    'ms',
    (r) => median(rings(r, 'ringDrag').map((x) => x.present.gapMs?.p95)),
  ],
  // Any frame of the 3D view during a hover on a ring is one too many: the most of its frames
  // presented, the worker's renders and its frame records, worst of three.
  [
    'Rotate in hand',
    'Hover on a ring: 3D frames, renders or frame records, worst of 3',
    '',
    (r) => max(rings(r, 'hover').map((x) => frames3dWorst(x.frames3d))),
  ],
  [
    'Rotate in hand',
    'Hover on a ring: other 2D canvases cleared, worst of 3',
    '',
    (r) => max(rings(r, 'hover').map((x) => x.overlays?.other?.during)),
  ],
  [
    'Rotate in hand',
    "Hover on a ring: the near rings canvas's redraws a second",
    '/s',
    (r) => median(rings(r, 'hover').map((x) => (x.overlays?.near.during / x.activeMs) * 1000)),
  ],
  [
    'Rotate in hand',
    'Hover on a ring: a pointer move on the main thread (mean)',
    'ms',
    (r) => median(rings(r, 'hover').map((x) => x.driver?.moveCost?.mean)),
  ],
  // The far-half test's own cost: a hover move on a far half less one on a near half (rings.mjs, `farTestSummary`).
  [
    'Rotate in hand',
    'Far-half test off the paper (far half less near half, a move)',
    'µs',
    (r) => farTest(r)?.testCost.open,
  ],
  [
    'Rotate in hand',
    'Far-half test over the paper (far half less near half, a move)',
    'µs',
    (r) => farTest(r)?.testCost.covered,
  ],
  [
    'Rotate in hand',
    'Far-half test: first move on a far half (readies the pose)',
    'ms',
    (r) => farTest(r)?.firstFarMoveMs,
  ],
  // The batches pass the coverage test and light far halves: as for a hover on a ring, none.
  [
    'Rotate in hand',
    'Far-half test: 3D frames, renders or frame records',
    '',
    (r) => frames3dWorst(farTest(r)?.frames3d),
  ],
  // A row that failed its checks (browser.mjs, rings.mjs `ringsRowProblems`) is out of every
  // median above; the reasons are in each run's `phases.rings.dropped`.
  [
    'Rotate in hand',
    'Rows dropped by a failed check, every run',
    '',
    (r) => (r.phases?.rings ? (r.phases.rings.dropped ?? []).length : null),
    { sum: true },
  ],
  [
    'Diagram',
    'Import (Add step to picture stored)',
    'ms',
    (r) => median((diagram(r).imports ?? []).map((x) => x.storedMs)),
  ],
  [
    'Diagram',
    'Import: longest block',
    'ms',
    (r) => median((diagram(r).imports ?? []).map((x) => max(x.blocksOver50.map((b) => b[1])) ?? 0)),
  ],
  ['Diagram', 'Pose open: first frame', 'ms', (r) => diagram(r).poseOpen?.firstFrameMs],
  [
    'Diagram',
    'Pose open: longest block',
    'ms',
    (r) =>
      max((diagram(r).poseOpen?.blocksOver50 ?? []).map((b) => b[1])) ??
      (diagram(r).poseOpen ? 0 : null),
  ],
  [
    'Diagram',
    'Pose orbit: presented frames a second',
    'fps',
    (r) => median((diagram(r).poseOrbit ?? []).map((x) => x.present.fps)),
  ],
  [
    'Diagram',
    'Pose orbit: worker frame',
    'ms',
    (r) => median((diagram(r).poseOrbit ?? []).map((x) => x.worker?.renderAvgMs)),
  ],
  [
    'Diagram',
    'Pose orbit: draws a frame',
    '',
    (r) => median((diagram(r).poseOrbit ?? []).map((x) => x.frames?.draws?.p50)),
  ],
  [
    'Diagram',
    'Pose release: longest block after',
    'ms',
    (r) => median((diagram(r).poseOrbit ?? []).map((x) => x.main.blocksAfter.longestMs)),
  ],
  [
    'Diagram',
    'Pose drag resting 800 ms, button down: longest block during',
    'ms',
    (r) => diagram(r).poseRest?.[0]?.main.blocksDuring.longestMs,
  ],
  // A roll (Shift-drag) and the same drag's plain orbit, its control, in turn
  // (browser.mjs): a roll turns the model on Pose's floor, which measures the
  // paper again each frame where an orbit reuses its height.
  [
    'Diagram',
    'Pose roll (Shift-drag): presented frames a second',
    'fps',
    (r) => median(poseRoll(r).map((x) => x.present.fps)),
  ],
  [
    'Diagram',
    'Pose roll: worker frame',
    'ms',
    (r) => median(poseRoll(r).map((x) => x.worker?.renderAvgMs)),
  ],
  [
    'Diagram',
    'Pose roll: a pointer move on the main thread (mean)',
    'ms',
    (r) => median(poseRoll(r).map((x) => x.driver?.moveCost?.mean)),
  ],
  [
    'Diagram',
    'Pose roll: main thread in blocks over 12 ms',
    'ms/s',
    (r) => median(poseRoll(r).map(blockedPerSecond)),
  ],
  [
    'Diagram',
    'Pose roll control (no Shift): presented frames a second',
    'fps',
    (r) => median(poseRollControl(r).map((x) => x.present.fps)),
  ],
  [
    'Diagram',
    'Pose roll control: a pointer move on the main thread (mean)',
    'ms',
    (r) => median(poseRollControl(r).map((x) => x.driver?.moveCost?.mean)),
  ],
  [
    'Diagram',
    'Pose roll control: main thread in blocks over 12 ms',
    'ms/s',
    (r) => median(poseRollControl(r).map(blockedPerSecond)),
  ],
  [
    'Diagram',
    'Pose roll less its control: frames a second',
    'fps',
    (r) => less(poseRoll(r), poseRollControl(r), (x) => x.present.fps),
  ],
  [
    'Diagram',
    'Pose roll less its control: a pointer move (mean)',
    'ms',
    (r) => less(poseRoll(r), poseRollControl(r), (x) => x.driver?.moveCost?.mean),
  ],
  // Turn Model's ring drag and the same drag pressed where no ring is, an orbit, its control, in
  // turn, both with the rings up (browser.mjs; none on a build without Turn Model in Pose).
  [
    'Diagram',
    'Pose ring drag: frames a second (set by its whole-degree steps)',
    'fps',
    (r) => median(poseRingDrag(r).map((x) => x.present.fps)),
  ],
  [
    'Diagram',
    'Pose ring drag: worker frame',
    'ms',
    (r) => median(poseRingDrag(r).map((x) => x.worker?.renderAvgMs)),
  ],
  [
    'Diagram',
    'Pose ring drag: a pointer move on the main thread (mean)',
    'ms',
    (r) => median(poseRingDrag(r).map((x) => x.driver?.moveCost?.mean)),
  ],
  [
    'Diagram',
    'Pose ring drag: main thread in blocks over 12 ms',
    'ms/s',
    (r) => median(poseRingDrag(r).map(blockedPerSecond)),
  ],
  [
    'Diagram',
    "Pose ring drag: the near rings canvas's redraws a second",
    '/s',
    (r) => median(poseRingDrag(r).map((x) => (x.overlays?.near.during / x.activeMs) * 1000)),
  ],
  [
    'Diagram',
    'Pose ring drag control (an orbit): presented frames a second',
    'fps',
    (r) => median(poseRingDragControl(r).map((x) => x.present.fps)),
  ],
  [
    'Diagram',
    'Pose ring drag control: a pointer move on the main thread (mean)',
    'ms',
    (r) => median(poseRingDragControl(r).map((x) => x.driver?.moveCost?.mean)),
  ],
  [
    'Diagram',
    'Pose ring drag control: main thread in blocks over 12 ms',
    'ms/s',
    (r) => median(poseRingDragControl(r).map(blockedPerSecond)),
  ],
  [
    'Diagram',
    'Pose ring drag less its control: frames a second',
    'fps',
    (r) => less(poseRingDrag(r), poseRingDragControl(r), (x) => x.present.fps),
  ],
  [
    'Diagram',
    'Pose ring drag less its control: a pointer move (mean)',
    'ms',
    (r) => less(poseRingDrag(r), poseRingDragControl(r), (x) => x.driver?.moveCost?.mean),
  ],
  // A row that failed its check (rings.mjs, `poseRingRowProblems`) is out of every median above;
  // the reasons are in each run's `phases.diagram.poseRingDropped`.
  [
    'Diagram',
    'Pose ring rows dropped by a failed check, every run',
    '',
    (r) => (diagram(r).poseRingDropped ? diagram(r).poseRingDropped.length : null),
    { sum: true },
  ],
  [
    'Diagram',
    'Pages open: longest block',
    'ms',
    (r) =>
      max((diagram(r).pagesOpen?.blocksOver50 ?? []).map((b) => b[1])) ??
      (diagram(r).pagesOpen ? 0 : null),
  ],
  [
    'Diagram',
    'Pages zoom: longest block',
    'ms',
    (r) => median((diagram(r).pagesZoom ?? []).map((x) => x.main.blocksDuring.longestMs)),
  ],
  [
    'Diagram',
    'Pages scroll: longest block',
    'ms',
    (r) => median((diagram(r).pagesScroll ?? []).map((x) => x.main.blocksDuring.longestMs)),
  ],
];

function browserRuns(label, engine, name) {
  const dir = perfDir(label, engine, name);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => /^run-\d+$/.test(name) && existsSync(join(dir, name, 'results.json')))
    .sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)))
    .map((name) => ({
      name,
      ...JSON.parse(readFileSync(join(dir, name, 'results.json'), 'utf8')),
    }));
}

const cell = (values) => {
  const s = stats(values);
  if (!s.n) return '-';
  return s.n === 1 ? fmt(s.median) : `${fmt(s.median)} [${fmt(s.min)}-${fmt(s.max)}]`;
};
/** Words: each run's, once each. */
const textCell = (values) => {
  const seen = [...new Set(values.filter((v) => typeof v === 'string'))];
  return seen.length ? seen.join(' / ') : '-';
};
/** A count added up over every run. */
const sumCell = (values) => {
  const counted = values.filter((v) => typeof v === 'number');
  return counted.length ? `${counted.reduce((a, b) => a + b, 0)} in ${counted.length} runs` : '-';
};
const change = (a, b) => {
  const x = stats(a).median;
  const y = stats(b).median;
  if (x === null || y === null || x === 0) return '';
  const pct = ((y - x) / Math.abs(x)) * 100;
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(0)}%`;
};
const pad = (text, width) => String(text).padEnd(width);
const LABEL = 72;
const NOTES = {
  'Rotate in hand':
    '  (n/a: not compared across builds. Without the rings, Rotate in hand shows the model turned an eighth;\n' +
    '   with them, in hand less the control is what the rings cost an orbit.)',
};

for (const engine of engines) {
  const runs = sides.map((label, k) => browserRuns(label, engine, models[k]));
  if (runs.every((r) => !r.length)) continue;
  console.log(`\n## ${engine}, ${[...new Set(models.slice(0, sides.length))].join(' vs ')}`);
  for (const [k, label] of sides.entries()) {
    const list = runs[k];
    console.log(
      `${k ? 'after' : 'base'} ${label}${models[0] !== models[1] ? ` ${models[k]}` : ''}: ${list.length} runs` +
        (list.length
          ? ` (${list[0].browserVersion}${list[0].headless ? ', headless' : ', headed'}, ${list[0].viewport.width}x${list[0].viewport.height}@${list[0].viewport.dpr}); ` +
            `1-minute load at each run's open ${list.map((r) => (r.load.atOpen ?? r.load.start)[0]).join(', ')}, at each phase's start ${fmt(Math.min(...list.flatMap((r) => Object.values(r.phases).map((p) => p.load?.[0] ?? Infinity))))}-${fmt(Math.max(...list.flatMap((r) => Object.values(r.phases).map((p) => p.load?.[0] ?? 0))))}`
          : '')
    );
  }
  let section = null;
  const two = sides.length > 1;
  const header = `${sides.map((label, k) => pad(`${k ? 'after' : 'base'} (${label})`, 26)).join('')}${two ? `${pad('change', 8)}noise` : ''}`;
  for (const [group, name, unit, value, how = {}] of BROWSER) {
    if (group !== section) {
      section = group;
      console.log(`\n${pad(`${group}`, LABEL)}${header}`);
      if (NOTES[group] && two) console.log(NOTES[group]);
    }
    const values = runs.map((list) =>
      list.map((r) => {
        try {
          return value(r) ?? null;
        } catch {
          return null;
        }
      })
    );
    const cells = values.map((v) =>
      pad(how.text ? textCell(v) : how.sum ? sumCell(v) : cell(v), 26)
    );
    // Noise (lib.mjs, `noise`): whether the two sides' ranges over their runs overlap.
    const verdict =
      !two || how.text || how.sum
        ? ''
        : how.across === false
          ? pad('n/a', 8)
          : `${pad(change(values[0], values[1]), 8)}${noise(values[0], values[1]) ?? ''}`;
    console.log(`${pad(`  ${name}${unit ? ` (${unit})` : ''}`, LABEL)}${cells.join('')}${verdict}`);
  }
}

// ---- Node: the engine and the app's TypeScript, from the saved JSON --------------
const nodeDir = (label) => perfDir(label, 'node', model);
const read = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);
const engineJson = sides.map((label) => read(join(nodeDir(label), 'engine.json')));
if (engineJson.some(Boolean) && models[0] === models[1]) {
  console.log(`\n## Node, ${model}`);
  for (const [k, label] of sides.entries()) {
    const e = engineJson[k];
    if (e)
      console.log(
        `${k ? 'after' : 'base'} ${label}: engine.json ${e.reps} runs, load ${e.loadStart.join(' ')} -> ${e.loadEnd.join(' ')}`
      );
  }
  const line = (name, values) =>
    console.log(`${pad(`  ${name}`, LABEL)}${values.map((v) => pad(v ?? '-', 26)).join('')}`);
  const seq = (e) => e?.sequences?.find((s) => s.rows) ?? null;
  line(
    'whole replay (ms)',
    engineJson.map((e) => fmt(seq(e)?.replayMs.median))
  );
  const placedRows = engineJson.map((e) => seq(e)?.rows.filter((r) => r.placed) ?? []);
  for (const [i, row] of (placedRows[0] ?? []).entries()) {
    const others = placedRows.map((list) => list[i]);
    line(
      `step ${row.index} (3D): step, scene cold (ms)`,
      others.map((r) => (r ? `${fmt(r.stepMs.median)}, ${fmt(r.sceneColdMs.median)}` : null))
    );
    line(
      `step ${row.index} (3D): plane landmarks, slowest side (ms)`,
      others.map((r) =>
        r?.landmarksMs ? fmt(max(Object.values(r.landmarksMs).map((t) => t.median))) : null
      )
    );
  }
  const states = [
    ...new Set(
      sides.flatMap((label) =>
        existsSync(nodeDir(label))
          ? readdirSync(nodeDir(label)).filter((n) => /\.client\.json$/.test(n))
          : []
      )
    ),
  ].sort();
  for (const file of states) {
    const c = sides.map((label) => read(join(nodeDir(label), file)));
    console.log(
      `\n  ${file.replace('.client.json', '')}: client.json ${c.map((x) => (x ? `load ${x.loadStart[0]}` : '-')).join(' / ')}`
    );
    const s = (x, path) => path.split('.').reduce((o, key) => o?.[key], x?.sections);
    const frame0 = (x) => s(x, 'perFrame.frames')?.[0];
    line(
      'frame at camera 0: draws + clears = GPU commands',
      c.map((x) =>
        frame0(x)
          ? `${frame0(x).recorded.totalDraws} + ${frame0(x).recorded.totalClears} = ${frame0(x).gpuCommands}`
          : null
      )
    );
    line(
      'frame at camera 0: WebGL calls',
      c.map((x) => frame0(x)?.webglCalls)
    );
    line(
      'GPU commands, all 12 cameras (min-max)',
      c.map((x) => {
        const f = s(x, 'perFrame.frames');
        return f
          ? `${Math.min(...f.map((y) => y.gpuCommands))}-${Math.max(...f.map((y) => y.gpuCommands))}`
          : null;
      })
    );
    line(
      "a frame's JavaScript on a free GL (ms)",
      c.map((x) => fmt(s(x, 'perFrame.frameJsMs')?.[0]?.median))
    );
    line(
      'prepareSpatialMaterial (ms)',
      c.map((x) => fmt(s(x, 'stateShown.prepareSpatialMaterialMs.median')))
    );
    line(
      'worker plans: layout + schedule + draw + ink (ms)',
      c.map((x) => {
        const m = s(x, 'perMeshLoad');
        return m
          ? fmt(
              m.spatialDrawLayoutMs.median +
                m.spatialDrawScheduleMs.median +
                m.prepareSpatialDrawPlanMs.median +
                m.prepareSpatialInkPlanMs.median
            )
          : null;
      })
    );
    line(
      'settle: foldPlacedMap (ms)',
      c.map((x) => fmt(s(x, 'perSettle.foldPlacedMapMs.median')))
    );
    line(
      'first pick: slowest plane pick index (ms)',
      c.map((x) => fmt(max((s(x, 'perSettle.planeIndexes') ?? []).map((p) => p.ms.median))))
    );
    line(
      '1,000 picks: answers digest',
      c.map((x) => s(x, 'perSettle.picksDigest'))
    );
    line(
      'slider frame: main thread + worker plans (ms)',
      c.map((x) =>
        s(x, 'slider')
          ? `${fmt(s(x, 'slider.mainThreadFrameMs.median'))} + ${fmt(s(x, 'slider.workerPlansMs.median'))}`
          : null
      )
    );
    line(
      'Diagram capture, no spread (ms)',
      c.map((x) => fmt(s(x, 'diagram.noSpread.ms.median')))
    );
    line(
      'Diagram capture: items, digest',
      c.map((x) =>
        s(x, 'diagram.noSpread')
          ? `${s(x, 'diagram.noSpread.items')}, ${s(x, 'diagram.noSpread.digest')}`
          : null
      )
    );
    line(
      'Diagram recapture, skins mesh cached (ms)',
      c.map((x) => fmt(s(x, 'diagram.recaptureWarmMs.median')))
    );
    line(
      'spread solve (ms), refusal',
      c.map((x) =>
        s(x, 'diagram.spread')
          ? `${fmt(s(x, 'diagram.spread.solveMs.median'))}${s(x, 'diagram.spread.refusal') ? ', refused' : ''}`
          : null
      )
    );
  }
}
