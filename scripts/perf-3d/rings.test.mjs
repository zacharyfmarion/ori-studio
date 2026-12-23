// The rings phase's pure parts (`rings.mjs`): which Rotate a build shows, where
// the rings are found in their canvases, and the far-half test's arithmetic.
// A synthetic scene stands in for a real snapshot, so what each point must be
// is known by construction rather than read off one browser run
// (`npm run test:scripts`).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkoutHasPoseTurnOf,
  checkoutHasRingsOf,
  CLEAR_CSS,
  EMPTY_CSS,
  FAR_TEST_CLASSES,
  farTestSummary,
  frames3dOf,
  frames3dWorst,
  ISOLATED_CSS,
  PAPER,
  POSE_TURN_SOURCE,
  poseRingRowProblems,
  poseTurnBuildOf,
  RINGS_CAMERA,
  ringOfInk,
  ringsBuildOf,
  ringsLayout,
  ringsLayoutMoved,
  ringsRowProblems,
  spreadPoints,
} from './rings.mjs';

const INKS = { frontBack: [40, 180, 90], leftRight: [150, 80, 220], spin: [240, 160, 20] };

// A 600 x 400 px frame shown in a 300 x 200 CSS px box at (10, 20): 2 px a CSS px.
const SIZE = [600, 400];
const BOX = [10, 20, 300, 200];
const CSS = 2;
const toClient = ([x, y]) => [BOX[0] + x / CSS, BOX[1] + y / CSS];
const toCanvas = ([x, y]) => [(x - BOX[0]) * CSS, (y - BOX[1]) * CSS];

/**
 * Two rings as straight strokes: spin's near half along the bottom and its
 * far half along the top, behind the paper in the middle; front/back's near
 * half down the left and its far half down the right, both off the paper.
 */
const LINES = [
  { ring: 'spin', half: 'near', from: [100, 330], to: [500, 330] },
  { ring: 'frontBack', half: 'near', from: [100, 120], to: [100, 280] },
  { ring: 'spin', half: 'far', from: [100, 80], to: [500, 80] },
  { ring: 'frontBack', half: 'far', from: [500, 120], to: [500, 280] },
];
/** Where the paper covers, canvas px: [left, top, right, bottom]. */
const PAPER_RECT = [200, 60, 400, 260];

/** A straight stroke of one ring, 5 px wide, sampled every 2 px, flat as the page hands it over. */
function stroke(ring, [x0, y0], [x1, y1], alpha) {
  const ink = INKS[ring];
  const length = Math.hypot(x1 - x0, y1 - y0);
  const [nx, ny] = [-(y1 - y0) / length, (x1 - x0) / length];
  const out = [];
  for (let s = 0; s <= length; s += 2)
    for (const across of [-2, 0, 2]) {
      const x = Math.round(x0 + ((x1 - x0) * s) / length + nx * across);
      const y = Math.round(y0 + ((y1 - y0) * s) / length + ny * across);
      out.push(x, y, ...ink, alpha);
    }
  return out;
}

/** The paper's grid over the frame: covered inside `rect`, open outside it, its edge between. */
function paperGrid([l, t, r, b]) {
  const cell = 4 * CSS;
  const cols = Math.ceil(SIZE[0] / cell);
  const rows = Math.ceil(SIZE[1] / cell);
  const flags = [];
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const x = (col + 0.5) * cell;
      const y = (row + 0.5) * cell;
      const inner = x > l + 6 && x < r - 6 && y > t + 6 && y < b - 6;
      const outer = x < l - 6 || x > r + 6 || y < t - 6 || y > b + 6;
      flags.push(inner ? PAPER.covered : outer ? PAPER.open : PAPER.edge);
    }
  return { cell, cols, rows, flags };
}

const strokesOf = (half) =>
  LINES.filter((line) => line.half === half).flatMap((line) =>
    stroke(line.ring, line.from, line.to, half === 'near' ? 255 : 97)
  );

/** The scene's snapshot, with a faint pixel and one in a colour no ring wears, both to be ignored. */
const SCENE = {
  size: SIZE,
  box: BOX,
  inks: INKS,
  near: [...strokesOf('near'), 300, 200, ...INKS.leftRight, 20, 300, 210, 0, 0, 0, 255],
  far: strokesOf('far'),
  paper: paperGrid(PAPER_RECT),
};

/** Canvas px from `p` to a line's segment. */
function toLine([px, py], { from: [x0, y0], to: [x1, y1] }) {
  const [dx, dy] = [x1 - x0, y1 - y0];
  const t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy));
}
const overPaper = ([x, y]) =>
  x > PAPER_RECT[0] && x < PAPER_RECT[2] && y > PAPER_RECT[1] && y < PAPER_RECT[3];
