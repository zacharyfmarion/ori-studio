/**
 * The folded paper under a step's picture, as the Line tool's axiom modes
 * work on it (implementation-plans/annotate-axiom-line-mode.md, "On the folded
 * paper"; annotate-axiom-3-4-line-modes.md): where a point and a line of the
 * picture lie on the paper, and where the picture draws a line of the paper.
 *
 * Under Spread layers each layer is drawn moved by its own amount, so the
 * picture is not the paper. A point picked lies, on the folded paper, where
 * the spread of the layer drawn on top there puts it back (`offSpread`, as
 * an enlarged step's frame lands); a line picked, where the spread of the
 * layer that draws it where it was pressed puts it back ({@link drawingSide});
 * and a line of the
 * paper — a fold through every layer it crosses — is drawn on each layer
 * where that layer's spread puts it, where the layer shows: so it steps where
 * the layers do, as the picture draws its own creases. A picture drawn as the paper lies — no
 * spread, or no faces to read (an upload, a 3D or Simulated view,
 * References, a capture made before faces were kept, a crease pattern) — is
 * its own paper.
 *
 * In the marks' units (an enlarged step's window's); the spread is worked in
 * the stored scene's px (`zoomImprint.ts`). Pure but for the faces' memo.
 */
import type { DiagramStep } from '../document/diagramDocument';
import { fromBox, intoBox, stepWindow } from '../zoom/zoomFrames';
import {
  faceSpreadPieces,
  holds,
  offSpread,
  paperFacesOf,
  pointToPicture,
  pointToScene,
  topDrawn,
  unspreadOn,
  type StepFaces,
} from '../zoom/zoomImprint';
import type { PickedLine } from './angleBisector';
import type { AnnotationReach, PicturePoint } from './annotationModel';
import type { PaperLine } from './axiomLine';
import { guideAcross, type DrawnGuide, type GuideLine } from './pictureGeometry';

type Pt = PicturePoint;

/** The folded paper under a step's picture. */
export interface FoldedPaper {
  /** Where a point of the picture lies on the folded paper, in the same units. */
  paperPoint(at: PicturePoint): PicturePoint;
  /**
   * Where a line of the picture, pressed at `at`, lies on the folded paper:
   * its two ends, and the press's foot on it, as the spread of the layer
   * that draws it puts them back.
   */
  paperLine(line: PickedLine, at: PicturePoint): PaperLine;
  /** Where the picture draws `line`, a line of the folded paper, out to `reach`. */
  drawnLine(line: GuideLine, reach: AnnotationReach): DrawnGuide;
}

/** A picture drawn as the paper lies: a point or a line is where it is drawn, and a line of the paper one straight run. */
const AS_DRAWN: FoldedPaper = {
  paperPoint: (at) => at,
  paperLine: (line, at) => ({ a: line.a, b: line.b, at: footOn(line.a, line.b, at) }),
  drawnLine: guideAcross,
};

/** The folded paper under `step`'s picture: read from its picture, what it shows of it, and its source. */
export function foldedPaperOf(step: Pick<DiagramStep, 'picture' | 'source' | 'zoom'>): FoldedPaper {
  const faces = paperFacesOf(step);
  if (!faces?.spread) return AS_DRAWN;
  const window = stepWindow(step);
  const toScene = (at: Pt): Pt => pointToScene(faces, window ? fromBox(window, at) : at);
  const fromScene = (at: Pt): Pt => {
    const picture = pointToPicture(faces, at);
    return window ? intoBox(window, picture) : picture;
  };
  return {
    paperPoint: (at) => fromScene(offSpread(faces, toScene(at))),
    paperLine: (line, at) => {
      const [a, b] = [toScene(line.a), toScene(line.b)];
      const foot = footOn(a, b, toScene(at));
      const side = drawingSide(faces, a, b, foot);
      // Else a crease on the layer drawn on top where it was pressed; off the paper, a mark, each point as a point is.
      const face = side ? side.face : topDrawn(faces, foot);
      const back = (point: Pt) =>
        fromScene(face === null ? offSpread(faces, point) : unspreadOn(faces, face, point));
      const [from, to] = side ? [side.a, side.b] : [a, b];
      return { a: back(from), b: back(to), at: back(foot) };
    },
    drawnLine: (line, reach) => {
      const at = toScene(line.at);
      const past = toScene([line.at[0] + line.along[0], line.at[1] + line.along[1]]);
      const runs = lineThroughSpread(
        faces,
        { at, along: [past[0] - at[0], past[1] - at[1]] },
        { min: toScene(reach.min), max: toScene(reach.max) }
      );
      return runs.map((run) => run.map(fromScene));
    },
  };
}

