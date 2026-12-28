/**
 * A stored step as its sentence reads it (`fold/stepSentence`): the document's
 * op, with what only the engine knows decided from what it said.
 *
 * - **What moves.** An axiom names the input that swings first (`moverFirst`),
 *   so the sentence needs which inputs are on the moving side: each input's
 *   sheet point is taken through the parent state's faces to the screen, back
 *   to the model frame, and tested against the line and side the engine
 *   actually folded (its report).
 * - **In half.** A fold through every layer lays one half exactly onto the
 *   other when the folded silhouette has half the area it had: the union of
 *   the part that stays and the part that lands is at least the larger of the
 *   two, with equality only when they are equal and coincide.
 * - **Unfolds.** A valley or mountain fold along a bend that laid its flap
 *   flat is stored as the fold it was made with (plan D3); the engine's
 *   report says it only unfolded (`foldedLineOf`), and it reads as an unfold.
 * - **Pockets.** A squash stored at one flap may fold the pockets that share
 *   its lower layer with it; the engine's report names a vertex per pocket
 *   (`squashPocketsOf`), and it reads as the pockets squashed together.
 * - **Names.** The sheet's own corners, edges and diagonals are named by
 *   description only where a reader agrees they are those: on a silhouette
 *   that is an upright rectangle (the flat sheet, or one folded to a
 *   rectangle), at its corners and along whole sides, in the frame the step's
 *   picture is drawn in — the parent's scene. Anything else goes by its
 *   letter. A 3D state has no such frame (`useFoldStateFrames`), so nothing
 *   is named by compass, nor folded "in half", off one.
 * - **3D steps** (`implementation-plans/fold-3d-folds.md` §4). Their letter is
 *   stored on the paper (D4) and said as the parent's picture shows that
 *   paper (`seenLetter`); how far the fold goes is read off the op and, for a
 *   fold that stands, the engine's report of the hinge it turned
 *   (`sentenceAngle`).
 *
 * The plan names the landmarks query for the positions (D14); the parent's
 * scene answers the same question for every input, marks included, from data
 * the strip already holds for its thumbnails, so no second query is asked.
 *
 * Pure: no React, no store, no engine.
 */
import type { SheetCorner, SheetDiagonal, SheetSide } from '../../lib/foldSentences';
import {
  collapseEffect,
  foldTurn3dKind,
  isLockedStep,
  turnKindOf,
  type FoldLineInput,
  type FoldPrecreaseExtent,
  type FoldRef,
  type FoldSeed,
  type FoldStepNode,
  type SheetPoint,
} from '../document/foldSequenceDocument';
import { foldedLineOf, squashPocketsOf, type FoldedLine } from '../engine/foldEngineCompoundWire';
import type { FoldSpatialFoldReport } from '../engine/foldEngineSpatialWire';
import type { FoldEngineLine, FoldEngineOp } from '../engine/foldEngineWire';
import type {
  FoldDirection,
  FoldLayerScope,
  FoldSentenceAngle,
  FoldSentenceExtent,
  FoldSentenceLine,
  FoldSentenceReference,
  FoldSentenceStep,
  RepeatEarlierRange,
} from '../stepSentence';
import { flatSeenSide, placedSeenSide, type FoldPlacedSides } from './foldSeenSides';
import type { FoldPathEntry } from './foldSequencePath';
import { sceneToModel, sheetToScene, type FoldStateFrame } from './foldStateFrame';

