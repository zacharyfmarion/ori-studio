/**
 * Where a mark lies behind a flap (15e of the second Annotate plan). The
 * author says, of each end of a mark, whether it is behind, and how many of
 * the layers at that end lie over it; from that end the mark is dotted until
 * it first comes out from under them, and drawn as ever after — so a crimp
 * arrow that starts under a flap and crosses the paper again in front reads
 * right (decision 1).
 *
 * The layers over an end are the top `n` faces at it as the picture paints
 * them, and every face over those: painted after one of them and overlapping
 * it, and so on up. A flat fold is the one picture that knows its layers
 * (`PictureGeometry.layers`): its faces are whole, cut only at folded creases
 * and painted back to front, so "over" is "painted after, where they
 * overlap". Inside a woven patch the stored order is patched rather than
 * true, and "over" can be wrong there.
 *
 * Pure: no DOM, no store. In picture units.
 */
import type { PicturePoint } from './annotationModel';
import { ANNOTATION_INK_MM } from './canvasInk';
import { PICTURE_POINT_EPSILON, type PictureCover, type PictureLayers } from './pictureGeometry';

/** A stretch of a mark behind a flap: where it starts and ends, as shares of the mark's length from its start. */
export type HiddenStretch = readonly [number, number];

/** How many layers lie over each end of a mark that is behind; an end not named is in front. */
export interface BehindEnds {
  from?: number;
  to?: number;
}

/**
 * How far along the mark an end is read: a hair, so an end snapped onto a
 * face's corner or edge is read in the face the mark goes into, as a right
 * angle's corner is read in the face it opens into.
 */
const HAIR = 4 * PICTURE_POINT_EPSILON;

/**
 * Whether `[x, y]` is under a face: inside it, and farther than a point's
 * tolerance from its rim — on a rim it is under neither face that meets
 * there — unless `rims` counts a point on its rim as on it too.
 */
