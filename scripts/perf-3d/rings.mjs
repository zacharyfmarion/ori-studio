// The pure parts of the browser bench's `rings` phase (browser.mjs): which
// Rotate a build shows on a 3D state, where the Rotate tool's rings lie on
// screen, and what the far-half test costs a pointer move.
//
// The app has no hook for the bench here, and gets none: the rings are found
// in what the page draws. Their two canvases (`TurnRings.tsx`, or
// `FoldRotateRings.tsx` in a checkout from before it moved: the near halves
// over the paper, the far halves under it) are read back, each painted
// pixel is given the ring whose ink it wears (the inks as the page resolves
// them), and the paper's bitmap says where the paper covers. From those, the
// points the phase presses and hovers at, chosen to exercise one path of
// `turnRingAt` (`apps/web/src/paper3d/turn/turnRings.ts`; `foldRingAt` in
// `apps/web/src/fold/tools/rotate/foldRotateRings.ts` before it moved) each:
//
// - an empty point, where a press grabs no ring and orbits;
// - a point on one ring's near half, away from every other ring and from the
//   far halves, which a press takes in hand and a hover lights;
// - for the far-half test, points on near halves (the test is never asked),
//   on far halves where nothing near is in reach (it is asked on every move),
//   each over the paper and off it, and empty points.
//
// Distances are in CSS px, as the app's reach is (6 px for a mouse); points
// are found in the rings canvases' px and handed back in client px. Beside
// them, the checks a row must pass to be counted, and the 3D view's frames
// during a row, which a hover on the rings should not cost.
//
// Pure functions: no I/O, no page. Tested in rings.test.mjs (`npm run test:scripts`).
import { stats } from './lib.mjs';

/**
 * The files only a checkout with the rings has, one or the other: the
 * checkout's side of telling which Rotate a build shows. The rings' component
 * moved out of Fold into the shared paper components
 * (`implementation-plans/pose-floor-rotation.md`, section 3), so a checkout
 * from before the move has the first, and one after it the second.
 */
export const RINGS_SOURCES = Object.freeze([
  'apps/web/src/components/fold/canvas/FoldRotateRings.tsx',
  'apps/web/src/components/paper/TurnRings.tsx',
]);

/** Whether a checkout has the rings, from whether it has a file at a repo-relative path: one of {@link RINGS_SOURCES}. */
export function checkoutHasRingsOf(has) {
  return RINGS_SOURCES.some((source) => has(source));
}

/** The rings, as their component names their inks (`--ring-front-back`, `--ring-left-right`, `--ring-spin`). */
export const RINGS = Object.freeze(['frontBack', 'leftRight', 'spin']);

/** The CSS custom property that holds each ring's ink. */
export const RING_INK_PROPERTIES = Object.freeze({
  frontBack: '--ring-front-back',
  leftRight: '--ring-left-right',
  spin: '--ring-spin',
});

const DEGREE = Math.PI / 180;

/**
 * The camera every row of the phase starts from on a facing build (Hold
 * still's stages 1–4), set through its set-orbit route
 * (`foldOrbitBenchRoute.ts` there) in that convention's angles: the default
 * view a state with a raised flap was given there (`foldDefaultView`: 30°
 * round from the front view and 20° above it). No ring is edge-on there, so
 * each shows a near half and a far half apart, and the far halves pass behind
 * the paper as well as beside it. A table build has no route: each row starts
 * from its default view (`browser.mjs`).
 */
export const RINGS_CAMERA = Object.freeze({
  yaw: 30 * DEGREE,
  pitch: -90 * DEGREE + 20 * DEGREE,
  roll: 0,
});

/** No ring's paint within this many CSS px: a press grabs nothing (the reach is 6). */
export const EMPTY_CSS = 24;
/** The ring point: no other ring's paint, and no far half, within this many CSS px. */
export const ISOLATED_CSS = 16;
/** The far-half test's points: nothing of the other half, nor of another ring, within this many CSS px. */
export const CLEAR_CSS = 12;
/** A painted pixel counts at this alpha or above: the near halves are opaque, the far ones drawn at 0.38. */
export const SOLID_ALPHA = Object.freeze({ near: 160, far: 64 });
/** How far a pixel's colour may be from its ring's ink (RGB distance) and still be that ring. */
export const INK_TOLERANCE = 60;
/** How many points of each kind the far-half test hovers at. */
export const POINTS_PER_CLASS = 4;
/** A point is kept this many CSS px inside the canvas. */
const MARGIN_CSS = 24;

