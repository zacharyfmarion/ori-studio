/**
 * Where a tuck's arrow runs from when the paper it would run from lands out
 * of its pocket (`foldArrowLooks.ts`, rule 7). A tuck's arrow ends in its
 * pocket: where, once the fold lands, paper that stays still lies over the
 * flap (`foldTuckPocket.ts`). An arrow from the corner that travels farthest
 * — or from the engine's grip — whose head lands more than
 * {@link OFF_THE_POCKET} outside the pocket ({@link landsOffThePocket}) runs
 * instead from the paper of the flap that goes in ({@link tuckTail}): of the
 * flap's paper as drawn whose landing lies in the pocket, the point that
 * travels farthest — a corner of the flap where one goes in, and otherwise a
 * point on its edge, never inside a face, so a loop still starts on an edge
 * (rule 1). Its arrow runs from there to where the fold lands it, solid until
 * it passes under the edge of the paper over the pocket and dotted from there
 * to its head.
 *
 * Only where that arrow keeps most of the length of the one the fold would
 * draw ({@link keepsMostOfItsLength}): where the flap mostly swings elsewhere
 * and only a sliver of it goes in, the arrow from that sliver is a stub that
 * says less of the fold than its own arrow, which stays.
 *
 * Its head goes in far enough for that dotted stretch to show: the last
 * {@link INTO_THE_POCKET} of its way, straight from the tail to the head, lies
 * inside the pocket. The flap's own edges, landed, are the pocket's far side,
 * so a corner of the flap's outline lands on the pocket's rim, as the corner
 * that travels farthest does in a tuck whose arrow lands there already; what is
 * measured is how far in the head lands from where its way first goes under
 * the paper over the pocket. A way that runs along the pocket's rim, as from a
 * flap's edge square to the fold line, never goes under that paper, and does
 * not count.
 *
 * Pure: picture units, y down; a millimetre is the canvas's
 * (`mmInPictureUnits`), as every rule of the looks measures.
 */

import type { PicturePoint } from '../annotate/annotationModel';
import { mmInPictureUnits } from '../annotate/canvasInk';

/** A tuck's flap as the picture shows it drawn (`FoldTuckFlap`): its corners, and its edges, each from end to end. */
export interface PictureTuckFlap {
  corners: readonly PicturePoint[];
  edges: readonly (readonly [PicturePoint, PicturePoint])[];
}

/** Where a tuck's arrow runs from, on its flap, and where the fold lands that point: in the pocket. */
export interface TuckTail {
  at: PicturePoint;
  image: PicturePoint;
  /** A corner of the flap, or a point on its edge. */
  on: 'corner' | 'edge';
}

const mm = mmInPictureUnits;

/** Farther than this outside its pocket, a tuck's arrow's head lands off it, and the arrow runs into it instead. */
export const OFF_THE_POCKET = mm(1);

/** How much of the way of an arrow run into its pocket, at least, lies in the pocket, back from its head. */
export const INTO_THE_POCKET = mm(2);

/**
 * The share of the length of the arrow a tuck's fold would draw that an arrow
 * run into its pocket instead must keep, more than: most of it. Over the
 * external corpus the stubs kept two fifths of it or less, and the arrows that
 * read right run into their pockets three quarters of it or more.
 */
export const MOST_OF_ITS_LENGTH = 0.5;

/**
 * How near a pocket's rim a point lies to be on it: far under any print, and
 * over the millionth of the picture a pocket's corners are kept to.
 */
const ON_THE_RIM = 1e-5;

/** How far apart the points of a flap's edge are tried: a tenth of a millimetre. */
const EDGE_STEP = mm(0.1);

/** How many points of an arrow's last {@link INTO_THE_POCKET} are read in the pocket, past its head. */
const INTO_STEPS = 16;

/** Points of an edge whose travel differs by less than this travel as far: an edge along the fold line. */
const AS_FAR = mm(0.01);

const distance = (a: PicturePoint, b: PicturePoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function distanceToSegment(p: PicturePoint, a: PicturePoint, b: PicturePoint): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length2 = dx * dx + dy * dy;
  const t =
    length2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length2)) : 0;
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
}

/** Whether a point is inside a ring, wound either way, by the crossings of a ray from it. */
function insideRing(ring: readonly PicturePoint[], [x, y]: PicturePoint): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** How far a point is from the nearest rim of a pocket's rings. */
function distanceToRims(pocket: readonly (readonly PicturePoint[])[], at: PicturePoint): number {
  let nearest = Infinity;
  for (const ring of pocket) {
    for (const [k, corner] of ring.entries()) {
      nearest = Math.min(nearest, distanceToSegment(at, corner, ring[(k + 1) % ring.length]!));
    }
  }
  return nearest;
}

/** Whether a point lies in a pocket: inside one of its rings, or on a rim. */
function inPocket(pocket: readonly (readonly PicturePoint[])[], at: PicturePoint): boolean {
  return pocket.some((ring) => insideRing(ring, at)) || distanceToRims(pocket, at) <= ON_THE_RIM;
}

/** Whether a point lies inside a pocket and off its rims: under the paper over it, not along its edge. */
function underPocket(pocket: readonly (readonly PicturePoint[])[], at: PicturePoint): boolean {
  return pocket.some((ring) => insideRing(ring, at)) && distanceToRims(pocket, at) > ON_THE_RIM;
}

