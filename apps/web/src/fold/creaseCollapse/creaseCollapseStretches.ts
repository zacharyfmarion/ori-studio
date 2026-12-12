/**
 * Stretches of the sheet: how Collapse holds what it sets
 * (`implementation-plans/fold-collapse-new-creases.md`). A pick of a crease the
 * paper has and a new line it draws are each a straight stretch between two
 * sheet points. Both are kept by the sheet they cover, not by the pieces they
 * were set on, so when a new line cuts the pieces again neither changes.
 *
 * Here: the engine's tolerances, the tests on stretches that lie along one
 * line, and the new lines themselves — how they merge, are cut and are
 * re-lettered, and the two lists a Collapse step stores them in.
 *
 * Pure: no React, no store, no engine.
 */
import {
  canonicalFoldAngle,
  isCollapseFoldAngle,
  type FoldCollapseNewCrease,
  type FoldCollapseNewMark,
  type FoldCollapseTo,
  type SheetPoint,
} from '../document/foldSequenceDocument';
import type { FoldLetter } from '../engine/foldEngineWire';

/** How far apart, in sheet units, two points are one: the engine's `TOL`. */
export const SAME = 1e-6;

/** The angle in hand that folds a crease flat, as every Collapse did before angles: 180°. */
export const FOLD_COLLAPSE_FLAT = 180;

/**
 * The angle a crease set to `to` with `degrees` in hand keeps
 * (`implementation-plans/fold-collapse-fold-angles.md`, D5), as a step
 * stores it: none when it folds flat — at 180°, or near enough that the
 * engine reads it as flat — and none when it is left open.
 */
export function collapseAngleOf(to: FoldCollapseTo, degrees: number): number | undefined {
  const angle = canonicalFoldAngle(degrees);
  return to !== 'open' && angle !== null && isCollapseFoldAngle(angle) ? angle : undefined;
}

/** The shortest stretch the engine takes for a feature: its `MIN_FEATURE`. */
export const MIN_FEATURE = 1e-4;

/** A straight stretch between two sheet points. */
export interface FoldCollapseStretch {
  readonly a: SheetPoint;
  readonly b: SheetPoint;
}

/** A new line a Collapse adds, on the sheet. */
export interface FoldCollapseNewLine {
  a: SheetPoint;
  b: SheetPoint;
  /** Mountain or Valley folds it; Open (Auxiliary) leaves it flat. As the sheet's front reads it. */
  to: FoldCollapseTo;
  /** The letter it holds: `to` when folded; when open, the letter it remembers. */
  letter: FoldLetter;
  /** How far it folds, in degrees, short of flat (`collapseAngleOf`): absent folds it flat, and an open line has none. */
  angle?: number;
}

/** Whether two new lines, or a line and what a click sets, fold alike: the same letter, at the same angle. */
export function sameFold(
  p: Pick<FoldCollapseNewLine, 'to' | 'angle'>,
  q: Pick<FoldCollapseNewLine, 'to' | 'angle'>
): boolean {
  return p.to === q.to && p.angle === q.angle;
}

/** A stretch's line: where it starts, its unit direction and its length. */
interface Carrier {
  x: number;
  y: number;
  ux: number;
  uy: number;
  length: number;
}

function carrierOf(a: SheetPoint, b: SheetPoint): Carrier | null {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = Math.hypot(dx, dy);
  return length > SAME ? { x: a[0], y: a[1], ux: dx / length, uy: dy / length, length } : null;
}

const offLine = (c: Carrier, p: SheetPoint) => Math.abs((p[0] - c.x) * c.uy - (p[1] - c.y) * c.ux);
const alongLine = (c: Carrier, p: SheetPoint) => (p[0] - c.x) * c.ux + (p[1] - c.y) * c.uy;

/** A stretch's length. */
export function stretchLength({ a, b }: FoldCollapseStretch): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

/** Whether two stretches' boxes, each widened by `pad`, meet: the cheap test before the exact one. */
export function stretchBoxesMeet(
  s: FoldCollapseStretch,
  t: FoldCollapseStretch,
  pad = SAME
): boolean {
  return (
    Math.max(t.a[0], t.b[0]) >= Math.min(s.a[0], s.b[0]) - pad &&
    Math.min(t.a[0], t.b[0]) <= Math.max(s.a[0], s.b[0]) + pad &&
    Math.max(t.a[1], t.b[1]) >= Math.min(s.a[1], s.b[1]) - pad &&
    Math.min(t.a[1], t.b[1]) <= Math.max(s.a[1], s.b[1]) + pad
  );
}

/**
 * Where `t` lies along `s`, as an interval of `s`'s parameter (0 at `s.a`, its
 * length at `s.b`), not clipped to `s`; null when the two are not on one line.
 * They are when the shorter's ends are within the tolerance of the longer's
 * line: tested that way round, a short stretch's direction cannot tip the test.
 */