/** The far-half test's kinds of point, in the order the test hovers them. */
export const FAR_TEST_CLASSES = Object.freeze([
  'emptyOpen',
  'emptyCovered',
  'nearOpen',
  'nearCovered',
  'farOpen',
  'farCovered',
]);

/** The paper flag of a cell of the snapshot's paper grid: no paper there, its edge, paper all round. */
export const PAPER = Object.freeze({ open: 0, edge: 1, covered: 2 });

/**
 * Which Rotate the build shows on a 3D state, from what the page shows with
 * Rotate in hand, checked against the checkout the build was made from.
 *
 * `dom` is what the page shows: `window3d` (the 3D window's fields,
 * `[data-fold-rotate-3d-section]`), `window2d` (the flat Rotate's amount,
 * `[data-fold-rotate]`), and the rings' two canvases, `near` and `far`
 * (`canvas[data-fold-rings]`). `checkoutHasRings` is whether that checkout
 * has one of {@link RINGS_SOURCES} ({@link checkoutHasRingsOf}). The page
 * decides; the checkout must agree, or the run is refused rather than
 * measured as the other build.
 */
export function ringsBuildOf(dom, checkoutHasRings) {
  const shown = dom.window3d ? '3d' : dom.window2d ? '2d' : null;
  if (shown === null)
    throw new Error('Rotate is not in hand: the page shows neither its 3D window nor its 2D one');
  if (shown === '3d' && !(dom.near && dom.far))
    throw new Error("the 3D Rotate window is up without the rings' two canvases");
  if (shown === '2d' && (dom.near || dom.far))
    throw new Error("the rings' canvases are up beside the 2D Rotate window");
  const rings = shown === '3d';
  if (rings !== checkoutHasRings)
    throw new Error(
      rings
        ? `the build shows the rings, but its checkout has no ${RINGS_SOURCES.join(' and no ')}: is --repo the checkout --dist was built from?`
        : `the checkout has the rings (${RINGS_SOURCES.join(' or ')}), but the build shows the 2D Rotate window: is --repo the checkout --dist was built from, and is the step a 3D state?`
    );
  return { rings, window: shown };
}

/** The ring whose ink `rgb` is nearest, or null when none is within {@link INK_TOLERANCE}. */
export function ringOfInk(rgb, inks) {
  let best = null;
  let bestDistance = Infinity;
  for (const ring of RINGS) {
    const ink = inks[ring];
    if (!ink) continue;
    const distance = Math.hypot(rgb[0] - ink[0], rgb[1] - ink[1], rgb[2] - ink[2]);
    if (distance < bestDistance) {
      best = ring;
      bestDistance = distance;
    }
  }
  return bestDistance <= INK_TOLERANCE ? best : null;
}

/**
 * Up to `k` of `points`, spread out: the one nearest `centre` first, then each
 * time the one farthest from those chosen. Deterministic for a given order.
 */
export function spreadPoints(points, k, centre) {
  if (!points.length || k <= 0) return [];
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  let first = points[0];
  for (const p of points) if (distance(p, centre) < distance(first, centre)) first = p;
  const chosen = [first];
  const gap = points.map((p) => distance(p, first));
  while (chosen.length < Math.min(k, points.length)) {
    let at = -1;
    for (let i = 0; i < points.length; i += 1) if (at < 0 || gap[i] > gap[at]) at = i;
    if (gap[at] <= 0) break;
    chosen.push(points[at]);
    for (let i = 0; i < points.length; i += 1)
      gap[i] = Math.min(gap[i], distance(points[i], points[at]));
  }
  return chosen;
}

/** Painted samples of one half, flat `[x, y, r, g, b, a, ...]`, with their ring; unrecognised ink is dropped. */
function samplesOf(flat, half, inks) {
  const out = [];
  for (let i = 0; i + 5 < flat.length; i += 6) {
    if (flat[i + 5] < SOLID_ALPHA[half]) continue;
    const ring = ringOfInk([flat[i + 2], flat[i + 3], flat[i + 4]], inks);
    if (ring !== null) out.push({ x: flat[i], y: flat[i + 1], ring, half });
  }
  return out;
}

