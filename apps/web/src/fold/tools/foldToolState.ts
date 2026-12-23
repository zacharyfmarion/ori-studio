/**
 * The Fold tools' interaction state (plan D13, D14): the tool in hand, the
 * line mode, the references clicked so far, and every choice made while a
 * fold is previewed — the root, the moving side, what moves, the fixes taken.
 *
 * Interaction state, not the document: nothing here is saved or undone, and a
 * commit, a cancel or a move to another step lets it go. Module state in a
 * vanilla store, as Simulate's tool state is, because the keyboard executor
 * and the canvas read and write it from callbacks that must not re-subscribe;
 * React reads it through {@link useFoldTools}.
 *
 * The clicks are counted by the surface-agnostic reducer the registry hands
 * out (`createStepSequenceTool` through `createToolRuntime`); this holds what
 * each click picked, which the reducer, counting points, has no word for.
 */
import { createStore, type StoreApi } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { createToolRuntime, type ToolRuntime } from '../../cp-workspace/tools/runtime';
import type { Point } from '../../lib/geometry';
import { sameTurnRotation, type TurnRotation } from '../../lib/steps/turn';
import type { OristudioCpRatioExpression } from '../../lib/oristudioCpToolSettings';
import { ratioExpressionFromHalves } from '../../lib/oristudioCpToolSettings';
import type { FoldPick, FoldPointPick } from '../canvas/foldPicking';
import {
  FOLD_COLLAPSE_NO_HISTORY,
  FOLD_COLLAPSE_UNUSED,
  collapseEdited,
  collapseRedone,
  collapseUndone,
  sameCollapseHold,
  type FoldCollapseCreaseEdit,
  type FoldCollapseEdit,
  type FoldCollapseHistory,
  type FoldCollapseMode,
  type FoldCollapseStart,
  type FoldCollapseUse,
} from '../creaseCollapse/creaseCollapseHistory';
import type { FoldCollapseLineRefusal } from '../creaseCollapse/creaseCollapseNewCrease';
import type { FoldCollapsePick } from '../creaseCollapse/creaseCollapsePicks';
import {
  FOLD_COLLAPSE_FLAT,
  type FoldCollapseNewLine,
} from '../creaseCollapse/creaseCollapseStretches';
import {
  FOLD_MARK_MAX_PARTS,
  canonicalFoldAngle,
  type FoldChoices,
  type FoldCollapseTo,
  type FoldDirection,
  type FoldLocatedLine,
  type FoldModelLine,
  type FoldModelDirection,
  type FoldOp,
  type FoldRepeatOp,
  type FoldReturnOp,
  type FoldSwivelKind,
  type FoldSwivelValleyOn,
  type SheetPoint,
} from '../document/foldSequenceDocument';
import type { FoldReverseKind } from '../engine/foldEngineReverseWire';
import type { FoldSwivelShared } from '../engine/foldEngineSquashWire';
import type { FoldFlap } from '../engine/foldEngineWire';
import {
  isLineTool,
  isOneStepTool,
  locatesLine,
  type FoldLineBy,
  type FoldLineModeId,
  type FoldSecondLineModeId,
  type FoldToolId,
} from './foldToolCatalog';
import { sameFlap } from './crossSection';
import { lineModeInput, locateEngine, toolInput, type FoldInputModel } from './foldToolRegistry';
import { extentClicks, type FoldExtentMode } from './precrease/precreaseExtent';
import { FOLD_ROTATION_DEFAULT } from './rotate/rotateTool';
import {
  FOLD_SWIVEL_INPUT_DEFAULT,
  SWIVEL_TARGET_FROM,
  type FoldSquashHinge,
  type FoldSwivelInput,
} from './vertex/vertexInputs';

/** Wrap without adding two potentially MAX_SAFE_INTEGER-sized indices. */
function wrappedOpening(index: number, delta: number, count: number): number {
  const at = index % count;
  const offset = delta % count;
  return offset >= 0
    ? at >= count - offset
      ? at - (count - offset)
      : at + offset
    : at < -offset
      ? count + (at + offset)
      : at + offset;
}

/**
 * What a fold takes along with the moving side (D6's seed, before it names
 * sheet points): the top flap at the line, which is where a fold starts;
 * every layer; the flaps picked — as the engine named them, so a new section
 * of the same line finds them again — or the stack at a point of the folded
 * pane, at the depth a repeated click went down to.
 *
 * `top` names no flap: which flap is on top is the cross-section's to say,
 * and the section is the line's and the side's. It is resolved where the
 * section is known (`tools/topFlapSeed`, `useFoldLineSection`), before any
 * step is built, so no step is ever built with it. For a reverse fold it
 * instead resolves to every layer, the material named by an Axiom 2
 * moving point picked in either pane (`reverseMaterialSeed`), or every layer on
 * the stretch of a free or Axiom 1 line drawn between its picks
 * (`reverseSegmentSeed`).
 *
 * A precrease may instead choose layers (`layers`): the rows of the section
 * picked, each as the engine named it, which a precrease through chosen
 * layers creases alone (`tools/precrease/precreaseLayers`). So does a depth
 * picked for a precrease; its default, the top flap, stays the carried one.
 */
export type FoldToolSeed =
  | { scope: 'top' }
  | { scope: 'all' }
  | { scope: 'flaps'; flaps: readonly FoldFlap[] }
  | { scope: 'depth'; at: SheetPoint; scene: Point; choice: number }
  | { scope: 'layers'; layers: readonly FoldLayer[] };

/**
 * A layer at the line, as the section names it (`FoldCrossSectionRow`): its
 * faces, so a new section of the same line finds it again, and the sheet
 * point a step names it by.
 */
export interface FoldLayer {
  faces: readonly number[];
  witness: SheetPoint;
}

/** A seed a step can be built with: the default resolved to named flaps, or every layer. */
export type FoldResolvedSeed = Exclude<FoldToolSeed, { scope: 'top' }>;

/**
 * The default seed (owner request, 2026-10-13): the topmost flap at the
 * line, as the front shows it, not every layer. A fold that takes a whole
 * point takes every layer of it instead (`seedForTool`).
 */
export const FOLD_TOP_FLAP: FoldToolSeed = { scope: 'top' };

/** Every layer on the moving side. */
export const FOLD_EVERY_LAYER: FoldResolvedSeed = { scope: 'all' };

/** A fold a refusal's fix offers, folded in place of the one the picks locate until they change. */
export interface FoldToolOverride {
  op: FoldOp;
  choices?: FoldChoices;
  /**
   * A valley's or mountain's line taken from a fix (a near miss's landmark
   * line): `op` is stored at the Fold angle row's default, and the row's
   * angle is applied to it as to the picks' own fold
   * (`foldLineOpAtAngle`) — about this line in the scene, this side moving.
   */
  angled?: { sceneLine: FoldModelLine; movingSign: 1 | -1 };
}

/** How a Divide-line mark divides its segment (D6), as the window edits it. */
export interface FoldDivideSettings {
  mode: 'count' | 'ratio';
  parts: number;
  ratio: OristudioCpRatioExpression;
}

export const FOLD_DIVIDE_DEFAULT: FoldDivideSettings = {
  mode: 'count',
  parts: 2,
  ratio: ratioExpressionFromHalves({ a: 1, b: 0, c: 0 }, { a: 1, b: 0, c: 0 }),
};

/**
 * A compound fold's choices while it is previewed, one block per family: the
 * reverse fold's kind (`tools/reverse`), and the opening and the order taken
 * among those the engine lists — by index, as the axiom's root is: what the
 * step stores is the result each names (plan D6), never the index.
 */
export interface FoldCompoundToolChoices {
  /**
   * The kind the folder chose — a reverse fold's, or a crimp's, two reverse
   * folds of one kind — null while the tool takes the one that lands
   * (inside when both do).
   */
  reverseKind: FoldReverseKind | null;
  /** The way the flaps open, by index into the ways the engine lists. */
  opening: number;
  /** The layer order, by index into the orders the engine lists for the kind (a vertex fold's, for its op). */
  order: number;
  /**
   * The tuck's layer to tuck against (`tools/tuck`), by the face the engine
   * names it by; null takes the first listed. A face rather than an index,
   * so a fix naming one picks it, and a new seed that keeps it listed keeps
   * it chosen.
   */
  tuckTarget: number | null;
  /** Additional stationary targets, reset when the fold geometry changes. */
  tuckPinned?: readonly number[];
  // The vertex folds (`tools/vertex`): each a choice of what the engine
  // lists, by index, or of where the folder points, as a direction.
  /** Where a squash's spine lands: a direction from its vertex in the parent's model frame; null for the hinge line. */
  squashTarget: FoldModelDirection | null;
  /**
   * Where a squash of a flap whose walls are several plies opens: how many
   * of its layers at the flap point lie above the opening (`FoldSquashOp`'s
   * `opening`); null or absent for between its walls.
   */
  squashOpening?: number | null;
  /** A rabbit ear's or a swivel's fourth ray, by index into the candidates; null for the first that lands. */
  emergent: number | null;
  /** How many layers at a fan's center its creases cut, from the side the direction names; null for every one. */
  fanLayers: number | null;
  /**
   * The kind the folder chose for a swivel on a folded edge — its strip on
   * top, or tucked between the two layers — null for open, the kind asked
   * until another is chosen. Never changed for the folder: a kind that does
   * not land is refused, and the window offers the other.
   */
  swivelKind: FoldSwivelKind | null;
  /**
   * The layer the folder chose for a swivel's valley, where it reads two
   * ways — the one that faces them, or the one behind — null for the one the
   * points it was picked by name. A new locate starts it again: it is the
   * reading of the lines picked.
   */
  swivelValleyOn: FoldSwivelValleyOn | null;
  /** A closed sink's pocket, by index into the pockets the engine lists for the point (`tools/sink`). */
  pocket: number;
}