function under(
  { ring, box: [minX, minY, maxX, maxY] }: PictureCover,
  [x, y]: PicturePoint,
  rims = false
): boolean {
  const reach = rims ? PICTURE_POINT_EPSILON : 0;
  if (x <= minX - reach || x >= maxX + reach || y <= minY - reach || y >= maxY + reach)
    return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (distanceToSegment([x, y], [xj, yj], [xi, yi]) <= PICTURE_POINT_EPSILON) return rims;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distanceToSegment(
  [px, py]: PicturePoint,
  [ax, ay]: PicturePoint,
  [bx, by]: PicturePoint
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const length2 = dx * dx + dy * dy;
  const t = length2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** The faces at a point, the top first: those it is under — and, with `rims`, those it is on the rim of too. */
export function facesAt(layers: PictureLayers, at: PicturePoint, rims = false): PictureCover[] {
  return layers.covers.filter((cover) => under(cover, at, rims)).sort((a, b) => b.order - a.order);
}

/**
 * Whether a face painted after `order` lies over `at` — inside it, not on its
 * rim: what hides a line of the picture painted at `order` there. A line along
 * a later face's rim is not under it, and still shows.
 */
export function coveredAt(layers: PictureLayers, at: PicturePoint, order: number): boolean {
  return layers.covers.some((cover) => cover.order > order && under(cover, at));
}

/**
 * Where `a`→`b` crosses `c`→`d`: how far along each (0 to 1), ends included;
 * null for segments that miss or run along one another, whose overlap a
 * point between the crossings either side of it tells.
 */
function crossing(
  a: PicturePoint,
  b: PicturePoint,
  c: PicturePoint,
  d: PicturePoint
): { t: number; u: number } | null {
  const rx = b[0] - a[0];
  const ry = b[1] - a[1];
  const sx = d[0] - c[0];
  const sy = d[1] - c[1];
  const denominator = rx * sy - ry * sx;
  if (Math.abs(denominator) < 1e-15) return null;
  const qx = c[0] - a[0];
  const qy = c[1] - a[1];
  const t = (qx * sy - qy * sx) / denominator;
  const u = (qx * ry - qy * rx) / denominator;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, u } : null;
}

/** Strictly between its ends: a crossing there is through, not a meeting at a corner. */
const through = (t: number) => t > 1e-9 && t < 1 - 1e-9;

/** The middle of a ring's fan triangle from its first corner: a point inside a convex face, or tested where it is not. */
function insidePoints(cover: PictureCover): PicturePoint[] {
  const { ring } = cover;
  const points: PicturePoint[] = [];
  const [ox, oy] = ring[0]!;
  for (let i = 1; i + 1 < ring.length; i += 1) {
    const [bx, by] = ring[i]!;
    const [cx, cy] = ring[i + 1]!;
    points.push([(ox + bx + cx) / 3, (oy + by + cy) / 3]);
  }
  // Each corner, a hair toward the middle: a face laid over another along a
  // shared side and an offset has no other point inside it.
  const mx = ring.reduce((sum, [x]) => sum + x, 0) / ring.length;
  const my = ring.reduce((sum, [, y]) => sum + y, 0) / ring.length;
  for (const [x, y] of ring) {
    const length = Math.hypot(mx - x, my - y);
    if (length > HAIR)
      points.push([x + ((mx - x) / length) * HAIR, y + ((my - y) / length) * HAIR]);
  }
  return points.filter((point) => under(cover, point));
}

/**
 * Whether two faces overlap: share some of their insides, not only a side or
 * a corner. Their sides cross through each other, or a point inside one is
 * inside the other — which a face laid exactly on another, as a flat fold
 * stacks them, says where no side crosses.
 */
function overlaps(a: PictureCover, b: PictureCover): boolean {
  const [aMinX, aMinY, aMaxX, aMaxY] = a.box;
  const [bMinX, bMinY, bMaxX, bMaxY] = b.box;
  if (aMinX >= bMaxX || bMinX >= aMaxX || aMinY >= bMaxY || bMinY >= aMaxY) return false;
  for (let i = 0; i < a.ring.length; i += 1) {
    const p = a.ring[i]!;
    const q = a.ring[(i + 1) % a.ring.length]!;
    for (let j = 0; j < b.ring.length; j += 1) {
      // Through each other, not meeting at a corner: the crossing is inside both.
      const met = crossing(p, q, b.ring[j]!, b.ring[(j + 1) % b.ring.length]!);
      if (met && through(met.t) && through(met.u)) return true;
    }
  }
  return (
    insidePoints(a).some((point) => under(b, point)) ||
    insidePoints(b).some((point) => under(a, point))
  );
}

/** `faces`, and every face over them: painted after one of them and overlapping it, and every face over those. */
export function facesOver(layers: PictureLayers, faces: readonly PictureCover[]): PictureCover[] {
  const found = new Set<PictureCover>(faces);
  const waiting = [...faces];
  while (waiting.length > 0) {
    const face = waiting.pop()!;
    for (const cover of layers.covers) {
      if (cover.order <= face.order || found.has(cover) || !overlaps(face, cover)) continue;
      found.add(cover);
      waiting.push(cover);
    }
  }
  return [...found];
}

/**
 * The faces over a mark's end `deep` layers down: the top `deep` at it, read
 * a hair along the mark toward `toward`, and every face over them. None for
 * an end on no face: nothing is over it.
 */
export function facesOverEnd(
  layers: PictureLayers,
  end: PicturePoint,
  toward: PicturePoint,
  deep: number
): PictureCover[] {
  const length = Math.hypot(toward[0] - end[0], toward[1] - end[1]);
  const at: PicturePoint =
    length > 0
      ? [
          end[0] + ((toward[0] - end[0]) / length) * HAIR,
          end[1] + ((toward[1] - end[1]) / length) * HAIR,
        ]
      : end;
  return over(layers, facesAt(layers, at), deep);
}

/** The top `deep` of `faces` at a point, and every face over them. */
function over(layers: PictureLayers, faces: readonly PictureCover[], deep: number): PictureCover[] {
  const top = faces.slice(0, Math.max(0, Math.floor(deep)));
  return top.length > 0 ? facesOver(layers, top) : [];
}

/**
 * Where a run of lines is under any of `faces`, as runs of its length from
 * its start: each line cut where it crosses a face's side, and each piece
 * under or not by a point in its middle — on a face's rim, under it only
 * when `rims` counts a rim. Closed, for a ring, it runs on from its last
 * point to its first. Also where an enlarged step's frame crosses its paper
 * (`zoomEdge.ts`), with the paper's faces as `faces`.
 */
export function piecesUnder(
  line: readonly PicturePoint[],
  faces: readonly PictureCover[],
  { closed = false, rims = false }: { closed?: boolean; rims?: boolean } = {}
): { pieces: { start: number; end: number; under: boolean }[]; length: number } {
  const points = closed ? [...line, line[0]!] : line;
  const pieces: { start: number; end: number; under: boolean }[] = [];
  let walked = 0;
  for (let i = 0; i + 1 < points.length; i += 1) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!(run > 0)) continue;
    const cuts = [0, 1];
    for (const { ring } of faces) {
      for (let j = 0; j < ring.length; j += 1) {
        const met = crossing(a, b, ring[j]!, ring[(j + 1) % ring.length]!);
        if (met) cuts.push(met.t);
      }
    }
    cuts.sort((x, y) => x - y);
    for (let k = 0; k + 1 < cuts.length; k += 1) {
      const [t0, t1] = [cuts[k]!, cuts[k + 1]!];
      if (t1 - t0 < 1e-12) continue;
      const middle = (t0 + t1) / 2;
      const at: PicturePoint = [a[0] + (b[0] - a[0]) * middle, a[1] + (b[1] - a[1]) * middle];
      const covered = faces.some((face) => under(face, at, rims));
      const start = walked + t0 * run;
      const end = walked + t1 * run;
      const last = pieces[pieces.length - 1];
      if (last && last.under === covered && Math.abs(last.end - start) < 1e-12) last.end = end;
      else pieces.push({ start, end, under: covered });
    }
    walked += run;
  }
  return { pieces, length: walked };
}