/** A bucket grid over samples, for "anything within r of p". */
function gridOf(samples, bucket) {
  const cells = new Map();
  // Rows far apart enough that no column of a canvas reaches the next row's keys.
  const key = (cx, cy) => cy * 1_000_003 + cx;
  for (const s of samples) {
    const k = key(Math.floor(s.x / bucket), Math.floor(s.y / bucket));
    const list = cells.get(k);
    if (list) list.push(s);
    else cells.set(k, [s]);
  }
  /** The distance from `p` to the nearest sample `accept` takes, up to `radius`; Infinity past it. */
  const nearest = (p, radius, accept = () => true) => {
    const reach = Math.ceil(radius / bucket);
    const cx = Math.floor(p.x / bucket);
    const cy = Math.floor(p.y / bucket);
    let best = Infinity;
    for (let dy = -reach; dy <= reach; dy += 1)
      for (let dx = -reach; dx <= reach; dx += 1) {
        const list = cells.get(key(cx + dx, cy + dy));
        if (!list) continue;
        for (const s of list) {
          if (!accept(s)) continue;
          const d = Math.hypot(s.x - p.x, s.y - p.y);
          if (d < best) best = d;
        }
      }
    return best <= radius ? best : Infinity;
  };
  return { nearest };
}

/**
 * The middle of a stroke at `p`: the mean of its ring's samples of the same
 * half within `radius`, taken again about each mean, since a mean about a
 * point at the stroke's edge leans toward that edge.
 */
function centred(p, samples, radius) {
  let at = p;
  for (let pass = 0; pass < 3; pass += 1) {
    let x = 0;
    let y = 0;
    let n = 0;
    for (const s of samples) {
      if (s.ring !== p.ring || s.half !== p.half) continue;
      if (Math.hypot(s.x - at.x, s.y - at.y) > radius) continue;
      x += s.x;
      y += s.y;
      n += 1;
    }
    if (!n) break;
    at = { ...p, x: x / n, y: y / n };
  }
  return at;
}

/**
 * Where the rings are, from a snapshot of their canvases: the points the
 * phase presses and hovers at, in client px. The snapshot (browser.mjs,
 * `ringsSnapshot`) is
 *
 * - `size`: the rings canvases' px (both are the drawn frame's size);
 * - `box`: the near canvas's client box, `[left, top, width, height]`;
 * - `inks`: each ring's ink as `[r, g, b]`, as the page draws it;
 * - `near`, `far`: every sampled pixel painted on that canvas, flat
 *   `[x, y, r, g, b, a, ...]` in canvas px;
 * - `paper`: a grid of `cell` canvas px, `cols` by `rows`, each cell's
 *   {@link PAPER} flag from the paper's bitmap.
 *
 * Null for a point that cannot be found (say, no ring isolated enough); an
 * empty list for a far-half test class with no point at this camera.
 */