/** What the engine said about the states either side of a step. Each is null while unknown. */
export interface FoldSentenceContext {
  returnStep?: number | null;
  /**
   * A Repeat whose range ends before the step it is added after: its first
   * and last steps' numbers (null for a turn). Absent when its range ends
   * there — the previous operations — or where it is not known; a stored
   * step then says so from its own parent (`foldNodeSentenceStep`).
   */
  repeatEarlier?: RepeatEarlierRange | null;
  /** The state the step folds from: its frame is the sentence's. */
  parent: FoldStateFrame | null;
  /** The state it lands. */
  child: FoldStateFrame | null;
  /**
   * What the fold did: its line and moving side, in the parent's model frame
   * — a plain fold's report, or a compound fold's (a reverse fold's tip side)
   * — and whether a plain fold only unfolded (`foldedLineOf`).
   */
  report: FoldedLine | null;
  /**
   * A squash that folded several pockets on one lower layer together: how
   * many (`squashPocketsOf`). Absent or null for any other step.
   */
  pockets?: number | null;
  /**
   * A 3D fold's report (`FoldStepLanded.spatial`): the hinges it turned,
   * each crease's angle before and after, which say how a fold that stands
   * changed. Absent or null for any other step, or while unknown.
   */
  spatial?: Pick<FoldSpatialFoldReport, 'hinges'> | null;
  /**
   * The state the step folds from, when it is 3D: which side of each face
   * its default view shows (`foldPlacedSides`), which a 3D step's letter is
   * read by. A flat parent's is read off `parent`. Absent or null while
   * unknown, when the stored letter is said.
   */
  placedParent?: FoldPlacedSides | null;
}

/** How close a point is to a corner or a side, in sheet units, to be named as one. */
const NAME_TOLERANCE = 1e-5;

/** How close the folded area is to half, relatively, for "in half". */
const HALF_TOLERANCE = 1e-4;

/**
 * A stored step, or one this build cannot read (locked), as its sentence
 * reads it. A Repeat whose range does not end at its parent is said to repeat
 * earlier steps, numbered where the context knows them.
 */
export function foldNodeSentenceStep(
  node: FoldStepNode,
  context: FoldSentenceContext
): FoldSentenceStep {
  if (isLockedStep(node)) return { op: 'unknown' };
  const earlier =
    node.op.kind === 'repeat' && node.op.source.last !== node.parent
      ? (context.repeatEarlier ?? { first: null, last: null })
      : null;
  return foldSentenceStepOf(node.op, { ...context, repeatEarlier: earlier });
}

/**
 * Where a Repeat's range lies, read off the path it is on: its ends' step
 * numbers when it ends before `parent`, the step it is added after (null for
 * the sheet); null when it ends there, or the op is no Repeat.
 */
export function repeatEarlierOf(
  op: FoldEngineOp | null | undefined,
  parent: string | null,
  entries: readonly { id: string | null; number: number | null }[]
): RepeatEarlierRange | null {
  if (op?.kind !== 'repeat' || op.source.last === parent) return null;
  const number = (id: string) => entries.find((entry) => entry.id === id)?.number ?? null;
  return { first: number(op.source.first), last: number(op.source.last) };
}

/**
 * The number of the step an Unfold to… goes back to, read off the path it is
 * on: 0 for the sheet, null for any other op.
 */
export function returnStepOf(
  op: FoldEngineOp | null | undefined,
  entries: readonly { id: string | null; number: number | null }[]
): number | null {
  if (op?.kind !== 'unfold-to') return null;
  return entries.find((entry) => entry.id === op.target)?.number ?? null;
}

/**
 * The step at `index` of a path as its sentence reads it, from what the
 * session said of it and the pictures either side of it. Every reader of a
 * whole path — the strip, a video of it — words its steps here, so they say
 * the same. The sheet, which no sentence is about, reads as unknown.
 */
export function foldEntrySentenceStep(
  entries: readonly FoldPathEntry[],
  index: number,
  pictures: Pick<FoldSentenceContext, 'parent' | 'child' | 'placedParent'>
): FoldSentenceStep {
  const entry = entries[index];
  if (!entry?.node) return { op: 'unknown' };
  const { node, session } = entry;
  return foldNodeSentenceStep(node, {
    ...pictures,
    returnStep: returnStepOf(node.op, entries),
    repeatEarlier: repeatEarlierOf(node.op, node.parent, entries),
    report: foldedLineOf(session),
    pockets: squashPocketsOf(session),
    spatial: session.spatial ?? null,
  });
}