/**
 * The layer whose edge the line from `a` to `b` (scene px, as drawn) is where
 * it was pressed, at `at` on it: the frontmost whose drawn outline has a side
 * along it through `at`, and the stretch of the line that side draws. Two
 * layers' edges can be drawn along one line, each over its own stretch and
 * each put back by its own spread, so the layer is read where the press is,
 * and its spread only over its own stretch. Null where no layer's edge runs
 * there.
 */
export function drawingSide(
  faces: StepFaces,
  a: Pt,
  b: Pt,
  at: Pt
): { face: number; a: Pt; b: Pt } | null {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length = Math.hypot(dx, dy);
  if (!(length > faces.epsilon)) return null;
  const way: Pt = [dx / length, dy / length];
  for (let i = faces.order.length - 1; i >= 0; i -= 1) {
    const face = faces.order[i]!;
    const ring = faces.drawn[face];
    const side = ring && ring.length >= 3 ? sideAlong(ring, at, way, faces.epsilon) : null;
    if (!side) continue;
    // How far along the line, from `a`, the side runs: the stretch both draw, or — met at a point — the side.
    const along = (point: Pt) => (point[0] - a[0]) * way[0] + (point[1] - a[1]) * way[1];
    const [p, q] = [along(side[0]), along(side[1])];
    const [start, end] = [Math.max(0, Math.min(p, q)), Math.min(length, Math.max(p, q))];
    if (end - start <= faces.epsilon) return { face, a: side[0], b: side[1] };
    return { face, a: lerp(a, b, start / length), b: lerp(a, b, end / length) };
  }
  return null;
}

/** The side of `ring` that runs along `way` (a unit) through `point`, both within `epsilon`, if any. */
function sideAlong(
  ring: readonly Pt[],
  point: Pt,
  way: Pt,
  epsilon: number
): readonly [Pt, Pt] | null {
  for (let i = 0; i < ring.length; i += 1) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    const [sx, sy] = [q[0] - p[0], q[1] - p[1]];
    // Square off the way by no more than `epsilon` from end to end, and through the point.
    if (Math.abs(sx * way[1] - sy * way[0]) > epsilon) continue;
    const foot = footOn(p, q, point);
    if (Math.hypot(point[0] - foot[0], point[1] - foot[1]) <= epsilon) return [p, q];
  }
  return null;
}

/** The point of the segment from `a` to `b` nearest `point`. */
function footOn(a: Pt, b: Pt, point: Pt): Pt {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const squared = dx * dx + dy * dy;
  if (!(squared > 0)) return a;
  const t = ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / squared;
  return lerp(a, b, Math.max(0, Math.min(1, t)));
}

/** A stretch of the line where a face shows it: its ends as drawn, and how far along the line, from its `at`, they lie on the paper. */
interface Shown {
  from: Pt;
  to: Pt;
  start: number;
  end: number;
}

/** An end the guide runs on from, past the paper: where it is drawn, and the way its stretch runs there. */
interface RunsOn {
  at: Pt;
  way: Pt;
}

/**
 * Where a spread picture draws `line`, a line of its unspread picture, all
 * in scene px, out to `box`, as runs of straight pieces:
 *
 * - **On the paper**, on each face it crosses, through that face's spread
 *   ({@link faceSpreadPieces}), where that face is drawn on top
 *   ({@link topDrawn}): it steps where the layers do.
 * - **Past the paper** both ways, straight on from the end the paper shows
 *   outermost along it, the way its stretch there runs, out to the box.
 * - **Off the paper between two stretches of it** (between two flaps), straight
 *   from where it leaves to where it comes back, each the end shown
 *   outermost toward the gap.
 *
 * What runs off the paper is drawn only where the picture shows none: the
 * spread can draw a layer over the place the line leaves the paper, and a
 * line drawn there would read as a crease of that layer.
 *
 * A line that misses the paper is drawn as it lies.
 */
