/**
 * The Line tool's axiom modes (implementation-plans/annotate-axiom-line-mode.md,
 * annotate-axiom-3-4-line-modes.md): the line a Huzita–Justin axiom constructs
 * — Fold's `axiom-2`, `axiom-3` and `axiom-4` — worked on the folded paper
 * under a step's picture, in its marks' units, and the presses that locate it:
 * the axiom's inputs, in Fold's click order, then the line's two ends, put
 * down along it as the picture draws it (`foldedPaper.ts`).
 *
 * - **Axiom 2**, the point to move and where it lands: the line through their
 *   middle, square to the way between them, so a fold along it lays each
 *   point on the other.
 * - **Axiom 3**, the edge or crease to move and the one to lay it on: the
 *   line that lays the part of the first that was picked on the part of the
 *   second that was picked ({@link lineOntoLine}).
 * - **Axiom 4**, an edge or crease and a point: the line through the point,
 *   square to the edge or crease.
 *
 * Pure: no DOM, no store.
 */
import { lineCrossing, type PickedLine } from './angleBisector';
import type { PicturePoint } from './annotationModel';
import type { DiagramLineMode } from './lineMode';
import { PICTURE_POINT_EPSILON, type GuideLine } from './pictureGeometry';
import type { SnapTarget } from './pictureSnap';

type Pt = PicturePoint;

const sub = (p: Pt, q: Pt): Pt => [p[0] - q[0], p[1] - q[1]];
const dot = (u: Pt, v: Pt) => u[0] * v[0] + u[1] * v[1];
const length = (u: Pt) => Math.hypot(u[0], u[1]);

/** A way the Line tool locates its line by an axiom's picks: every one but a free line. */
export type AxiomLineMode = Exclude<DiagramLineMode, 'free'>;

export function isAxiomLineMode(mode: DiagramLineMode): mode is AxiomLineMode {
  return mode !== 'free';
}

/**
 * A point picked: where it was picked on the picture, and where it lies on
 * the folded paper — the same point on a picture drawn as the paper lies,
 * another under Spread layers, which draw each layer moved by its own amount.
 */
export interface PickedPoint {
  at: Pt;
  paper: Pt;
}

/** A line of the folded paper as a press picked it: two points of it, and the press's foot on it, which says the part picked. */
export interface PaperLine {
  a: Pt;
  b: Pt;
  at: Pt;
}

/** One of an axiom's inputs, as a press picked it: a point, or a line — as the picture draws it, and on the folded paper. */
export type AxiomInput =
  ({ kind: 'point' } & PickedPoint) | { kind: 'line'; drawn: PickedLine; paper: PaperLine };

/** What a press picks: a point, a line, or — the line located — an end along it. */
export type AxiomWants = AxiomInput['kind'] | 'end';

/** An end put down along the line: where, what it snapped to, and whether ⌘ (Ctrl) put it down freely. */
export interface PlacedEnd {
  at: Pt;
  target: SnapTarget | null;
  free: boolean;
}

/** The presses so far: the axiom's inputs, and — once they locate the line and a click has put it down — its first end. */
export interface AxiomPicks {
  inputs: readonly AxiomInput[];
  end: PlacedEnd | null;
}

export const NO_AXIOM_PICKS: AxiomPicks = { inputs: [], end: null };

/** What the next press is for, for the tool window to say in Fold's words. */
export type AxiomStep =
  | 'point-to-move'
  | 'land'
  | 'line-to-move'
  | 'line-onto'
  | 'perpendicular-to'
  | 'through'
  | 'ends'
  | 'other-end';

/** Why a press picked nothing: on the folded paper, a point would land on itself, or a line would. */
export type AxiomRefusal = 'same-point' | 'same-line';

/** Each axiom's inputs and what each press for one is, in Fold's click order (`lineModeSteps`). */
const INPUTS: Record<AxiomLineMode, readonly (readonly [AxiomInput['kind'], AxiomStep])[]> = {
  'axiom-2': [
    ['point', 'point-to-move'],
    ['point', 'land'],
  ],
  'axiom-3': [
    ['line', 'line-to-move'],
    ['line', 'line-onto'],
  ],
  'axiom-4': [
    ['line', 'perpendicular-to'],
    ['point', 'through'],
  ],
};

/**
 * The line that folds `from` onto `onto`: through their middle, square to the
 * way between them. Null when they are one point, which no fold moves.
 */
export function pointOntoPointLine(from: Pt, onto: Pt): GuideLine | null {
  const dx = onto[0] - from[0];
  const dy = onto[1] - from[1];
  if (!(Math.hypot(dx, dy) > PICTURE_POINT_EPSILON)) return null;
  return { at: [(from[0] + onto[0]) / 2, (from[1] + onto[1]) / 2], along: [-dy, dx] };
}

/**
 * The line that folds the line `move` onto the line `onto`. Two lines that
 * cross are laid on each other by either bisector of the angles they make;
 * this is the one that lays the part of `move` that was picked on the part of
 * `onto` that was picked — the bisector of the angle between the two arms,
 * from the crossing, toward each press's foot ({@link armOf}). The other lays
 * it on the part not picked. Between parallel lines, the midline. Null for one
 * line, which every fold square to it lays on itself.
 */