/**
 * How far from its start a run of lines lies under `faces`, as a share of
 * its length: up to where it first comes out from under them all. Nothing
 * when it starts out from under them.
 *
 * Its start is an end of a mark, read a hair along it ({@link facesOverEnd}),
 * and it does not come out before that hair: an end snapped onto a point
 * often lies just outside the face it goes into, the point being a crease's
 * end or the corner of a face in another layer, each stored to the scene's
 * rounding. Past the hair, a piece on one of their rims is on it: the same
 * rounding leaves a sliver between two faces it passes from one to the
 * other of.
 */
export function shareUnder(line: readonly PicturePoint[], faces: readonly PictureCover[]): number {
  if (faces.length === 0) return 0;
  const { pieces, length } = piecesUnder(line, faces, { rims: true });
  if (!(length > 0)) return 0;
  const out = pieces.find((piece) => !piece.under && piece.end > HAIR);
  return out ? out.start / length : 1;
}

/** Stretches that touch or overlap, one; in order. */
function merged(stretches: HiddenStretch[]): HiddenStretch[] {
  const sorted = [...stretches].sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const [start, end] of sorted) {
    const last = out[out.length - 1];
    if (last && start <= last[1] + 1e-12) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  }
  return out;
}

/**
 * The faces over one end of a mark (`line`, its centreline from its `from` to
 * its `to`) as deep as that end is behind, read a hair along the mark
 * ({@link facesOverEnd}): what its stretch from that end is dotted under, and
 * what a fold arrow's head on that end is clipped by when its stretches
 * behind are left out instead. None for an end in front.
 */
