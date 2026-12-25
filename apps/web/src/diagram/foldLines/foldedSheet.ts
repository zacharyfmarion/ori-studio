/**
 * Where a crease pattern, folded flat, lays one place of the sheet by another:
 * told from the pattern alone, with nothing folded. On the way over the paper
 * from the one to the other, each fold crossed turns all that lies past it
 * over along itself.
 *
 * So two layers of a step's picture can be followed into the next step
 * whatever that one shows: another side, a 3D view, or no picture yet.
 *
 * Pure.
 */
import { alongLine, lineThrough, mirroredIn, sideOf } from '../../fold/canvas/foldCanvasGeometry';
import type { FoldModelLine } from '../../fold/document/foldSequenceDocument';
import { alongOneLine, HAIRLINE } from '../../fold/sequence/creaseStretches';
import type { Point } from '../../lib/geometry';
import type { SheetCrease, StepPattern } from './stepPattern';

/**
 * The sheet folded with the paper at `held` lying still: where that lays the
 * points of the paper at `moved`, on the plane of the sheet. Null where no way
 * over the paper from the one to the other can be told.
 */
export type FoldedSheet = (held: Point, moved: Point) => ((point: Point) => Point) | null;

/**
 * The least a way may pass a corner of the pattern by, in shares of the sheet:
 * nearer, rounding says which of the folds that meet there it crosses.
 */
const LEAST_CLEAR = 1e-5;

/**
 * Where the ways tried bend: so far on from the one place to the other, and so
 * far to a side of that, in shares of the distance. The first is straight.
 * None bends halfway, where the corners of a symmetric pattern are.
 */
const BENDS = [
  [0.41, 0],
  [0.41, 0.13],
  [0.62, -0.17],
  [0.33, -0.29],
  [0.71, 0.37],
  [0.22, 0.53],
  [0.84, -0.61],
] as const;

/** A fold or an edge of the sheet, and the line it lies on. */
interface Crossable extends SheetCrease {
  line: FoldModelLine;
}

/** A way over the paper. */
interface Way {
  /** The folds it crosses, in order. */
  folds: readonly Crossable[];
  /** How near it comes to a corner of the pattern. */
  clear: number;
}

/**
 * The straight way from `a` to `b`; null for one that leaves the paper. What
 * it crosses is told by the sides of a crease's line its ends are on, so two
 * that meet cross what lies where they do once between them.
 */
function straightWay(creases: readonly Crossable[], a: Point, b: Point): Way | null {
  const way = lineThrough(a, b);
  if (!way) return { folds: [], clear: Infinity };
  const [start, end] = [alongLine(way, a), alongLine(way, b)];
  let clear = Infinity;
  const passes = (corner: Point, off: number) => {
    if (Math.abs(off) >= clear) return;
    const at = alongLine(way, corner);
    clear = Math.min(clear, Math.hypot(off, Math.max(start - at, at - end, 0)));
  };
  const crossed: { at: number; crease: Crossable }[] = [];
  for (const crease of creases) {
    const [p, q] = [sideOf(way, crease.from), sideOf(way, crease.to)];
    passes(crease.from, p);
    passes(crease.to, q);
    if (p > 0 === q > 0) continue;
    const [r, s] = [sideOf(crease.line, a), sideOf(crease.line, b)];
    if (r > 0 === s > 0) continue;
    if (crease.role === 'edge') return null;
    crossed.push({ at: ((end - start) * r) / (r - s), crease });
  }
  crossed.sort((x, y) => x.at - y.at);
  const folds = crossed.filter(({ at, crease }, index) => {
    const last = crossed[index - 1];
    // Drawn twice, a fold turns the paper once.
    return !last || at - last.at > HAIRLINE || !alongOneLine(last.crease, crease, HAIRLINE);
  });
  return { folds: folds.map(({ crease }) => crease), clear };
}

/** The clearest of the ways tried from one place to another. */
function clearestWay(creases: readonly Crossable[], held: Point, moved: Point): Way | null {
  const [dx, dy] = [moved.x - held.x, moved.y - held.y];
  let clearest: Way | null = null;
  for (const [on, aside] of BENDS) {
    const bend = { x: held.x + on * dx - aside * dy, y: held.y + on * dy + aside * dx };
    const first = straightWay(creases, held, bend);
    const second = first && straightWay(creases, bend, moved);
    if (!second) continue;
    const clear = Math.min(first.clear, second.clear);
    if (clearest && clear <= clearest.clear) continue;
    clearest = { folds: [...first.folds, ...second.folds], clear };
    if (clear >= HAIRLINE) break;
  }
  return clearest;
}

/** {@link FoldedSheet} of a step's pattern. */
export function foldedSheet({ creases, rounding }: StepPattern): FoldedSheet {
  let crossable: Crossable[] | null = null;
  return (held, moved) => {
    crossable ??= creases.flatMap((crease) => {
      const line = crease.role === 'flat' ? null : lineThrough(crease.from, crease.to);
      return line ? [{ ...crease, line }] : [];
    });
    const way = clearestWay(crossable, held, moved);
    if (!way || way.clear <= LEAST_CLEAR + rounding) return null;
    return (point) => way.folds.reduceRight((at, { line }) => mirroredIn(line, at), point);
  };
}