export function lineThroughSpread(
  faces: StepFaces,
  line: GuideLine,
  box: AnnotationReach
): DrawnGuide {
  const length = Math.hypot(line.along[0], line.along[1]);
  if (!(length > 0)) return [];
  const way: Pt = [line.along[0] / length, line.along[1] / length];
  const on = (t: number): Pt => [line.at[0] + t * way[0], line.at[1] + t * way[1]];
  const along = ([x, y]: Pt) => (x - line.at[0]) * way[0] + (y - line.at[1]) * way[1];
  const { epsilon } = faces;
  const boxes = faces.pieces.map((piece) => boundsOf(piece.ring));
  const covered: [number, number][] = [];
  const shown: Shown[] = [];
  for (const face of faces.order) {
    const ring = faces.unspread[face];
    if (!ring || ring.length < 3) continue;
    for (const [start, end] of runsOver(ring, line.at, way, epsilon)) {
      covered.push([start, end]);
      for (const piece of faceSpreadPieces(faces, face, on(start), on(end))) {
        const from = start + piece.start * (end - start);
        const to = start + piece.end * (end - start);
        for (const [v0, v1] of shownParts(faces, boxes, face, piece.from, piece.to)) {
          shown.push({
            from: lerp(piece.from, piece.to, v0),
            to: lerp(piece.from, piece.to, v1),
            start: from + v0 * (to - from),
            end: from + v1 * (to - from),
          });
        }
      }
    }
  }
  if (shown.length === 0) return guideAcross(line, box);

  /** The end of a stretch at `t` — one that ends there (`side` 1) or starts there (−1) — outermost that way along the line; any stretch's with no `t`. */
  const runsOnFrom = (side: 1 | -1, t?: number): RunsOn | null => {
    let best: RunsOn | null = null;
    let farthest = -Infinity;
    for (const stretch of shown) {
      const [at, other, edge] =
        side > 0
          ? [stretch.to, stretch.from, stretch.end]
          : [stretch.from, stretch.to, stretch.start];
      if (t !== undefined && Math.abs(edge - t) > epsilon) continue;
      const reach = side * along(at);
      if (reach <= farthest) continue;
      farthest = reach;
      const [dx, dy] = [at[0] - other[0], at[1] - other[1]];
      const run = Math.hypot(dx, dy);
      best = { at, way: run > epsilon ? [dx / run, dy / run] : [side * way[0], side * way[1]] };
    }
    return best;
  };

  const paper = merged(covered, epsilon);
  const pieces: { key: number; from: Pt; to: Pt }[] = shown.map((stretch) => ({
    key: stretch.start,
    from: stretch.from,
    to: stretch.to,
  }));
  /** A stretch off the paper, from `from` to `to`, where the picture shows no paper over it. */
  const offPaper = (key: number, from: Pt, to: Pt) => {
    for (const [v0, v1] of shownParts(faces, boxes, null, from, to))
      pieces.push({ key, from: lerp(from, to, v0), to: lerp(from, to, v1) });
  };
  const first = runsOnFrom(-1, paper[0]![0]) ?? runsOnFrom(-1);
  const back = first && rayToBox(first.at, first.way, box);
  if (first && back) offPaper(-Infinity, back, first.at);
  const last = runsOnFrom(1, paper[paper.length - 1]![1]) ?? runsOnFrom(1);
  const onward = last && rayToBox(last.at, last.way, box);
  if (last && onward) offPaper(Infinity, last.at, onward);
  for (let k = 1; k < paper.length; k += 1) {
    const leaves = runsOnFrom(1, paper[k - 1]![1]);
    const returns = runsOnFrom(-1, paper[k]![0]);
    if (leaves && returns) offPaper(paper[k - 1]![1], leaves.at, returns.at);
  }
  // In order along the line; a stretch's parts, off the paper, in their own order.
  pieces.sort((a, b) => a.key - b.key);
  return chained(pieces, epsilon);
}

/**
 * Where the line through `at` along `way`, a unit, runs over a ring: its
 * stretches inside it, or on its sides, as distances along it from `at`.
 */
function runsOver(ring: readonly Pt[], at: Pt, way: Pt, epsilon: number): [number, number][] {
  const cuts: number[] = [];
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const [sx, sy] = [b[0] - a[0], b[1] - a[1]];
    const denominator = way[0] * sy - way[1] * sx;
    // A side the line runs along is found by the sides either end of it.
    if (Math.abs(denominator) <= 1e-12 * Math.hypot(sx, sy)) continue;
    const [qx, qy] = [a[0] - at[0], a[1] - at[1]];
    const u = (qx * way[1] - qy * way[0]) / denominator;
    if (u >= -1e-9 && u <= 1 + 1e-9) cuts.push((qx * sy - qy * sx) / denominator);
  }
  cuts.sort((x, y) => x - y);
  const runs: [number, number][] = [];
  for (let k = 1; k < cuts.length; k += 1) {
    const [start, end] = [cuts[k - 1]!, cuts[k]!];
    if (end - start <= epsilon) continue;
    const middle = (start + end) / 2;
    if (!holds(ring, [at[0] + middle * way[0], at[1] + middle * way[1]], epsilon)) continue;
    const previous = runs[runs.length - 1];
    if (previous && start - previous[1] <= epsilon) previous[1] = end;
    else runs.push([start, end]);
  }
  return runs;
}

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function boundsOf(ring: readonly Pt[]): Bounds {
  const xs = ring.map(([x]) => x);
  const ys = ring.map(([, y]) => y);
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
}

