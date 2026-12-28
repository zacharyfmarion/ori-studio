/**
 * The vote both pose carries share (`implementation-plans/diagram-copy-step-view.md`,
 * "How a view is carried: by the paper"): which way the paper went between
 * two steps, read off where each piece of it is in each.
 *
 * A grid of samples is laid over the paper, nudged off round numbers so none
 * sits on a crease of a 22.5° design. Each sample lies on a face in each
 * step's paper; the two faces imply a pose — a turn on the page for a flat
 * fold (`poseCarry.ts`), a rotation of the model for a 3D one
 * (`spatialPoseCarry.ts`). The pose most samples agree on wins, with its
 * share of the samples, `kept`; too small a share says nothing. Each carry
 * says what a pose is, how a sample implies one, and when two are one: the
 * grid, the face each sample lies on and the count are this module's, the
 * same for both.
 *
 * Pure: no store, no kernel calls.
 */

/** A point on the paper, centred on the paper's box. */
export type PaperPoint = readonly [number, number];

/** A paper as the vote reads it: each face's outline on the paper, and the paper's extent. */
export interface VotedPaper<Face extends { ring: readonly PaperPoint[] }> {
  faces: readonly Face[];
  /** The paper's extent: its box is centred on the origin. */
  width: number;
  height: number;
  /**
   * The paper this one copies, every face's outline and whether it is read
   * left as they are: what its samples are kept by ({@link sampledFaces}).
   */
  copyOf?: object;
}

/** What a carry's pose is, for the vote: how a sample implies one, and when two are one. */
export interface PaperVoteRule<Face, Pose> {
  /** Whether a face is read at all: a sample over one that is not is off the paper. */
  reads(face: Face): boolean;
  /**
   * The pose a sample implies, lying on `was` before and on `is` now: what
   * keeps it where it was. Null when the two cannot say, and the sample is
   * not counted.
   */
  poseOf(was: Face, is: Face): Pose | null;
  /** Whether `pose` is one with `first`, the first pose a group of samples was voted for. */
  same(first: Pose, pose: Pose): boolean;
}

/** The pose most of the paper agrees on, or why there is none. */
export type PaperVote<Pose> =
  | {
      status: 'voted';
      /** Each pose voted for it, in the samples' order: the first is the one the group was found by. */
      poses: readonly Pose[];
      /** Its share of the samples counted, 0–1. */
      kept: number;
    }
  | {
      status: 'not-voted';
      /** The papers differ in size, or too little of the paper agrees on any one pose to say which way it went. */
      why: 'paper-size' | 'too-little-kept';
      kept: number;
    };

/** How many samples across the paper, each way. */
const GRID = 48;
/** Where in its cell each sample sits, across and down: off round numbers, so off any crease of a 22.5° design. */
const NUDGE_X = 0.5731;
const NUDGE_Y = 0.5413;
/** The least share of the paper a carried pose keeps where it was. */
export const LEAST_KEPT = 0.3;
/** Two papers this close in size, relatively, are the same paper. */
const SAME_SIZE = 0.005;
/** How many buckets across a paper, each way, its faces are sorted into to be looked up. */
const BUCKETS = 32;

/** Whether two papers are one size, to {@link SAME_SIZE}: two of different sizes are not one paper. */
export function samePaperSize(
  a: { width: number; height: number },
  b: { width: number; height: number }
): boolean {
  return (
    Math.abs(a.width - b.width) <= SAME_SIZE * Math.max(a.width, b.width) &&
    Math.abs(a.height - b.height) <= SAME_SIZE * Math.max(a.height, b.height)
  );
}

/** The samples over a paper of this extent, row by row from the top left: {@link GRID} each way, nudged off round numbers. */
export function paperSamples(paper: { width: number; height: number }): PaperPoint[] {
  const samples: PaperPoint[] = [];
  for (let row = 0; row < GRID; row += 1) {
    for (let column = 0; column < GRID; column += 1) {
      samples.push([
        -paper.width / 2 + ((column + NUDGE_X) / GRID) * paper.width,
        -paper.height / 2 + ((row + NUDGE_Y) / GRID) * paper.height,
      ]);
    }
  }
  return samples;
}

/** The paper's extent from its points, which are centred on its box. */
export function extentOf(points: Iterable<PaperPoint>): { width: number; height: number } {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return Number.isFinite(minX)
    ? { width: maxX - minX, height: maxY - minY }
    : { width: 0, height: 0 };
}

