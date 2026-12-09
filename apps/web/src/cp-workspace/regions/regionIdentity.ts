/**
 * A region of a crease pattern recognised by what it is, not where it sits
 * (implementation-plans/pattern-identity.md): a pattern is its creases
 * relative to its own outline, and a link to it stops matching only when a
 * crease changes. A move is not a change; a rotation or a flip is.
 *
 * Two questions, answered separately:
 *
 * - **Did the creases change?** {@link relativeCreaseFingerprint}: the
 *   drawing the lines make, taken relative to its own lower-left corner and
 *   rounded, so a translation — and the floating-point noise a drag leaves —
 *   changes nothing, and neither does cutting a line into pieces or joining
 *   them again, while a crease moved relative to the others, a recolour or a
 *   new angle does.
 * - **Which region is it?** {@link resolveMovedRegion}: the one in its old
 *   place, unchanged or edited there; else a region of the same outline shape
 *   whose creases are unchanged, wherever it is; else none.
 *
 * Shared, with no owner's types: the Diagram uses it today, and Edit's folded
 * figures and the References plan cache can adopt it.
 */
import type { OristudioCpLineSegment } from '../../engine/oristudioCpTypes';
import type { CpSegment } from '../../lib/creasePatternSegmentation';
import type { Point } from '../../lib/geometry';
import { keyDigest } from '../../lib/keyDigest';
import { distanceToSegment } from '../picking/lineHitIndex';
import {
  outerRing,
  resolveRegion,
  ringCorners,
  ringsMatch,
  type RegionLike,
  type RegionReference,
} from './regionReference';

/**
 * Each names its algorithm in the value, as `cs1:` (absolute,
 * `foldedSourceFingerprint`) does: a stored value is compared by the rule
 * that made it (`implementation-plans/drawing-fingerprint.md`).
 *
 * - `rc2:` the drawing ({@link relativeCreaseFingerprint}): what this build writes.
 * - `rc1:` the pieces ({@link relativePiecesFingerprint}): what builds before
 *   it wrote, still read by its own rule, so opening a file changes no link.
 */
export const DRAWING_FINGERPRINT_PREFIX = 'rc2:';
export const PIECES_FINGERPRINT_PREFIX = 'rc1:';

/**
 * The rule a stored fingerprint was taken by, read from its prefix. Anything
 * not relative is compared absolutely (`cs1:`), as it was before relative
 * fingerprints existed; a rule from a newer build then reads as a change.
 */
export type FingerprintRule = 'drawing' | 'pieces' | 'absolute';

export function fingerprintRule(fingerprint: string): FingerprintRule {
  if (fingerprint.startsWith(DRAWING_FINGERPRINT_PREFIX)) return 'drawing';
  if (fingerprint.startsWith(PIECES_FINGERPRINT_PREFIX)) return 'pieces';
  return 'absolute';
}

/**
 * The rounding of a relative coordinate, as a fraction of the lines' size:
 * about a millionth, the order of the kernel's own point tolerance on a sheet
 * of ordinary size, and a million times a drag's last-bit error.
 *
 * A power of two, not 1e-6. A pattern's coordinates are dyadic fractions of
 * its size — a grid of 2^n divisions, a reference at 1/128 — and a decimal
 * step puts the odd multiples of 1/128 exactly on a rounding boundary
 * (1e6 / 128 = 7812.5), where a drag's last-bit noise picks the side: on a
 * 128-division grid a quarter of all drags changed the fingerprint. With
 * 2^-20 every dyadic fraction down to 1/2^20 lands on a step's centre, and the
 * scaling by it is exact in floating point.
 */
const RELATIVE_QUANTUM = 2 ** -20;

/** Whether a stored fingerprint is a relative one, by either rule: the kind a moved region can be recognised by. */
export function isRelativeFingerprint(fingerprint: string | null): fingerprint is string {
  return fingerprint !== null && fingerprintRule(fingerprint) !== 'absolute';
}