/**
 * A saved step its tool rebuilds in place, from the step's parent (the Step
 * pane's Rebuild unfold, and Update from source steps): its id, its parent,
 * and the op it held when the rebuild began, which the store checks it still
 * holds before replacing it.
 */
export type FoldToolRebuild =
  | { tool: 'unfold-to'; id: string; parent: string | null; expected: FoldReturnOp }
  | { tool: 'repeat'; id: string; parent: string | null; expected: FoldRepeatOp };

export const FOLD_COMPOUND_CHOICES_INITIAL: FoldCompoundToolChoices = {
  reverseKind: null,
  opening: 0,
  order: 0,
  tuckTarget: null,
  tuckPinned: [],
  squashTarget: null,
  squashOpening: null,
  emergent: null,
  fanLayers: null,
  swivelKind: null,
  swivelValleyOn: null,
  pocket: 0,
};

export interface FoldToolState {
  tool: FoldToolId;
  /**
   * The letter in hand before the first pick of a fold that stands took up
   * the crease's own (`pick`'s `letter`; `implementation-plans/fold-3d-folds.md`,
   * "Changing a fold that stands"): what the next locate gives back — after
   * a commit, on Escape, in another line mode ({@link located}) — and what a
   * tool held for one step resumes. Absent while the folder's own letter is
   * in hand; Valley and Mountain keep it between them, any other tool lets it go.
   */
  chosenLetter?: 'valley' | 'mountain';
  lineMode: FoldLineModeId;
  /** Optional point snapping for free-line endpoints; retained between folds. */
  freeLineSnap: boolean;
  /** The references clicked so far, in click order. */
  picks: readonly FoldPick[];
  /** The axiom root chosen, by index into the candidates the engine gave for the picks. */
  root: number;
  /** Independent axiom choice for the valley line of a pleat. */
  secondRoot?: number;
  /** The moving side is the other one from the default. */
  swapped: boolean;
  seed: FoldToolSeed;
  /** The way a precrease folds before it unfolds. */
  precreaseDirection: FoldDirection;
  /**
   * How much of its line a precrease creases (`tools/precrease`): the whole
   * line, a segment or a pinch. Kept from one precrease to the next, as the
   * line mode is.
   */
  extent: FoldExtentMode;
  /**
   * The points clicked along the located line for a segment's ends or a
   * pinch's centre, in click order: let go with the line, as the picks are.
   */
  extentPicks: readonly FoldPointPick[];
  // The crimp's and the tuck's settings, which stay chosen as the line mode
  // does: from one fold to the next.
  /** How a crimp's second line is located, after its first. */
  secondLineMode: FoldSecondLineModeId;
  /** A tuck's direction as the viewer sees it: a valley goes under its target, a mountain over it. */
  tuckDirection: FoldDirection;
  /** The way a vertex fold folds, as the viewer sees it: kept from fold to fold, as a precrease's is. */
  vertexDirection: FoldDirection;
  /**
   * How a petal fold's hinge is named — a crease already there, or its two
   * ends, which the fold creases — and a swivel's target line: a crease or an
   * edge, or two points. Each kept from fold to fold, as the line mode is.
   */
  petalHinge: FoldLineBy;
  swivelTarget: FoldLineBy;
  /** How a swivel is constructed: by its edge onto a line, or by its valley and mountain. Kept from fold to fold. */
  swivelInput: FoldSwivelInput;
  /** A squash's hinge: the folded edge it infers, or a line drawn with the line modes. Kept from fold to fold. */
  squashHinge?: FoldSquashHinge;
  /**
   * The line a construction takes before its picks go on, once taken: the
   * line as it was located, and on the folded pane. A swivel by its valley
   * and mountain's valley, its picks then locating the mountain; a squash's
   * drawn hinge, its pick then the flap's end.
   */
  takenLine?: FoldTakenLine;
  /**
   * A swivel by its valley and mountain whose other end is being located
   * (`FoldSwivelOtherEnd`): the first swivel's two lines, taken, which of its
   * creases the second shares, and that crease's line on the folded pane,
   * where the second's lines meet. The shared valley is the other end's
   * valley taken (`takenLine`); a shared mountain is its mountain, and only
   * its valley is located.
   */
  otherEnd?: FoldSwivelOtherEndTaken;
  /**
   * The refused line whose last click this line's took the place of
   * (`FoldTools.retake`), by its key (`foldToolLineKey`): its refusal stays
   * on screen until this line's own answer replaces it. Not part of the key.
   */
  retakeOf?: string;
  override: FoldToolOverride | null;
  /**
   * A valley's or mountain's fold angle in degrees, as the Fold angle row set
   * it (`implementation-plans/fold-3d-folds.md`, "Setting the angle"): how far
   * a fold along a line turns its paper, or the angle a crease is set to;
   * null for the default, today's fold. One-shot: let go with the line, after
   * a commit and on Escape, so a forgotten angle never makes the next fold 3D;
   * kept from Valley to Mountain, which fold the same line.
   */
  angle: number | null;
  /** Which part of the row set `angle` — the slider, or the exact field — for analytics; null with the default. Asks for nothing. */
  angleInput: 'slider' | 'typed' | null;
  divide: FoldDivideSettings;
  /** The flap the pointer is over in the layer picker or the chips, which the canvas lights. */
  hoveredFlap: number | null;
  /**
   * A precrease's: the row the pointer is over in the layer picker, an index
   * into the section's rows, whose pick the canvas lights and the window
   * explains (`precrease/precreaseLayers`).
   */
  hoveredLayer: number | null;
  compound: FoldCompoundToolChoices;
  // The Rotate tool's (`tools/rotate`).
  /** How far and which way Rotate turns the model: kept from one rotation to the next, as the line mode is. */
  rotation: TurnRotation;
  /**
   * The tool Rotate, Unfold to step or Repeat was taken up from: what adding
   * its step, or Escape, puts back in hand.
   */
  resume: FoldToolId;
  // The sequence tools' (`fold/return`, `fold/repeat`), each kept while it is valid.
  /**
   * Unfold to step's target, an earlier entry of the path by id (null for the
   * flat sheet); null for the default, the entry before the step on screen.
   * Let go each time the tool is taken up.
   */
  unfoldTarget: { id: string | null } | null;
  /**
   * Repeat's range start, by id; null for the default (`repeatRange`): the
   * step on screen, a range of one, or the range a Repeat on screen
   * repeated. Let go each time the tool is taken up.
   */
  repeatFirst: string | null;
  /**
   * Repeat's range end, by id: the start, once one is chosen, until a later
   * end is; null for the default. The repeat is added after the step on
   * screen wherever the range ends, so a range repeated once can be repeated
   * again across another axis. Let go each time the tool is taken up.
   */
  repeatLast: string | null;
  /**
   * The symmetry axis the folder last chose or drew, by its sheet line:
   * Repeat's axis whenever it is one of the range's verified axes. Kept for
   * the session, never saved.
   */
  repeatAxis: FoldModelLine | null;
  /** Where that axis came from: offered and taken (`listed`), or drawn on a pane — what analytics says of a repeat. */
  repeatAxisSource: 'listed' | 'drawn_cp' | 'drawn_folded';
  /** Repeat saves a step per operation instead of one numbered step: kept from one repeat to the next. */
  repeatIndividual: boolean;
  /** A saved step its tool is rebuilding in place; null while the tool adds a step. */
  rebuild: FoldToolRebuild | null;
  // Collapse's (`fold/creaseCollapse`).
  /** The letter a click sets a crease to: kept from one Collapse to the next. */
  collapseTo: FoldCollapseTo;
  /**
   * How far a click folds the creases it sets, in degrees, as the Fold angle
   * row set it (`implementation-plans/fold-collapse-fold-angles.md`, D1–D3):
   * 180 folds them flat, as a Collapse always did; short of that the Collapse
   * lands 3D. Valley and Mountain take it, Auxiliary none. One-shot, as a
   * fold's angle is: back to 180 once the Collapse is committed or cleared, so
   * a forgotten angle never makes the next Collapse 3D; kept from one letter
   * to the next.
   */
  collapseAngle: number;
  /** Whether a click sets a crease the paper has or draws a new one: kept from one Collapse to the next. */
  collapseMode: FoldCollapseMode;
  /** Crease through all layers: kept from one Collapse to the next. */
  collapseThroughAll: boolean;
  /** The creases set so far, on the step on screen; let go as every pick is. */
  collapsePicks: readonly FoldCollapsePick[];
  /** The new lines drawn so far, on the sheet; let go with the picks. */
  collapseLines: readonly FoldCollapseNewLine[];
  /** A new line's start, while its end is placed; null for none. */
  collapseStart: FoldCollapseStart | null;
  /** Collapse's own Undo and Redo (`creaseCollapseHistory`): each click or line that changed what it holds. */
  collapseHistory: FoldCollapseHistory;
  /** Why the last line drawn was refused, until the next click, line or setting; null for none. */
  collapseRefused: FoldCollapseLineRefusal | null;
  /** How what Collapse holds was made, for analytics: Crease through all layers, and the panes drawn on. */
  collapseUse: FoldCollapseUse;
  /**
   * The point whose paper the Collapse holds still, in the sheet frame,
   * picked with the window's Hold still pin; null for the paper that leaves
   * the most of the sheet where it was (`implementation-plans/fold-collapse-hold-still.md`).
   * Part of every edit, so Undo and Redo bring it back with the creases; a
   * click or a line keeps it, and Esc lets it go with them.
   */
  collapseHold: SheetPoint | null;
  /** The Hold still pin is pressed: the next click on either pane picks the paper that holds still. */
  collapsePinning: boolean;
}

