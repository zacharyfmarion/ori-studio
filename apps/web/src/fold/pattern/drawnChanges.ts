/**
 * What a drawing changes in a step's crease pattern: the pattern drawn in the
 * crease pattern modal, compared with the one it opened on, as the lists of the
 * Collapse that makes the change (`FoldCollapseNamed`).
 *
 * Patterns are compared by the paper their lines cover, never by a line's ends
 * or id: drawing across a crease cuts it in two, and deleting a line can join
 * two.
 *
 * - A fold on bare paper is a new crease. On a crease mark, or on a fold with
 *   another letter or angle, it sets the crease that is there.
 * - A fold that is gone, or is an auxiliary line now, opens.
 * - An auxiliary line on bare paper is a new crease mark. One that is gone
 *   changes nothing: paper keeps its creases.
 * - Where a fold and an auxiliary line lie on one another, the fold counts.
 *
 * Pure: no React, no store, no engine.
 */
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpLineSegment,
} from '../../engine/oristudioCpTypes';
import { creaseFoldAngle } from '../../lib/foldAngle';
import type { Point } from '../../lib/geometry';
import {
  collapseAngleOf,
  collapseNewLists,
  intervalsLeft,
  MIN_FEATURE,
  overlapOn,
  partOf,
  sameFold,
  stretchAlong,
  stretchBoxesMeet,
  stretchLength,
  type FoldCollapseNewLine,
  type FoldCollapseStretch,
} from '../creaseCollapse/creaseCollapseStretches';
import type {
  FoldCollapseCrease,
  FoldCollapseNamed,
  SheetPoint,
} from '../document/foldSequenceDocument';

export interface DrawnChanges extends FoldCollapseNamed {
  /** The paper's edge is not where it was, or an edge was drawn elsewhere: a Collapse knows nothing of either. */
  readonly edgeMoved: boolean;
  /** Some lines say neither mountain nor valley: which one is for the layer order to decide. */
  readonly unassigned: boolean;
}

/** A pattern's lines on the sheet. */
interface SheetLines {
  readonly edge: readonly FoldCollapseStretch[];
  /** Its folds, and its auxiliary lines as `open`. By what a line is, so the same line of two patterns has one key. */
  readonly creases: ReadonlyMap<string, FoldCollapseNewLine>;
}

const isEdge = ({ color }: OristudioCpLineSegment) => color === 'Black0';

/**
 * What `drawn` changes in `opened`, the pattern of the sheet with this
 * `outline`. `onPaper` tells which of the drawn lines, by index, lie on the
 * sheet: an auxiliary line off it creases nothing.
 */
export function drawnChanges(
  opened: OristudioCpDocumentSnapshot,
  drawn: OristudioCpDocumentSnapshot,
  outline: readonly SheetPoint[],
  onPaper: (index: number) => boolean
): DrawnChanges {
  const before = opened.crease_pattern.line_segments;
  const after = drawn.crease_pattern.line_segments;
  const toSheet = ontoSheet(before.filter(isEdge), outline);
  const was = sheetLines(before, toSheet);
  const now = sheetLines(
    after.filter((line, index) => isEdge(line) || onPaper(index)),
    toSheet
  );
  const all = [...now.creases.values()];
  const added = [...now.creases].flatMap(([key, line]) => (was.creases.has(key) ? [] : [line]));
  const creased = [...was.creases.values(), ...was.edge];
  const folds = added.filter(({ to }) => to !== 'open');
  return {
    creases: [...was.creases].flatMap(([key, line]) => {
      const stays = now.creases.has(key);
      return creaseChanges(line, stays ? added : all, stays);
    }),
    ...collapseNewLists(
      added.flatMap((line) =>
        bareParts(line, line.to === 'open' ? [...creased, ...folds] : creased)
      )
    ),
    edgeMoved: !covers(was.edge, now.edge) || !covers(now.edge, was.edge),
    unassigned: after.some(({ color }, index) => color === 'None' && onPaper(index)),
  };
}

/** Whether there is anything in `changes` for a step to make. */
export function drawsSomething({
  creases,
  newCreases,
  newMarks,
  unassigned,
}: DrawnChanges): boolean {
  return unassigned || creases.length + newCreases.length + newMarks.length > 0;
}