/**
 * An order-independent fingerprint of the drawing a set of lines makes, which
 * a translation of the whole set leaves unchanged, and so does cutting its
 * lines into pieces or joining them again.
 *
 * Edit cuts and joins lines without the drawing changing: a line drawn across
 * others splits each where they cross (the kernel's
 * `divide_line_segment_with_new_lines`, as Oriedita's), and deleting it again
 * leaves the cuts; Delete Extra Vertices (`del_v_all`) joins pieces back,
 * across the whole pattern at once. So the pieces are first joined into runs ({@link drawnRuns}), and each
 * run is keyed as {@link relativePiecesFingerprint} keys a line, from its first
 * end to its last. Anything the pieces' rule sees as a change of the drawing
 * still is one: a line moved, lengthened, recoloured, given another fold,
 * added or deleted.
 *
 * Taken from the lines alone, not from a traced rim: it does not depend on how
 * the segmentation walked the region's border.
 */
export function relativeCreaseFingerprint(lines: readonly OristudioCpLineSegment[]): string {
  const frame = relativeFrame(lines);
  return keyDigest(drawnRuns(lines, frame).sort(), DRAWING_FINGERPRINT_PREFIX);
}

/**
 * An order-independent fingerprint of a set of lines, piece by piece, that a
 * translation of the whole set leaves unchanged: the rule links kept before
 * {@link relativeCreaseFingerprint}, and still compared by for those links.
 *
 * Each endpoint is taken relative to the set's lower-left corner — the least
 * x and the least y over every endpoint — and rounded to a millionth of the
 * set's size; a line's two endpoints are put in one order, so tracing it the
 * other way is not a change. Then what `cs1:` keys besides the position:
 * `active`, the colour, the custom colour and the fold magnitude. Sorted and
 * digested as `cs1:` is, so the order of the lines never matters either.
 */
export function relativePiecesFingerprint(lines: readonly OristudioCpLineSegment[]): string {
  const frame = relativeFrame(lines);
  const keys = lines.map((line) =>
    lineKey(stepsOf(frame, line.a), stepsOf(frame, line.b), attributesOf(line))
  );
  return keyDigest(keys.sort(), PIECES_FINGERPRINT_PREFIX);
}

/** What a set of lines is measured from, and rounded by: its lower-left corner, and a step of its size. */
interface RelativeFrame {
  minX: number;
  minY: number;
  quantum: number;
}

function relativeFrame(lines: readonly OristudioCpLineSegment[]): RelativeFrame {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const { a, b } of lines) {
    minX = Math.min(minX, a.x, b.x);
    minY = Math.min(minY, a.y, b.y);
    maxX = Math.max(maxX, a.x, b.x);
    maxY = Math.max(maxY, a.y, b.y);
  }
  const size = Math.max(maxX - minX, maxY - minY);
  return { minX, minY, quantum: size > 0 ? size * RELATIVE_QUANTUM : 1 };
}

/** A point measured from the frame's corner, in whole steps: `x,y`. */
function stepsOf(frame: RelativeFrame, point: Point): string {
  // `+ 0` folds a rounded -0 into 0, so the two never spell differently.
  const at = (value: number, origin: number) => Math.round((value - origin) / frame.quantum) + 0;
  return `${at(point.x, frame.minX)},${at(point.y, frame.minY)}`;
}

/** What a line is besides where it lies: what `cs1:` keys beside its position. */
function attributesOf(line: OristudioCpLineSegment): string {
  const { customized_color: cc } = line;
  return [
    line.active,
    line.color,
    line.customized,
    cc.red,
    cc.green,
    cc.blue,
    line.fold_magnitude ?? '',
  ].join(';');
}

/** A line's key: its two ends in one order, so tracing it the other way is not a change, then what it is. */
function lineKey(end: string, other: string, attributes: string): string {
  const [first, second] = end <= other ? [end, other] : [other, end];
  return `${first};${second};${attributes}`;
}

/** One end of a piece, where it meets others. */
interface PieceEnd {
  piece: number;
  end: 'a' | 'b';
}

/**
 * The drawing's lines, keyed: the pieces joined into runs, each run from its
 * first end to its last. Two pieces join when they
 *
 * - are alike in all but position (the attributes keyed);
 * - meet end to end at one point (their ends round to the same step);
 * - lie on opposite sides of that point;
 * - leave it within one step of the segment between their far ends.
 *
 * Joins chain, so three pieces in a row make one run, wherever it was cut.
 * Pieces lying over each other do not join unless they meet end to end, and
 * a piece too short to have two ends joins nothing.
 */