/** A line a construction took: as a step stores it, and on the folded pane. */
export type FoldTakenLine = FoldLocatedLine & {
  sceneLine: FoldModelLine;
  firstPick?: FoldPick;
  /** A free line's clicks on the sheet, which the line as stored does not keep (`Located.picked`). */
  picked?: readonly SheetPoint[];
};

/** Keep using the first plane and side after taking a line clears the click list. */
export function takenPlanePick(
  state: Pick<FoldToolState, 'takenLine' | 'otherEnd'>
): FoldPick | undefined {
  return state.otherEnd?.valley.firstPick ?? state.takenLine?.firstPick;
}

/** The first swivel of two made together, taken while the other end is located (`FoldToolState.otherEnd`). */
export interface FoldSwivelOtherEndTaken {
  valley: FoldTakenLine;
  mountain: FoldTakenLine;
  /** The layer the first swivel's valley is on, as it folds: the second's too where the valley is the crease they share. */
  valleyOn: FoldSwivelValleyOn;
  shared: FoldSwivelShared;
  /** The shared crease's line on the folded pane. */
  meetingLine: FoldModelLine;
}

/** The tools' state with the seed resolved (`useFoldLineSection`): what every step is built from. */
export type FoldSeededToolState = Omit<FoldToolState, 'seed'> & { seed: FoldResolvedSeed };

export const FOLD_TOOL_INITIAL: FoldToolState = {
  tool: 'valley',
  // The design opens on point to point, the first fold of most models.
  lineMode: 'axiom-2',
  freeLineSnap: true,
  picks: [],
  root: 0,
  swapped: false,
  seed: FOLD_TOP_FLAP,
  precreaseDirection: 'valley',
  extent: 'whole',
  extentPicks: [],
  secondLineMode: 'free',
  tuckDirection: 'valley',
  vertexDirection: 'valley',
  petalHinge: 'crease',
  swivelTarget: 'crease',
  swivelInput: FOLD_SWIVEL_INPUT_DEFAULT,
  override: null,
  angle: null,
  angleInput: null,
  divide: FOLD_DIVIDE_DEFAULT,
  hoveredFlap: null,
  hoveredLayer: null,
  compound: FOLD_COMPOUND_CHOICES_INITIAL,
  rotation: FOLD_ROTATION_DEFAULT,
  resume: 'valley',
  unfoldTarget: null,
  repeatFirst: null,
  repeatLast: null,
  repeatAxis: null,
  repeatAxisSource: 'listed',
  repeatIndividual: false,
  rebuild: null,
  collapseTo: 'valley',
  collapseAngle: FOLD_COLLAPSE_FLAT,
  collapseMode: 'existing',
  collapseThroughAll: false,
  collapsePicks: [],
  collapseLines: [],
  collapseStart: null,
  collapseHistory: FOLD_COLLAPSE_NO_HISTORY,
  collapseRefused: null,
  collapseUse: FOLD_COLLAPSE_UNUSED,
  collapseHold: null,
  collapsePinning: false,
};

/**
 * Everything Collapse holds let go, its history and the pin with it, and the
 * angle in hand back to flat (D3): the mode, the toggle and the letter stay.
 */
const COLLAPSE_LET_GO = {
  collapseAngle: FOLD_COLLAPSE_FLAT,
  collapsePicks: [],
  collapseLines: [],
  collapseStart: null,
  collapseHistory: FOLD_COLLAPSE_NO_HISTORY,
  collapseRefused: null,
  collapseUse: FOLD_COLLAPSE_UNUSED,
  collapseHold: null,
  collapsePinning: false,
} satisfies Partial<FoldToolState>;

/** What Collapse holds, as an edit brings it back (`creaseCollapseHistory`). */
function collapseHeld(state: FoldToolState): FoldCollapseEdit {
  return {
    picks: state.collapsePicks,
    lines: state.collapseLines,
    use: state.collapseUse,
    hold: state.collapseHold,
  };
}

/**
 * What a new locate starts from: the tool, the line mode, the extent and the
 * Divide settings stay. The tool is the folder's own letter again where a
 * fold that stands took up the crease's (`chosenLetter`).
 */
function located({ chosenLetter, ...state }: FoldToolState): FoldToolState {
  return {
    ...state,
    tool: chosenLetter ?? state.tool,
    picks: [],
    takenLine: undefined,
    otherEnd: undefined,
    retakeOf: undefined,
    extentPicks: [],
    root: 0,
    secondRoot: 0,
    swapped: false,
    seed: FOLD_TOP_FLAP,
    override: null,
    angle: null,
    angleInput: null,
    hoveredFlap: null,
    hoveredLayer: null,
    compound: FOLD_COMPOUND_CHOICES_INITIAL,
    ...COLLAPSE_LET_GO,
  };
}

/**
 * A swivel by its valley and mountain is asked for by its kind as well as
 * its lines, from the first pick (`vertexToolWindow`'s kind control): a new
 * locate — another line mode, the valley taken, Esc, the next fold — keeps
 * the kind chosen. A swivel by its edge chooses its kind once its picks are
 * in, so its locate starts the kind again with them.
 */
function keepAskedKind(state: FoldToolState, next: FoldToolState): FoldToolState {
  const { swivelKind } = state.compound;
  const asked = state.tool === 'swivel' && state.swivelInput === 'valley-mountain';
  return asked && swivelKind !== null
    ? { ...next, compound: { ...next.compound, swivelKind } }
    : next;
}

/** A new tip — another side, another seed, another root — opens, sinks and stacks anew: the kind stays chosen. */
function anotherTip(compound: FoldCompoundToolChoices): FoldCompoundToolChoices {
  return compound.opening === 0 &&
    compound.order === 0 &&
    compound.pocket === 0 &&
    !compound.tuckPinned?.length
    ? compound
    : { ...compound, opening: 0, order: 0, pocket: 0, tuckPinned: [] };
}

/** A sink with a kind, open or closed: the tools the sink window's kind control switches between. */
function isSinkKindTool(tool: FoldToolId): boolean {
  return tool === 'open-sink' || tool === 'closed-sink';
}

/**
 * The clicks the state's tool and line mode collect (a crimp's, its second
 * line's too; a petal fold's hinge and a swivel's target as they are named).
 */
export function foldToolInput(
  state: Pick<FoldToolState, 'tool' | 'lineMode'> &
    Partial<
      Pick<
        FoldToolState,
        | 'secondLineMode'
        | 'petalHinge'
        | 'swivelTarget'
        | 'swivelInput'
        | 'squashHinge'
        | 'takenLine'
      >
    >
): FoldInputModel | null {
  return toolInput(state.tool, state.lineMode, state.secondLineMode, {
    petalHinge: state.petalHinge ?? 'crease',
    swivelTarget: state.swivelTarget ?? 'crease',
    swivelInput: state.swivelInput ?? FOLD_SWIVEL_INPUT_DEFAULT,
    squashHinge: state.squashHinge ?? 'folded',
    lineTaken: state.takenLine !== undefined,
  });
}

/**
 * Whether the tool in hand locates a line of its own with the line modes,
 * taken before its picks go on (`takenLine`): a swivel by its valley and
 * mountain, both of its lines; a squash about a drawn hinge, until it is
 * taken.
 */
export function locatesTakenLine(
  state: Pick<FoldToolState, 'tool' | 'swivelInput' | 'squashHinge'>
): boolean {
  return (
    (state.tool === 'swivel' && state.swivelInput === 'valley-mountain') ||
    (state.tool === 'squash' && state.squashHinge === 'line')
  );
}

/**
 * Whether the line the picks locate now is taken before more is located
 * (Enter, or the window's button): a swivel's valley, or a squash's hinge,
 * not yet taken — except the other end's valley when the mountain is the
 * crease the two swivels share, which is the last line it takes.
 */