/** An op — stored, or one a tool is previewing — as its sentence reads it. */
export function foldSentenceStepOf(
  op: FoldEngineOp,
  context: FoldSentenceContext
): FoldSentenceStep {
  switch (op.kind) {
    case 'valley':
    case 'mountain': {
      // A 3D step's letter, stored on the paper (D4), as the step's picture shows that paper.
      const direction = seenLetter(op.kind, op.on, context);
      if (op.landing?.kind === 'against')
        return {
          op: 'fold',
          direction,
          line: sentenceLine(op.line, null, context),
          scope: scopeOf(op.seed),
          inserted: true,
        };
      // A fold along a bend that laid its flap flat, as the tools store one (plan D3): an unfold.
      if (context.report?.unfolds) return { op: 'unfold', direction, scope: scopeOf(op.seed) };
      const angle = sentenceAngle(op, context.spatial ?? null);
      // A fold that stands, set to 0°: the unfold it is.
      if (angle === 'unfold') return { op: 'unfold', direction, scope: scopeOf(op.seed) };
      return {
        op: 'fold',
        direction,
        line: sentenceLine(op.line, op.seed, context),
        scope: scopeOf(op.seed),
        ...(angle ? { angle } : {}),
      };
    }
    case 'precrease':
      return {
        op: 'precrease',
        direction: seenLetter(op.direction, op.on, context),
        line: sentenceLine(op.line, op.seed, context),
        // Layers chosen one by one, each named by a point on it: as many layers as points.
        scope:
          op.layers === 'chosen' && op.seed.scope === 'flaps'
            ? { kind: 'layers', layers: op.seed.at.length }
            : scopeOf(op.seed),
        ...(op.extent ? { extent: sentenceExtent(op.extent, context.parent) } : {}),
      };
    case 'refold':
      // A precrease folded again: a fold along a crease that is there.
      return {
        op: 'fold',
        direction: op.direction,
        line: { via: 'crease' },
        scope: scopeOf(op.seed),
      };
    case 'unfold':
      return { op: 'unfold', direction: op.direction, scope: scopeOf(op.seed) };
    case 'turn':
    case 'rotate':
      return { op: 'turn', turn: turnKindOf(op) };
    case 'rotate-3d': {
      // A 3D turn that is a 2D turn reads as that turn; any other names its parts (`stepSentenceTurn3d`).
      const turn = foldTurn3dKind(op.turn);
      return turn ? { op: 'turn', turn } : { op: 'turn-3d', turn: op.turn };
    }
    case 'repeat':
      return {
        op: 'repeat',
        count: op.steps.length,
        ...(op.side === 'behind' ? { behind: true } : {}),
        ...(context.repeatEarlier ? { earlier: context.repeatEarlier } : {}),
      };
    case 'unfold-to':
      return {
        op: 'unfold-to',
        sheet: op.target === null,
        number: context.returnStep ?? undefined,
      };
    case 'cp-jump':
      return { op: 'cp-jump', ...(op.source ? { collapse: true } : {}) };
    case 'adjust-order':
      return { op: 'adjust-order' };
    case 'collapse': {
      const does = collapseEffect(op);
      if (does !== 'folds') return { op: 'collapse', does };
      return {
        op: 'collapse',
        ...(op.newCreases?.length || op.newMarks?.length ? { adding: true } : {}),
      };
    }
    // Compound folds (plan D4), one block per family.
    case 'inside-reverse':
    case 'outside-reverse':
      return {
        op: 'reverse',
        kind: op.kind === 'inside-reverse' ? 'inside' : 'outside',
        // Never "in half": a reverse fold reflects only its tip.
        line: sentenceLine(op.line, null, context),
        scope: scopeOf(op.seed),
      };
    case 'pleat':
      return {
        op: 'pleat',
        line: sentenceLine(op.line, null, context),
        second: sentenceLine(op.second, null, context),
        scope: scopeOf(op.seed),
        ...(op.end ? { end: op.end } : {}),
      };
    case 'crimp':
      return {
        op: 'crimp',
        crimp: op.crimp,
        // Never "in half", as a reverse fold is not: its tip turns at ℓ1.
        line: sentenceLine(op.line, null, context),
        // A step stores one root, its first line's: the second is drawn, or a crease.
        second: op.second.via === 'crease' ? 'crease' : 'free',
        // Its tip is its first line's, anchored as a reverse fold's is.
        scope: scopeOf(op.seed),
      };
    case 'tuck':
      // Never "in half" either: what moves is the flap, tucked away.
      return { op: 'tuck', direction: op.direction, line: sentenceLine(op.line, null, context) };
    case 'squash':
      if (op.hinge)
        return {
          op: 'vertex',
          fold: 'squash',
          direction: op.direction,
          form: { squashHinge: 'line' },
        };
      // Pockets on one lower layer, folded together: only the engine's report says so.
      return {
        op: 'vertex',
        fold: 'squash',
        direction: op.direction,
        ...(context.pockets ? { form: { squashPockets: true as const } } : {}),
      };
    case 'rabbit-ear':
      return { op: 'vertex', fold: op.kind, direction: op.direction };
    // How a petal fold named its hinge, and a swivel its form.
    case 'petal':
      return {
        op: 'vertex',
        fold: 'petal',
        direction: op.direction,
        form: { hinge: 'ends' in op ? 'points' : 'crease' },
      };
    case 'swivel':
      // By its valley and mountain, the swivel folds the viewer's way: its letters are theirs.
      if ('via' in op && op.via === 'valley-mountain') {
        return {
          op: 'vertex',
          fold: 'swivel',
          direction: 'valley',
          form: {
            swivel: 'valley-mountain',
            ...(op.swivel === 'inside' ? { inside: true as const } : {}),
            ...(op.otherEnd ? { pair: true as const } : {}),
            ...(op.valleyOn === 'behind' || op.otherEnd?.valleyOn === 'behind'
              ? { valleyBehind: true as const }
              : {}),
          },
        };
      }
      return {
        op: 'vertex',
        fold: 'swivel',
        direction: op.direction,
        form: !('via' in op)
          ? { swivel: 'rays' }
          : 'fold' in op
            ? {
                swivel: 'fold',
                target: op.target.via,
                ...(op.swivel === 'inside' ? { inside: true as const } : {}),
              }
            : { swivel: 'edge', target: op.target.via, ridge: op.ridge ? 'end' : 'foot' },
      };
    case 'open-sink':
    case 'closed-sink':
    case 'unsink':
      return {
        op: 'sink',
        kind: SINK_KINDS[op.kind],
        line: sentenceLine(op.line, op.seed, context),
      };
  }
}