const near = (a, b, tolerance, what) =>
  assert.ok(
    Math.hypot(a[0] - b[0], a[1] - b[1]) <= tolerance,
    `${what}: ${JSON.stringify(a)} is not within ${tolerance} of ${JSON.stringify(b)}`
  );

test('the page decides which Rotate a build shows, and the checkout must agree', () => {
  const rings = { window3d: true, window2d: false, near: true, far: true };
  const flat = { window3d: false, window2d: true, near: false, far: false };
  assert.deepEqual(ringsBuildOf(rings, true), { rings: true, window: '3d' });
  assert.deepEqual(ringsBuildOf(flat, false), { rings: false, window: '2d' });
  // Each disagreement is refused, not measured as the other build.
  assert.throws(
    () => ringsBuildOf(rings, false),
    /has no .*FoldRotateRings\.tsx and no .*paper\/TurnRings\.tsx/
  );
  assert.throws(() => ringsBuildOf(flat, true), /shows the 2D Rotate window/);
  assert.throws(
    () => ringsBuildOf({ window3d: false, window2d: false, near: false, far: false }, true),
    /not in hand/
  );
  assert.throws(() => ringsBuildOf({ ...rings, far: false }, true), /without the rings/);
  assert.throws(() => ringsBuildOf({ ...flat, near: true }, false), /beside the 2D/);
});

test('a checkout has the rings with their component in Fold, from before it moved, or in the shared paper components', () => {
  const checkout = (...files) => checkoutHasRingsOf((source) => files.includes(source));
  assert.equal(checkout('apps/web/src/components/fold/canvas/FoldRotateRings.tsx'), true);
  assert.equal(checkout('apps/web/src/components/paper/TurnRings.tsx'), true);
  assert.equal(checkout('apps/web/src/components/fold/canvas/FoldPane.tsx'), false);
  assert.equal(checkout(), false);
});

test('a pixel is the ring whose ink it wears, within the tolerance', () => {
  assert.equal(ringOfInk(INKS.spin, INKS), 'spin');
  assert.equal(ringOfInk([45, 175, 95], INKS), 'frontBack');
  assert.equal(ringOfInk([0, 0, 0], INKS), null);
  assert.equal(ringOfInk([255, 255, 255], INKS), null);
});

test('points are spread out from the one nearest the centre', () => {
  const points = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 10, y: 0 },
    { x: 5, y: 0 },
  ];
  assert.deepEqual(spreadPoints(points, 2, { x: 4, y: 0 }), [
    { x: 5, y: 0 },
    { x: 0, y: 0 },
  ]);
  assert.equal(spreadPoints(points, 9, { x: 0, y: 0 }).length, 4);
  assert.deepEqual(spreadPoints([], 3, { x: 0, y: 0 }), []);
  // The same point twice is one point.
  assert.equal(
    spreadPoints(
      [
        { x: 1, y: 1 },
        { x: 1, y: 1 },
      ],
      2,
      { x: 0, y: 0 }
    ).length,
    1
  );
});

test('the orbit presses where no ring is in reach, nearest the middle', () => {
  const layout = ringsLayout(SCENE);
  assert.equal(layout.cssPx, CSS);
  assert.deepEqual(layout.samples, {
    near: SCENE.near.length / 6 - 2,
    far: SCENE.far.length / 6,
  });
  near(layout.pressAt, toClient([300, 200]), 4, 'the press');
});

test('the ring taken in hand is a near half clear of every other ring and of the far halves', () => {
  const layout = ringsLayout(SCENE);
  // Spin's near half, in the middle: the middle of front/back's near half is nearer spin's far half.
  assert.equal(layout.ring.name, 'spin');
  near(layout.ring.at, toClient([300, 330]), 1, 'the ring point, on its stroke');
  assert.ok(layout.ring.clearCss >= ISOLATED_CSS, `clear by ${layout.ring.clearCss} CSS px`);
});

