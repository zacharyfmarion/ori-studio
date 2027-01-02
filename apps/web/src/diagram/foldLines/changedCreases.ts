/**
 * What the next step does to the paper, read off the two crease patterns: the
 * folds it makes and the creases it adds
 * (`implementation-plans/diagram-fold-lines-between-steps.md`, "The rule").
 *
 * Read by the stretch, not the crease: a new fold cuts the ones it crosses,
 * so the next pattern draws in pieces what this one draws whole, and a crease
 * can be new for part of its length.
 *
 * Pure.
 */
import type { FoldLetter } from '../../fold/engine/foldEngineWire';
import {
  alongOneLine,
  cutOf,
  HAIRLINE,
  uncoveredStretches,
  type Ends,
  type Stretch,
} from '../../fold/sequence/creaseStretches';
import { BoundsIndex, type IndexedBounds } from '../../lib/boundsIndex';
import type { Point } from '../../lib/geometry';
import { uncoveredSpans } from '../../lib/uncoveredSpans';
import { CREASE_ROLES, type CreaseRole, type SheetCrease, type StepPattern } from './stepPattern';

/**
 * A stretch of a crease on the sheet, and its letter from the paper's front;
 * null for one folded and unfolded, which has none.
 */
export interface ChangedCrease extends Ends {
  letter: FoldLetter | null;
}

export interface CreaseChange {
  /** What the next step folds that lay flat, or was not there. */
  folds: readonly ChangedCrease[];
  /** What it folds that was folded the other way. */
  turned: readonly ChangedCrease[];
  /** The creases it adds and leaves flat: folded and unfolded. */
  creases: readonly ChangedCrease[];
}

/**
 * The shortest crease that says what a step does, on the sheet: under this it
 * is where two drawings of one pattern differ.
 */
export const SPECK = 0.004;

export const lengthOf = ({ from, to }: Ends) => Math.hypot(to.x - from.x, to.y - from.y);
export const lengthOfAll = (creases: readonly Ends[]) =>
  creases.reduce((sum, crease) => sum + lengthOf(crease), 0);

/** Whether creases that change are more than specks. */
export const saysSomething = (creases: readonly ChangedCrease[]) =>
  creases.some((crease) => lengthOf(crease) > SPECK);

/** Folds along this many lines are a design of their own, not one or two folds a next step may drop. */
const DESIGN_FOLDS = 4;
/** A next pattern that has less than this much of a design's folds is another design's. */
const SAME_DESIGN = 0.5;

/** How far apart one crease is drawn in two patterns, at most. */
export const toleranceOf = (one: StepPattern, other: StepPattern) =>
  HAIRLINE + one.rounding + other.rounding;

/** The box a crease lies in, `by` wider on every side. */
export const boundsOf = ({ from, to }: Ends, by = 0): IndexedBounds => ({
  minX: Math.min(from.x, to.x) - by,
  minY: Math.min(from.y, to.y) - by,
  maxX: Math.max(from.x, to.x) + by,
  maxY: Math.max(from.y, to.y) + by,
});

/** A pattern's creases to look others up among. */
export interface PatternLookup {
  /** What of `crease` no crease of the pattern in one of `roles` lies along. */
  uncovered(crease: Ends, roles: readonly CreaseRole[]): Stretch[];
}

/**
 * Nearly every crease of a pattern is drawn the same in the next, so one with
 * both its ends where another's are is found by them; the rest by the box
 * they lie in, or two unrelated patterns would take every pair of creases.
 */
export function patternLookup({ creases }: StepPattern, tolerance: number): PatternLookup {
  const place = (value: number) => Math.round((value / HAIRLINE) * 100);
  const keyOf = ({ from, to }: Ends) => {
    const [a, b] = [`${place(from.x)},${place(from.y)}`, `${place(to.x)},${place(to.y)}`];
    return a < b ? `${a} ${b}` : `${b} ${a}`;
  };
  const twins = new Map<string, CreaseRole>(creases.map((crease) => [keyOf(crease), crease.role]));
  let index: BoundsIndex | null = null;
  return {
    uncovered(crease, roles) {
      const twin = twins.get(keyOf(crease));
      if (twin && roles.includes(twin)) return [];
      index ??= new BoundsIndex(creases.map((each) => boundsOf(each)));
      const near = index
        .intersecting(boundsOf(crease, tolerance))
        .map((id) => creases[id]!)
        .filter(({ role }) => roles.includes(role));
      return uncoveredStretches(crease, near, tolerance);
    },
  };
}

/** Whether `folds` run along {@link DESIGN_FOLDS} lines or more, a fold drawn in pieces one of them. */
function isDesign(folds: readonly SheetCrease[], tolerance: number): boolean {
  const lines: SheetCrease[] = [];
  for (const fold of folds) {
    if (lines.some((line) => alongOneLine(line, fold, tolerance))) continue;
    if (lines.push(fold) === DESIGN_FOLDS) return true;
  }
  return false;
}