export function ringsLayout(snapshot) {
  const [width, height] = snapshot.size;
  const [left, top, boxWidth] = snapshot.box;
  if (!(width > 0) || !(height > 0) || !(boxWidth > 0))
    throw new Error('the rings canvas has no size');
  const css = width / boxWidth;
  const near = samplesOf(snapshot.near, 'near', snapshot.inks);
  const far = samplesOf(snapshot.far, 'far', snapshot.inks);
  const all = [...near, ...far];
  const grid = gridOf(all, 8 * css);
  const centre = { x: width / 2, y: height / 2 };
  const margin = MARGIN_CSS * css;
  const inside = (p) =>
    p.x >= margin && p.y >= margin && p.x <= width - margin && p.y <= height - margin;
  const { cell, cols, rows, flags } = snapshot.paper;
  const paperAt = (p) => {
    const col = Math.floor(p.x / cell);
    const row = Math.floor(p.y / cell);
    if (col < 0 || row < 0 || col >= cols || row >= rows) return PAPER.edge;
    return flags[row * cols + col];
  };
  const client = (p) => [
    Math.round((left + p.x / css) * 100) / 100,
    Math.round((top + p.y / css) * 100) / 100,
  ];
  // A lattice over the canvas, nearest the centre first: where the empty points are looked for.
  const lattice = (spacingCss) => {
    const step = spacingCss * css;
    const points = [];
    for (let y = step / 2; y < height; y += step)
      for (let x = step / 2; x < width; x += step) points.push({ x, y });
    return points.sort(
      (a, b) =>
        Math.hypot(a.x - centre.x, a.y - centre.y) - Math.hypot(b.x - centre.x, b.y - centre.y)
    );
  };
  const empty = (p) => inside(p) && grid.nearest(p, EMPTY_CSS * css) === Infinity;

  // The orbit's press: the empty point nearest the middle.
  const press = lattice(4).find(empty) ?? null;

  // The ring point: on a near half, as far as can be from any other ring and from the far halves.
  let ring = null;
  for (let i = 0; i < near.length; i += 4) {
    const p = near[i];
    if (!inside(p)) continue;
    const clear = grid.nearest(p, 64 * css, (s) => s.ring !== p.ring || s.half === 'far');
    if (clear < ISOLATED_CSS * css) continue;
    const score = Math.min(clear, 64 * css);
    const fromCentre = Math.hypot(p.x - centre.x, p.y - centre.y);
    if (
      !ring ||
      score > ring.score ||
      (score === ring.score && fromCentre < Math.hypot(ring.x - centre.x, ring.y - centre.y))
    )
      ring = { ...p, score };
  }
  if (ring) ring = centred(ring, near, 2 * css);

  // The far-half test's points: one kind each of the paths through `turnRingAt`.
  const clearOf = (p) =>
    grid.nearest(p, CLEAR_CSS * css, (s) => s.ring !== p.ring || s.half !== p.half) === Infinity;
  const candidates = {
    emptyOpen: [],
    emptyCovered: [],
    nearOpen: [],
    nearCovered: [],
    farOpen: [],
    farCovered: [],
  };
  for (const p of lattice(8)) {
    if (!empty(p)) continue;
    const flag = paperAt(p);
    if (flag === PAPER.open) candidates.emptyOpen.push(p);
    else if (flag === PAPER.covered) candidates.emptyCovered.push(p);
  }
  for (const [half, list] of [
    ['near', near],
    ['far', far],
  ]) {
    for (let i = 0; i < list.length; i += 2) {
      const p = list[i];
      if (!inside(p) || !clearOf(p)) continue;
      const flag = paperAt(p);
      if (flag === PAPER.open) candidates[`${half}Open`].push(p);
      else if (flag === PAPER.covered) candidates[`${half}Covered`].push(p);
    }
  }
  const classes = {};
  for (const name of FAR_TEST_CLASSES) {
    const chosen = spreadPoints(candidates[name], POINTS_PER_CLASS, centre);
    classes[name] = chosen.map((p) => client(p.ring ? centred(p, all, 2 * css) : p));
  }

  return {
    cssPx: Math.round(css * 1000) / 1000,
    samples: { near: near.length, far: far.length },
    pressAt: press ? client(press) : null,
    ring: ring
      ? {
          name: ring.ring,
          at: client(ring),
          clearCss: Math.round((ring.score / css) * 10) / 10,
        }
      : null,
    classes,
    candidates: Object.fromEntries(FAR_TEST_CLASSES.map((name) => [name, candidates[name].length])),
  };
}

/**
 * Whether the rings lie where they lay when the phase first found them: the
 * orbit's press and the ring point, after Rotate was put down and taken in
 * hand again at the same camera (or after what `when` names: Pose's ring
 * rows find them again after Reset Pose). A reason when they moved, so the
 * rows that follow would press elsewhere than the first ones did; null when
 * they did not.
 */
export function ringsLayoutMoved(first, again, when = 'after Rotate was taken in hand again') {
  const where = (layout) => JSON.stringify({ pressAt: layout?.pressAt, ring: layout?.ring });
  return where(first) === where(again)
    ? null
    : `the rings moved ${when}: ${where(first)}, then ${where(again)}`;
}

/**
 * What is wrong with one row of the phase on a build with the rings, from
 * what the page showed after it (`seen`: the ring the pill names, or null, and
 * whether a turn is pending). A row that did not do what its label says is
 * dropped with these reasons rather than counted in the medians; an empty
 * list keeps it.
 *
 * - `orbit`, pressed where no ring is: no turn is pending, or the press took a ring;
 * - `ringDrag`, pressed on `ring`: the pill names that ring and a turn is pending;
 * - `hover` on `ring`: the pill names that ring.
 */
export function ringsRowProblems(kind, seen, ring = null) {
  const problems = [];
  if (kind === 'orbit') {
    if (seen.turnPending) problems.push('a turn is pending: the press took a ring');
    return problems;
  }
  if (kind !== 'ringDrag' && kind !== 'hover') throw new Error(`no checks for a ${kind} row`);
  if (seen.pill !== ring)
    problems.push(`the pill names ${seen.pill ?? 'no ring'}, not the ${ring} ring aimed at`);
  if (kind === 'ringDrag' && !seen.turnPending)
    problems.push('no turn is pending: the press took no ring');
  return problems;
}

/**
 * The file only a checkout with Turn Model in Pose has
 * (`implementation-plans/pose-floor-rotation.md`, section 6): the checkout's
 * side of telling whether a build turns the model in Pose's 3D view.
 */
export const POSE_TURN_SOURCE = 'apps/web/src/diagram/capture/usePoseTurn.ts';

/** Whether a checkout has Turn Model in Pose, from whether it has a file at a repo-relative path. */
export function checkoutHasPoseTurnOf(has) {
  return has(POSE_TURN_SOURCE);
}