test('the far-half test finds each kind of point, clear of what would change its path', () => {
  const layout = ringsLayout(SCENE);
  assert.deepEqual(Object.keys(layout.classes), [...FAR_TEST_CLASSES]);
  for (const name of FAR_TEST_CLASSES) {
    const points = layout.classes[name].map(toCanvas);
    // Every kind but a near half over the paper is in the scene; that one is not.
    if (name === 'nearCovered') {
      assert.deepEqual(points, []);
      assert.equal(layout.candidates[name], 0);
      continue;
    }
    assert.ok(points.length > 0, `${name}: a point`);
    for (const p of points) {
      const what = `${name} at ${p.map((v) => v.toFixed(1)).join(', ')}`;
      assert.equal(overPaper(p), name.endsWith('Covered'), `${what}: over the paper or not`);
      if (name.startsWith('empty')) {
        // The paint reaches 2 px either side of a line.
        for (const line of LINES)
          assert.ok(toLine(p, line) >= EMPTY_CSS * CSS - 2, `${what}: clear of every ring`);
        continue;
      }
      const half = name.startsWith('near') ? 'near' : 'far';
      const own = LINES.find((line) => line.half === half && toLine(p, line) <= 1);
      assert.ok(own, `${what}: on a ${half} half`);
      for (const line of LINES.filter((other) => other !== own))
        assert.ok(
          toLine(p, line) >= CLEAR_CSS * CSS - 2,
          `${what}: clear of ${line.ring}'s ${line.half} half`
        );
    }
  }
});

test('a scene with no ring to spare gives no ring point and no press', () => {
  // Lines of two rings, 20 px apart everywhere: nothing is clear, and nowhere is empty.
  const crowded = {
    ...SCENE,
    near: Array.from({ length: 21 }, (_, i) =>
      stroke(i % 2 ? 'spin' : 'frontBack', [0, i * 20], [600, i * 20], 255)
    ).flat(),
    far: [],
  };
  const layout = ringsLayout(crowded);
  assert.equal(layout.pressAt, null);
  assert.equal(layout.ring, null);
  assert.deepEqual(layout.classes.emptyOpen, []);
});

test('the far-half test costs a far move less a near one, per kind of ground', () => {
  const rows = [
    ...[10, 12, 11].map((ms) => ({ cls: 'nearOpen', moves: 50, ms })),
    ...[20, 22, 21].map((ms) => ({ cls: 'farOpen', moves: 50, ms })),
    ...[13, 13, 13].map((ms) => ({ cls: 'nearCovered', moves: 50, ms })),
    ...[25, 26, 24].map((ms) => ({ cls: 'farCovered', moves: 50, ms })),
    { cls: 'emptyOpen', moves: 0, ms: 5 },
    { cls: 'emptyOpen', moves: 50, ms: Number.NaN },
  ];
  const summary = farTestSummary(rows);
  assert.equal(summary.unit, 'µs a move');
  assert.deepEqual(summary.classes.nearOpen, { n: 3, median: 220, p95: 240, min: 200, max: 240 });
  assert.equal(summary.classes.farOpen.median, 420);
  assert.equal(summary.testCost.open, 200);
  assert.equal(summary.testCost.covered, 500 - 260);
  // A batch of no moves, or one never timed, counts for nothing.
  assert.equal(summary.classes.emptyOpen, undefined);
  assert.deepEqual(farTestSummary(rows.filter((r) => r.cls !== 'nearCovered')).testCost, {
    open: 200,
    covered: null,
  });
});

test('a row that did not do what its label says is told by what the page showed after it', () => {
  // An orbit pressed where no ring is leaves no turn pending.
  assert.deepEqual(ringsRowProblems('orbit', { pill: null, turnPending: false }), []);
  assert.deepEqual(ringsRowProblems('orbit', { pill: 'spin', turnPending: true }), [
    'a turn is pending: the press took a ring',
  ]);
  // A ring drag names its ring and leaves a turn pending.
  assert.deepEqual(ringsRowProblems('ringDrag', { pill: 'spin', turnPending: true }, 'spin'), []);
  assert.deepEqual(ringsRowProblems('ringDrag', { pill: 'leftRight', turnPending: true }, 'spin'), [
    'the pill names leftRight, not the spin ring aimed at',
  ]);
  assert.deepEqual(ringsRowProblems('ringDrag', { pill: null, turnPending: false }, 'spin'), [
    'the pill names no ring, not the spin ring aimed at',
    'no turn is pending: the press took no ring',
  ]);
  // A hover lights its ring, and turns nothing.
  assert.deepEqual(ringsRowProblems('hover', { pill: 'spin', turnPending: false }, 'spin'), []);
  assert.deepEqual(ringsRowProblems('hover', { pill: null, turnPending: false }, 'spin'), [
    'the pill names no ring, not the spin ring aimed at',
  ]);
  assert.throws(() => ringsRowProblems('pan', {}), /no checks/);
});

test('the rings found again must lie where they lay', () => {
  const layout = ringsLayout(SCENE);
  assert.equal(ringsLayoutMoved(layout, ringsLayout(SCENE)), null);
  const moved = { ...layout, ring: { ...layout.ring, at: [0, 0] } };
  assert.match(ringsLayoutMoved(layout, moved), /the rings moved/);
  assert.match(ringsLayoutMoved(layout, { ...layout, pressAt: null }), /the rings moved/);
});