/** The stretches of `creases` that `later` has no crease along. */
const missingIn = (later: PatternLookup, creases: readonly SheetCrease[]): SheetCrease[] =>
  creases.flatMap((crease) =>
    later
      .uncovered(crease, CREASE_ROLES)
      .map((stretch) => ({ ...cutOf(crease, stretch), role: crease.role }))
  );

/** Whether `next` has too little of the folds of `now` to be a later step of the same design. */
function isAnotherDesign(now: StepPattern, next: StepPattern, tolerance: number): boolean {
  const folds = now.creases.filter(({ role }) => role === 'mountain' || role === 'valley');
  if (!isDesign(folds, tolerance)) return false;
  const gone = missingIn(patternLookup(next, tolerance), folds);
  return lengthOfAll(gone) > (1 - SAME_DESIGN) * lengthOfAll(folds);
}

/**
 * What changes from one step's crease pattern to the next step's; null for
 * one that is no later step of the same paper: a sheet of another shape, or a
 * design that keeps too little of the folds this step already has.
 */
export function changedCreases(now: StepPattern, next: StepPattern): CreaseChange | null {
  const tolerance = toleranceOf(now, next);
  if (
    Math.abs(now.width - next.width) > tolerance ||
    Math.abs(now.height - next.height) > tolerance
  )
    return null;
  const before = patternLookup(now, tolerance);
  const folds: ChangedCrease[] = [];
  const turned: ChangedCrease[] = [];
  const creases: ChangedCrease[] = [];
  for (const crease of next.creases) {
    const letter = crease.role;
    if (letter === 'edge') continue;
    if (letter === 'flat') {
      for (const stretch of before.uncovered(crease, CREASE_ROLES))
        creases.push({ ...cutOf(crease, stretch), letter: null });
      continue;
    }
    const other = letter === 'mountain' ? 'valley' : 'mountain';
    for (const stretch of before.uncovered(crease, [letter])) {
      const changed = cutOf(crease, stretch);
      const made = before.uncovered(changed, [other]);
      for (const part of made) folds.push({ ...cutOf(changed, part), letter });
      for (const part of uncoveredSpans(made, 0)) turned.push({ ...cutOf(changed, part), letter });
    }
  }
  if ((folds.length > 0 || creases.length > 0) && isAnotherDesign(now, next, tolerance))
    return null;
  return { folds, turned, creases };
}

const quarterTurn = ({ x, y }: Point): Point => ({ x: -y, y: x });
const turnedCrease = <Crease extends Ends>(crease: Crease): Crease => ({
  ...crease,
  from: quarterTurn(crease.from),
  to: quarterTurn(crease.to),
});

/** A pattern as it is drawn on the same sheet a quarter turned. */
const quarterTurned = (pattern: StepPattern): StepPattern => ({
  ...pattern,
  creases: pattern.creases.map(turnedCrease),
  width: pattern.height,
  height: pattern.width,
});

/** `next` as it is drawn, and turned round by each quarter: some authors go on with a turned copy. */
function* eachWayRound(next: StepPattern) {
  let pattern = next;
  for (let quarters = 0; quarters < 4; quarters += 1) {
    yield { pattern, quarters };
    pattern = quarterTurned(pattern);
  }
}

/** Whether `next` can be a later step of the same paper as `now`, whichever way round it is drawn. */
export function isLaterStep(now: StepPattern, next: StepPattern): boolean {
  for (const { pattern } of eachWayRound(next)) if (changedCreases(now, pattern)) return true;
  return false;
}

/** A later step of the same paper, seen from an earlier one. */
export interface LaterStep {
  /** Its pattern, laid the way the earlier one's is. */
  pattern: StepPattern;
  change: CreaseChange;
  /** A crease laid so, where it is in the pattern as its author has that. */
  asDrawn: <Crease extends Ends>(crease: Crease) => Crease;
}

/** How much of the creases missing from a pattern as it is drawn may be when it is turned. */
const MOST_STILL_MISSING = 0.25;

/**
 * `next` as a later step of the same paper as `now`; null where it is none. It
 * is laid as the Fold engine lays the paper itself (`recognise/laid.rs`): as it
 * is drawn, unless it is without many of the creases that `now` has and has
 * them when it is turned.
 */
export function laterStep(now: StepPattern, next: StepPattern): LaterStep | null {
  const creases = now.creases.filter(({ role }) => role !== 'edge');
  const tolerance = toleranceOf(now, next);
  let found: LaterStep | null = null;
  let most = Infinity;
  for (const { pattern, quarters } of eachWayRound(next)) {
    const change = changedCreases(now, pattern);
    if (!change) continue;
    const missing = missingIn(patternLookup(pattern, tolerance), creases);
    const length = lengthOfAll(missing);
    if (length >= most) continue;
    const asDrawn = <Crease extends Ends>(crease: Crease): Crease => {
      let drawn = crease;
      for (let left = quarters; left % 4 !== 0; left += 1) drawn = turnedCrease(drawn);
      return drawn;
    };
    found = { pattern, change, asDrawn };
    if (quarters === 0 && !isDesign(missing, tolerance)) break;
    most = quarters === 0 ? MOST_STILL_MISSING * length : length;
  }
  return found;
}