function drawnRuns(lines: readonly OristudioCpLineSegment[], frame: RelativeFrame): string[] {
  const ends = lines.map((line) => [stepsOf(frame, line.a), stepsOf(frame, line.b)] as const);
  const attributes = lines.map(attributesOf);
  // Each piece's run, as a union-find forest over the pieces.
  const runOf = lines.map((_, piece) => piece);
  const root = (piece: number): number => {
    let at = piece;
    while (runOf[at] !== at) {
      runOf[at] = runOf[runOf[at]!]!;
      at = runOf[at]!;
    }
    return at;
  };
  // The ends that meet at each point, among pieces alike.
  const meetings = new Map<string, PieceEnd[]>();
  ends.forEach(([a, b], piece) => {
    if (a === b) return;
    for (const [end, at] of [
      ['a', a],
      ['b', b],
    ] as const) {
      const key = `${at};${attributes[piece]}`;
      const meeting = meetings.get(key);
      if (meeting) meeting.push({ piece, end });
      else meetings.set(key, [{ piece, end }]);
    }
  });
  for (const meeting of meetings.values()) {
    for (let i = 0; i < meeting.length; i += 1) {
      for (let j = i + 1; j < meeting.length; j += 1) {
        if (!continues(lines, meeting[i]!, meeting[j]!, frame.quantum)) continue;
        const [first, second] = [root(meeting[i]!.piece), root(meeting[j]!.piece)];
        if (first !== second) runOf[Math.max(first, second)] = Math.min(first, second);
      }
    }
  }
  const runs = new Map<number, number[]>();
  lines.forEach((_, piece) => {
    const run = runs.get(root(piece));
    if (run) run.push(piece);
    else runs.set(root(piece), [piece]);
  });
  return [...runs.values()].map((pieces) => {
    const [low, high] = runEnds(lines, ends, pieces);
    return lineKey(low, high, attributes[pieces[0]!]!);
  });
}

/** Whether two pieces meeting at an end go on as one line through it. */
function continues(
  lines: readonly OristudioCpLineSegment[],
  first: PieceEnd,
  second: PieceEnd,
  quantum: number
): boolean {
  const at = ({ piece, end }: PieceEnd) => lines[piece]![end];
  const far = ({ piece, end }: PieceEnd) => lines[piece]![end === 'a' ? 'b' : 'a'];
  const [meet, otherMeet, from, to] = [at(first), at(second), far(first), far(second)];
  const opposite = (from.x - meet.x) * (to.x - meet.x) + (from.y - meet.y) * (to.y - meet.y) < 0;
  // Both pieces' copies of the meeting point, so which comes first never decides.
  return (
    opposite &&
    distanceToSegment(meet.x, meet.y, from, to) <= quantum &&
    distanceToSegment(otherMeet.x, otherMeet.y, from, to) <= quantum
  );
}

/**
 * A run's first and last ends, as steps: the two of its pieces' ends that lie
 * furthest apart along it, real ends of lines rather than anything computed.
 * Measured along its longest piece (of equal ones, the least key), and of
 * ends level along it the least step, at either end, so neither the order of
 * the lines nor which way a piece runs ever decides.
 */
function runEnds(
  lines: readonly OristudioCpLineSegment[],
  ends: readonly (readonly [string, string])[],
  pieces: readonly number[]
): [string, string] {
  if (pieces.length === 1) return [...ends[pieces[0]!]!];
  const lengthOf = (piece: number) => {
    const { a, b } = lines[piece]!;
    return Math.hypot(b.x - a.x, b.y - a.y);
  };
  const keyOf = (piece: number) => lineKey(ends[piece]![0], ends[piece]![1], '');
  const along = pieces.reduce((best, piece) => {
    const [length, bestLength] = [lengthOf(piece), lengthOf(best)];
    if (length !== bestLength) return length > bestLength ? piece : best;
    return keyOf(piece) < keyOf(best) ? piece : best;
  });
  const { a: origin, b: toward } = lines[along]!;
  const [dx, dy] = [toward.x - origin.x, toward.y - origin.y];
  let low = { at: Infinity, steps: '' };
  let high = { at: -Infinity, steps: '' };
  for (const piece of pieces) {
    for (const [point, steps] of [
      [lines[piece]!.a, ends[piece]![0]],
      [lines[piece]!.b, ends[piece]![1]],
    ] as const) {
      const at = (point.x - origin.x) * dx + (point.y - origin.y) * dy;
      if (at < low.at || (at === low.at && steps < low.steps)) low = { at, steps };
      if (at > high.at || (at === high.at && steps < high.steps)) high = { at, steps };
    }
  }
  return [low.steps, high.steps];
}

