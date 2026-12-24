/**
 * Which stretches of a line on a layer of a step's picture show, and how.
 *
 * - **On its paper**, where that is on top beside the line as the picture
 *   draws it. Where only the spread shows it, on the strip it opens beside a
 *   layer it moved, the stretch says so.
 * - **Along the edge of a layer over it**, which covers the paper on one side
 *   of the line and leaves it on the other. A spread that slides that layer
 *   across the line hides the line and not the edge, so it is drawn there; or
 *   on the edge of one under it that ends along the line too, and shows.
 * - **Where two layers meet along it**, as two flaps do down the middle of a
 *   model that is then folded in half between them. Not where another layer,
 *   under both, runs on over it.
 *
 * Pure.
 */
import type { PicturePoint } from '../annotate/annotationModel';
import { cutsAlong, partsBetween, type SegmentPart } from '../zoom/faceStretches';
import {
  baredBySpread,
  faceSpreadMove,
  holds,
  topDrawn,
  type StepFaces,
} from '../zoom/zoomImprint';

type Pt = PicturePoint;
/** A line, from one end to the other. */
export type Run = readonly [Pt, Pt];

/** On its paper; on a strip of it that the spread opened; or along the edge of the layer over it, given by its face. */
export type Shown = 'seen' | 'bared' | number;

/** A line on a layer, in scene px. */
export interface LineOnLayer {
  face: number;
  /** Where the picture draws it, and where it lies before the layers are spread. */
  drawn: Run;
  flat: Run;
  /** How far to either side of it its paper is looked for: past the edge of a layer that runs along it. */
  beside: readonly number[];
}

export const pointAlong = ([a, b]: Run, t: number): Pt => [
  a[0] + t * (b[0] - a[0]),
  a[1] + t * (b[1] - a[1]),
];
export const lengthOf = ([a, b]: Run): number => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** The point `by` px to a side of a run, at a share of it. */
export function besideRun(run: Run, share: number, by: number): Pt {
  const [from, to] = run;
  const length = lengthOf(run) || 1;
  const [x, y] = pointAlong(run, share);
  return [x + ((from[1] - to[1]) / length) * by, y + ((to[0] - from[0]) / length) * by];
}

/** Whether a face covers the paper `by` px to a side of the line, before the layers are spread. */
function covers(faces: StepFaces, { flat }: LineOnLayer, face: number, share: number, by: number) {
  return holds(faces.unspread[face]!, besideRun(flat, share, by), faces.epsilon);
}

/** The side of the line that a layer whose edge runs along it leaves free; null for a layer whose edge does not. */
function sideLeftFree(
  faces: StepFaces,
  line: LineOnLayer,
  layer: number,
  share: number
): number | null {
  for (const by of line.beside) {
    const [right, left] = [by, -by].map((side) => covers(faces, line, layer, share, side));
    if (right !== left) return right ? -by : by;
  }
  return null;
}

/**
 * Whether the line's layer is the first that runs on under it, from one side
 * to the other. One the kernel could not place among those over it has no
 * level, and is never found first; nor is any layer under such a one.
 */
function isFirstAcross(faces: StepFaces, line: LineOnLayer, share: number): boolean {
  const { levels } = faces;
  const level = levels[line.face]!;
  const far = Math.max(...line.beside);
  return (
    level > 0 &&
    levels.every(
      (other, face) =>
        other > level ||
        face === line.face ||
        !covers(faces, line, face, share, far) ||
        !covers(faces, line, face, share, -far)
    )
  );
}

/**
 * The layer along whose edge a line shows that `layer` is drawn over: that
 * one, or one under it that ends along the line as well. Null for none.
 */
function edgeItShowsOn(
  faces: StepFaces,
  line: LineOnLayer,
  layer: number,
  share: number
): number | null {
  const free = sideLeftFree(faces, line, layer, share);
  if (free === null) return null;
  const at = pointAlong(line.flat, share);
  const edge = faceSpreadMove(faces, layer, at);
  const past = besideRun(line.flat, share, free);
  const next = topDrawn(faces, [past[0] + edge[0] - at[0], past[1] + edge[1] - at[1]]);
  if (next === line.face) return layer;
  if (next === null) return null;
  // Another layer lies past the edge. The line shows still where that one ends along it too.
  const freeOfNext = sideLeftFree(faces, line, next, share);
  if (freeOfNext === null) return null;
  const isAcross = freeOfNext * free < 0;
  if (isAcross) return isFirstAcross(faces, line, share) ? layer : null;
  const isUnder = faces.levels[next]! > faces.levels[layer]!;
  return isUnder ? edgeItShowsOn(faces, line, next, share) : null;
}

/** The stretches of a line that show, as shares of it. */
export function shownStretches(faces: StepFaces, line: LineOnLayer): SegmentPart<Shown>[] {
  const { face, drawn, flat, beside } = line;
  const length = lengthOf(drawn);
  if (!(length > faces.epsilon)) return [];
  const reach = Math.max(...beside);
  const sides = beside.flatMap((by) => [by, -by]);
  const isBared = (share: number, by: number) =>
    baredBySpread(faces, face, besideRun(flat, share, by), besideRun(drawn, share, by));
  const cuts = [
    ...cutsAlong(faces, ...drawn, 'painted', reach),
    ...cutsAlong(faces, ...flat, 'unspread', reach),
  ];
  return partsBetween(cuts, faces.epsilon / length, (share): Shown | null => {
    const tops = sides.map((by) => topDrawn(faces, besideRun(drawn, share, by)));
    const own = sides.filter((_, side) => tops[side] === face);
    if (own.length > 0) return own.every((by) => isBared(share, by)) ? 'bared' : 'seen';
    for (const layer of new Set(tops)) {
      const edge = layer === null ? null : edgeItShowsOn(faces, line, layer, share);
      if (edge !== null) return edge;
    }
    return null;
  });
}