/** Even-odd: whether a point lies in a ring. */
function inside([x, y]: PaperPoint, ring: readonly PaperPoint[]): boolean {
  let within = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) within = !within;
  }
  return within;
}

/**
 * Each sample's face on a paper, or -1 off it: the faces `reads` passes,
 * bucketed by their boxes so a large fold is read fast. Where two faces
 * share a sample, the first in the paper's order has it.
 */
export function facesUnder<Face extends { ring: readonly PaperPoint[] }>(
  paper: VotedPaper<Face>,
  samples: readonly PaperPoint[],
  reads: (face: Face) => boolean
): Int32Array {
  const [x0, y0] = [-paper.width / 2, -paper.height / 2];
  const cellOf = (value: number, start: number, size: number) =>
    Math.min(BUCKETS - 1, Math.max(0, Math.floor(((value - start) / (size || 1)) * BUCKETS)));
  const buckets: number[][] = Array.from({ length: BUCKETS * BUCKETS }, () => []);
  paper.faces.forEach((each, face) => {
    const { ring } = each;
    if (!reads(each) || ring.length < 3) return;
    const { width, height } = extentOf(ring);
    const [minX, minY] = [Math.min(...ring.map(([x]) => x)), Math.min(...ring.map(([, y]) => y))];
    for (
      let i = cellOf(minX, x0, paper.width);
      i <= cellOf(minX + width, x0, paper.width);
      i += 1
    ) {
      for (
        let j = cellOf(minY, y0, paper.height);
        j <= cellOf(minY + height, y0, paper.height);
        j += 1
      ) {
        buckets[j * BUCKETS + i].push(face);
      }
    }
  });
  const found = new Int32Array(samples.length).fill(-1);
  samples.forEach((sample, index) => {
    const bucket =
      buckets[cellOf(sample[1], y0, paper.height) * BUCKETS + cellOf(sample[0], x0, paper.width)];
    for (const face of bucket) {
      if (inside(sample, paper.faces[face].ring)) {
        found[index] = face;
        return;
      }
    }
  });
  return found;
}

/**
 * Each paper's samples, looked up once: a paper is a value, read by one rule
 * alone, and which face a sample lies on takes far longer than the vote. Kept
 * by the paper a copy was made of, so a page turned for a vote is not looked
 * up again.
 */
const sampled = new WeakMap<object, Int32Array>();

/** The face each of a paper's own samples lies on, or -1 off it ({@link facesUnder}). */
function sampledFaces<Face extends { ring: readonly PaperPoint[] }>(
  paper: VotedPaper<Face>,
  reads: (face: Face) => boolean
): Int32Array {
  const outlines = paper.copyOf ?? paper;
  const known = sampled.get(outlines);
  if (known) return known;
  const found = facesUnder(paper, paperSamples(paper), reads);
  sampled.set(outlines, found);
  return found;
}

/**
 * The pose that keeps the most of the paper where `before` had it, now: each
 * sample — the same spot on both papers, which are one size — on a face in
 * both, the pose its two faces imply (`rule.poseOf`), and the group of poses
 * most samples fall in. A sample joins the first group whose first pose is one
 * with its own (`rule.same`); among groups of one size, the first found wins,
 * so the same folds give the same answer. Nothing below {@link LEAST_KEPT} of
 * the samples counted, and nothing between papers of two sizes.
 */
export function paperVote<Face extends { ring: readonly PaperPoint[] }, Pose>(
  before: VotedPaper<Face>,
  now: VotedPaper<Face>,
  rule: PaperVoteRule<Face, Pose>
): PaperVote<Pose> {
  if (!samePaperSize(before, now)) return { status: 'not-voted', why: 'paper-size', kept: 0 };
  const was = sampledFaces(before, (face) => rule.reads(face));
  const is = sampledFaces(now, (face) => rule.reads(face));
  const groups: Pose[][] = [];
  let counted = 0;
  for (let index = 0; index < was.length; index += 1) {
    if (was[index] < 0 || is[index] < 0) continue;
    const pose = rule.poseOf(before.faces[was[index]], now.faces[is[index]]);
    if (pose === null) continue;
    counted += 1;
    const group = groups.find((each) => rule.same(each[0], pose));
    if (group) group.push(pose);
    else groups.push([pose]);
  }
  const best = groups.reduce<Pose[] | null>(
    (top, group) => (!top || group.length > top.length ? group : top),
    null
  );
  const kept = best && counted > 0 ? best.length / counted : 0;
  if (!best || kept < LEAST_KEPT) return { status: 'not-voted', why: 'too-little-kept', kept };
  return { status: 'voted', poses: best, kept };
}