/**
 * Whether the build turns the model in Pose, from what the page shows there
 * (`button`: Turn Model's toolbar button is in Pose's toolbar), checked
 * against the checkout it was made from (`checkoutHasTurn`,
 * {@link checkoutHasPoseTurnOf}). The page decides; the checkout must agree,
 * or the run is refused rather than measured as the other build.
 */
export function poseTurnBuildOf(button, checkoutHasTurn) {
  if (button !== checkoutHasTurn)
    throw new Error(
      button
        ? `the build shows Turn Model in Pose, but its checkout has no ${POSE_TURN_SOURCE}: is --repo the checkout --dist was built from?`
        : `the checkout has Turn Model in Pose (${POSE_TURN_SOURCE}), but the build shows no Turn Model button: is --repo the checkout --dist was built from, and is the step a 3D state?`
    );
  return { turnModel: button };
}

/**
 * What is wrong with one of Pose's ring rows (browser.mjs, the diagram
 * phase), from the model's turn after it as the Step pane's angles show it
 * (`angles`: degrees by ring, or null when no angles are shown). Every row
 * starts from the state's starting pose, where all three read 0. A row that
 * did not do what its label says is dropped with these reasons rather than
 * counted; an empty list keeps it.
 *
 * - `orbit`, pressed where no ring is: every angle still reads 0, or the
 *   press took a ring;
 * - `ringDrag`, pressed on `ring`: its angle moved off 0, and no other ring's
 *   did.
 */
export function poseRingRowProblems(kind, angles, ring = null) {
  if (kind !== 'orbit' && kind !== 'ringDrag') throw new Error(`no checks for a ${kind} row`);
  if (!angles) return ['the Step pane shows no angles to check the row by'];
  const unread = RINGS.filter((name) => typeof angles[name] !== 'number');
  if (unread.length) return [`the Step pane shows no angle for ${unread.join(', ')}`];
  const turned = RINGS.filter((name) => angles[name] !== 0);
  if (kind === 'orbit')
    return turned.length ? [`the press took a ring: ${turned.join(', ')} turned`] : [];
  const problems = [];
  if (!turned.includes(ring))
    problems.push(`the ${ring} ring aimed at reads 0: the press took no ring`);
  const others = turned.filter((name) => name !== ring);
  if (others.length) problems.push(`another ring turned too: ${others.join(', ')}`);
  return problems;
}

/**
 * The 3D view's work during one measured row (`browser/inject.js`,
 * `measure`): frames presented to its canvas during the input and after it,
 * the simulator worker's renders, and its frame records. A hover on the rings
 * should cost none of them.
 */
export function frames3dOf(row) {
  return {
    presented: (row.present?.count ?? 0) + (row.present?.after ?? 0),
    workerRenders: row.worker?.renders ?? null,
    workerFrames: row.frames?.n ?? 0,
  };
}

/** The most of {@link frames3dOf}'s three counts; null for no record. */
export function frames3dWorst(frames) {
  if (!frames) return null;
  return Math.max(frames.presented ?? 0, frames.workerRenders ?? 0, frames.workerFrames ?? 0);
}

/**
 * The far-half test's cost per pointer move, from timed batches: each row is
 * `moves` hover moves at one point of class `cls`, back to back, taking `ms`.
 * Per class, the cost of a move in µs (each batch's mean, then their median
 * and spread); and the test's own cost, a far half's move less a near half's
 * over the same ground: off the paper (the test answers no, and the far half
 * is lit) and over it (the test answers yes, and the ring is looked for again
 * without the far halves). Null where a class has no batch.
 */
export function farTestSummary(rows) {
  const byClass = new Map();
  for (const row of rows) {
    if (!(row.moves > 0) || !Number.isFinite(row.ms)) continue;
    const list = byClass.get(row.cls) ?? [];
    list.push((row.ms / row.moves) * 1000);
    byClass.set(row.cls, list);
  }
  const classes = {};
  for (const name of FAR_TEST_CLASSES) {
    if (!byClass.has(name)) continue;
    const { n, median, p95, min, max } = stats(byClass.get(name));
    classes[name] = { n, median, p95, min, max };
  }
  const delta = (a, b) =>
    classes[a] && classes[b]
      ? Math.round((classes[a].median - classes[b].median) * 100) / 100
      : null;
  return {
    unit: 'µs a move',
    classes,
    testCost: { open: delta('farOpen', 'nearOpen'), covered: delta('farCovered', 'nearCovered') },
  };
}