/**
 * The way from the pattern back to the sheet: the pattern is the sheet at
 * another size, y down, so where the paper's edge lies says it.
 */
function ontoSheet(
  edge: readonly OristudioCpLineSegment[],
  outline: readonly SheetPoint[]
): (point: Point) => SheetPoint {
  const ends = edge.flatMap(({ a, b }) => [a, b]);
  const left = Math.min(...ends.map(({ x }) => x));
  const top = Math.min(...ends.map(({ y }) => y));
  const bottom = Math.max(...ends.map(({ y }) => y));
  const x0 = Math.min(...outline.map(([x]) => x));
  const y0 = Math.min(...outline.map(([, y]) => y));
  const scale = (Math.max(...outline.map(([, y]) => y)) - y0) / (bottom - top);
  return ({ x, y }) => [x0 + (x - left) * scale, y0 + (bottom - y) * scale];
}

function sheetLines(
  lines: readonly OristudioCpLineSegment[],
  toSheet: (point: Point) => SheetPoint
): SheetLines {
  const edge: FoldCollapseStretch[] = [];
  const creases = new Map<string, FoldCollapseNewLine>();
  for (const line of lines) {
    const { a, b, color, fold_magnitude } = line;
    const stretch = { a: toSheet(a), b: toSheet(b) };
    if (isEdge(line)) edge.push(stretch);
    else creases.set([a.x, a.y, b.x, b.y, color, fold_magnitude].join(), creaseOf(line, stretch));
  }
  return { edge, creases };
}

/** A line as what it does to the paper: a fold of 0° folds nothing, so it only marks it. */
function creaseOf(
  line: OristudioCpLineSegment,
  { a, b }: FoldCollapseStretch
): FoldCollapseNewLine {
  const letter = line.color === 'Red1' ? 'mountain' : 'valley';
  const degrees = Math.abs(creaseFoldAngle(line) ?? 0);
  if (degrees === 0) return { a, b, to: 'open', letter };
  const angle = collapseAngleOf(letter, degrees);
  return { a, b, to: letter, letter, ...(angle === undefined ? {} : { angle }) };
}

/** Where `others` lie along `line`, each longer than the least the engine takes for a feature. */
function along<T extends FoldCollapseStretch>(
  line: FoldCollapseStretch,
  others: readonly T[]
): { other: T; at: readonly [number, number] }[] {
  return others.flatMap((other) => {
    const at = stretchBoxesMeet(line, other) ? stretchAlong(line, other) : null;
    return at && overlapOn(line, at) > MIN_FEATURE ? [{ other, at }] : [];
  });
}

/** The parts of `line` where none of `others` lies. */
function bareParts(
  line: FoldCollapseNewLine,
  others: readonly FoldCollapseStretch[]
): FoldCollapseNewLine[] {
  return partsWithout(line, others).map(([a, b]) => ({ ...line, a, b }));
}

function partsWithout(
  line: FoldCollapseStretch,
  others: readonly FoldCollapseStretch[]
): [SheetPoint, SheetPoint][] {
  const taken = along(line, others).map(({ at }) => at);
  return intervalsLeft(0, stretchLength(line), taken, MIN_FEATURE).map(([lo, hi]) =>
    partOf(line, lo, hi)
  );
}

/** What becomes of a crease of the paper, `drawn` being the lines that can lie on it now. `stays`: it is among them itself. */
function creaseChanges(
  crease: FoldCollapseNewLine,
  drawn: readonly FoldCollapseNewLine[],
  stays: boolean
): FoldCollapseCrease[] {
  const folds = drawn.filter(({ to }) => to !== 'open');
  const set = along(crease, folds)
    .filter(({ other }) => !sameFold(crease, other))
    .map(({ other: { to, angle }, at }): FoldCollapseCrease => {
      const [a, b] = partOf(crease, ...at);
      return { a, b, to, ...(angle === undefined ? {} : { angle }) };
    });
  if (stays || crease.to === 'open') return set;
  const opened = partsWithout(crease, folds).map(([a, b]) => ({ a, b, to: 'open' as const }));
  return [...set, ...opened];
}

/** Whether `over` covers every one of `lines` from end to end. */
function covers(
  lines: readonly FoldCollapseStretch[],
  over: readonly FoldCollapseStretch[]
): boolean {
  return lines.every((line) => partsWithout(line, over).length === 0);
}