export function facesOverMarkEnd(
  line: readonly PicturePoint[],
  end: 'from' | 'to',
  behind: BehindEnds,
  layers: PictureLayers
): PictureCover[] {
  const deep = behind[end];
  if (!deep || line.length < 2) return [];
  const run = end === 'from' ? line : [...line].reverse();
  return facesOverEnd(layers, run[0]!, run[1]!, deep);
}

/**
 * A mark's stretches behind flaps, as shares of its length from its start
 * (`line`, its centreline from its `from` to its `to`): from each end that is
 * behind, to where it first comes out from under the layers over that end.
 * Both ends behind, two stretches, one where they meet.
 */
export function hiddenStretches(
  line: readonly PicturePoint[],
  behind: BehindEnds,
  layers: PictureLayers
): HiddenStretch[] {
  if (line.length < 2) return [];
  const stretches: HiddenStretch[] = [];
  if (behind.from) {
    const share = shareUnder(line, facesOverMarkEnd(line, 'from', behind, layers));
    if (share > 0) stretches.push([0, share]);
  }
  if (behind.to) {
    const share = shareUnder([...line].reverse(), facesOverMarkEnd(line, 'to', behind, layers));
    if (share > 0) stretches.push([1 - share, 1]);
  }
  return merged(stretches);
}

/**
 * A tip loop's stretches behind flaps (`line`, its centreline from its tail on
 * the tip of the paper to its head where the fold lands the tip): its tail's
 * as any mark's ({@link hiddenStretches}); and, where its head lands behind
 * paper, its way there past the fold line — the perpendicular bisector of
 * its ends — wherever it runs over the paper. The paper past that line stays
 * still and the tip goes behind it, whatever faces it is cut into; the paper
 * on the tail's side moves with the tip and hides none of its way, though in
 * the picture before the fold it can be one face with the paper past the
 * line. Past the paper the line is drawn again.
 */
export function tipLoopHiddenStretches(
  line: readonly PicturePoint[],
  behind: BehindEnds,
  layers: PictureLayers
): HiddenStretch[] {
  if (line.length < 2) return [];
  const stretches = behind.from ? hiddenStretches(line, { from: behind.from }, layers) : [];
  const fold = foldLineCrossing(line);
  if (!behind.to || fold === null) return stretches;
  const length = line
    .slice(1)
    .reduce((sum, point, i) => sum + Math.hypot(point[0] - line[i]![0], point[1] - line[i]![1]), 0);
  const rest = polylineFrom(line, fold);
  if (!(length > 0) || rest.length < 2) return stretches;
  const { pieces } = piecesUnder(rest, layers.covers, { rims: true });
  const over = pieces.flatMap(({ start, end, under }): HiddenStretch[] =>
    under && end - start > 1e-12 ? [[(fold + start) / length, (fold + end) / length]] : []
  );
  return merged([...stretches, ...over]);
}

/**
 * How much of a tuck's arrow, at least, is dotted before its head goes in,
 * in mm as it prints ({@link tuckHiddenStretches}): its head, 2.8 mm, and a
 * few dots more.
 */
export const TUCK_HEAD_RUN_MM = 6;

/**
 * The most of a tuck's arrow its head's run ({@link TUCK_HEAD_RUN_MM}) dots,
 * as a share of its length: so a short arrow still starts solid.
 */
const TUCK_HEAD_RUN_SHARE = 0.5;

/**
 * How near its pocket's rim a tuck's arrow's head lands, at most, in mm as it
 * prints, for its head's run to be dotted ({@link tuckHiddenStretches}): on
 * the rim, or a hair beside it, the head goes in. Farther off, the head's run
 * would dot paper nothing lies over, or no paper at all.
 */
const TUCK_HEAD_NEAR_MM = 1;

/**
 * Dotted stretches of a tuck's arrow nearer than this, in mm as it prints,
 * are one: a short arrow under a flap at its tail and going into a pocket at
 * its head would otherwise stop dotted, go solid for a millimetre or so, and
 * be dotted again (1.0 mm as a step's own file prints the external corpus's
 * one such arrow, a little more where a page prints the step larger).
 */
