/**
 * A straight line over the faces of a step's picture, by the stretch: the
 * stretches of it a ring holds, and the parts of it between the sides of the
 * pieces the picture paints there. What the Line tool's folded paper
 * (`annotate/foldedPaper.ts`) and the lines drawn from the next step
 * (`foldLines/placeFoldLines.ts`) are both cut by.
 *
 * Pure but for the memo of the pieces' boxes.
 */
import type { SceneBounds } from '../../lib/paper/paperScene';
import type { PicturePoint } from '../annotate/annotationModel';
import { holds, type StepFaces } from './zoomImprint';

type Pt = PicturePoint;

/** The box a ring lies in. */
export function ringBounds(ring: readonly Pt[]): SceneBounds {
  const xs = ring.map(([x]) => x);
  const ys = ring.map(([, y]) => y);
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
}

/** Whether two boxes meet, or come within `by` of each other. */
export const boundsMeet = (a: SceneBounds, b: SceneBounds, by: number): boolean =>
  a.minX <= b.maxX + by && b.minX <= a.maxX + by && a.minY <= b.maxY + by && b.minY <= a.maxY + by;

/**
 * Where the line through `at` along `way`, a unit, runs over a ring: its
 * stretches inside it, or on its sides, as distances along it from `at`. A
 * corner within `epsilon` of the line is on it: the line may run along a side
 * whose corners the picture keeps rounded, and then crosses neither side next
 * to it.
 */
export function runsOver(
  ring: readonly Pt[],
  at: Pt,
  way: Pt,
  epsilon: number
): [number, number][] {
  const cuts: number[] = [];
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const [qx, qy] = [a[0] - at[0], a[1] - at[1]];
    if (Math.abs(qx * way[1] - qy * way[0]) <= epsilon) cuts.push(qx * way[0] + qy * way[1]);
    const [sx, sy] = [b[0] - a[0], b[1] - a[1]];
    const denominator = way[0] * sy - way[1] * sx;
    if (Math.abs(denominator) <= 1e-12 * Math.hypot(sx, sy)) continue;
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

/** Rings a line is cut at: the pieces a picture paints, or its faces where they lie before its layers are spread. */
export type CutBy = 'painted' | 'unspread';

interface BoxedRing {
  ring: readonly Pt[];
  bounds: SceneBounds;
}

const boxed: Readonly<Record<CutBy, WeakMap<StepFaces, BoxedRing[]>>> = {
  painted: new WeakMap(),
  unspread: new WeakMap(),
};

function ringsToCutBy(faces: StepFaces, by: CutBy): BoxedRing[] {
  let rings = boxed[by].get(faces);
  if (!rings) {
    const all = by === 'painted' ? faces.pieces.map(({ ring }) => ring) : faces.unspread;
    rings = all.map((ring) => ({ ring, bounds: ringBounds(ring) }));
    boxed[by].set(faces, rings);
  }
  return rings;
}

/**
 * Where the segment from `from` to `to` crosses a side of the rings it is cut
 * by, as shares of it, unordered. For an answer read off the segment, up to
 * `beside` px to a side of it, the corners that near it count too.
 */
export function cutsAlong(faces: StepFaces, from: Pt, to: Pt, by: CutBy, beside = 0): number[] {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const length = Math.hypot(dx, dy);
  const span = ringBounds([from, to]);
  const cuts: number[] = [];
  for (const { ring, bounds } of ringsToCutBy(faces, by)) {
    if (!boundsMeet(bounds, span, Math.max(beside, faces.epsilon))) continue;
    for (let i = 0; i < ring.length; i += 1) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const [sx, sy] = [b[0] - a[0], b[1] - a[1]];
      const [qx, qy] = [a[0] - from[0], a[1] - from[1]];
      if (beside > 0 && Math.abs(qx * dy - qy * dx) <= beside * length) {
        const along = (qx * dx + qy * dy) / (length * length);
        if (along > 0 && along < 1) cuts.push(along);
      }
      const denominator = dx * sy - dy * sx;
      if (Math.abs(denominator) <= 1e-12 * length * Math.hypot(sx, sy)) continue;
      const v = (qx * sy - qy * sx) / denominator;
      const u = (qx * dy - qy * dx) / denominator;
      if (v > 0 && v < 1 && u >= -1e-9 && u <= 1 + 1e-9) cuts.push(v);
    }
  }
  return cuts;
}

/** A part of a segment, from one share of it to another, and what it is. */
export interface SegmentPart<T> {
  start: number;
  end: number;
  is: T;
}

/**
 * A segment's parts by what `partAt` says they are, null for none: asked of
 * the middle of each stretch between two of its `cuts`, in order along it,
 * which answers for the stretch. One no longer than `hair` is where two cuts
 * are one; parts that touch and are the same are one.
 */
export function partsBetween<T>(
  cuts: readonly number[],
  hair: number,
  partAt: (middle: number) => T | null
): SegmentPart<T>[] {
  const places = [0, ...cuts, 1].sort((x, y) => x - y);
  const parts: SegmentPart<T>[] = [];
  for (let k = 1; k < places.length; k += 1) {
    const [start, end] = [places[k - 1]!, places[k]!];
    if (end - start <= hair) continue;
    const is = partAt((start + end) / 2);
    if (is === null) continue;
    const previous = parts[parts.length - 1];
    if (previous && previous.is === is && start - previous.end <= hair) previous.end = end;
    else parts.push({ start, end, is });
  }
  return parts;
}

/**
 * The shares of the drawn segment from `from` to `to` for which `isPart`
 * answers yes, asked of a point on it: between two places where the segment
 * crosses a side of a painted piece the face on top is one face.
 */
export function partsOver(
  faces: StepFaces,
  from: Pt,
  to: Pt,
  isPart: (middle: Pt) => boolean
): [number, number][] {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const length = Math.hypot(dx, dy);
  if (!(length > faces.epsilon)) return [];
  return partsBetween(cutsAlong(faces, from, to, 'painted'), faces.epsilon / length, (middle) =>
    isPart([from[0] + middle * dx, from[1] + middle * dy]) ? true : null
  ).map(({ start, end }) => [start, end]);
}