/** A ring's corners, taken relative to their lower-left corner: its shape, wherever it is. */
function shapeOf(ring: readonly Point[]): Point[] {
  const corners = ringCorners(ring);
  const { x, y } = lowerLeft(corners);
  return corners.map((point) => ({ x: point.x - x, y: point.y - y }));
}

function lowerLeft(points: readonly Point[]): Point {
  let x = Infinity;
  let y = Infinity;
  for (const point of points) {
    x = Math.min(x, point.x);
    y = Math.min(y, point.y);
  }
  return { x, y };
}

/**
 * Whether two boundaries have outer rings of the same shape, wherever each
 * is: equal once both are moved to their own lower-left corner. A rectangle
 * turned a quarter is another shape; a square turned a quarter is not, and its
 * creases tell it apart instead.
 */
export function boundariesMatchMoved(a: readonly Point[][], b: readonly Point[][]): boolean {
  const outerA = outerRing(a);
  const outerB = outerRing(b);
  if (!outerA || !outerB) return false;
  return ringsMatch(shapeOf(outerA), shapeOf(outerB));
}

/** How far apart two boundaries are: between their outer rings' lower-left corners. */
function boundaryDistance(a: readonly Point[][], b: readonly Point[][]): number {
  const outerA = outerRing(a);
  const outerB = outerRing(b);
  if (!outerA || !outerB) return Infinity;
  const left = lowerLeft(ringCorners(outerA));
  const right = lowerLeft(ringCorners(outerB));
  return Math.hypot(left.x - right.x, left.y - right.y);
}

/** What a link remembers of its region's creases, and how to read a candidate's today. */
export interface RegionIdentity<Region extends RegionLike = CpSegment> {
  /** The fingerprint kept for the region's creases. Only a relative one can recognise it after a move. */
  fingerprint: string | null;
  /**
   * A region's fingerprint today, taken over the same lines the kept one was
   * and by the same rule; null when it has none.
   */
  fingerprintOf: (segment: Region) => string | null;
}

/**
 * How a region was found:
 * - `unchanged`: its creases are the ones remembered, wherever it is now;
 * - `in-place`: its rim is where it was, and its creases may have changed.
 */
export type RegionFound = 'unchanged' | 'in-place';

/**
 * The region a reference names, wherever it is now, or null:
 *
 * 1. the region still at its old position — unchanged, or edited there. Its
 *    own place wins over an identical copy elsewhere: a sheet edited beside an
 *    untouched duplicate of it is out of date, not silently the duplicate;
 * 2. else a region of the same outline shape whose creases are unchanged,
 *    wherever it is — of several identical ones, the nearest to where it was
 *    (they draw the same picture);
 * 3. else none. A region that moved *and* changed cannot be told from a
 *    deleted one beside another of its shape, so it is not guessed at: a link
 *    that silently re-points at another pattern is the failure this exists
 *    to prevent (`resolveRegion`). Relink picks it again.
 *
 * Only a relative fingerprint, by either rule, can take part in 2; an
 * absolute one (`cs1:`) finds its region only in place. `fingerprintOf` reads
 * a candidate by the kept fingerprint's own rule.
 */
export function resolveMovedRegion<Region extends RegionLike>(
  reference: Pick<RegionReference, 'boundary' | 'segmentIdHint'>,
  segments: readonly Region[],
  identity: RegionIdentity<Region>
): { segment: Region; found: RegionFound } | null {
  const { boundary } = reference;
  if (boundary.length === 0) return null;
  const inPlace = resolveRegion(reference, segments);
  if (inPlace) {
    const unchanged =
      isRelativeFingerprint(identity.fingerprint) &&
      identity.fingerprintOf(inPlace) === identity.fingerprint;
    return { segment: inPlace, found: unchanged ? 'unchanged' : 'in-place' };
  }
  if (!isRelativeFingerprint(identity.fingerprint)) return null;
  const same = segments.filter(
    (segment) =>
      boundariesMatchMoved(boundary, segment.boundary) &&
      identity.fingerprintOf(segment) === identity.fingerprint
  );
  if (same.length === 0) return null;
  const nearest = same.reduce((best, segment) =>
    boundaryDistance(boundary, segment.boundary) < boundaryDistance(boundary, best.boundary)
      ? segment
      : best
  );
  return { segment: nearest, found: 'unchanged' };
}