const TUCK_JOINED_MM = 1.5;

/** A pocket's rings as covers a line is cut by: each ring of three or more corners, its box from its corners. */
function pocketCovers(pocket: readonly (readonly PicturePoint[])[]): PictureCover[] {
  return pocket.flatMap((ring): PictureCover[] => {
    if (ring.length < 3) return [];
    const [xs, ys] = [ring.map(([x]) => x), ring.map(([, y]) => y)];
    return [
      { ring, order: 0, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] },
    ];
  });
}

/** Whether a point lies in a pocket — inside a ring or on its rim — or within `reach` of one. */
function nearPocket(covers: readonly PictureCover[], at: PicturePoint, reach: number): boolean {
  return covers.some(
    (cover) =>
      under(cover, at, true) ||
      cover.ring.some(
        (corner, k) =>
          distanceToSegment(at, corner, cover.ring[(k + 1) % cover.ring.length]!) <= reach
      )
  );
}

/** Stretches nearer one another than `gap` (a share of the mark's length), one; in order. */
function joined(stretches: readonly HiddenStretch[], gap: number): HiddenStretch[] {
  const out: [number, number][] = [];
  for (const [start, end] of stretches) {
    const last = out[out.length - 1];
    if (last && start - last[1] < gap) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  }
  return out;
}

/**
 * A tuck's arrow's stretches behind flaps (`line`, its centreline as drawn,
 * from its tail to its head, at `ink` picture units to one ink, so a print
 * length is the drawing's): its tail's as any mark's
 * ({@link hiddenStretches}); wherever it runs over its `pocket` — where, once
 * the fold lands, paper that stays still lies over the flap it tucks in, in
 * rings round each area — rims and all; and, where its head lands in the
 * pocket or within {@link TUCK_HEAD_NEAR_MM} of its rim, the last
 * {@link TUCK_HEAD_RUN_MM} of its way, at most {@link TUCK_HEAD_RUN_SHARE} of
 * it, so its head goes in even where it lands on the pocket's edge. A head
 * that lands off its pocket has no run: the arrow is dotted only where it
 * runs over the pocket. Solid until it passes under the edge of the paper the
 * flap is tucked under, dotted from there to its head, as diagrams draw a
 * tuck; stretches nearer than {@link TUCK_JOINED_MM} are one. The paper the
 * flap moves with makes no pocket, so nothing of its way is dotted for it.
 *
 * Without its head's run (`headRun` false) — an arrow whose stretches behind
 * are left out rather than dotted, its head tucked where it goes under — it
 * is behind only where it runs over its pocket, so it stops at the pocket's
 * rim and its head's point goes under there.
 */
export function tuckHiddenStretches(
  line: readonly PicturePoint[],
  behind: BehindEnds,
  pocket: readonly (readonly PicturePoint[])[],
  layers: PictureLayers,
  ink: number,
  { headRun = true }: { headRun?: boolean } = {}
): HiddenStretch[] {
  if (line.length < 2) return [];
  const stretches = behind.from ? hiddenStretches(line, { from: behind.from }, layers) : [];
  const covers = pocketCovers(pocket);
  const { pieces, length } = piecesUnder(line, covers, { rims: true });
  if (!(length > 0)) return stretches;
  const printed = (mm: number) => (mm * Math.max(ink, 0)) / ANNOTATION_INK_MM;
  const over = pieces.flatMap(({ start, end, under }): HiddenStretch[] =>
    under && end - start > 1e-12 ? [[start / length, end / length]] : []
  );
  const goesIn = headRun && nearPocket(covers, line[line.length - 1]!, printed(TUCK_HEAD_NEAR_MM));
  const run = goesIn ? Math.min(printed(TUCK_HEAD_RUN_MM) / length, TUCK_HEAD_RUN_SHARE) : 0;
  return joined(
    merged([...stretches, ...over, ...(run > 0 ? [[1 - run, 1] as const] : [])]),
    printed(TUCK_JOINED_MM) / length
  );
}