test("a row's 3D frames are its presents, the worker's renders and its frame records", () => {
  const row = { present: { count: 2, after: 1 }, worker: { renders: 4 }, frames: { n: 5 } };
  assert.deepEqual(frames3dOf(row), { presented: 3, workerRenders: 4, workerFrames: 5 });
  assert.equal(frames3dWorst(frames3dOf(row)), 5);
  // A quiet hover: nothing at all, and no worker stats to read is no render counted.
  const quiet = frames3dOf({ present: { count: 0, after: 0 }, worker: null, frames: null });
  assert.deepEqual(quiet, { presented: 0, workerRenders: null, workerFrames: 0 });
  assert.equal(frames3dWorst(quiet), 0);
  assert.equal(frames3dWorst(undefined), null);
});

test('the camera every row starts from is 30° round and 20° above the front view', () => {
  assert.equal(Math.round((RINGS_CAMERA.yaw * 180) / Math.PI), 30);
  assert.equal(Math.round(((RINGS_CAMERA.pitch + Math.PI / 2) * 180) / Math.PI), 20);
  assert.equal(RINGS_CAMERA.roll, 0);
});

test('the page decides whether a build turns the model in Pose, and the checkout must agree', () => {
  assert.deepEqual(poseTurnBuildOf(true, true), { turnModel: true });
  assert.deepEqual(poseTurnBuildOf(false, false), { turnModel: false });
  assert.throws(() => poseTurnBuildOf(true, false), /its checkout has no/);
  assert.throws(() => poseTurnBuildOf(false, true), /shows no Turn Model button/);
  assert.equal(
    checkoutHasPoseTurnOf((path) => path === POSE_TURN_SOURCE),
    true
  );
  assert.equal(
    checkoutHasPoseTurnOf(() => false),
    false
  );
});

test("Pose's snapshot with no paper read still finds the orbit's press and the ring", () => {
  // Pose's rows press where no ring is and on a near half: the paper decides neither.
  const layout = ringsLayout({ ...SCENE, paper: { cell: 1, cols: 0, rows: 0, flags: [] } });
  const withPaper = ringsLayout(SCENE);
  assert.deepEqual(layout.pressAt, withPaper.pressAt);
  assert.deepEqual(layout.ring, withPaper.ring);
  // And no far-half test point, which only the paper sorts.
  for (const name of FAR_TEST_CLASSES) assert.deepEqual(layout.classes[name], [], name);
});

test('the rings found again say what they moved after', () => {
  const layout = ringsLayout(SCENE);
  assert.equal(ringsLayoutMoved(layout, layout, 'after Reset Pose'), null);
  const moved = { ...layout, pressAt: [layout.pressAt[0] + 1, layout.pressAt[1]] };
  assert.match(ringsLayoutMoved(layout, moved), /after Rotate was taken in hand again/);
  assert.match(ringsLayoutMoved(layout, moved, 'after Reset Pose'), /moved after Reset Pose:/);
});

test("a Pose ring row that did not do what its label says is told by the Step pane's angles", () => {
  const zero = { frontBack: 0, leftRight: 0, spin: 0 };
  // An orbit pressed where no ring is: nothing turned.
  assert.deepEqual(poseRingRowProblems('orbit', zero), []);
  assert.deepEqual(poseRingRowProblems('orbit', { ...zero, spin: 12 }), [
    'the press took a ring: spin turned',
  ]);
  // A ring drag: the ring aimed at turned, and no other.
  assert.deepEqual(poseRingRowProblems('ringDrag', { ...zero, spin: -37.5 }, 'spin'), []);
  assert.deepEqual(poseRingRowProblems('ringDrag', zero, 'spin'), [
    'the spin ring aimed at reads 0: the press took no ring',
  ]);
  assert.deepEqual(poseRingRowProblems('ringDrag', { ...zero, frontBack: 8, spin: 3 }, 'spin'), [
    'another ring turned too: frontBack',
  ]);
  // No angles to read, or one field empty: refused, not counted.
  assert.deepEqual(poseRingRowProblems('orbit', null), [
    'the Step pane shows no angles to check the row by',
  ]);
  assert.deepEqual(poseRingRowProblems('ringDrag', { ...zero, leftRight: null }, 'spin'), [
    'the Step pane shows no angle for leftRight',
  ]);
  assert.throws(() => poseRingRowProblems('hover', zero), /no checks for a hover row/);
});