export function takesLocatedLine(
  state: Pick<FoldToolState, 'tool' | 'swivelInput' | 'squashHinge' | 'takenLine' | 'otherEnd'>
): boolean {
  return locatesTakenLine(state) && !state.takenLine && state.otherEnd?.shared !== 'mountain';
}

/** The line a swivel by its valley and mountain's lines meet on the folded pane: the valley taken, or at its other end, the crease the two share. */
export function swivelMeetingLine(
  state: Pick<FoldToolState, 'tool' | 'takenLine' | 'otherEnd'>
): FoldModelLine | undefined {
  if (state.tool !== 'swivel') return undefined;
  return state.otherEnd?.meetingLine ?? state.takenLine?.sceneLine;
}

/**
 * What the tools have been asked to fold, as a key: the tool, its line and
 * every pick and choice made along it — not the flap hovered, which asks for
 * nothing. Any change to it is another fold.
 */
export function foldToolInputKey(state: FoldToolState): string {
  // A rebuild by its step alone: the op it held is the store's to check, and may be long.
  // The letter a fold that stands gives back asks for nothing until it is in hand, and
  // the line a retake replaced asks for nothing at all. A Collapse asks for its creases
  // set, lines drawn and point held alone: how they are made, a start placed, the pin
  // pressed and its history ask for nothing.
  const {
    hoveredFlap: _hovered,
    hoveredLayer: _hoveredLayer,
    freeLineSnap: _snap,
    angleInput: _input,
    chosenLetter: _chosen,
    retakeOf: _retakeOf,
    collapseMode: _collapseMode,
    collapseThroughAll: _collapseThroughAll,
    collapseStart: _collapseStart,
    collapseHistory: _collapseHistory,
    collapseRefused: _collapseRefused,
    collapseUse: _collapseUse,
    collapsePinning: _collapsePinning,
    rebuild,
    ...input
  } = state;
  return JSON.stringify({ ...input, rebuild: rebuild?.id ?? null });
}

/**
 * The fold's line as the tools hold it, as a key: their input
 * (`foldToolInputKey`) but the seed, a compound fold's choices and the fold
 * angle — what a flap picked or unpicked, another kind, opening or order, or
 * the angle moved, leaves alone, so the layers and the last answer stay on
 * screen while the next is asked.
 */
export function foldToolLineKey(state: FoldToolState): string {
  const { seed: _seed, compound: _compound, angle: _angle, ...line } = state;
  return foldToolInputKey({
    ...line,
    seed: FOLD_TOOL_INITIAL.seed,
    compound: FOLD_TOOL_INITIAL.compound,
    angle: null,
  });
}

/** The tools whose fold the Fold angle sets: a valley and a mountain. */
export function takesFoldAngle(tool: FoldToolId): tool is 'valley' | 'mountain' {
  return tool === 'valley' || tool === 'mountain';
}

/** Toolbar construction changes follow the line currently being drawn. */
export function pleatDrawingValley(
  state: Pick<FoldToolState, 'tool' | 'lineMode' | 'picks'>
): boolean {
  return state.tool === 'pleat' && state.picks.length >= lineModeInput(state.lineMode).steps.length;
}

export function activeFoldLineMode(
  state: Pick<FoldToolState, 'tool' | 'lineMode' | 'secondLineMode' | 'picks'>
): FoldLineModeId {
  return pleatDrawingValley(state) ? state.secondLineMode : state.lineMode;
}

/** Every click is in: the line is located (or, for the Divide line, the segment). */
export function isLocated(state: FoldToolState): boolean {
  const model = foldToolInput(state);
  return model !== null && state.picks.length >= model.steps.length;
}

/**
 * A fold's line is being located, its first click in and another of its line
 * mode's to come: on a 3D state, the next click may be made on any plane the
 * points so far all touch (`canvas/placed/foldPlacedPicking.ts`, open planes).
 */
export function locatesLineAfterFirst(
  state: Pick<FoldToolState, 'tool' | 'lineMode' | 'picks'>
): boolean {
  return (
    isLineTool(state.tool) &&
    state.picks.length > 0 &&
    state.picks.length < lineModeInput(state.lineMode).steps.length
  );
}

/**
 * Whether the tools locate a fold that stands (`implementation-plans/fold-3d-folds.md`,
 * "Changing a fold that stands"): Valley or Mountain along a crease picked on
 * a 3D state, in Existing crease mode, where that crease is folded already,
 * flat or standing. Its crease is made already, so Precrease is not offered,
 * on the rail or by its key. A precrease picked there folds as a line does
 * ("Swap and Layers along a crease"), and can be precreased again.
 */
export function locatesFoldThatStands(
  state: Pick<FoldToolState, 'tool' | 'lineMode' | 'picks' | 'override'>
): boolean {
  const first = state.picks[0];
  return (
    takesFoldAngle(state.tool) &&
    state.lineMode === 'crease' &&
    first?.kind === 'segment' &&
    first.placed !== undefined &&
    first.segment === 'bend' &&
    state.override === null
  );
}

/** Whether anything is under way that Escape would let go. */
export function hasToolInput(state: FoldToolState): boolean {
  return (
    state.picks.length > 0 ||
    state.collapsePicks.length > 0 ||
    state.collapseLines.length > 0 ||
    state.collapseStart !== null ||
    state.extentPicks.length > 0 ||
    state.override !== null ||
    state.takenLine !== undefined ||
    state.otherEnd !== undefined
  );
}

/**
 * The precrease's extent is what the tools are asking for: the Precrease tool
 * in hand, its line located, and a segment or a pinch chosen — so a click
 * along the line is one of its points.
 */
export function picksAlongLine(state: FoldToolState): boolean {
  return (
    state.tool === 'precrease' &&
    state.extent !== 'whole' &&
    isLocated(state) &&
    state.override === null
  );
}

/**
 * A fold along a line, its line located: once the engine refuses it, the
 * next click on a target takes the last click's place (`FoldTools.retake`),
 * as that click would have taken it — the clicks before it kept, so a
 * refusal is tried again without starting over. Not while a precrease's
 * points along its line are clicked: a click near the line is one of those.
 */
export function retakesLastPick(state: FoldToolState): boolean {
  return isLineTool(state.tool) && isLocated(state) && !picksAlongLine(state);
}