/** A sink op's kind, as its sentence reads it. */
const SINK_KINDS = { 'open-sink': 'open', 'closed-sink': 'closed', unsink: 'unsink' } as const;

/** A hinge's angles are in Edit's units, 1e-7° (`FoldHinge`). */
const UNITS_PER_DEGREE = 1e7;
/** Below this an angle is 0° or 180°: Edit's unit, so anything this close is flat. */
const FLAT_DEGREES = 1e-6;

/**
 * The letter a 3D step's words say: its stored letter, read on the front of
 * the face at `on` (D4), as the step's picture shows that face — the
 * parent's, in its view or at its default view (`foldSeenSides`). The stored
 * letter where the picture shows the face's front or the side is not known;
 * the other where it shows its back. A step with no `on` stored its letter
 * as seen already.
 */
function seenLetter(
  letter: FoldDirection,
  on: SheetPoint | undefined,
  context: FoldSentenceContext
): FoldDirection {
  if (!on) return letter;
  const side = context.parent
    ? flatSeenSide(context.parent, on)
    : context.placedParent
      ? placedSeenSide(context.placedParent, on)
      : null;
  if (side !== 'back') return letter;
  return letter === 'valley' ? 'mountain' : 'valley';
}

/**
 * How far a valley or mountain fold of a 3D step goes, as its words say it
 * (`implementation-plans/fold-3d-folds.md` §4): null for a fold folded flat
 * as every fold before 3D folds was (no angle, no reference face).
 *
 * - Along a line, the angle is the turn (D3), the angle a fresh crease ends
 *   at: short of 180° a new fold stops part way (`partial`).
 * - Along a crease, it is the angle that crease ends at, which the step's
 *   report (`hinges`) gives with the angle before. A crease that stood, or
 *   was folded flat, is changed: folded further, opened, swung over through
 *   open to its other side, or folded flat. One that lay open (a precrease)
 *   is a new fold, as along a line. Set to 0° it is an unfold. Without the
 *   report, the op alone: a new fold.
 */