/**
 * A mountain fold's U whose head goes under only the paper the import says it
 * does (`under`, kept as the U's `pocket`: the paper that moves, and paper
 * that stays still only where it really lies over the flap), in place of
 * every face at its head and every face over those. Its stretch from its head
 * back to where it first comes out from under that paper, and the rings that
 * clip its head; null where its head is not under that paper, which leaves it
 * to the faces at its head.
 */
export function underStretches(
  line: readonly PicturePoint[],
  under: readonly (readonly PicturePoint[])[]
): { stretches: HiddenStretch[]; covers: PictureCover[] } | null {
  if (line.length < 2) return null;
  const covers = pocketCovers(under);
  const share = shareUnder([...line].reverse(), covers);
  if (!(share > 0)) return null;
  return { stretches: [[1 - share, 1]], covers };
}

/**
 * How far along a line from its start it last crosses the perpendicular
 * bisector of its ends, onto its end's side; null for a line whose ends meet.
 */
function foldLineCrossing(line: readonly PicturePoint[]): number | null {
  const [first, last] = [line[0]!, line[line.length - 1]!];
  const chord = Math.hypot(last[0] - first[0], last[1] - first[1]);
  if (!(chord > 0)) return null;
  const middle: PicturePoint = [(first[0] + last[0]) / 2, (first[1] + last[1]) / 2];
  const past = ([x, y]: PicturePoint) =>
    ((x - middle[0]) * (last[0] - first[0]) + (y - middle[1]) * (last[1] - first[1])) / chord;
  let walked = 0;
  let crossed = 0;
  for (let i = 0; i + 1 < line.length; i += 1) {
    const [a, b] = [line[i]!, line[i + 1]!];
    const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [pa, pb] = [past(a), past(b)];
    if (pa <= 0 && pb > 0) crossed = walked + (run * -pa) / (pb - pa);
    walked += run;
  }
  return crossed;
}

/** A run of lines from `distance` along it on: its first point there. */
function polylineFrom(line: readonly PicturePoint[], distance: number): PicturePoint[] {
  let walked = 0;
  for (let i = 0; i + 1 < line.length; i += 1) {
    const [a, b] = [line[i]!, line[i + 1]!];
    const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (walked + run >= distance && run > 0) {
      const t = Math.max(0, (distance - walked) / run);
      return [[a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], ...line.slice(i + 1)];
    }
    walked += run;
  }
  return [line[line.length - 1]!];
}

/** The sides a circle's ring is drawn with when it is worked out where it lies under a flap. */
const RING_SIDES = 96;

/**
 * A circle's arcs behind flaps (decision 1): where its ring, `radius` round
 * its centre, lies under the layers over its centre `deep` down — as shares
 * of the ring from its rightmost point, the way the page's y-down picture
 * turns clockwise. An arc across that point is two.
 */
export function hiddenArcs(
  centre: PicturePoint,
  radius: number,
  deep: number,
  layers: PictureLayers
): HiddenStretch[] {
  // A circle is put on a point: its centre on the rims of the faces that meet there, it is on each of them.
  const faces = over(layers, facesAt(layers, centre, true), deep);
  if (faces.length === 0 || !(radius > 0)) return [];
  const ring = Array.from({ length: RING_SIDES }, (_, i): PicturePoint => {
    const angle = (2 * Math.PI * i) / RING_SIDES;
    return [centre[0] + radius * Math.cos(angle), centre[1] + radius * Math.sin(angle)];
  });
  const { pieces, length } = piecesUnder(ring, faces, { closed: true });
  if (!(length > 0)) return [];
  return merged(
    pieces.filter((piece) => piece.under).map((piece) => [piece.start / length, piece.end / length])
  );
}
