import { alongLine, lineThrough, sideOf } from '../../fold/canvas/foldCanvasGeometry';
import { foldOpenCreaseAngles } from '../../fold/canvas/foldCreasePatternLines';
import type {
  FoldScene,
  FoldSceneCrease,
  FoldSceneCreaseMark,
  FoldStateScene,
} from '../../fold/engine/foldEngineWire';
import type { FoldStateFrame } from '../../fold/sequence/foldStateFrame';
import type { Point } from '../../lib/geometry';
import { uncoveredSpans } from '../../lib/uncoveredSpans';

type Pattern = Pick<FoldScene | FoldStateFrame, 'creases' | 'crease_marks'>;
/** A segment by its ends: a crease's or a mark's, in sheet coordinates. */
export type Ends = Pick<FoldSceneCreaseMark, 'from' | 'to'>;
/** A stretch of a segment: where it starts and ends along it, over 0 to 1 from its first end to its second. */
export type Stretch = readonly [number, number];
type Segment = Ends & Pick<FoldSceneCreaseMark, 'made_at'>;
const TOL = 1e-6; // Fold's tolerance in sheet coordinates.

/**
 * Less than a line is wide, in sheet units. A fold this close to one of the state before is that fold: an
 * imported pattern can draw a crease up to 6e-4 from where the steps before it folded it, and the nearest
 * that is another one lies 4.6e-3 away. A line this short is a speck: the shortest a collapse draws is 1.8e-3.
 * Measured over 271 files (`implementation-plans/diagram-collapse-unchanged-creases.md`).
 */
export const HAIRLINE = 1e-3;

/** The angle two folds may differ by, in degrees, and be folded as far: a pattern can hold its angles rounded. */
const SAME_ANGLE = 0.1;

/** The point `t` of the way from `a` to `b`: each end exactly, at 0 and 1. */
export const between = (a: Point, b: Point, t: number): Point =>
  t === 1 ? b : { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };

/**
 * What is left of `segment` where none of `others` lies along it, within `tolerance` of its line, in order
 * along it. The others count together, so a crease cut into pieces covers what it did whole. Less than the
 * tolerance is rounding, left or covered: one that only meets the segment's end covers none of it, and of a
 * segment shorter than that nothing is left.
 */
export function uncoveredStretches(
  { from, to }: Ends,
  others: readonly Ends[],
  tolerance = TOL
): Stretch[] {
  const line = lineThrough(from, to);
  if (!line) return [];
  const start = alongLine(line, from);
  const length = alongLine(line, to) - start;
  const covered: [number, number][] = [];
  for (const other of others) {
    if (Math.abs(sideOf(line, other.from)) > tolerance) continue;
    if (Math.abs(sideOf(line, other.to)) > tolerance) continue;
    covered.push([
      (alongLine(line, other.from) - start) / length,
      (alongLine(line, other.to) - start) / length,
    ]);
  }
  const rounding = tolerance / length;
  const left = uncoveredSpans(covered, rounding);
  return left.length === 0 ? [] : uncoveredSpans(uncoveredSpans(left, rounding), 0);
}

/** `segment` cut where one of `others` crosses it, or ends within `tolerance` of its line, in order along it. */
export function stretchesBetween(
  { from, to }: Ends,
  others: readonly Ends[],
  tolerance = TOL
): Stretch[] {
  const line = lineThrough(from, to);
  if (!line) return [];
  const start = alongLine(line, from);
  const length = alongLine(line, to) - start;
  const cuts = [0, 1];
  const cut = (at: number) => {
    const t = (at - start) / length;
    if (t > 0 && t < 1) cuts.push(t);
  };
  for (const other of others) {
    const [p, q] = [sideOf(line, other.from), sideOf(line, other.to)];
    if (p > tolerance && q > tolerance) continue;
    if (p < -tolerance && q < -tolerance) continue;
    const [a, b] = [alongLine(line, other.from), alongLine(line, other.to)];
    if (Math.abs(p) <= tolerance) cut(a);
    if (Math.abs(q) <= tolerance) cut(b);
    if (p * q < 0) cut(a + ((b - a) * p) / (p - q));
  }
  cuts.sort((s, t) => s - t);
  return cuts.slice(1).map((t, index) => [cuts[index]!, t]);
}

type Creases = Pick<FoldStateScene, 'creases' | 'spatial'>;

/** How far a state's folds are folded, in degrees: 180 folded flat. */
function foldedBy({ spatial }: Creases): (fold: FoldSceneCrease) => number {
  const open = foldOpenCreaseAngles(spatial);
  return ({ id }) => open.get(id) ?? 180;
}

/**
 * A collapse's creases, dated by what it folds: the step's own are the stretches it folds that the state
 * before does not fold the same way and as far, and all the rest — a fold the paper had, a crease lying
 * flat — are of that state. The engine dates every crease of an imported pattern as the import's, and dates
 * a crease as a whole, so one that is new for part of its length is cut there, at a vertex of its own.
 */
export function collapseCreases(
  before: Creases,
  after: Creases,
  { step, since }: { step: number; since: number }
): FoldSceneCrease[] {
  const [was, is] = [foldedBy(before), foldedBy(after)];
  const had = before.creases
    .filter(({ kind }) => kind === 'fold')
    .map((fold) => ({ ...fold, degrees: was(fold) }));
  let vertex = 0;
  for (const { vertices } of after.creases) vertex = Math.max(vertex, ...vertices);
  return after.creases.flatMap((crease) => {
    const kept = Math.min(crease.made_at, since);
    if (crease.kind !== 'fold') return [{ ...crease, made_at: kept }];
    const degrees = is(crease);
    const same = had.filter(
      (fold) => fold.letter === crease.letter && Math.abs(fold.degrees - degrees) <= SAME_ANGLE
    );
    const vertices = new Map([
      [0, crease.vertices[0]],
      [1, crease.vertices[1]],
    ]);
    const vertexAt = (t: number) => {
      const id = vertices.get(t) ?? (vertex += 1);
      vertices.set(t, id);
      return id;
    };
    const piece = ([start, end]: Stretch, made_at: number): FoldSceneCrease => ({
      ...crease,
      made_at,
      vertices: [vertexAt(start), vertexAt(end)],
      from: between(crease.from, crease.to, start),
      to: between(crease.from, crease.to, end),
    });
    const made = uncoveredStretches(crease, same, HAIRLINE);
    return [
      ...made.map((stretch) => piece(stretch, step)),
      ...uncoveredSpans(made, 0).map((stretch) => piece(stretch, kept)),
    ];
  });
}

/** Splitting or refolding a crease preserves its creation step. A new edge or mark
 * can also take the place of older partial marks along the same stretch of paper. */
export function entirelyPrecreased(before: Pattern, after: Pattern): boolean {
  const marks = before.crease_marks ?? [];
  let latest = 0;
  for (const crease of before.creases.values()) latest = Math.max(latest, crease.made_at);
  for (const mark of marks) latest = Math.max(latest, mark.made_at);
  const isNew = (segment: Segment) =>
    segment.made_at > latest &&
    (marks.length === 0 || uncoveredStretches(segment, marks).length > 0);
  for (const crease of after.creases.values()) {
    if (crease.kind !== 'border' && isNew(crease)) return false;
  }
  return !after.crease_marks?.some(isNew);
}