function sentenceAngle(
  op: {
    kind: 'valley' | 'mountain';
    line: FoldEngineLine | FoldLineInput;
    angle?: number;
    on?: SheetPoint;
  },
  spatial: Pick<FoldSpatialFoldReport, 'hinges'> | null
): FoldSentenceAngle | 'unfold' | null {
  if (op.angle === undefined && op.on === undefined) return null;
  const target = op.angle ?? 180;
  const newFold = (degrees: number): FoldSentenceAngle =>
    degrees < 180 - FLAT_DEGREES
      ? { change: 'partial', degrees }
      : { change: 'none', degrees: 180 };
  if (op.line.via !== 'crease' || op.angle === undefined) return newFold(target);
  if (target <= FLAT_DEGREES) return 'unfold';
  const hinges = spatial?.hinges ?? [];
  const hinge =
    hinges.find(
      (each) => Math.abs(Math.abs(each.to / UNITS_PER_DEGREE) - target) <= FLAT_DEGREES
    ) ?? hinges[0];
  if (!hinge) return newFold(target);
  const from = hinge.from / UNITS_PER_DEGREE;
  const to = hinge.to / UNITS_PER_DEGREE;
  const degrees = Math.abs(to);
  if (degrees <= FLAT_DEGREES) return 'unfold';
  if (Math.abs(from) <= FLAT_DEGREES) return newFold(degrees);
  if (Math.sign(from) !== Math.sign(to)) return { change: 'over', degrees };
  if (degrees >= 180 - FLAT_DEGREES)
    return Math.abs(from) >= 180 - FLAT_DEGREES
      ? { change: 'none', degrees: 180 }
      : { change: 'flat', degrees: 180 };
  if (Math.abs(degrees - Math.abs(from)) <= FLAT_DEGREES) return { change: 'none', degrees };
  return { change: degrees > Math.abs(from) ? 'further' : 'open', degrees };
}

/** A partial precrease's points, named as an axiom's inputs are, in the parent's frame. */
function sentenceExtent(
  extent: FoldPrecreaseExtent,
  parent: FoldStateFrame | null
): FoldSentenceExtent {
  return extent.kind === 'pinch'
    ? { kind: 'pinch', at: referenceOf(extent.at, parent) }
    : {
        kind: 'segment',
        from: referenceOf(extent.from, parent),
        to: referenceOf(extent.to, parent),
      };
}

/** Which layers a seed takes (plan D18's `layer_scope`). */
function scopeOf(seed: FoldSeed): FoldLayerScope {
  switch (seed.scope) {
    case 'all':
      return { kind: 'all' };
    case 'depth':
      return { kind: 'depth', layers: seed.layers };
    case 'flaps':
      return { kind: 'flaps', flaps: seed.at.length };
  }
}

/** How the line was found; `seed` says whether the fold may be "in half", null that it never is. */
function sentenceLine(
  line: FoldEngineLine | FoldLineInput,
  seed: FoldSeed | null,
  context: FoldSentenceContext
): FoldSentenceLine {
  switch (line.via) {
    // A line a tool gives in the model frame is one the user placed: free.
    case 'free':
    case 'model':
      return { via: 'free' };
    case 'crease':
      return { via: 'crease' };
    case 'axiom': {
      const moving = movingInputs(line.inputs, context);
      const inHalf =
        seed?.scope === 'all' && (line.axiom === 2 || line.axiom === 3) && foldsInHalf(context);
      return {
        via: 'axiom',
        axiom: line.axiom,
        inputs: line.inputs.map((input) => referenceOf(input, context.parent)),
        ...(moving.length > 0 ? { moving } : {}),
        ...(inHalf ? { inHalf: true } : {}),
      };
    }
  }
}