/**
 * The shares of the drawn segment from `from` to `to` where `face` is the
 * face drawn on top — where it shows — or, for no face, where no paper is
 * drawn. Between two places where the segment crosses a side of a painted
 * piece the face on top is one face, so the middle of each such stretch
 * says it.
 */
function shownParts(
  faces: StepFaces,
  boxes: readonly Bounds[],
  face: number | null,
  from: Pt,
  to: Pt
): [number, number][] {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const length = Math.hypot(dx, dy);
  if (!(length > faces.epsilon)) return [];
  const span = {
    minX: Math.min(from[0], to[0]) - faces.epsilon,
    minY: Math.min(from[1], to[1]) - faces.epsilon,
    maxX: Math.max(from[0], to[0]) + faces.epsilon,
    maxY: Math.max(from[1], to[1]) + faces.epsilon,
  };
  const cuts = [0, 1];
  faces.pieces.forEach(({ ring }, index) => {
    const box = boxes[index]!;
    if (
      box.maxX < span.minX ||
      box.minX > span.maxX ||
      box.maxY < span.minY ||
      box.minY > span.maxY
    )
      return;
    for (let i = 0; i < ring.length; i += 1) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const [sx, sy] = [b[0] - a[0], b[1] - a[1]];
      const denominator = dx * sy - dy * sx;
      if (Math.abs(denominator) <= 1e-12 * length * Math.hypot(sx, sy)) continue;
      const [qx, qy] = [a[0] - from[0], a[1] - from[1]];
      const v = (qx * sy - qy * sx) / denominator;
      const u = (qx * dy - qy * dx) / denominator;
      if (v > 0 && v < 1 && u >= -1e-9 && u <= 1 + 1e-9) cuts.push(v);
    }
  });
  cuts.sort((x, y) => x - y);
  const hair = faces.epsilon / length;
  const parts: [number, number][] = [];
  for (let k = 1; k < cuts.length; k += 1) {
    const [v0, v1] = [cuts[k - 1]!, cuts[k]!];
    if (v1 - v0 <= hair) continue;
    if (topDrawn(faces, lerp(from, to, (v0 + v1) / 2)) !== face) continue;
    const previous = parts[parts.length - 1];
    if (previous && v0 - previous[1] <= hair) previous[1] = v1;
    else parts.push([v0, v1]);
  }
  return parts;
}

/** Stretches along the line, overlapping or touching ones joined, in order. */
function merged(stretches: readonly [number, number][], epsilon: number): [number, number][] {
  const sorted = [...stretches].sort((a, b) => a[0] - b[0]);
  const joined: [number, number][] = [];
  for (const [start, end] of sorted) {
    const previous = joined[joined.length - 1];
    if (previous && start - previous[1] <= epsilon) previous[1] = Math.max(previous[1], end);
    else joined.push([start, end]);
  }
  return joined;
}

/** Where a ray from `at` along `way` leaves `box`; null where `at` is outside it. */
function rayToBox(at: Pt, way: Pt, { min, max }: AnnotationReach): Pt | null {
  let low = 0;
  let high = Infinity;
  for (const axis of [0, 1] as const) {
    if (way[axis] === 0) {
      if (at[axis] < min[axis] || at[axis] > max[axis]) return null;
      continue;
    }
    const first = (min[axis] - at[axis]) / way[axis];
    const second = (max[axis] - at[axis]) / way[axis];
    low = Math.max(low, Math.min(first, second));
    high = Math.min(high, Math.max(first, second));
  }
  if (low > 0 || !(high > 0) || !Number.isFinite(high)) return null;
  return [at[0] + high * way[0], at[1] + high * way[1]];
}

/**
 * Pieces joined into runs, in order: a piece that starts where a run ends
 * goes on it; any other starts a run. Each piece comes after those it runs
 * on from, which lie before it along the line.
 */
function chained(pieces: readonly { from: Pt; to: Pt }[], epsilon: number): Pt[][] {
  const same = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= epsilon;
  const runs: Pt[][] = [];
  for (const { from, to } of pieces) {
    if (same(from, to)) continue;
    const run = runs.find((each) => same(each[each.length - 1]!, from));
    if (run) run.push(to);
    else runs.push([from, to]);
  }
  return runs;
}

function lerp(a: Pt, b: Pt, t: number): Pt {
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
}