export function lineOntoLine(move: PaperLine, onto: PaperLine): GuideLine | null {
  const u = sub(move.b, move.a);
  const v = sub(onto.b, onto.a);
  if (!(length(u) > PICTURE_POINT_EPSILON) || !(length(v) > PICTURE_POINT_EPSILON)) return null;
  const crossing = lineCrossing(move.a, u, onto.a, v);
  if (crossing) {
    const [one, other] = [armOf(move, u, crossing), armOf(onto, v, crossing)];
    return { at: crossing, along: [one[0] + other[0], one[1] + other[1]] };
  }
  // Parallel: halfway from `onto` to its foot on `move`, along them.
  const t = dot(sub(onto.a, move.a), u) / dot(u, u);
  const foot: Pt = [move.a[0] + u[0] * t, move.a[1] + u[1] * t];
  if (!(length(sub(onto.a, foot)) > PICTURE_POINT_EPSILON)) return null;
  return { at: [(onto.a[0] + foot[0]) / 2, (onto.a[1] + foot[1]) / 2], along: u };
}

/**
 * The way, from where it crosses the other line, along `line` (which runs
 * along `u`) toward the part picked: the press's foot, or — pressed on the
 * crossing itself — the farther of its two points, as the Angle Bisector's
 * two-line way takes a line's far end. A unit long, so two arms add to their
 * bisector.
 */
function armOf(line: PaperLine, u: Pt, crossing: Pt): Pt {
  const unit: Pt = [u[0] / length(u), u[1] / length(u)];
  const toward = (point: Pt) => dot(sub(point, crossing), unit);
  let side = toward(line.at);
  if (Math.abs(side) <= PICTURE_POINT_EPSILON) {
    const [a, b] = [toward(line.a), toward(line.b)];
    side = Math.abs(a) >= Math.abs(b) ? a : b;
  }
  return side < 0 ? [-unit[0], -unit[1]] : unit;
}

/** The line through `through`, square to `line`. Null for a line with no length. */
export function perpendicularThrough(
  line: Pick<PaperLine, 'a' | 'b'>,
  through: Pt
): GuideLine | null {
  const u = sub(line.b, line.a);
  if (!(length(u) > PICTURE_POINT_EPSILON)) return null;
  return { at: through, along: [-u[1], u[0]] };
}

/**
 * The line `inputs` locate on the folded paper by `mode`'s axiom, or why they
 * locate none; null until every input is in (or for inputs of another mode).
 */
function located(
  mode: AxiomLineMode,
  inputs: readonly AxiomInput[]
): GuideLine | AxiomRefusal | null {
  const [first, second] = inputs;
  if (!first || !second) return null;
  switch (mode) {
    case 'axiom-2':
      if (first.kind !== 'point' || second.kind !== 'point') return null;
      return pointOntoPointLine(first.paper, second.paper) ?? 'same-point';
    case 'axiom-3':
      if (first.kind !== 'line' || second.kind !== 'line') return null;
      return lineOntoLine(first.paper, second.paper) ?? 'same-line';
    case 'axiom-4':
      if (first.kind !== 'line' || second.kind !== 'point') return null;
      return perpendicularThrough(first.paper, second.paper);
  }
}

const lineOf = (line: GuideLine | AxiomRefusal | null): GuideLine | null =>
  typeof line === 'string' ? null : line;

/** What the next press picks: the axiom's next input, or — its line located — an end along it. */
export function axiomWants(mode: AxiomLineMode, picks: AxiomPicks): AxiomWants {
  return INPUTS[mode][picks.inputs.length]?.[0] ?? 'end';
}

export function axiomStep(mode: AxiomLineMode, picks: AxiomPicks): AxiomStep {
  return INPUTS[mode][picks.inputs.length]?.[1] ?? (picks.end ? 'other-end' : 'ends');
}

/**
 * The picks after a press that picked `input`. One of another kind than the
 * next input picks nothing, and one that completes the inputs is refused —
 * the others kept — when, on the folded paper, they locate no line: where two
 * points picked on two layers can be one point, and two lines one line. Once
 * the line is located a press is an end, which the canvas puts down: the
 * picks stay as they are.
 */
export function axiomPick(
  mode: AxiomLineMode,
  picks: AxiomPicks,
  input: AxiomInput
): { picks: AxiomPicks; refused?: AxiomRefusal } {
  if (axiomWants(mode, picks) !== input.kind) return { picks };
  const inputs = [...picks.inputs, input];
  if (inputs.length === INPUTS[mode].length) {
    const line = located(mode, inputs);
    if (typeof line === 'string') return { picks, refused: line };
    if (!line) return { picks };
  }
  return { picks: { inputs, end: null } };
}

/** The line the ends are put down along, on the folded paper, once every input is picked; null before. */
export function axiomGuide(mode: AxiomLineMode, picks: AxiomPicks): GuideLine | null {
  return lineOf(located(mode, picks.inputs));
}

/**
 * The line the picks would locate were the next press to pick `input`: what
 * the pointer shows over the last input, before the click. Null for any
 * other press, and where it would be refused.
 */
export function axiomWould(
  mode: AxiomLineMode,
  picks: AxiomPicks,
  input: AxiomInput
): GuideLine | null {
  if (picks.inputs.length !== INPUTS[mode].length - 1 || axiomWants(mode, picks) !== input.kind)
    return null;
  return lineOf(located(mode, [...picks.inputs, input]));
}

/** The picks with the line's first end put down by a click: the next press puts down the other. */
export function withFirstEnd(mode: AxiomLineMode, picks: AxiomPicks, end: PlacedEnd): AxiomPicks {
  return axiomGuide(mode, picks) ? { ...picks, end } : picks;
}

/** The picks with the last taken back — Escape's step — or null when there were none. */
export function axiomUnpick(picks: AxiomPicks): AxiomPicks | null {
  if (picks.end) return { ...picks, end: null };
  if (picks.inputs.length === 0) return null;
  return { inputs: picks.inputs.slice(0, -1), end: null };
}