export function stretchAlong(
  s: FoldCollapseStretch,
  t: FoldCollapseStretch
): readonly [number, number] | null {
  const cs = carrierOf(s.a, s.b);
  const ct = carrierOf(t.a, t.b);
  if (!cs || !ct) return null;
  const onLine =
    cs.length >= ct.length
      ? offLine(cs, t.a) <= SAME && offLine(cs, t.b) <= SAME
      : offLine(ct, s.a) <= SAME && offLine(ct, s.b) <= SAME;
  if (!onLine) return null;
  const p = alongLine(cs, t.a);
  const q = alongLine(cs, t.b);
  return p <= q ? [p, q] : [q, p];
}

/** How much of `s` an interval along it (`stretchAlong`) covers: negative for a gap between them. */
export function overlapOn(s: FoldCollapseStretch, [lo, hi]: readonly [number, number]): number {
  return Math.min(stretchLength(s), hi) - Math.max(0, lo);
}

/** The point at parameter `t` along `s`; its own ends at either end, so an end is never moved by roundoff. */
export function pointAlong(s: FoldCollapseStretch, t: number): SheetPoint {
  const length = stretchLength(s);
  if (t <= SAME || length <= SAME) return s.a;
  if (t >= length - SAME) return s.b;
  const k = t / length;
  return [s.a[0] + (s.b[0] - s.a[0]) * k, s.a[1] + (s.b[1] - s.a[1]) * k];
}

/** The part of `s` between two of its parameters, clipped to it. */
export function partOf(s: FoldCollapseStretch, lo: number, hi: number): [SheetPoint, SheetPoint] {
  const length = stretchLength(s);
  return [pointAlong(s, Math.max(0, lo)), pointAlong(s, Math.min(length, hi))];
}

/** The parts of `[lo, hi]` no interval in `cuts` covers, each longer than `shortest`, in order. */
export function intervalsLeft(
  lo: number,
  hi: number,
  cuts: readonly (readonly [number, number])[],
  shortest: number
): [number, number][] {
  const left: [number, number][] = [];
  let at = lo;
  for (const [c0, c1] of [...cuts].sort((p, q) => p[0] - q[0])) {
    if (c0 >= hi) break;
    if (c1 <= at) continue;
    if (c0 - at > shortest) left.push([at, c0]);
    at = Math.max(at, c1);
  }
  if (hi - at > shortest) left.push([at, hi]);
  return left;
}

/** Intervals joined where they overlap or come within `gap` of one another, in order. */
export function intervalsJoined(
  intervals: readonly (readonly [number, number])[],
  gap = SAME
): [number, number][] {
  const joined: [number, number][] = [];
  for (const [lo, hi] of [...intervals].sort((p, q) => p[0] - q[0])) {
    const last = joined[joined.length - 1];
    if (last && lo <= last[1] + gap) last[1] = Math.max(last[1], hi);
    else joined.push([lo, hi]);
  }
  return joined;
}

/**
 * The parts of `s` outside where `t` lies along it, and the part inside;
 * null when `t` does not lie along `s` for more than the tolerance.
 */
export function cutAlong(
  s: FoldCollapseStretch,
  t: FoldCollapseStretch
): { outside: [SheetPoint, SheetPoint][]; inside: [SheetPoint, SheetPoint] } | null {
  const along = stretchAlong(s, t);
  if (!along || overlapOn(s, along) <= SAME) return null;
  const length = stretchLength(s);
  return {
    outside: intervalsLeft(0, length, [along], SAME).map(([lo, hi]) => partOf(s, lo, hi)),
    inside: partOf(s, along[0], along[1]),
  };
}

/** Whether two stretches lie on one line and meet or overlap: they continue one another. */
export function stretchesContinue(p: FoldCollapseStretch, q: FoldCollapseStretch): boolean {
  if (!stretchBoxesMeet(p, q)) return false;
  const along = stretchAlong(p, q);
  return !!along && overlapOn(p, along) >= -SAME;
}

/**
 * The one stretch two that continue one another make: from the end of either
 * farthest back along `p` to the one farthest on, each an end of one of them.
 */
export function joinedStretch(
  p: FoldCollapseStretch,
  q: FoldCollapseStretch
): [SheetPoint, SheetPoint] {
  const c = carrierOf(p.a, p.b);
  if (!c) return [q.a, q.b];
  const ends = [p.a, p.b, q.a, q.b];
  let first = ends[0]!;
  let last = ends[0]!;
  for (const end of ends) {
    if (alongLine(c, end) < alongLine(c, first)) first = end;
    if (alongLine(c, end) > alongLine(c, last)) last = end;
  }
  return [first, last];
}