/**
 * Whether a tuck's arrow's head lands off its pocket: outside every ring, and
 * farther than {@link OFF_THE_POCKET} from each.
 */
export function landsOffThePocket(
  head: PicturePoint,
  pocket: readonly (readonly PicturePoint[])[]
): boolean {
  if (pocket.length === 0) return false;
  return (
    !pocket.some((ring) => insideRing(ring, head)) && distanceToRims(pocket, head) > OFF_THE_POCKET
  );
}

/** How far a point is from the whole line through `line`'s two points: half how far a fold along it carries it. */
function offLine(
  [x, y]: PicturePoint,
  [[ax, ay], [bx, by]]: readonly [PicturePoint, PicturePoint]
): number {
  const length = Math.hypot(bx - ax, by - ay);
  return length > 0 ? Math.abs((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / length : 0;
}

/** A point's mirror image in the whole line through `line`'s two points: where a fold along it lands the point. */
function mirrored(
  [x, y]: PicturePoint,
  [[ax, ay], [bx, by]]: readonly [PicturePoint, PicturePoint]
): PicturePoint {
  const length2 = (bx - ax) ** 2 + (by - ay) ** 2;
  const t = length2 > 0 ? ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length2 : 0;
  return [2 * (ax + (bx - ax) * t) - x, 2 * (ay + (by - ay) * t) - y];
}

/**
 * Where the fold lands a point of the flap, if an arrow from it ends in the
 * pocket: its landing in the pocket, on its rim or inside it, and the last
 * {@link INTO_THE_POCKET} of the straight way there inside it, off its rims.
 * Null otherwise.
 */
function goesIn(
  at: PicturePoint,
  line: readonly [PicturePoint, PicturePoint],
  pocket: readonly (readonly PicturePoint[])[]
): PicturePoint | null {
  const image = mirrored(at, line);
  const way = distance(at, image);
  if (!(way >= INTO_THE_POCKET) || !inPocket(pocket, image)) return null;
  for (let k = 1; k <= INTO_STEPS; k += 1) {
    const back = (INTO_THE_POCKET * k) / INTO_STEPS / way;
    const point: PicturePoint = [
      image[0] + (at[0] - image[0]) * back,
      image[1] + (at[1] - image[1]) * back,
    ];
    if (!underPocket(pocket, point)) return null;
  }
  return image;
}

/** A point of a flap's edge an arrow could run from: where it is, where it lands, how far it travels, and its place on the edge. */
interface EdgeTry {
  at: PicturePoint;
  image: PicturePoint;
  travel: number;
  edge: number;
  step: number;
}

/**
 * Where a tuck's arrow runs from so that it ends in its pocket (see the
 * module docs): the corner of `flap` that travels farthest — the farthest
 * from the fold's `line` — among those whose arrow goes in, and failing one
 * the point on its edges that does. Points of an edge that travel as far,
 * along an edge as long as the fold line runs, are one stretch, and the arrow
 * runs from its middle. Null where no point of the flap as drawn goes in: the
 * paper that goes in is hidden under other paper, or the pocket is too small
 * for a head to go in.
 */
export function tuckTail(
  flap: PictureTuckFlap,
  line: readonly [PicturePoint, PicturePoint],
  pocket: readonly (readonly PicturePoint[])[]
): TuckTail | null {
  if (pocket.length === 0 || !(distance(line[0], line[1]) > 0)) return null;
  let corner: (TuckTail & { travel: number }) | null = null;
  for (const at of flap.corners) {
    const image = goesIn(at, line, pocket);
    const travel = offLine(at, line);
    if (image && (!corner || travel > corner.travel)) corner = { at, image, on: 'corner', travel };
  }
  if (corner) return { at: corner.at, image: corner.image, on: 'corner' };
  const tried: EdgeTry[] = [];
  for (const [edge, [a, b]] of flap.edges.entries()) {
    const steps = Math.max(1, Math.ceil(distance(a, b) / EDGE_STEP));
    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps;
      const at: PicturePoint = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const image = goesIn(at, line, pocket);
      if (image) tried.push({ at, image, travel: offLine(at, line), edge, step });
    }
  }
  if (tried.length === 0) return null;
  const farthest = Math.max(...tried.map(({ travel }) => travel));
  const asFar = tried.filter(({ travel }) => travel >= farthest - AS_FAR);
  // Runs of points next to one another on one edge; the longest, the first of those as long, and its middle.
  const runs: EdgeTry[][] = [];
  for (const each of asFar) {
    const run = runs[runs.length - 1];
    const last = run?.[run.length - 1];
    if (run && last && last.edge === each.edge && last.step + 1 === each.step) run.push(each);
    else runs.push([each]);
  }
  const longest = runs.reduce((best, run) => (run.length > best.length ? run : best), runs[0]!);
  const middle = longest[Math.floor((longest.length - 1) / 2)]!;
  return { at: middle.at, image: middle.image, on: 'edge' };
}

/**
 * Whether an arrow run into its pocket from `tail` keeps most of the length
 * of `own`, the arrow the fold would draw — from the corner that travels
 * farthest or the engine's grip to where the fold lands it: longer than
 * {@link MOST_OF_ITS_LENGTH} of it.
 */
export function keepsMostOfItsLength(
  tail: TuckTail,
  own: readonly [PicturePoint, PicturePoint]
): boolean {
  return distance(tail.at, tail.image) > MOST_OF_ITS_LENGTH * distance(own[0], own[1]);
}