export interface FoldTools {
  readonly store: StoreApi<FoldToolState>;
  selectTool(tool: FoldToolId): void;
  selectLineMode(mode: FoldLineModeId, line?: 'first'): void;
  setFreeLineSnap(enabled: boolean): void;
  /**
   * A click: the pick it made. Whether it was taken (a click past the last is
   * not). `letter`, with the first pick of a fold that stands (Existing
   * crease mode on a 3D state): the crease's own letter, taken up with the
   * pick, the one in hand kept to give back (`chosenLetter`). `retaken`,
   * with a pick on a 3D state made on another plane than the first pick's
   * (`FoldHit.retaken`): the picks before it as they are on that plane,
   * which it takes in their place.
   */
  pick(pick: FoldPick, letter?: 'valley' | 'mountain', retaken?: readonly FoldPick[]): boolean;
  /**
   * Another answer for the last click, every choice made of what it led to
   * let go: a fan's paper that stays, picked again while its fold is
   * previewed — its fourth creases are listed anew.
   */
  repick(pick: FoldPick): void;
  /**
   * A refused fold's last click made again (`retakesLastPick`): `pick` in its
   * place, the clicks before it kept, and every choice made for the line
   * they located let go, as a new locate lets them go — as if `pick` had
   * been clicked instead. `letter` and `retaken` as with the pick. `held`,
   * while the line it replaces has no answer of its own yet and the window
   * shows the line it replaced in turn (`retakeOf`): that line stays the one
   * on show. Whether it was taken.
   */
  retake(
    pick: FoldPick,
    letter?: 'valley' | 'mountain',
    retaken?: readonly FoldPick[],
    held?: boolean
  ): boolean;
  /**
   * The point picked at sheet point `from` named by `to` instead, the same
   * spot on another layer, every other choice kept: a fold refused as its
   * point staying put, taking the point on paper that folds (`moverStays`).
   * Whether a point was picked there.
   */
  swapPoint(from: SheetPoint, to: SheetPoint): boolean;
  /** Let go of the clicks and every choice made since: Escape's rung, and what a commit leaves. */
  clear(): void;
  /**
   * Fold the other side. Whether there was a side to swap: none until the
   * line is located, so a swap is never latched for a line not yet there.
   */
  swapSide(): boolean;
  /**
   * The crease of a fold that stands, picked from its other side instead
   * (`foldCreaseOtherSidePick`): that side turns. `letter`, as with the
   * pick, is the crease's own read on that side's face, taken up so the
   * Fold angle row keeps its angle; the flaps or layers picked were the
   * other side's and go, the angle stays. Whether it was taken.
   */
  swapCrease(pick: FoldPick, letter?: 'valley' | 'mountain'): boolean;
  /** Step through the axiom's roots, of `count`. */
  stepRoot(delta: number, count: number, line?: 'first' | 'second'): void;
  /** Fold with this seed; a seed of no flaps is every layer (`flapSeed`). */
  setSeed(seed: FoldToolSeed): void;
  /**
   * Pick or unpick a flap; `all` is the section's every flap, so picking the
   * last unpicked one is `all` again — and so is unpicking the only one
   * picked, which would otherwise leave a seed that moves nothing (`flapSeed`).
   * `resolved` is the preview's resolved default: the top flap or material
   * picked on the CP. A press widens from what the preview actually moves.
   */
  toggleFlap(flap: FoldFlap, all: readonly FoldFlap[], resolved: FoldResolvedSeed | null): void;
  setPrecreaseDirection(direction: FoldDirection): void;
  // A precrease's extent (`tools/precrease`).
  /** Crease this much of the line: its points along the line start again. */
  setExtent(extent: FoldExtentMode): void;
  /**
   * A point clicked along the located line, for the extent: a segment's next
   * end, a pinch's centre. Once the extent has every point, a click starts it
   * again from this one — the pinch moves there, a segment starts there.
   */
  pickAlong(pick: FoldPointPick): void;
  /** Let go of the last point clicked along the line; whether there was one. Escape's first rung. */
  unpickAlong(): boolean;
  setOverride(override: FoldToolOverride | null): void;
  /** A valley's or mountain's fold angle, in degrees, and which part of the row set it; null for the default. */
  setAngle(angle: number | null, input?: 'slider' | 'typed'): void;
  setDivide(divide: Partial<FoldDivideSettings>): void;
  setHoveredFlap(flap: number | null): void;
  /** A precrease's row under the pointer in the layer picker; null when none. */
  setHoveredLayer(row: number | null): void;
  // A compound fold's choices, one block per family.
  /**
   * The reverse fold's kind; null takes the one that lands. The ways listed
   * are the kind's (`reverseLandingWays`), so `opening`, when given, is where
   * the way on screen is among them.
   */
  setReverseKind(kind: FoldReverseKind | null, opening?: number): void;
  /** Step through the ways the flaps open, of `count`. */
  stepOpening(delta: number, count: number): void;
  /** Step through the layer orders listed, of `count`. */
  stepOrder(delta: number, count: number): void;
  // The crimp's and the tuck's.
  /** How a crimp's second line is located: its clicks start again, its first line's stay. */
  setSecondLineMode(mode: FoldSecondLineModeId): void;
  /** A tuck's direction, which lists other layers to tuck against. */
  setTuckDirection(direction: FoldDirection): void;
  /** The layer a tuck goes against, by its face; null takes the first listed. */
  setTuckTarget(face: number | null): void;
  toggleTuckPinned(face: number): void;
  // The vertex folds (`tools/vertex`): each choice made anew lists the
  // choices after it anew — the fourth ray its orders.
  setVertexDirection(direction: FoldDirection): void;
  /** Name a petal fold's hinge by a crease or by its two ends: its clicks start again. */
  setPetalHinge(hinge: FoldLineBy): void;
  /** Construct a swivel by its edge onto a line, or by its valley and mountain: its picks start again. */
  setSwivelInput(mode: FoldSwivelInput): void;
  /** Take the line located (`locatesTakenLine`): a swivel's valley, or a squash's hinge. The picks start again, for what comes next. */
  takeLine(line: NonNullable<FoldToolState['takenLine']>): void;
  /**
   * Take a swivel by its valley and mountain as the first of two made
   * together, and go on to locate the swivel at the other end of the crease
   * they share: its valley taken already when that crease is the valley.
   */
  takeOtherEnd(first: FoldSwivelOtherEndTaken): void;
  /** Squash about the folded edge, or a drawn line: its picks start again. */
  setSquashHinge(hinge: FoldSquashHinge): void;
  /** Name a swivel's target by a crease or edge, or by two points: its pivot and edge stay, its target is clicked anew. */
  setSwivelTarget(target: FoldLineBy): void;
  /** Where a squash's spine lands; null for the hinge line. */
  setSquashTarget(target: FoldModelDirection | null): void;
  /** Where a squash of several plies opens, by how many layers lie above it; null for between its walls. */
  setSquashOpening(opening: number | null): void;
  /** Take a fan's emergent candidate by index; null for the first that lands. */
  setEmergent(emergent: number | null): void;
  /** A swivel on a folded edge's kind, open or inside; null for the one that lands. */
  setSwivelKind(kind: FoldSwivelKind | null): void;
  /** The layer a swivel's valley is on, where it reads two ways. */
  setSwivelValleyOn(valleyOn: FoldSwivelValleyOn): void;
  /** How many layers at the fan's center are cut; null for every one. */
  setFanLayers(layers: number | null): void;
  /** Step through a closed sink's pockets, of `count`: each stacks anew. */
  stepPocket(delta: number, count: number): void;
  // The Rotate tool's (`tools/rotate`).
  /** Turn the model by this rotation instead: a preset, a direction, an exact angle. */
  setRotation(rotation: TurnRotation): void;
  /**
   * Put down a tool held for one step — Rotate, Unfold to step, Repeat — the
   * tool it was taken up from back in hand: what adding its step and Escape
   * do. Whether one was in hand.
   */
  putDown(): boolean;
  // The sequence tools' (`fold/return`, `fold/repeat`).
  /** Unfold to this entry of the path (null for the flat sheet). */
  setUnfoldTarget(id: string | null): void;
  /** Start Repeat's range at this step, and end it there too: a range of one, until a later end is chosen. */
  setRepeatFirst(id: string): void;
  /** End Repeat's range at this step. */
  setRepeatLast(id: string): void;
  /** Mirror across this axis, by its sheet line: what Repeat remembers as the last axis chosen, and how it was (offered, by default). */
  setRepeatAxis(axis: FoldModelLine, source?: FoldToolState['repeatAxisSource']): void;
  setRepeatIndividual(individual: boolean): void;
  /**
   * Take up the tool that rebuilds `rebuild`'s step in place, its settings
   * read from the step: an unfold's target, a repeat's range and axis.
   * The step's parent must be on screen.
   */
  rebuildStep(rebuild: FoldToolRebuild): void;
  /** Let go of a rebuild under way: the tool goes on adding a step. */
  dropRebuild(): void;
  // Collapse's (`fold/creaseCollapse`).
  /** Set creases to this letter with the next clicks. */
  setCollapseTo(to: FoldCollapseTo): void;
  /**
   * Fold the creases the next clicks set this far, in degrees: 180 flat,
   * short of it 3D. Rounded as a step stores it; 0° or anything past 180°
   * folds nothing, and changes nothing.
   */
  setCollapseAngle(angle: number): void;
  /**
   * The creases set, as the paper's pieces leave them (`picksOn`): not an
   * edit, so nothing for Undo. A click's or a line's change is `editCollapse`.
   */
  setCollapsePicks(picks: readonly FoldCollapsePick[]): void;
  /** Set creases the paper has, or draw new ones: a start placed is let go. */
  setCollapseMode(mode: FoldCollapseMode): void;
  /** Crease through all layers, or not. */
  setCollapseThroughAll(throughAll: boolean): void;
  /** Place a new line's start; null lets go of it. */
  placeCollapseStart(start: FoldCollapseStart | null): void;
  /**
   * What a click or a line leaves Collapse holding: one step of its own
   * history, the start let go and the pin with it. Nothing when it changes
   * nothing. The point held stays unless `next` names one (null for the most paper).
   */
  editCollapse(next: FoldCollapseCreaseEdit & { hold?: SheetPoint | null }): void;
  /**
   * Press the Hold still pin, or let it go: while it is pressed the next
   * click on either pane picks the paper that holds still. Pressing it lets
   * go of a new line's start.
   */
  setCollapsePinning(pinning: boolean): void;
  /** The paper under `at`, a sheet point, picked to hold still: one step of Collapse's history, the pin let go. */
  holdCollapseAt(at: SheetPoint): void;
  /** A line drawn and refused: why, until the next click, line or setting. The start is let go. */
  refuseCollapseLine(reason: FoldCollapseLineRefusal): void;
  /**
   * Let go of every crease set and line drawn, and the point held, as one
   * step Undo brings back: Escape's rung. Whether there was anything to let go.
   */
  clearCollapse(): boolean;
  /** Collapse's own Undo: a start placed first, then its edits. Whether there was a step. */
  undoCollapse(): boolean;
  /** Collapse's own Redo. Whether there was a step. */
  redoCollapse(): boolean;
  /**
   * The document's Undo ran past Collapse's first edit (`workspaces/toolHistory.ts`,
   * `passed`): the edits Collapse could still redo come before the step it
   * took back, so they go, and Redo reaches the document again.
   */
  forgetCollapseRedo(): void;
}

/**
 * The seed that picks `flaps` of `all`: every layer when they are every flap
 * at the line, or none of them. A seed of no flaps names nothing on the
 * moving side, so the engine refuses it (`no_side`) and the window, with no
 * section to show, has no chips left to pick one again: the last chip
 * unpressed would strand the fold. Every layer is the widest it can be, so
 * unpressing the last chip moves every layer: one press from the top flap.
 */