/** Two new lines that are one: they continue one another, folded and lettered alike, at one angle. */
function continues(p: FoldCollapseNewLine, q: FoldCollapseNewLine): boolean {
  return sameFold(p, q) && p.letter === q.letter && stretchesContinue(p, q);
}

function joined(p: FoldCollapseNewLine, q: FoldCollapseNewLine): FoldCollapseNewLine {
  const [a, b] = joinedStretch(p, q);
  return { ...p, a, b };
}

/**
 * New lines merged where collinear ones overlap or continue one another with
 * the same `to`, letter and angle, and those too short to fold dropped. The
 * same array when nothing changes.
 */
export function mergeNewLines(
  lines: readonly FoldCollapseNewLine[]
): readonly FoldCollapseNewLine[] {
  const merged = lines.filter((line) => stretchLength(line) > SAME);
  let changed = merged.length !== lines.length;
  for (let i = 0; i < merged.length; i += 1) {
    for (let j = i + 1; j < merged.length; j += 1) {
      if (!continues(merged[i]!, merged[j]!)) continue;
      merged[i] = joined(merged[i]!, merged[j]!);
      merged.splice(j, 1);
      changed = true;
      // The longer line may now reach one it did not before.
      j = i;
    }
  }
  return changed ? merged : lines;
}

/** The new lines with what lies along `stretch` taken out: a line it covers part of is cut there. */
export function newLinesWithout(
  lines: readonly FoldCollapseNewLine[],
  stretch: FoldCollapseStretch
): readonly FoldCollapseNewLine[] {
  let changed = false;
  const kept = lines.flatMap((line) => {
    const cut = stretchBoxesMeet(line, stretch) ? cutAlong(line, stretch) : null;
    if (!cut) return [line];
    changed = true;
    return cut.outside.map(([a, b]) => ({ ...line, a, b }));
  });
  return changed ? kept : lines;
}

/**
 * The new lines with what lies along `stretch` folded, lettered and angled as
 * it says, merged with its neighbours where they now fold alike.
 */
export function newLinesRelettered(
  lines: readonly FoldCollapseNewLine[],
  stretch: FoldCollapseNewLine
): readonly FoldCollapseNewLine[] {
  let changed = false;
  const next = lines.flatMap((line) => {
    const cut = stretchBoxesMeet(line, stretch) ? cutAlong(line, stretch) : null;
    if (!cut || (sameFold(line, stretch) && line.letter === stretch.letter)) return [line];
    changed = true;
    const [a, b] = cut.inside;
    return [...cut.outside.map(([p, q]) => ({ ...line, a: p, b: q })), { ...stretch, a, b }];
  });
  return changed ? mergeNewLines(next) : lines;
}

/** The new lines with `adds` drawn too, merged where they continue one another. */
export function newLinesWith(
  lines: readonly FoldCollapseNewLine[],
  adds: readonly FoldCollapseNewLine[]
): readonly FoldCollapseNewLine[] {
  return adds.length === 0 ? lines : mergeNewLines([...lines, ...adds]);
}

/**
 * The new lines as a Collapse step stores them (`FoldCollapseOp`): the
 * folded ones as new creases, each with its angle when it folds short of
 * flat, the flat ones as new crease marks with the letter each remembers,
 * merged where they continue one another.
 */
export function collapseNewLists(lines: readonly FoldCollapseNewLine[]): {
  newCreases: FoldCollapseNewCrease[];
  newMarks: FoldCollapseNewMark[];
} {
  const newCreases: FoldCollapseNewCrease[] = [];
  const newMarks: FoldCollapseNewMark[] = [];
  for (const { a, b, to, letter, angle } of mergeNewLines(lines)) {
    if (to === 'open') newMarks.push({ a, b, letter });
    else newCreases.push({ a, b, to, ...(angle !== undefined ? { angle } : {}) });
  }
  return { newCreases, newMarks };
}

/** A stretch's ends as a key, whichever way round it runs. */
export function stretchKey({ a, b }: FoldCollapseStretch): string {
  const [p, q] = a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1]) ? [a, b] : [b, a];
  return `${p[0].toFixed(9)},${p[1].toFixed(9)};${q[0].toFixed(9)},${q[1].toFixed(9)}`;
}

/** What a crease folds to as a key: its letter, and its angle when short of flat. */
export function foldKey({ to, angle }: Pick<FoldCollapseNewLine, 'to' | 'angle'>): string {
  return angle === undefined ? to : `${to}@${angle}`;
}

/** The new lines as a key: one set of lines, whatever order they were drawn in. */
export function collapseNewLinesKey(lines: readonly FoldCollapseNewLine[]): string {
  return lines
    .map((line) => `${stretchKey(line)}:${foldKey(line)}:${line.letter}`)
    .sort()
    .join('|');
}