/** The sheet point an input stands at: a point's own, a line's middle. */
export function anchorOf(input: FoldRef): SheetPoint {
  return input.kind === 'edge'
    ? [(input.a[0] + input.b[0]) / 2, (input.a[1] + input.b[1]) / 2]
    : input.at;
}

/** The indices of the inputs on the side the fold moved; none while the engine has not said. */
export function movingInputs(
  inputs: readonly FoldRef[],
  { parent, report }: FoldSentenceContext
): number[] {
  if (!parent || !report) return [];
  const { n, d } = report.line;
  const sign = report.side === 'positive' ? 1 : -1;
  const moving: number[] = [];
  inputs.forEach((input, index) => {
    const screen = sheetToScene(parent, anchorOf(input));
    const model = screen && sceneToModel(parent, screen);
    if (model && sign * (n[0] * model[0] + n[1] * model[1] - d) > NAME_TOLERANCE)
      moving.push(index);
  });
  return moving;
}

/** The folded silhouette is half the one folded. */
export function foldsInHalf({ parent, child }: FoldSentenceContext): boolean {
  if (!parent || !child || !(parent.area > 0)) return false;
  return Math.abs(child.area - parent.area / 2) <= HALF_TOLERANCE * parent.area;
}

/** An input as a sentence names it, in the parent's frame. */
export function referenceOf(input: FoldRef, parent: FoldStateFrame | null): FoldSentenceReference {
  const fallback: FoldSentenceReference =
    input.kind === 'edge' ? { kind: 'line' } : { kind: 'point' };
  // A mark is the author's, named by its letter wherever it lies.
  if (!parent?.rectangular || input.kind === 'mark') return fallback;
  if (input.kind === 'point') {
    const at = sheetToScene(parent, input.at);
    const corner = at && cornerAt(parent, at);
    return corner ? { kind: 'corner', corner } : fallback;
  }
  const a = sheetToScene(parent, input.a);
  const b = sheetToScene(parent, input.b);
  if (!a || !b) return fallback;
  const [ends, other] = [cornerAt(parent, a), cornerAt(parent, b)];
  if (!ends || !other) return fallback;
  const side = sideJoining(ends, other);
  if (side) return { kind: 'edge', side };
  const diagonal = diagonalJoining(ends, other);
  return diagonal ? { kind: 'diagonal', diagonal } : fallback;
}

/** The silhouette's corner at a scene point, by compass (y-up), if it is one. */
function cornerAt(
  { bounds }: FoldStateFrame,
  [x, y]: readonly [number, number]
): SheetCorner | null {
  const near = (a: number, b: number) => Math.abs(a - b) <= NAME_TOLERANCE;
  const column = near(x, bounds.minX) ? 'w' : near(x, bounds.maxX) ? 'e' : null;
  const row = near(y, bounds.minY) ? 's' : near(y, bounds.maxY) ? 'n' : null;
  return column && row ? (`${row}${column}` as SheetCorner) : null;
}

/** The side two corners make, when they share one. */
function sideJoining(a: SheetCorner, b: SheetCorner): SheetSide | null {
  if (a === b) return null;
  if (a[0] === b[0]) return a[0] === 's' ? 'bottom' : 'top';
  if (a[1] === b[1]) return a[1] === 'w' ? 'left' : 'right';
  return null;
}

/** The diagonal two opposite corners make. */
function diagonalJoining(a: SheetCorner, b: SheetCorner): SheetDiagonal | null {
  const pair = [a, b].sort().join('_');
  if (pair === 'ne_sw') return 'sw_ne';
  if (pair === 'nw_se') return 'nw_se';
  return null;
}