export function flapSeed(
  flaps: readonly FoldFlap[],
  all: readonly FoldFlap[] = []
): FoldResolvedSeed {
  if (flaps.length === 0) return { scope: 'all' };
  const everything =
    all.length > 0 && all.every((each) => flaps.some((other) => sameFlap(each, other)));
  return everything ? { scope: 'all' } : { scope: 'flaps', flaps };
}

/** The parts a Divide-line count may take: two up to the Diagram's divisions' limit. */
export function clampDivideParts(parts: number): number {
  return Math.min(FOLD_MARK_MAX_PARTS, Math.max(2, Math.round(Number.isFinite(parts) ? parts : 2)));
}

export function createFoldTools(initial: FoldToolState = FOLD_TOOL_INITIAL): FoldTools {
  const store = createStore<FoldToolState>(() => initial);
  // The reducer that counts the clicks, rebuilt whenever what is clicked for changes.
  let runtime: ToolRuntime | null = null;
  let runtimeFor: FoldInputModel | null = null;
  const counter = (model: FoldInputModel): ToolRuntime => {
    if (runtime && runtimeFor === model) return runtime;
    runtime = createToolRuntime(locateEngine(model));
    runtimeFor = model;
    return runtime;
  };
  const set = (next: (state: FoldToolState) => FoldToolState) => {
    const before = store.getState();
    const after = next(before);
    if (after !== before) store.setState(after, true);
  };
  const restart = (state: FoldToolState): FoldToolState => {
    runtime?.reset();
    return keepAskedKind(state, located(state));
  };

  /** `state` with `tool` in hand (`selectTool`). */
  const withTool = (state: FoldToolState, tool: FoldToolId): FoldToolState => {
    if (state.tool === tool) return state;
    // Every fold along a line folds the same line: switching between V,
    // M, P and the compound folds along one keeps it, as the window's
    // V / M / P control promises — a crimp's first line, and the picks
    // past it are its second line's, which another tool does not take.
    // Anything else locates anew. The open and the closed sink are one
    // sink's two kinds, as the reverse fold's are: a fix's line taken for
    // one (the square line) is the other's too.
    if (tool === 'pleat')
      return { ...restart(state), tool, lineMode: 'free', secondLineMode: 'free' };
    const keeps = isLineTool(tool) && isLineTool(state.tool);
    if (keeps) {
      const secondLineMode =
        tool === 'crimp' && state.secondLineMode !== 'free' && state.secondLineMode !== 'crease'
          ? 'free'
          : state.secondLineMode;
      const clicks =
        secondLineMode !== state.secondLineMode
          ? lineModeInput(state.lineMode).steps.length
          : toolInput(tool, state.lineMode, secondLineMode).steps.length;
      const sinkKinds = isSinkKindTool(tool) && isSinkKindTool(state.tool);
      // The letter a fold that stands gives back stays between Valley and
      // Mountain, which fold the same crease; any other fold lets it go.
      const { chosenLetter, ...kept } = state;
      return {
        ...kept,
        ...(chosenLetter && takesFoldAngle(tool) ? { chosenLetter } : {}),
        tool,
        secondLineMode,
        picks: state.picks.length > clicks ? state.picks.slice(0, clicks) : state.picks,
        override: sinkKinds ? state.override : null,
        compound: anotherTip(state.compound),
        // Valley and Mountain take the same angle; every other fold none.
        ...(takesFoldAngle(tool) && takesFoldAngle(state.tool)
          ? {}
          : { angle: null, angleInput: null }),
      };
    }
    // A tool held for one step remembers the tool it was taken up from, to
    // give it back — the one before it, when it was another such tool; the
    // folder's own letter where a fold that stands took up the crease's.
    // Unfold to step and Repeat start again from the step on screen.
    if (isOneStepTool(tool)) {
      return {
        ...restart(state),
        tool,
        resume: isOneStepTool(state.tool) ? state.resume : (state.chosenLetter ?? state.tool),
        rebuild: null,
        ...(tool === 'unfold-to' ? { unfoldTarget: null } : {}),
        ...(tool === 'repeat' ? { repeatFirst: null, repeatLast: null } : {}),
      };
    }
    return { ...restart(state), tool, rebuild: null };
  };

  /** `before` with the click `pick` taken (`FoldTools.pick`); null when it is not, a click past the last. */
  const picked = (
    before: FoldToolState,
    pick: FoldPick,
    letter?: 'valley' | 'mountain',
    retaken?: readonly FoldPick[]
  ): FoldToolState | null => {
    // The crease's own letter goes into hand with the pick that takes it,
    // and only then: the folder's is kept to give back.
    const own = before.tool;
    const state =
      letter !== undefined && letter !== own && takesFoldAngle(own)
        ? { ...withTool(before, letter), chosenLetter: before.chosenLetter ?? own }
        : before;
    const model = foldToolInput(state);
    if (!model || state.picks.length >= model.steps.length) return null;
    const out = counter(model).feed({ kind: 'down', point: pickPoint(pick) });
    if (out.ignored) return null;
    // Made on another plane: the picks before it, those same places on its paper, in one change.
    const earlier = retaken && retaken.length === state.picks.length ? retaken : state.picks;
    return { ...state, picks: [...earlier, pick], override: null };
  };

  const api: FoldTools = {
    store,

    selectTool(tool) {
      set((state) => withTool(state, tool));
    },

    setFreeLineSnap(freeLineSnap) {
      set((state) =>
        state.freeLineSnap === freeLineSnap
          ? state
          : { ...state, freeLineSnap, collapseRefused: null }
      );
    },

    selectLineMode(lineMode, line) {
      // Collapse's modes are Fold's Free line and Existing crease keys, as
      // Repeat's axis is drawn in a line mode: Collapse stays in hand.
      if (store.getState().tool === 'collapse' && (lineMode === 'free' || lineMode === 'crease')) {
        api.setCollapseMode(lineMode === 'free' ? 'new' : 'existing');
        return;
      }
      if (line !== 'first' && pleatDrawingValley(store.getState())) {
        api.setSecondLineMode(lineMode);
        return;
      }
      set((state) => {
        // A line mode belongs to the folds along a line: choosing one from
        // any other tool takes a fold in hand.
        // A swivel by its valley and mountain locates its lines in a line
        // mode too: it stays in hand, and the valley taken stays taken.
        // So does a squash about a drawn hinge.
        const twoLines = locatesTakenLine(state);
        // So does Repeat, whose axis may be drawn in any line mode.
        const tool =
          twoLines || state.tool === 'repeat'
            ? state.tool
            : locatesLine(state.tool)
              ? state.tool
              : 'valley';
        if (state.lineMode === lineMode && state.tool === tool) return state;
        const next = restart(state);
        return {
          ...next,
          // The tool in hand stays, as the folder chose it: a letter a fold
          // that stands took up is given back (`located`).
          tool: tool === state.tool ? next.tool : tool,
          lineMode,
          ...(twoLines ? { takenLine: state.takenLine, otherEnd: state.otherEnd } : {}),
        };
      });
    },

    pick(pick, letter, retaken) {
      const next = picked(store.getState(), pick, letter, retaken);
      if (next) store.setState(next, true);
      return next !== null;
    },

    retake(pick, letter, retaken, held) {
      const before = store.getState();
      if (!retakesLastPick(before)) return false;
      // As the line stood before its last click: what was chosen for it goes
      // with it. A fold along two lines (a crimp, a pleat) keeps its first
      // whole, the root chosen for it too: the last click is its second's.
      const kept = before.picks.slice(0, -1);
      const firstWhole = kept.length >= lineModeInput(before.lineMode).steps.length;
      const next = picked(
        { ...restart(before), picks: kept, ...(firstWhole ? { root: before.root } : {}) },
        pick,
        letter,
        retaken
      );
      // The refused line stays on screen until this one is answered: the one
      // on show, when the line replaced had no answer of its own yet.
      const retakeOf =
        held && before.retakeOf !== undefined ? before.retakeOf : foldToolLineKey(before);
      if (next) store.setState({ ...next, retakeOf }, true);
      return next !== null;
    },

    repick(pick) {
      set((state) =>
        state.picks.length === 0
          ? state
          : {
              ...state,
              picks: [...state.picks.slice(0, -1), pick],
              override: null,
              compound: { ...state.compound, emergent: null, order: 0, tuckPinned: [] },
            }
      );
    },

    swapPoint(from, to) {
      const state = store.getState();
      const at = state.picks.findIndex(
        (pick) =>
          pick.kind === 'point' &&
          Math.abs(pick.sheet[0] - from[0]) <= 1e-9 &&
          Math.abs(pick.sheet[1] - from[1]) <= 1e-9
      );
      const picked = state.picks[at];
      if (picked?.kind !== 'point') return false;
      const picks = state.picks.slice();
      picks[at] = { ...picked, sheet: to, mark: null };
      store.setState({ ...state, picks, override: null }, true);
      return true;
    },

    clear() {
      set((state) =>
        hasToolInput(state) ||
        state.seed.scope !== 'top' ||
        state.swapped ||
        state.angle !== null ||
        state.chosenLetter !== undefined ||
        state.collapseAngle !== FOLD_COLLAPSE_FLAT ||
        state.collapseHistory.undo.length > 0 ||
        state.collapseHistory.redo.length > 0 ||
        state.collapseRefused !== null ||
        state.collapseHold !== null ||
        state.collapsePinning
          ? restart(state)
          : state
      );
    },

    swapSide() {
      // A vertex fold has no moving side to swap: the key falls through.
      const now = store.getState();
      if (!isLocated(now) || !isLineTool(now.tool)) return false;
      // The flaps picked, or the stack a depth pick went down, are the old
      // side's: the new side folds its own top flap until something of it is picked.
      set((state) => ({
        ...state,
        swapped: !state.swapped,
        seed: FOLD_TOP_FLAP,
        override: null,
        compound: anotherTip(state.compound),
      }));
      return true;
    },

    swapCrease(pick, letter) {
      const before = store.getState();
      if (!locatesFoldThatStands(before) || before.picks.length !== 1) return false;
      const own = before.tool;
      const state =
        letter !== undefined && letter !== own && takesFoldAngle(own)
          ? { ...withTool(before, letter), chosenLetter: before.chosenLetter ?? own }
          : before;
      store.setState(
        {
          ...state,
          picks: [pick],
          swapped: false,
          seed: FOLD_TOP_FLAP,
          override: null,
          compound: anotherTip(state.compound),
        },
        true
      );
      return true;
    },

    stepRoot(delta, count, line = 'first') {
      if (count <= 1) return;
      set((state) => ({
        ...state,
        [line === 'second' ? 'secondRoot' : 'root']:
          ((((line === 'second' ? (state.secondRoot ?? 0) : state.root) + delta) % count) + count) %
          count,
        swapped: false,
        // Another root is another line: points clicked along this one are off it, and its angle is its own.
        extentPicks: [],
        override: null,
        angle: null,
        angleInput: null,
        compound: anotherTip(state.compound),
      }));
    },

    setSeed(asked) {
      const seed = asked.scope === 'flaps' ? flapSeed(asked.flaps) : asked;
      set((state) => ({ ...state, seed, override: null, compound: anotherTip(state.compound) }));
    },

    toggleFlap(flap, all, resolved) {
      set((state) => {
        const seed = state.seed.scope === 'top' ? resolved : state.seed;
        const picked = seed?.scope === 'flaps' ? seed.flaps : seed?.scope === 'all' ? all : [];
        const has = picked.some((each) => sameFlap(each, flap));
        const next = has ? picked.filter((each) => !sameFlap(each, flap)) : [...picked, flap];
        return {
          ...state,
          seed: flapSeed(next, all),
          override: null,
          compound: anotherTip(state.compound),
        };
      });
    },

    setPrecreaseDirection(precreaseDirection) {
      set((state) =>
        state.precreaseDirection === precreaseDirection
          ? state
          : { ...state, precreaseDirection, override: null }
      );
    },

    setExtent(extent) {
      set((state) =>
        state.extent === extent ? state : { ...state, extent, extentPicks: [], override: null }
      );
    },

    pickAlong(pick) {
      set((state) => {
        if (state.extent === 'whole') return state;
        const full = state.extentPicks.length >= extentClicks(state.extent);
        return {
          ...state,
          extentPicks: full ? [pick] : [...state.extentPicks, pick],
          override: null,
        };
      });
    },

    unpickAlong() {
      const now = store.getState();
      if (now.extentPicks.length === 0) return false;
      set((state) => ({ ...state, extentPicks: state.extentPicks.slice(0, -1), override: null }));
      return true;
    },

    setOverride(override) {
      set((state) => ({ ...state, override }));
    },

    setAngle(angle, input = 'slider') {
      set((state) =>
        state.angle === angle && state.angleInput === (angle === null ? null : input)
          ? state
          : { ...state, angle, angleInput: angle === null ? null : input }
      );
    },

    setDivide(divide) {
      set((state) => {
        const next = { ...state.divide, ...divide };
        return { ...state, divide: { ...next, parts: clampDivideParts(next.parts) } };
      });
    },

    setHoveredFlap(hoveredFlap) {
      set((state) => (state.hoveredFlap === hoveredFlap ? state : { ...state, hoveredFlap }));
    },

    setHoveredLayer(hoveredLayer) {
      set((state) => (state.hoveredLayer === hoveredLayer ? state : { ...state, hoveredLayer }));
    },

    // A compound fold's choices are made along its line: a fix's line in
    // place of the picks' (the override) is kept through them.
    setReverseKind(reverseKind, opening) {
      set((state) => {
        const at = opening ?? state.compound.opening;
        return state.compound.reverseKind === reverseKind && state.compound.opening === at
          ? state
          : { ...state, compound: { ...state.compound, reverseKind, opening: at, order: 0 } };
      });
    },

    stepOpening(delta, count) {
      if (count <= 1) return;
      set((state) => ({
        ...state,
        compound: {
          ...state.compound,
          opening: wrappedOpening(state.compound.opening, delta, count),
          order: 0,
        },
      }));
    },

    stepOrder(delta, count) {
      if (count <= 1) return;
      set((state) => ({
        ...state,
        compound: {
          ...state.compound,
          order: (((state.compound.order + delta) % count) + count) % count,
        },
      }));
    },

    setSecondLineMode(secondLineMode) {
      set((state) => {
        if (state.secondLineMode === secondLineMode) return state;
        // The first line's clicks stay: only the second line is located anew.
        const first = lineModeInput(state.lineMode).steps.length;
        const picks =
          state.tool === 'crimp' || state.tool === 'pleat'
            ? state.picks.slice(0, first)
            : state.picks;
        return {
          ...state,
          secondLineMode,
          secondRoot: 0,
          picks,
          override: null,
          compound: anotherTip(state.compound),
        };
      });
    },

    setTuckDirection(tuckDirection) {
      // Another direction lists other layers, and orders them anew.
      set((state) =>
        state.tuckDirection === tuckDirection
          ? state
          : {
              ...state,
              tuckDirection,
              override: null,
              compound: { ...anotherTip(state.compound), tuckTarget: null },
            }
      );
    },

    toggleTuckPinned(face) {
      set((state) => {
        const pinned = state.compound.tuckPinned ?? [];
        return {
          ...state,
          compound: {
            ...state.compound,
            order: 0,
            tuckPinned: pinned.includes(face)
              ? pinned.filter((f) => f !== face)
              : [...pinned, face],
          },
        };
      });
    },

    setTuckTarget(tuckTarget) {
      // Another target is another tuck: the orders are its own.
      set((state) =>
        state.compound.tuckTarget === tuckTarget
          ? state
          : { ...state, compound: { ...state.compound, tuckTarget, order: 0 } }
      );
    },

    // A vertex fold's choices: each is another fold, whose later choices are listed anew.
    setVertexDirection(vertexDirection) {
      set((state) =>
        state.vertexDirection === vertexDirection
          ? state
          : { ...state, vertexDirection, compound: { ...state.compound, order: 0 } }
      );
    },

    setPetalHinge(petalHinge) {
      // Another way to name the hinge: its clicks, and the flap's after them, start again.
      set((state) => {
        if (state.petalHinge === petalHinge) return state;
        return state.tool === 'petal'
          ? { ...restart(state), petalHinge }
          : { ...state, petalHinge };
      });
    },

    takeLine(line) {
      // At a swivel's other end, its first swivel stays taken.
      set((state) => ({
        ...restart(state),
        takenLine: state.picks[0]?.placed ? { ...line, firstPick: state.picks[0] } : line,
        otherEnd: state.otherEnd,
      }));
    },
    takeOtherEnd(first) {
      set((state) => ({
        ...restart(state),
        otherEnd: first,
        takenLine: first.shared === 'valley' ? first.valley : undefined,
      }));
    },
    setSquashHinge(squashHinge) {
      set((state) =>
        (state.squashHinge ?? 'folded') === squashHinge ? state : { ...restart(state), squashHinge }
      );
    },
    setSwivelInput(swivelInput) {
      // Another construction asks anew: its kind too.
      set((state) =>
        state.swivelInput === swivelInput
          ? state
          : { ...restart(state), swivelInput, compound: FOLD_COMPOUND_CHOICES_INITIAL }
      );
    },

    setSwivelTarget(swivelTarget) {
      set((state) => {
        if (state.swivelTarget === swivelTarget) return state;
        // The pivot and the edge stay: only the target is clicked anew.
        const picks =
          state.tool === 'swivel' ? state.picks.slice(0, SWIVEL_TARGET_FROM) : state.picks;
        return {
          ...state,
          swivelTarget,
          picks,
          override: null,
          compound: { ...state.compound, emergent: null, order: 0, tuckPinned: [] },
        };
      });
    },

    setSquashTarget(squashTarget) {
      set((state) => ({ ...state, compound: { ...state.compound, squashTarget, order: 0 } }));
    },

    setSquashOpening(squashOpening) {
      // Another opening is another fold: its orders are its own.
      set((state) =>
        (state.compound.squashOpening ?? null) === squashOpening
          ? state
          : { ...state, compound: { ...state.compound, squashOpening, order: 0 } }
      );
    },

    setEmergent(emergent) {
      set((state) =>
        state.compound.emergent === emergent
          ? state
          : { ...state, compound: { ...state.compound, emergent, order: 0 } }
      );
    },

    setSwivelKind(swivelKind) {
      // Another kind is another fold: its orders are its own.
      set((state) =>
        state.compound.swivelKind === swivelKind
          ? state
          : { ...state, compound: { ...state.compound, swivelKind, order: 0 } }
      );
    },

    setSwivelValleyOn(swivelValleyOn) {
      // Another reading is another fold: its orders are its own.
      set((state) =>
        state.compound.swivelValleyOn === swivelValleyOn
          ? state
          : { ...state, compound: { ...state.compound, swivelValleyOn, order: 0 } }
      );
    },

    setFanLayers(fanLayers) {
      set((state) =>
        state.compound.fanLayers === fanLayers
          ? state
          : { ...state, compound: { ...state.compound, fanLayers, order: 0 } }
      );
    },

    stepPocket(delta, count) {
      if (count <= 1) return;
      set((state) => ({
        ...state,
        compound: {
          ...state.compound,
          pocket: (((state.compound.pocket + delta) % count) + count) % count,
          order: 0,
        },
      }));
    },

    // The Rotate tool's.
    setRotation(rotation) {
      set((state) => (sameTurnRotation(state.rotation, rotation) ? state : { ...state, rotation }));
    },

    putDown() {
      const now = store.getState();
      if (!isOneStepTool(now.tool)) return false;
      api.selectTool(isOneStepTool(now.resume) ? 'valley' : now.resume);
      return true;
    },

    // The sequence tools'.
    setUnfoldTarget(id) {
      set((state) => (state.unfoldTarget?.id === id ? state : { ...state, unfoldTarget: { id } }));
    },

    setRepeatFirst(repeatFirst) {
      // A new start is the end as well; the same one again keeps the end chosen for it.
      set((state) =>
        state.repeatFirst === repeatFirst
          ? state
          : { ...state, repeatFirst, repeatLast: repeatFirst }
      );
    },

    setRepeatLast(repeatLast) {
      set((state) => (state.repeatLast === repeatLast ? state : { ...state, repeatLast }));
    },

    setRepeatAxis(repeatAxis, repeatAxisSource = 'listed') {
      set((state) =>
        state.repeatAxis &&
        state.repeatAxis.d === repeatAxis.d &&
        state.repeatAxis.n[0] === repeatAxis.n[0] &&
        state.repeatAxis.n[1] === repeatAxis.n[1] &&
        state.repeatAxisSource === repeatAxisSource
          ? state
          : { ...state, repeatAxis, repeatAxisSource }
      );
    },

    setRepeatIndividual(repeatIndividual) {
      set((state) =>
        state.repeatIndividual === repeatIndividual ? state : { ...state, repeatIndividual }
      );
    },

    rebuildStep(rebuild) {
      api.selectTool(rebuild.tool);
      set((state) =>
        rebuild.tool === 'unfold-to'
          ? { ...state, rebuild, unfoldTarget: { id: rebuild.expected.target } }
          : {
              ...state,
              rebuild,
              repeatFirst: rebuild.expected.source.first,
              repeatLast: rebuild.expected.source.last,
              repeatAxis: rebuild.expected.axis,
              repeatAxisSource: 'listed',
            }
      );
    },

    dropRebuild() {
      set((state) => (state.rebuild === null ? state : { ...state, rebuild: null }));
    },

    // Collapse's. A setting changed takes back a line's refusal: it was the last line's.
    setCollapseTo(collapseTo) {
      set((state) =>
        state.collapseTo === collapseTo ? state : { ...state, collapseTo, collapseRefused: null }
      );
    },

    setCollapseAngle(angle) {
      const collapseAngle = canonicalFoldAngle(angle);
      // At 0° nothing folds: Auxiliary is the letter for that.
      if (collapseAngle === null || collapseAngle <= 0) return;
      set((state) =>
        state.collapseAngle === collapseAngle
          ? state
          : { ...state, collapseAngle, collapseRefused: null }
      );
    },

    setCollapsePicks(collapsePicks) {
      set((state) => (state.collapsePicks === collapsePicks ? state : { ...state, collapsePicks }));
    },

    setCollapseMode(collapseMode) {
      set((state) =>
        state.collapseMode === collapseMode
          ? state
          : { ...state, collapseMode, collapseStart: null, collapseRefused: null }
      );
    },

    setCollapseThroughAll(collapseThroughAll) {
      set((state) =>
        state.collapseThroughAll === collapseThroughAll
          ? state
          : { ...state, collapseThroughAll, collapseRefused: null }
      );
    },

    placeCollapseStart(collapseStart) {
      set((state) =>
        state.collapseStart === collapseStart && state.collapseRefused === null
          ? state
          : { ...state, collapseStart, collapseRefused: null }
      );
    },

    editCollapse(next) {
      set((state) => {
        const before = collapseHeld(state);
        const hold = next.hold === undefined ? before.hold : next.hold;
        if (
          next.picks === before.picks &&
          next.lines === before.lines &&
          next.use === before.use &&
          sameCollapseHold(hold, before.hold)
        ) {
          return state.collapseStart === null &&
            state.collapseRefused === null &&
            !state.collapsePinning
            ? state
            : { ...state, collapseStart: null, collapseRefused: null, collapsePinning: false };
        }
        return {
          ...state,
          collapsePicks: next.picks,
          collapseLines: next.lines,
          collapseUse: next.use,
          collapseHold: hold,
          collapseStart: null,
          collapseRefused: null,
          collapsePinning: false,
          collapseHistory: collapseEdited(state.collapseHistory, before),
        };
      });
    },

    setCollapsePinning(collapsePinning) {
      set((state) =>
        state.collapsePinning === collapsePinning
          ? state
          : {
              ...state,
              collapsePinning,
              ...(collapsePinning ? { collapseStart: null, collapseRefused: null } : {}),
            }
      );
    },

    holdCollapseAt(at) {
      const state = store.getState();
      api.editCollapse({ ...collapseHeld(state), hold: [at[0], at[1]] });
    },

    refuseCollapseLine(collapseRefused) {
      set((state) => ({ ...state, collapseRefused, collapseStart: null }));
    },

    clearCollapse() {
      const state = store.getState();
      if (state.collapsePicks.length === 0 && state.collapseLines.length === 0) return false;
      api.editCollapse({ picks: [], lines: [], use: FOLD_COLLAPSE_UNUSED, hold: null });
      // The angle in hand goes back to flat with them (D3), as a fold's does on Escape.
      set((after) =>
        after.collapseAngle === FOLD_COLLAPSE_FLAT
          ? after
          : { ...after, collapseAngle: FOLD_COLLAPSE_FLAT }
      );
      return true;
    },

    undoCollapse() {
      const state = store.getState();
      if (state.collapseStart !== null) {
        store.setState({ ...state, collapseStart: null, collapseRefused: null }, true);
        return true;
      }
      const undone = collapseUndone(state.collapseHistory, collapseHeld(state));
      if (!undone) return false;
      store.setState(
        {
          ...state,
          collapsePicks: undone.edit.picks,
          collapseLines: undone.edit.lines,
          collapseUse: undone.edit.use,
          collapseHold: undone.edit.hold,
          collapseRefused: null,
          collapsePinning: false,
          collapseHistory: undone.history,
        },
        true
      );
      return true;
    },

    redoCollapse() {
      const state = store.getState();
      const redone = collapseRedone(state.collapseHistory, collapseHeld(state));
      if (!redone) return false;
      store.setState(
        {
          ...state,
          collapsePicks: redone.edit.picks,
          collapseLines: redone.edit.lines,
          collapseUse: redone.edit.use,
          collapseHold: redone.edit.hold,
          collapseStart: null,
          collapseRefused: null,
          collapsePinning: false,
          collapseHistory: redone.history,
        },
        true
      );
      return true;
    },

    forgetCollapseRedo() {
      set((state) =>
        state.collapseHistory.redo.length === 0
          ? state
          : { ...state, collapseHistory: { ...state.collapseHistory, redo: [] } }
      );
    },
  };
  return api;
}

/** Where a pick is, for the reducer that counts it: it reads positions, never what was picked. */
function pickPoint(pick: FoldPick): Point {
  if (pick.kind === 'free') return pick.scene;
  if (pick.kind === 'point') return { x: pick.sheet[0], y: pick.sheet[1] };
  return { x: pick.sheet[0][0], y: pick.sheet[0][1] };
}

let tools: FoldTools | null = null;

/** The app's Fold tools, made on first use. */
export function foldTools(): FoldTools {
  tools ??= createFoldTools();
  return tools;
}

/** Any part of the tools' state; the selector must return what the state holds, not a new object. */
export function useFoldTools<T>(selector: (state: FoldToolState) => T): T {
  return useStore(foldTools().store, selector);
}
