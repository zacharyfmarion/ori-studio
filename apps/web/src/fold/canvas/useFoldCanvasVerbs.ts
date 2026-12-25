import { reportError } from '../../monitoring';
import {
  foldOpKindName,
  trackFoldOrderResolved,
  trackFoldFreeLineSnapChanged,
  trackFoldMarkAdded,
  type FoldStep3dDetails,
} from '../../analytics/trackFold';
import { foldStep3dDetails } from './foldStep3dTracking';
import { foldPlacedPlaneFrame } from './placed/foldTablePlane';
import { useFoldImportOrderUi } from '../orders/foldImportOrderUi';
import { useFoldImportUiStore } from '../io/foldImportUiStore';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { trackFoldChoiceOffered, trackFoldLineRetried, trackFoldStepAdded } from '../../analytics';
import type {
  FoldStepAddedOpKind,
  FoldStepCollapseDrawnOn,
  FoldStepCollapseHold,
  FoldStepVertexForm,
} from '../../analytics';
import { readHeldModifiers } from '../../keyboard/heldModifiers';
import type { TurnKind } from '../../lib/steps/turn';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { foldSession } from '../../store/workspaceStore/foldSession';
import { shownFoldSequence } from '../../store/workspaceStore/foldState';
import { addFoldStep, foldAddSession, type FoldAddStepSession } from '../insert/foldAddStep';
import type { FoldInsertAsker } from '../insert/foldInsertAsker';
import {
  foldAddedPlacement,
  foldPlacementNow,
  foldPlacementOf,
  type FoldAddedPlacement,
} from '../insert/foldInsertPlacement';
import {
  isFoldTurnOp,
  isLockedStep,
  isSwivelEdgeOp,
  isSwivelOnFoldOp,
  isSwivelValleyMountainOp,
  isVertexOp,
  randomFoldId,
  swivelKindOf,
  swivelValleyOnOf,
  type FoldCollapseOp,
  type FoldCrimpOp,
  type FoldDirection,
  type FoldMark,
  type FoldMarkEntry,
  type FoldOp,
  type FoldPlainOp,
  type FoldPrecreaseOp,
  type FoldReverseOp,
  type FoldSequenceDocument,
  type FoldSinkOp,
  type FoldSwivelKind,
  type FoldSwivelValleyOn,
  type FoldTuckOp,
} from '../document/foldSequenceDocument';
import type { FoldReverseKind } from '../engine/foldEngineReverseWire';
import type { FoldSinkKind } from '../engine/foldEngineSinkWire';
import type { FoldSwivelShared } from '../engine/foldEngineSquashWire';
import type { FoldCrossSection, FoldFlap, FoldModelPoint } from '../engine/foldEngineWire';
import type { FoldSessionSurface } from '../session/useFoldSession';
import { sameFlap, wovenIntervalAt } from '../tools/crossSection';
import {
  isLineTool,
  isVertexTool,
  type FoldLineModeId,
  type FoldSecondLineModeId,
  type FoldToolId,
} from '../tools/foldToolCatalog';
import { nextStep } from '../tools/foldToolRegistry';
import { steppedTuckTarget } from '../tools/tuck/tuckStep';
import { openingForKind } from '../tools/reverse/reverseStep';
import { rotationBucket } from '../tools/rotate/rotateTool';
import { foldTurnVerbs } from '../tools/rotate/foldTurnVerbs';
import type { FoldUseLineFix } from '../tools/refusalNotice';
import {
  defaultMovingSign,
  foldOpAtDefault,
  freeLineThrough,
  freePicksAlong,
  movingPoint,
} from '../tools/foldStepBuilder';
import {
  flapSeed,
  foldToolInput,
  foldToolInputKey,
  isLocated,
  locatesFoldThatStands,
  locatesLineAfterFirst,
  picksAlongLine,
  retakesLastPick,
  swivelMeetingLine,
  takesFoldAngle,
  takenPlanePick,
  takesLocatedLine,
  type FoldTools,
  type FoldToolState,
} from '../tools/foldToolState';
import { setFoldAngleDrag } from './foldAngleDrag';
import {
  extentClicks,
  nextExtentMode,
  type FoldExtentMode,
} from '../tools/precrease/precreaseExtent';
import {
  fanGiven,
  fanHasNoFourth,
  fanHingeRegion,
  nearestDirection,
  parallelSegments,
  petalHingeClicks,
  petalRegionKey,
  picksFanHinge,
  picksPetalRegion,
  picksSwivelPivot,
  squashAimable,
  squashTargetToward,
  steppedFourth,
  swivelEdgePick,
  swivelValleyFrom,
  type FoldSwivelValleyFrom,
} from '../tools/vertex/vertexStep';
import {
  SWIVEL_TARGET_FROM,
  type FoldSquashHinge,
  type FoldSwivelInput,
} from '../tools/vertex/vertexInputs';
import {
  swivelOffered,
  swivelReachesNothing,
  type FoldSwivelReachView,
} from '../tools/vertex/swivelReach';
import type { FoldLineBy } from '../tools/foldToolCatalog';
import { isFoldAltLatched } from './foldAltLatch';
import { resolveAlongPick } from './foldAlongLine';
import { repeatAxisHit, repeatHit } from '../repeat/repeatDrawn';
import { collapseDrawnOn } from '../creaseCollapse/creaseCollapseHistory';
import { useFoldCreaseCollapseHistory } from '../creaseCollapse/useFoldCreaseCollapseHistory';
import { toPair, transformLine } from './foldCanvasGeometry';
import {
  resolveFoldEdgePoint,
  resolveFoldPick,
  sameTarget,
  snappedPick,
  topSheetPointAt,
  type FoldHit,
  type FoldPick,
  type FoldPickRule,
  type FoldHitRadii,
  type FoldPaneId,
  type FoldPickIndex,
  type FoldPointPick,
  type FoldSegmentPick,
} from './foldPicking';
import { foldRefusalOnShow } from './foldHeldPreview';
import type { FoldToolPreview } from './useFoldToolPreview';
import { precreaseLayersPreview } from './foldCanvasModel';
import { flapLayerRows, picksLayers, toggledRows } from '../tools/precrease/precreaseLayers';
import type { FoldStateView } from './useFoldStateView';
import { foldPlacedHitTest, type FoldPlacedPicking } from './placed/foldPlacedPicking';
import { refuseFoldStep, selectFoldTool } from './foldToolGate';
import {
  foldCreaseFlapPick,
  foldCreaseOtherSidePick,
  foldFlapHinge,
  foldStandingLetter,
} from './foldStandingCreases';
import { swivelMeetingPick, swivelMeetings } from './vertex/swivelMeeting';
import { swivelOtherEndTaken } from './vertex/swivelOtherEnd';

/** A free point: Alt held, or on a touch screen its latch. */
export function freePointHeld(): boolean {
  return readHeldModifiers().alt || isFoldAltLatched();
}

/**
 * A fold along a located line, whose line a near miss's landmark line — or a
 * tilted open sink's square line — can take the place of: a crimp's first
 * line among them.
 */
function isAlongLine(
  op: FoldOp | undefined
): op is FoldPlainOp | FoldPrecreaseOp | FoldReverseOp | FoldCrimpOp | FoldTuckOp | FoldSinkOp {
  return (
    op?.kind === 'valley' ||
    op?.kind === 'mountain' ||
    op?.kind === 'precrease' ||
    op?.kind === 'inside-reverse' ||
    op?.kind === 'outside-reverse' ||
    op?.kind === 'crimp' ||
    op?.kind === 'pleat' ||
    op?.kind === 'tuck' ||
    op?.kind === 'open-sink' ||
    op?.kind === 'closed-sink' ||
    op?.kind === 'unsink'
  );
}

/** Every verb the canvas, its window, its rail and its keys share: one path whichever one presses. */
export interface FoldCanvasVerbs {
  setFreeLineSnap: (enabled: boolean) => void;
  selectTool: (id: FoldToolId) => void;
  selectLineMode: (id: FoldLineModeId, line?: 'first') => void;
  /** Add a turn as a step of its own, after the step on screen. */
  turn: (turn: TurnKind) => void;
  /** What a click at a point of a pane takes, for the tool's next click. */
  hitTest: (pane: FoldPaneId, at: { x: number; y: number }, radii: FoldHitRadii) => FoldHit | null;
  /** A click landed on a pane. */
  pick: (hit: FoldHit | null) => void;
  /** Fold the other side; whether there was a located line to swap the side of. */
  swapSide: () => boolean;
  toggleFlap: (flap: number) => void;
  /** A precrease's: pick or unpick a row's own layer (an index into the section's rows), and the rows joined to it. */
  toggleLayer: (row: number) => void;
  hoverFlap: (flap: number | null) => void;
  /** A precrease's: the row under the pointer in the layer picker. */
  hoverLayer: (row: number | null) => void;
  includeFlaps: (flaps: readonly number[]) => void;
  foldOtherWay: () => void;
  /** A valley's or mountain's fold angle, set by its row (`fold/tools/foldAngleWindow`). */
  setFoldAngle: (angle: number, input: 'slider' | 'typed') => void;
  /** The row's value under a drag, which the folded pane re-poses its picture to; null once let go. */
  dragFoldAngle: (angle: number | null) => void;
  /** Set the row to a fix's angle: the letter the op then stores, and the angle (`stop_at`, `opposite_direction` with `to`). */
  foldTo: (to: { kind?: 'valley' | 'mountain'; angle: number }) => void;
  pickFlap: (flap: FoldFlap) => void;
  useLine: (fix: FoldUseLineFix) => void;
  /**
   * Step through the choice the canvas's chooser shows (`foldCanvasChoice`):
   * the layer orders, the ways the tip opens, or the axiom's roots; whether
   * there was more than one to step through.
   */
  stepChoice: (delta: number) => boolean;
  choosingOrder?: () => boolean;
  /**
   * Commit the fold previewed; whether there was one to commit. Pressed while
   * the preview is still landing, it commits once it lands (or lets go if it
   * is refused), and says so.
   */
  commit: () => boolean;
  acceptOrder?: () => boolean;
  /**
   * Commit `op` in place of a Collapse's order on screen: the Collapse's op
   * for the order Edit layer order… chose in the Layer order dialog, from the
   * review or from Collapse's window, for the step whose key was `stepKey`
   * when the dialog opened
   * (`fold/creaseCollapse/useFoldCreaseCollapseConstraints`). Whether it
   * committed: not when the order on screen could not be committed, nor once
   * the step on screen is another, or not a Collapse.
   */
  acceptCollapseOrder?: (op: FoldCollapseOp, stepKey: string) => boolean;
  /** Escape's rung: let go of what the tool holds; whether it held anything. */
  cancel: () => boolean;
  /** Clear the Divide-line marks made on the step on screen. */
  clearMarks: () => void;
  // A compound fold's choices, one block per family.
  /** The reverse fold's kind, and a crimp's. */
  setReverseKind: (kind: FoldReverseKind | null) => void;
  /** Step through the ways the tip opens, and the layer orders listed. */
  stepOpening: (delta: number) => void;
  stepOrder: (delta: number) => void;
  /** How a crimp's second line is located. */
  setSecondLineMode: (mode: FoldSecondLineModeId) => void;
  /** A tuck's direction. */
  setTuckDirection: (direction: FoldDirection) => void;
  /** Step through the layers listed to tuck against. */
  stepTuckTarget: (delta: number) => void;
  toggleTuckPinned: (face: number) => void;
  /** Tuck against this listed layer instead: a refusal's `tuck_target` fix. */
  tuckTarget: (face: number) => void;
  // The vertex folds (`tools/vertex`), and what their refusals' buttons do.
  setVertexDirection: (direction: FoldDirection) => void;
  /** How a swivel is constructed: by its edge onto a line, or by its valley and mountain. */
  setSwivelInput: (mode: FoldSwivelInput) => void;
  /** A squash's hinge: the folded edge, or a line drawn. */
  setSquashHinge: (hinge: FoldSquashHinge) => void;
  /** A swivel on a folded edge's kind: its strip on top, or tucked between the layers. */
  setSwivelKind: (kind: FoldSwivelKind) => void;
  /** The layer a swivel's valley is on, where it reads two ways. */
  setSwivelValleyOn: (valleyOn: FoldSwivelValleyOn) => void;
  /** Take the swivel previewed as the first of two, and locate the swivel at the other end of the crease they share. */
  swivelOtherEnd: () => void;
  /** The same vertex fold, the other direction. */
  vertexOtherWay: () => void;
  /** Step through a fan's fourth-ray candidates; take one by its direction (a fix's). */
  stepEmergent: (delta: number) => void;
  takeEmergent: (direction: FoldModelPoint) => void;
  /** Step through how many layers at a fan's center are cut. */
  stepFanLayers: (delta: number) => void;
  /** Step a squash of several plies through the openings that land. */
  stepSquashOpening: (delta: number) => void;
  /** Put a squash's spine back onto its hinge line. */
  resetSquashTarget: () => void;
  /** Name a petal fold's hinge, or a swivel's target, by a crease or by two points. */
  setVertexLineBy: (lineBy: FoldLineBy) => void;
  /** Precrease a petal fold's hinge, or its kite, first: the Precrease tool through the hinge's ends, or on the edge-to-edge axiom. */
  precreaseLine: () => void;
  precreaseKite: () => void;
  /** A petal fold over a hinge crease whose kite is not creased: the same hinge by its ends, so the fold creases the kite. */
  petalByEnds: () => void;
  /** The sinks: the other kind of sink (its tool taken in hand, the line kept), and a closed sink's pockets. */
  otherSink: (kind: FoldSinkKind) => void;
  stepPocket: (delta: number) => void;
  // A precrease's extent (`tools/precrease`), and what its refusals' buttons do.
  /** Crease this much of the line. */
  setExtent: (extent: FoldExtentMode) => void;
  /** The extent after the one chosen, with the Precrease tool in hand; whether it was in hand. */
  cycleExtent: () => boolean;
  /** Crease the whole line instead of part of it. */
  useWholeLine: () => void;
  /** A segment too short to crease, as a pinch at its first point instead. */
  pinchInstead: () => void;
  /** Mark through every layer at the line, not the ones picked. */
  throughAllLayers: () => void;
  /** A point that stays put, swapped for the one at its spot on paper that folds (`FoldToolPreview.moverFix`). */
  useMovingPoint: () => void;
  /** A reverse fold with only the flaps its drawn line crosses, opened the way that lands (`FoldToolPreview.seedFix`). */
  useNarrowerSeed: () => void;
}

/** The verbs, whether a commit waits for the preview to land, and whether one is being added. */
export interface FoldCanvasVerbBinding {
  verbs: FoldCanvasVerbs;
  /** Enter was pressed before the preview landed: it commits once it has. */
  queued: boolean;
  /**
   * Whether a step these verbs committed is being added, read when asked: its
   * step can land on screen before the commit puts a tool held for one step
   * down (`useFoldPlacedToolDrop`).
   */
  committing: () => boolean;
}

/** A commit asked for before the preview landed: the tools' input then (`foldToolInputKey`), and the step on screen. */
interface FoldQueuedCommit {
  input: string;
  cursor: string | null;
}

/**
 * What a commit asked for before the preview landed does now — asked for the
 * tools' input then (`queued`, `foldToolInputKey`), with `input` theirs now:
 * nothing queued; wait while that input's step is still being built (a
 * reverse fold's tip or an axiom's roots still being asked about) or is
 * landing; review ambiguous orders, otherwise commit once landed; drop it
 * when it was refused, the input
 * changed, or nothing can be committed — a fan none of whose fourth creases
 * lands among them, a fold that stands left at the angle it stands at.
 */
export function queuedCommit(
  queued: string | null,
  preview: Pick<FoldToolPreview, 'step' | 'refused' | 'landing'> &
    Partial<Pick<FoldToolPreview, 'vertex' | 'orderResolution' | 'retaken' | 'angle'>>,
  readOnly: boolean,
  input: string
): 'idle' | 'wait' | 'review' | 'commit' | 'drop' {
  if (queued === null) return 'idle';
  const { step, landing } = preview;
  const refused = foldRefusalOnShow(preview);
  if (input !== queued || readOnly) return 'drop';
  // A fold that stands, its reach in, at the angle it stands at: there is nothing to commit.
  if (!step && preview.angle?.hinge?.unchanged) return 'drop';
  const resolution = preview.orderResolution;
  if (resolution && (resolution.inputKey !== input || resolution.waiting)) return 'wait';
  if (resolution?.required) return 'review';
  if (resolution?.failed || refused || fanHasNoFourth(preview.vertex?.base ?? null)) return 'drop';
  return !step || landing ? 'wait' : 'commit';
}

/** Which of the previewed fold's choices the canvas's chooser shows, and of how many: the one a folder makes last. */
export type FoldCanvasChoice = {
  kind: 'order' | 'opening' | 'target' | 'pocket' | 'root' | FoldVertexCanvasChoiceKind;
  index: number;
  count: number;
};

/** A vertex fold's choice the chooser steps through, beside its order: a rabbit ear's fourth ray, a swivel's ridge. */
export type FoldVertexCanvasChoiceKind = 'emergent' | 'ridge';

/**
 * What the compound fold in hand lists to choose from: the ways a reverse
 * fold's or a crimp's tip opens, the orders any of them leaves — a sink's
 * too — and the layers a tuck can go against. None for a plain fold.
 */
export function compoundListed(
  preview: Pick<FoldToolPreview, 'reverse' | 'crimp' | 'tuck' | 'sink'>
): {
  ways: number;
  orders: number;
  targets: number;
} {
  const opens = preview.reverse ?? preview.crimp;
  return {
    ways: opens?.ways.length ?? 0,
    orders: (opens ?? preview.tuck)?.orders.length ?? preview.sink?.orders ?? 0,
    targets: preview.tuck?.targets.length ?? 0,
  };
}

/**
 * A vertex fold's deepest choice with more than one answer — its layer
 * order, then a fan's fourth ray — since the fourth ray lists the orders
 * anew. Null when none has more than one, or for any other tool.
 */
function vertexCanvasChoice(preview: FoldToolPreview): FoldCanvasChoice | null {
  const vertex = preview.vertex;
  if (!vertex) return null;
  const { orders, order, emergent, fourths } = vertex;
  if (!preview.orderResolution && orders.length > 1)
    return {
      kind: 'order',
      index: Math.max(0, order ? orders.indexOf(order) : 0),
      count: orders.length,
    };
  if (vertex.base?.analysis.kind === 'rabbit-ear') return null;
  // Only the fourth creases — a swivel's ridges — that land, numbered among themselves.
  const at = emergent === null ? -1 : fourths.indexOf(emergent);
  const kind = vertex.base?.analysis.kind === 'swivel-by-edge' ? 'ridge' : 'emergent';
  return fourths.length > 1 && at >= 0 ? { kind, index: at, count: fourths.length } : null;
}

/**
 * The chooser on the canvas: the deepest choice with more than one answer —
 * the layer order, then the way the tip opens, the layer a tuck goes
 * against or the pocket a point sinks into (a vertex fold's fourth ray),
 * then the axiom's root — since each earlier choice resets the ones
 * after it. Null when none has more than one.
 */
export function foldCanvasChoice(
  preview: FoldToolPreview,
  tools: FoldToolState
): FoldCanvasChoice | null {
  const vertex = vertexCanvasChoice(preview);
  if (vertex) return vertex;
  const { ways, orders, targets } = compoundListed(preview);
  if (!preview.orderResolution && orders > 1)
    return { kind: 'order', index: Math.min(tools.compound.order, orders - 1), count: orders };
  if (ways > 1)
    return { kind: 'opening', index: Math.min(tools.compound.opening, ways - 1), count: ways };
  const tuck = preview.tuck;
  if (tuck && targets > 1) {
    const at = tuck.targets.findIndex((target) => target.face === tuck.target?.face);
    return { kind: 'target', index: Math.max(0, at), count: targets };
  }
  const sink = preview.sink;
  if (sink && sink.pockets.length > 1) {
    return {
      kind: 'pocket',
      index: Math.min(tools.compound.pocket, sink.pockets.length - 1),
      count: sink.pockets.length,
    };
  }
  const roots = preview.candidates?.length ?? 0;
  return roots > 1
    ? {
        kind: 'root',
        index: Math.min(
          preview.rootLine === 'second' ? (tools.secondRoot ?? 0) : tools.root,
          roots - 1
        ),
        count: roots,
      }
    : null;
}

/** What a committed op is called in `fold step added`; null for Import CP, which the canvas does not commit. */
function opKindOf(op: FoldOp): FoldStepAddedOpKind | null {
  switch (op.kind) {
    // Adjust order's step is added from the Layer order dialog, which counts it (`useFoldAdjustOrderTool`).
    case 'repeat':
    case 'unfold-to':
    case 'cp-jump':
    case 'adjust-order':
      return null;
    // A 3D turn is no canvas verb: the Rotate tool on a 3D state adds it and counts it
    // (`implementation-plans/fold-3d-hold-still.md`, L16).
    case 'rotate-3d':
      return null;
    default:
      return foldOpKindName(op.kind);
  }
}

/** What the tools knew of a swivel by its valley and mountain as it was committed. */
interface FoldSwivelCommitted {
  /** Made with its other end: the crease the two share, as the tools took it. */
  shared?: FoldSwivelShared;
  /** Where its valley read two ways: how the layer it folds on was settled. */
  valleyFrom?: FoldSwivelValleyFrom;
}

/** How a Collapse committed was made, beyond its op: read from the tools before the commit lets go of them. */
interface FoldCollapseCommitted {
  /** How many layer orders it had to choose among. */
  orders: number;
  /** Crease through all layers was on for a click or a line. */
  throughAllLayers: boolean;
  /** The panes its lines were drawn on. */
  drawnOn: FoldStepCollapseDrawnOn;
  /** What it held still: the paper picked with the pin, or its own. */
  hold: FoldStepCollapseHold;
}

/**
 * How a vertex fold named what it takes, as `fold step added` counts it: a
 * petal fold's hinge, a swivel's form and target, and on a folded edge its
 * kind.
 */
function vertexFormOf(op: FoldOp, swivel: FoldSwivelCommitted): FoldStepVertexForm | undefined {
  if (op.kind === 'petal') return { hinge: 'ends' in op ? 'points' : 'crease' };
  if (op.kind === 'squash') return { squashHinge: op.hinge ? 'line' : 'folded' };
  if (op.kind !== 'swivel') return undefined;
  if (isSwivelValleyMountainOp(op)) {
    const pair = op.otherEnd && swivel.shared ? { swivelShared: swivel.shared } : {};
    // Its valley's layer: behind when either swivel's valley is the crease behind.
    const behind = [op, ...(op.otherEnd ? [op.otherEnd] : [])].some(
      (made) => swivelValleyOnOf(made) === 'behind'
    );
    return {
      swivelForm: 'valley_mountain',
      swivelKind: swivelKindOf(op),
      ...pair,
      swivelValley: behind ? 'behind' : 'front',
      ...(swivel.valleyFrom ? { swivelValleyFrom: swivel.valleyFrom } : {}),
    };
  }
  if (!isSwivelEdgeOp(op)) return { swivelForm: 'rays' };
  if (isSwivelOnFoldOp(op))
    return { swivelForm: 'fold', target: op.target.via, swivelKind: swivelKindOf(op) };
  return { swivelForm: 'edge', target: op.target.via };
}

/**
 * `defaulted`: the tools' seed was still the default top flap when the step
 * was committed, so a flaps seed is the top flap taken by default, not
 * flaps the folder picked (`layer_scope: top`). `placement`: where the step
 * went on the path, read before the commit moved the cursor onto it; none
 * for a step rebuilt in place.
 */
function trackCommitted(
  op: FoldOp,
  defaulted: boolean,
  swivel: FoldSwivelCommitted,
  committed: FoldAddedPlacement | null,
  collapse: FoldCollapseCommitted,
  fold3d?: FoldStep3dDetails
): void {
  const placement = committed ?? undefined;
  const kind = opKindOf(op);
  if (!kind || op.kind === 'rotate-3d') return;
  // A rotation says how far it turned, bucketed: a preset, or `other` for an exact angle.
  if (op.kind === 'rotate') {
    trackFoldStepAdded(kind, { amount: rotationBucket(op.rotate) }, placement);
    return;
  }
  // A vertex fold takes no line and no layer scope of a plain fold's: how it named its own lines instead.
  if (isVertexOp(op)) {
    const vertex = vertexFormOf(op, swivel);
    trackFoldStepAdded(kind, vertex ? { vertex } : undefined, placement);
    return;
  }
  if (
    op.kind === 'turn' ||
    op.kind === 'cp-jump' ||
    op.kind === 'adjust-order' ||
    op.kind === 'unfold-to' ||
    op.kind === 'repeat'
  ) {
    trackFoldStepAdded(kind, undefined, placement);
    return;
  }
  // A Collapse locates no line and takes no layers: what it changed and added, among how many orders, and how.
  if (op.kind === 'collapse') {
    const folds = [...op.creases, ...(op.newCreases ?? [])];
    trackFoldStepAdded(
      kind,
      {
        collapse: {
          creases: op.creases.length,
          newCreases: (op.newCreases?.length ?? 0) + (op.newMarks?.length ?? 0),
          // Its folds short of flat, as stored: an entry carries an angle only then.
          openCreases: folds.filter(({ angle }) => angle !== undefined).length,
          ...collapse,
        },
      },
      placement
    );
    return;
  }
  const via = 'line' in op ? op.line.via : 'crease';
  // A precrease says how much of its line it creased.
  const extent = op.kind === 'precrease' ? (op.extent?.kind ?? 'whole') : null;
  const layerScope = defaulted && op.seed.scope === 'flaps' ? 'top' : op.seed.scope;
  trackFoldStepAdded(
    kind,
    {
      layerScope,
      via,
      ...(extent ? { extent } : {}),
      ...(op.kind === 'precrease' ? { precreaseLayers: op.layers ?? 'carried' } : {}),
      ...(op.kind === 'tuck' ? { targetCount: 1 + (op.additionalTargets?.length ?? 0) } : {}),
      ...((op.kind === 'valley' || op.kind === 'mountain') && op.landing?.kind === 'against'
        ? { targetCount: op.landing.targets.length }
        : {}),
      // A pleat says which end moved: the valley's by default, the mountain's with Swap.
      ...(op.kind === 'pleat' ? { pleatEnd: op.end ?? 'valley' } : {}),
      // A 3D step says how far it went and on what paper (`foldStep3dDetails`).
      ...(fold3d ? { fold3d } : {}),
    },
    placement
  );
}

/** A swivel's meeting point, clicked again: its first click's rule (`vertexInputs`). */
const SWIVEL_MEET_RULE = { snap: 'point', edges: true } as const;

/**
 * What a swivel's next line click may take: once its reach is known, only
 * an edge that can swing, then only a line that edge lands on — nothing
 * while the worker is asked (`swivelOffered`). Without a reach — a target
 * named by two points — any line but one parallel to the edge, which no
 * turn lays it on. Nothing to add for any other tool.
 */
function swivelOffer(
  tool: FoldToolState,
  reach: FoldSwivelReachView | null
): Pick<FoldPickRule, 'accept'> {
  if (tool.tool !== 'swivel' || tool.swivelInput === 'valley-mountain') return {};
  const offered = swivelOffered(reach, tool.picks);
  if (offered) return { accept: (segment: FoldSegmentPick) => offered(segment.edge) };
  const edge = swivelEdgePick(tool);
  if (!edge || tool.picks.length !== SWIVEL_TARGET_FROM) return {};
  return { accept: (segment: FoldSegmentPick) => !parallelSegments(segment.scene, edge.scene) };
}

/** Within this many sheet units, a second depth pick is the same spot, and goes a layer deeper. */
const SAME_SPOT = 1e-3;

/**
 * The marks made on a step — the sheet's own for null — every entry kept,
 * a newer build's among them: what a mark is added after, and a clear empties.
 */
export function marksMadeAt(
  sequence: FoldSequenceDocument | null,
  id: string | null
): readonly FoldMarkEntry[] {
  if (!sequence) return [];
  if (id === null) return sequence.sheetMarks ?? [];
  const node = sequence.steps.find((step) => step.id === id);
  return node && !isLockedStep(node) ? (node.marks ?? []) : [];
}

/**
 * An insert is under way (`foldInsertBusy`, `useFoldInsert`'s `busy`): Enter
 * commits nothing, a click on a pane picks nothing, and Escape stops the
 * insert before it lets go of anything else. The camera still moves.
 *
 * Nor does any verb make the crease another — its tool, its line mode, its
 * side, its layers, its extent, its direction, its root, a refusal's fix:
 * the insert writes the crease it took when it began, which must stay the
 * one on screen until it is written or stopped. Its key, its control in the
 * window and a fix's button alike come through the verbs.
 */
const insertBusy = (): boolean => useWorkspaceStore.getState().foldInsertBusy;

/**
 * The verbs the Fold canvas offers, bound to the session, the tools and the
 * fold previewed. Stable for the canvas's life: each reads what it needs
 * when it runs, so a key press, a button and a click are one path.
 *
 * `picking` is the index the panes are hit-tested through: the view's own,
 * or the spread folded pane's (`useFoldPaneSpread`), which finds the paper
 * where it is drawn. The view's by default.
 */
export function useFoldCanvasVerbs(
  session: FoldSessionSurface,
  tools: FoldTools,
  view: FoldStateView,
  preview: FoldToolPreview,
  picking?: FoldPickIndex | null,
  /** On a 3D state, its picks (`placed/foldPlacedPicking.ts`): the panes are hit-tested through a plane's index. */
  placed?: FoldPlacedPicking | null
): FoldCanvasVerbBinding {
  const live = useRef({ session, view, preview, picking, placed });
  // Before any handler can run: effects land ahead of the next event.
  useEffect(() => {
    live.current = { session, view, preview, picking, placed };
  });
  // What was picked was picked on the step on screen: another step — an
  // undo, a redo, a step chosen in the strip — starts the tool over. (A
  // commit has already let go of it; one queued there is let go below.)
  const cursorId = session.cursorId;
  useEffect(() => {
    tools.clear();
  }, [tools, cursorId]);
  // Collapse's clicks and lines are undone ahead of the sequence's steps.
  useFoldCreaseCollapseHistory(tools);

  /** The session as a verb adds a step through it (`addFoldStep`): the canvas's own verbs, as they are now. */
  const adding = useCallback(
    (): FoldAddStepSession => foldAddSession(live.current.session, foldSession().store),
    []
  );
  const committing = useRef(false);
  const isCommitting = useCallback(() => committing.current, []);
  // `asks`: where an insert asks what it must — the tool's window, or the insert's dialog for a
  // step with no window of its own (a turn from a key).
  const commitOp = useCallback(
    (
      op: FoldOp,
      choices?: Parameters<FoldSessionSurface['commitStep']>[1],
      asks: FoldInsertAsker = 'window'
    ) => {
      if (useFoldImportOrderUi.getState().choosing) return;
      // One insert at a time (D5), and nothing else committed while it runs.
      if (insertBusy()) return;
      // Where the step goes on the path — as the tool window, the strip and the Step pane say it
      // (`useFoldInsert`) — read before the commit moves the cursor onto it. Nowhere: under a newer
      // build's step, or in a read-only sequence, nothing is added, and the window says why.
      const fold = foldSession();
      const placed = foldPlacementOf(fold.store.getState(), tools.store.getState(), op);
      if (placed.placement === 'blocked') return;
      committing.current = true;
      const defaulted = tools.store.getState().seed.scope === 'top';
      const shared = tools.store.getState().otherEnd?.shared;
      const valley = live.current.preview.vertex?.valley;
      const swivel: FoldSwivelCommitted = {
        ...(shared ? { shared } : {}),
        ...(valley ? { valleyFrom: swivelValleyFrom(valley) } : {}),
      };
      // How a Collapse was made, read before the commit lets go of it.
      const { collapseUse } = tools.store.getState();
      const collapse: FoldCollapseCommitted = {
        orders: live.current.preview.creaseCollapse?.orders ?? 1,
        throughAllLayers: collapseUse.throughAll,
        drawnOn: collapseDrawnOn(collapseUse),
        hold: live.current.preview.creaseCollapse?.hold ?? 'default_root',
      };
      // A 3D step's plane: the one its line was picked on, in the state it folds.
      const pickedPlane = tools.store.getState().picks[0]?.placed?.plane;
      const placedScene = live.current.view.placedScene;
      const fold3d = foldStep3dDetails(
        op,
        live.current.view.placed === true,
        placedScene && pickedPlane !== undefined
          ? foldPlacedPlaneFrame(placedScene, pickedPlane)
          : null,
        // Which part of the Fold angle row set the angle (`fold_angle_input`), read before the commit clears it.
        tools.store.getState().angleInput ?? undefined
      );
      // Appended at the tip; anywhere else in before the next step, the later steps folding again
      // on top of it, the tools held meanwhile (D8). A rebuild in hand rebuilds its own step elsewhere.
      const placement = placed.placement === 'insert' ? 'insert' : 'append';
      void addFoldStep(adding(), op, choices, { placement, tools: tools.store, asks }).then(
        (added) => {
          committing.current = false;
          // Cancelled, the tool and its preview stay; refused, the preview
          // shows the refusal, as a commit's does; anything else changed
          // nothing, and the session has said so where it was a failure.
          // An insert answered with Insert anyway once it failed added its step (D9).
          if (added.status !== 'added') return;
          // A rebuild puts its step in place of the saved one: counted as no placement.
          const rebuilt = placed.placement === 'replace';
          const counted = rebuilt ? null : added.placement;
          trackCommitted(op, defaulted, swivel, counted, collapse, fold3d);
          tools.clear();
          // A rotation applied puts Rotate down, as Turn over is done at once:
          // left in hand, it would preview another turn on the step just made.
          // A Collapse is one step too: its creases are the state's it was made on.
          if (op.kind === 'rotate' || op.kind === 'collapse') tools.putDown();
        },
        (error: unknown) => {
          committing.current = false;
          reportError(error, { surface: 'fold:commit' });
        }
      );
    },
    [tools, adding]
  );

  // A commit asked for before the preview landed, by the tools' input it was
  // asked for and the step on screen it was asked on: committed when that
  // input's step lands there, let go when it is refused, the input changes, or
  // another step comes on screen. The input alone would not do: another step
  // starts the tool over, and leaves Rotate's input as it was. Never dropped
  // without a word: the window says it waits.
  const [queued, setQueued] = useState<FoldQueuedCommit | null>(null);
  const queuedHere = queued !== null && queued.cursor === cursorId ? queued : null;
  useEffect(() => {
    if (queued !== null && queued.cursor !== cursorId) {
      setQueued(null);
      return;
    }
    const now = queuedCommit(
      queued?.input ?? null,
      preview,
      session.readOnly,
      foldToolInputKey(tools.store.getState())
    );
    if (now === 'idle' || now === 'wait') return;
    setQueued(null);
    if (now === 'review') preview.orderResolution?.resume();
    if (now === 'commit' && preview.step) commitOp(preview.step.op, preview.step.choices);
  }, [queued, cursorId, preview, session.readOnly, commitOp, tools]);

  const verbs = useMemo<FoldCanvasVerbs>(() => {
    const state = () => tools.store.getState();
    /**
     * The step whose orders are reviewed, and how many there are, when its
     * order previewed can be committed now: landed, for the tools' input on
     * screen, with nothing else committing.
     */
    const acceptable = () => {
      const { preview, session } = live.current;
      const resolution = preview.orderResolution;
      if (
        !resolution ||
        resolution.waiting ||
        resolution.failed ||
        !preview.step ||
        !preview.landed ||
        preview.landing ||
        preview.refused ||
        session.readOnly ||
        committing.current ||
        resolution.inputKey !== foldToolInputKey(state())
      )
        return null;
      return { step: preview.step, count: resolution.count, reviewed: resolution.active };
    };
    /** Commit once the step for the tools' input `tool` lands on the step on screen now. */
    const queue = (tool: FoldToolState) =>
      setQueued({ input: foldToolInputKey(tool), cursor: live.current.session.cursorId });
    /** What picking each row of `section` chooses in a precrease: as its Layers section offers them. */
    const layerPicksOf = (section: FoldCrossSection) =>
      precreaseLayersPreview(
        state(),
        live.current.preview,
        section,
        live.current.view.scene?.sheet ?? null
      ).picks;

    /** A click on the folded paper while a fold is previewed: the stack there, one layer deeper each time. */
    const pickDepth = (at: { x: number; y: number }) => {
      const { view: shown, preview: previewed, session: current } = live.current;
      const step = previewed.step;
      const index = shown.index;
      if (
        !step ||
        !index ||
        isFoldTurnOp(step.op) ||
        step.op.kind === 'cp-jump' ||
        step.op.kind === 'adjust-order' ||
        step.op.kind === 'collapse' ||
        step.op.kind === 'unfold-to' ||
        step.op.kind === 'repeat'
      )
        return;
      const sheet = topSheetPointAt(index, at);
      if (!sheet) return;
      const seed = state().seed;
      const again =
        seed.scope === 'depth' &&
        Math.hypot(seed.at[0] - sheet[0], seed.at[1] - sheet[1]) <= SAME_SPOT;
      const asked = again && seed.scope === 'depth' ? seed.at : sheet;
      // A precrease's depth chooses layers (`precrease/precreaseLayers`): the
      // depths are those of the layers it creases, whatever is previewed now.
      // On a 3D state it is carried, as every fold's depth is (`picksLayers`).
      const op =
        step.op.kind === 'precrease' && picksLayers(state())
          ? { ...step.op, layers: 'chosen' as const }
          : step.op;
      void current
        .withCursor((engine, handle) => engine.depthChoices(handle, op, asked, step.choices))
        .then((answer) => {
          if (answer.status !== 'answered' || answer.value.status !== 'ok') return;
          const { choices } = answer.value;
          if (choices.length === 0) return;
          if (!again && choices.length > 1) trackFoldChoiceOffered('depth', choices.length);
          const now = state().seed;
          const position =
            now.scope === 'depth' && again
              ? choices.findIndex((choice) => choice.layers === now.choice)
              : -1;
          const next = choices[(position + 1) % choices.length]!;
          tools.setSeed({
            scope: 'depth',
            at: asked,
            scene: { x: at.x, y: at.y },
            choice: next.layers,
          });
        });
    };

    /** A click on the folded paper while a squash is previewed: its spine lands toward the point, from its vertex. */
    const aimSquash = (at: { x: number; y: number }) => {
      const { view: shown, preview: previewed } = live.current;
      const analysis = previewed.vertex?.base?.analysis;
      // Pockets squashing together take no target: the click aims nothing.
      if (
        !shown.index ||
        analysis?.kind !== 'squash' ||
        !squashAimable(previewed.vertex?.base ?? null)
      )
        return;
      const target = squashTargetToward(analysis.vertex, toPair(shown.index.toModel(at)));
      if (target) tools.setSquashTarget(target);
    };

    /** A fan's hinge region, clicked again while its fold is previewed: taken when it is another region. */
    const repickHinge = (pick: FoldPick) => {
      const now = state();
      const tool = now.tool;
      if (!isVertexTool(tool)) return;
      const fan = fanGiven({ tool, picks: now.picks });
      const region = (picks: readonly FoldPick[]) =>
        fan ? fanHingeRegion({ tool, picks }, fan) : null;
      const next = region([...now.picks.slice(0, -1), pick]);
      if (next === null || next === region(now.picks)) return;
      tools.repick(pick);
    };

    /** A petal fold's flap, clicked again while its fold is previewed: taken when it is other paper below the hinge. */
    const repetal = (pick: FoldPick) => {
      const now = state();
      const index = live.current.view.index;
      const last = now.picks.at(-1);
      if (!index || pick.kind !== 'free' || last?.kind !== 'free') return;
      const intent = {
        petalHinge: now.petalHinge,
        picks: now.picks,
        direction: now.vertexDirection,
      };
      const next = petalRegionKey(index, intent, pick.scene);
      if (next === null || next === petalRegionKey(index, intent, last.scene)) return;
      tools.repick(pick);
    };

    /** Step a fan's fourth crease through the ones that land, the only ones offered. */
    const stepFourth = (delta: number) => {
      const vertex = live.current.preview.vertex;
      const next = steppedFourth(vertex?.fourths ?? [], vertex?.emergent ?? null, delta);
      if (next !== null) tools.setEmergent(next);
    };

    /** A vertex fold the other way round, as its direction control turns it. */
    const vertexOtherWay = () => {
      const now = state();
      tools.setVertexDirection(now.vertexDirection === 'valley' ? 'mountain' : 'valley');
    };

    /** A petal fold's hinge clicks, and the flap clicked after them. */
    const petalPicks = () => {
      const now = state();
      const clicks = petalHingeClicks(now);
      return { hinge: now.picks.slice(0, clicks), flap: now.picks[clicks] };
    };

    /**
     * The hinge's two ends as points to click: the ends clicked, or a hinge
     * crease's ends, where the folded form puts them. Null before the hinge
     * is named.
     */
    const hingeEnds = (): [FoldPointPick, FoldPointPick] | null => {
      const { hinge } = petalPicks();
      const [first, second] = hinge;
      if (first?.kind === 'segment') {
        const end = (k: 0 | 1): FoldPointPick => ({
          kind: 'point',
          provenance: 'vertex',
          sheet: first.sheet[k],
          mark: null,
          scene: first.scene[k],
        });
        return [end(0), end(1)];
      }
      return first?.kind === 'point' && second?.kind === 'point' ? [first, second] : null;
    };

    /**
     * What a click at `at` on `pane` would take with the tools at `tool`,
     * resolved against `picked` (a 3D state's plane index), or else the
     * panes' own index. `retaking`: the click would take a refused line's
     * last click's place (`retakeHit`), so only a target under the pointer.
     */
    const hitIn = (
      picked: FoldPickIndex | null,
      pane: FoldPaneId,
      at: { x: number; y: number },
      radii: FoldHitRadii,
      tool: FoldToolState,
      retaking: boolean
    ): FoldHit | null => {
      // Collapse: the crease under the pointer, or where a new crease's end
      // goes, on either pane, whatever the line mode. Its pieces are its own,
      // not the pick index, which is prepared again for each landing it
      // previews: a click while that runs still sets a crease. On a 3D
      // preview's folded pane it reads them on the plane `picked`.
      if (tool.tool === 'collapse')
        return (
          live.current.preview.creaseCollapse?.hitTest(pane, at, radii, freePointHeld(), picked) ??
          null
        );
      const { view: shown, picking: drawn } = live.current;
      const index = picked ?? (drawn === undefined ? shown.index : drawn);
      // While a 3D state is on screen, Repeat's axes need no index before a
      // line is begun: none on the 3D picture, nor while the picture an axis
      // previews is put on the pane (`repeatAxisHit`; nothing on a model flat
      // throughout).
      if (!index)
        return tool.tool === 'repeat' && tool.picks.length === 0
          ? repeatAxisHit(live.current.preview.repeat ?? null, pane, at, radii)
          : null;
      // Repeat: its axes, drawn on both panes, and an axis of the folder's
      // own located with the line modes, while one may be taken.
      if (tool.tool === 'repeat')
        return repeatHit(
          index,
          pane,
          at,
          radii,
          tool,
          live.current.preview.repeat ?? null,
          freePointHeld()
        );
      // A fan's hinge region, or a petal fold's flap, picked or picked
      // again: the paper under the pointer, whose region the panes light —
      // off it, nothing.
      if (
        picksFanHinge(tool.tool, tool.picks.length) ||
        picksPetalRegion(tool.tool, tool.petalHinge, tool.picks.length)
      ) {
        const pick = resolveFoldPick(index, pane, at, radii, {
          snap: 'free',
          edges: false,
          free: false,
        });
        return { pane, at, pick: pick?.kind === 'free' && pick.sheet ? pick : null };
      }
      const model = foldToolInput(tool);
      const step = model ? nextStep(model, tool.picks.length) : null;
      // Located: a click on the paper picks layers, so what is under the
      // pointer is the paper itself, never a reference — and over a woven
      // section, which of its stacks the layer picker shows. A precrease of
      // part of its line takes its points along the line first: near the
      // line, the point of it under the pointer.
      if (!step) {
        if (picksAlongLine(tool) && shown.index) {
          const along = live.current.preview.extent?.along;
          const line = pane === 'folded' ? along?.folded : along?.creasePattern;
          const pick = line
            ? resolveAlongPick(shown.index, line, at, radii, freePointHeld())
            : null;
          if (pick) return { pane, at, pick };
        }
        const interval =
          pane === 'folded' ? wovenIntervalAt(live.current.preview.section, at) : null;
        return interval === null ? { pane, at, pick: null } : { pane, at, pick: null, interval };
      }
      const free = freePointHeld();
      // A swivel's mountain runs from where its valley meets a folded
      // edge: near there, a point the mountain's line takes is that point
      // exactly, unless a free point is asked for, or a free line's end
      // snaps to nothing.
      // At its other end, the second swivel's lines run from where the
      // crease the two share meets the other folded edge.
      const meetingLine = swivelMeetingLine(tool);
      const snaps =
        !free && (step.snap !== 'free' || (step.snapFree === true && tool.freeLineSnap));
      const meeting =
        meetingLine && snaps
          ? swivelMeetingPick(swivelMeetings(index, meetingLine), pane, at, radii.point, step.snap)
          : null;
      if (meeting) return { pane, at, pick: meeting };
      // A swivel's meeting point from which nothing can swing: a click
      // picks another point in its place, as its first click would.
      const reach = live.current.preview.vertex?.reach ?? null;
      const byEdge = tool.swivelInput !== 'valley-mountain';
      const remeet =
        tool.tool === 'swivel' && byEdge && tool.picks.length === 1 && swivelReachesNothing(reach);
      const pick = resolveFoldPick(index, pane, at, radii, {
        ...(remeet
          ? SWIVEL_MEET_RULE
          : { snap: step.snap, edges: step.edges, ...(step.kinds ? { kinds: step.kinds } : {}) }),
        free,
        snapFree: step.snapFree && tool.freeLineSnap,
        ...(remeet ? {} : swivelOffer(tool, reach)),
      });
      // A swivel's pivot may sit on a folded edge, where its creases meet:
      // the edge lights under the pointer. With the free-point key held
      // too — the engine finds where along it they meet, so a point placed
      // freely there would only make a pivot through every layer, which
      // no folder means on a folded edge (owner feedback, 2026-10-13).
      // By its valley and mountain, a swivel takes the line modes' picks instead.
      if ((byEdge && picksSwivelPivot(tool.tool, tool.picks.length)) || remeet) {
        const onFold = free ? resolveFoldEdgePoint(index, pane, at, radii, null) : null;
        return {
          pane,
          at,
          pick: onFold ?? (free ? pick : resolveFoldEdgePoint(index, pane, at, radii, pick)),
        };
      }
      // On a 3D state, Existing crease mode's first click on a flap, off every
      // crease, takes the crease it stands on (`foldFlapHinge`) — but not in a
      // refused crease's place: a click on a flap then picks its layers.
      const placedScene = live.current.view.placedScene;
      if (
        !pick &&
        !retaking &&
        picked &&
        placedScene &&
        takesFoldAngle(tool.tool) &&
        tool.lineMode === 'crease' &&
        tool.picks.length === 0
      ) {
        return { pane, at, pick: foldFlapHinge(placedScene, picked, pane, at) };
      }
      return { pane, at, pick };
    };

    /** What a click at `at` on `pane` would take with the tools at `tool` (`retaking` as `hitIn`'s). */
    const hitWith = (
      tool: FoldToolState,
      pane: FoldPaneId,
      at: { x: number; y: number },
      radii: FoldHitRadii,
      retaking = false
    ): FoldHit | null => {
      // A 3D state: a plane's index, the first pick's or the paper's under
      // the point — while the line is located from points, any plane they
      // all touch — and every pick carries where it was made.
      const placed = live.current.placed;
      if (!placed) return hitIn(null, pane, at, radii, tool, retaking);
      const resolve = (index: FoldPickIndex) => hitIn(index, pane, at, radii, tool, retaking);
      // Collapse, on a 3D preview: the folded pane's pieces on the plane of the paper under the
      // pointer, which it reads itself; the crease pattern's, its own as ever.
      if (tool.tool === 'collapse')
        return pane === 'folded'
          ? foldPlacedHitTest(placed, pane, at, [], radii.point, resolve)
          : hitIn(null, pane, at, radii, tool, retaking);
      const taken = takenPlanePick(tool);
      const hit = foldPlacedHitTest(
        placed,
        pane,
        at,
        taken ? [taken] : tool.picks,
        radii.point,
        resolve,
        !taken && locatesLineAfterFirst(tool)
      );
      // Repeat's axes need no plane's landmarks: before a line is begun, one is under the pointer where no index is.
      if (!hit && tool.tool === 'repeat' && tool.picks.length === 0)
        return repeatAxisHit(live.current.preview.repeat ?? null, pane, at, radii);
      // A crease taken as a fold that stands's own (Existing crease mode)
      // turns the flap it hinges alone, whichever side of it was clicked.
      const scene = live.current.view.placedScene;
      if (
        hit?.pick?.kind !== 'segment' ||
        !scene ||
        !takesFoldAngle(tool.tool) ||
        tool.lineMode !== 'crease' ||
        tool.picks.length > 0
      )
        return hit;
      return { ...hit, pick: foldCreaseFlapPick(scene, placed, pane, hit.pick) };
    };

    /** The letter a crease that stands, picked as the fold's own crease after `clicks` clicks, takes up with the pick; null for any other pick. */
    const standingLetter = (tool: FoldToolState, pick: FoldPick, clicks: number) => {
      // Existing crease mode's first click, never an axiom's reference.
      const ownCrease = clicks === 0 && takesFoldAngle(tool.tool) && tool.lineMode === 'crease';
      return ownCrease ? foldStandingLetter(live.current.view.placedScene, pick) : null;
    };

    /**
     * A click that takes `pick` takes a refused line's last click's place
     * (`retakesLastPick`): a target it snapped to (`snappedPick`), and another
     * than the last click's own. The same one again, or a point placed where
     * the pointer is, picks the layers there, as on any located line.
     */
    const retakes = (tool: FoldToolState, pick: FoldPick | null): pick is FoldPick => {
      const last = tool.picks.at(-1);
      return pick !== null && last !== undefined && snappedPick(pick) && !sameTarget(pick, last);
    };

    return {
      // A tool that needs flat paper, on a 3D state: a key to it says why (D6).
      // So does Precrease while a fold that stands is located, as the rail
      // and its disabled kind do: the crease is made already (the gate).
      // Like every verb that makes the crease another, it does nothing while
      // an insert runs (`insertBusy`).
      selectTool: (id) => {
        if (!insertBusy()) selectFoldTool(tools, id);
      },
      selectLineMode: (id, line) => {
        if (!insertBusy()) tools.selectLineMode(id, line);
      },

      turn: (turn) => {
        // Nothing is added while an insert runs, and the line in hand stays for it to go back to.
        if (insertBusy()) return;
        const op: FoldOp =
          turn.kind === 'turn-over'
            ? { kind: 'turn', axis: turn.axis }
            : { kind: 'rotate', rotate: turn.rotate };
        // Under a newer build's step, or in a read-only sequence, a turn adds nothing and says why,
        // as the rail's greyed-out Turn over does, and the line in hand stays. Part way along the
        // path it goes in before the next step (D8).
        const placed = foldPlacementOf(foldSession().store.getState(), state(), op);
        if (placed.placement === 'blocked') {
          refuseFoldStep(placed.reason);
          return;
        }
        tools.clear();
        // A turn has no window of its own: what its insert asks, it asks in the insert's dialog.
        commitOp(op, undefined, 'dialog');
      },

      hitTest: (pane, at, radii) => {
        // A click takes nothing while an insert runs: nothing is offered under the pointer either.
        if (insertBusy()) return null;
        const tool = state();
        // A refusal on show (`foldRefusalOnShow`): a target under the pointer
        // takes the line's last click's place, as that click would have; off
        // every target, and on the last click's own, the paper, whose layers a
        // click picks as on any located line.
        if (retakesLastPick(tool) && foldRefusalOnShow(live.current.preview)) {
          const retake = hitWith(
            { ...tool, picks: tool.picks.slice(0, -1) },
            pane,
            at,
            radii,
            true
          );
          if (retake && retakes(tool, retake.pick)) return retake;
        }
        return hitWith(tool, pane, at, radii);
      },

      pick: (hit) => {
        // Nothing can be folded or marked on a newer build's sequence, or from a step locked behind
        // one — nor while an insert runs, which holds the line in hand as it was.
        if (
          !hit ||
          live.current.session.readOnly ||
          live.current.session.cursor.status === 'locked' ||
          insertBusy()
        )
          return;
        const tool = state();
        // Collapse: a click sets the crease to the letter in hand, or lets it go.
        if (tool.tool === 'collapse') {
          live.current.preview.creaseCollapse?.pick(hit);
          return;
        }
        if (tool.tool === 'repeat') {
          const repeat = live.current.preview.repeat;
          // The axis hovered, held while the pane cannot say what is under the pointer, is the hover's alone.
          if (!repeat?.view.drawing || hit.held) return;
          // An axis drawn on the paper: taken.
          if (!hit.pick && hit.repeatAxis !== undefined) {
            repeat.verbs.setAxis(hit.repeatAxis);
            return;
          }
          if (!hit.pick) return;
          // A line drawn and refused: the next click starts another.
          if (isLocated(tool)) tools.clear();
          tools.pick(hit.pick);
          return;
        }
        if (isLocated(tool)) {
          // A refused line's target clicked (the hit test offers them): it
          // takes the last click's place, the clicks before it kept. While a
          // retake's answer is on its way, the refusal on show stays the one
          // it holds over (`FoldTools.retake`'s `held`).
          const { preview: shown } = live.current;
          const refused = foldRefusalOnShow(shown);
          if (refused && retakesLastPick(tool) && retakes(tool, hit.pick)) {
            const clicks = tool.picks.length - 1;
            const retaken = tools.retake(
              hit.pick,
              standingLetter(tool, hit.pick, clicks) ?? undefined,
              hit.retaken,
              !!shown.retaken
            );
            if (retaken && isLineTool(tool.tool))
              trackFoldLineRetried(tool.tool, refused.refusal.code);
            return;
          }
          if (picksAlongLine(tool)) {
            // A point along the line, for a segment's end or a pinch's centre;
            // while one is still to come, a click beside the line picks nothing.
            if (hit.pick?.kind === 'point') {
              tools.pickAlong(hit.pick);
              return;
            }
            if (tool.extentPicks.length < extentClicks(tool.extent)) return;
          }
          // The layers a click on the folded paper takes, along a line or a crease alike.
          if (hit.pane === 'folded' && isLineTool(tool.tool)) pickDepth(hit.at);
          // A squash's spine lands toward the point clicked on the folded paper.
          else if (hit.pane === 'folded' && tool.tool === 'squash') aimSquash(hit.at);
          // A fan's hinge region, picked again in another region, on either pane.
          else if (hit.pick && picksFanHinge(tool.tool, tool.picks.length)) repickHinge(hit.pick);
          // A petal fold's flap, picked again below the hinge, on either pane.
          else if (hit.pick && picksPetalRegion(tool.tool, tool.petalHinge, tool.picks.length))
            repetal(hit.pick);
          return;
        }
        if (!hit.pick) return;
        // A swivel's meeting point from which nothing can swing: the point clicked takes its place.
        if (
          tool.tool === 'swivel' &&
          tool.picks.length === 1 &&
          hit.pick.kind === 'point' &&
          swivelReachesNothing(live.current.preview.vertex?.reach ?? null)
        ) {
          tools.repick(hit.pick);
          return;
        }
        // A crease that stands, picked first as the fold's own crease: the
        // letter that keeps it where it stands is taken up with the pick, so
        // the Fold angle row starts at its angle; the next locate gives the
        // folder's back.
        const standing = standingLetter(tool, hit.pick, tool.picks.length);
        // On a 3D state, a point taken on another plane takes the points before it on that plane's paper.
        tools.pick(hit.pick, standing ?? undefined, hit.retaken);
        if (tool.tool !== 'divide-line') return;
        // The Divide line takes one click: the mark is made at once.
        const segment = hit.pick;
        if (segment.kind !== 'segment') {
          tools.clear();
          return;
        }
        const { divide } = state();
        const mark: FoldMark = {
          id: randomFoldId('fmark'),
          from: segment.sheet[0],
          to: segment.sheet[1],
          divide:
            divide.mode === 'count'
              ? { mode: 'count', parts: divide.parts }
              : { mode: 'ratio', ratio: divide.ratio },
        };
        const cursor = live.current.session.cursorId;
        const store = useWorkspaceStore.getState();
        // On the step it was made on — the sheet's own list for the flat
        // sheet — after the marks already there: one undo entry (plan D6).
        if (
          store.setFoldMarks(cursor, [
            ...marksMadeAt(shownFoldSequence(store)?.document ?? null, cursor),
            mark,
          ])
        ) {
          trackFoldMarkAdded(divide.mode);
        }
        tools.clear();
      },

      // A crease that stands, picked as the fold's own: the paper across it
      // lies in another plane, so Swap picks it from there and that side
      // turns, its own letter taken up (`foldCreaseOtherSidePick`). Any
      // other fold swaps its side in its plane. Taken, and nothing done, while
      // an insert runs.
      swapSide: () => {
        if (insertBusy()) return true;
        const tool = state();
        const scene = live.current.view.placedScene;
        const placed = live.current.placed;
        const first = tool.picks[0];
        if (scene && placed && first && locatesFoldThatStands(tool)) {
          const other = foldCreaseOtherSidePick(scene, placed, first.pane ?? 'folded', first);
          if (other) return tools.swapCrease(other, foldStandingLetter(scene, other) ?? undefined);
        }
        return tools.swapSide();
      },

      toggleFlap: (flap) => {
        if (insertBusy()) return;
        const { section, reverse, crimp, seed } = live.current.preview;
        const target = section?.flaps[flap];
        if (!section || !target) return;
        // A precrease's chip chooses that flap's layers (`precrease/precreaseLayers`),
        // on flat paper; on a 3D state it picks the flap, as every fold's does.
        if (picksLayers(state())) {
          tools.setSeed(
            toggledRows(state().seed, section, flapLayerRows(section, flap, layerPicksOf(section)))
          );
          return;
        }
        // A flap the reverse fold or crimp cannot land without stays picked, however it is pressed.
        if (((reverse ?? crimp)?.locked ?? []).some((locked) => sameFlap(locked, target))) return;
        tools.toggleFlap(target, section.flaps, seed);
      },

      toggleLayer: (row) => {
        const { section } = live.current.preview;
        if (!section || !picksLayers(state()) || insertBusy()) return;
        // The rows a fold the line crosses joins come with it: they only crease together.
        const rows = layerPicksOf(section)[row]?.rows ?? [];
        if (rows.length > 0) tools.setSeed(toggledRows(state().seed, section, rows));
      },

      hoverFlap: tools.setHoveredFlap,
      hoverLayer: tools.setHoveredLayer,

      includeFlaps: (flaps) => {
        const analysis = live.current.preview.analysis;
        const section = live.current.preview.section;
        if (!analysis || insertBusy()) return;
        // The fix's flaps join what the seed picked, never replace it: the
        // flaps picked, or — for the default top flap, or a stack picked by
        // depth, which a reverse fold's tip grows into whole flaps — the
        // flaps the analysis says it named.
        const seed = state().seed;
        const picked: FoldFlap[] =
          seed.scope === 'flaps'
            ? [...seed.flaps]
            : analysis.picked.flatMap((index) => analysis.flaps[index] ?? []);
        for (const flap of flaps) {
          const named = analysis.flaps[flap];
          if (named && !picked.some((each) => sameFlap(each, named))) picked.push(named);
        }
        tools.setSeed(flapSeed(picked, section?.flaps ?? analysis.flaps));
      },

      foldOtherWay: () => {
        if (insertBusy()) return;
        const tool = state();
        if (tool.tool === 'valley') tools.selectTool('mountain');
        else if (tool.tool === 'mountain') tools.selectTool('valley');
        else if (tool.tool === 'precrease')
          tools.setPrecreaseDirection(tool.precreaseDirection === 'valley' ? 'mountain' : 'valley');
        else if (tool.tool === 'tuck')
          tools.setTuckDirection(tool.tuckDirection === 'valley' ? 'mountain' : 'valley');
        else if (isVertexTool(tool.tool)) vertexOtherWay();
      },

      // The fold angle: the row's value goes to the tools, where the next step is built from it;
      // a drag only re-poses the picture (`foldAngleDrag`), and asks the engine nothing.
      setFoldAngle: (angle, input) => {
        setFoldAngleDrag(null);
        tools.setAngle(angle, input);
      },
      dragFoldAngle: (angle) => setFoldAngleDrag(angle),
      foldTo: ({ kind, angle }) => {
        const tool = state().tool;
        if (!takesFoldAngle(tool)) return;
        // The fix names the letter the op stores; the tool is the letter as seen, which differs from it
        // exactly where the stored one does from the step's own.
        const stored = live.current.preview.step?.op.kind;
        if (kind && (stored === 'valley' || stored === 'mountain') && kind !== stored) {
          tools.selectTool(tool === 'valley' ? 'mountain' : 'valley');
        }
        setFoldAngleDrag(null);
        tools.setAngle(angle, 'slider');
      },

      // The ways listed are the kind's: the way on screen stays shown when it lands as this kind too.
      setReverseKind: (kind) => {
        const opens = live.current.preview.reverse ?? live.current.preview.crimp;
        const at = opens?.tip && opens.way ? openingForKind(opens.tip, opens.way, kind) : undefined;
        tools.setReverseKind(kind, at);
      },

      stepOpening: (delta) => tools.stepOpening(delta, compoundListed(live.current.preview).ways),

      // The layer orders the compound fold previewed lists: a reverse fold's,
      // a crimp's, a tuck's, a sink's or a vertex fold's.
      stepOrder: (delta) => {
        const resolution = live.current.preview.orderResolution;
        if (resolution?.active) resolution.step(delta);
        else if (!resolution)
          tools.stepOrder(
            delta,
            compoundListed(live.current.preview).orders ||
              (live.current.preview.vertex?.orders.length ?? 0)
          );
      },

      setSecondLineMode: (mode) => tools.setSecondLineMode(mode),

      setTuckDirection: (direction) => tools.setTuckDirection(direction),

      stepTuckTarget: (delta) => {
        const tuck = live.current.preview.tuck;
        if (!tuck || tuck.targets.length <= 1) return;
        tools.setTuckTarget(steppedTuckTarget(tuck.targets, tuck.target?.face ?? null, delta));
      },

      tuckTarget: (face) => tools.setTuckTarget(face),
      toggleTuckPinned: (face) => tools.toggleTuckPinned(face),

      // The vertex folds' choices, and what their refusals' buttons do.
      setVertexDirection: (direction) => tools.setVertexDirection(direction),

      setSwivelInput: tools.setSwivelInput,
      setSquashHinge: tools.setSquashHinge,
      setSwivelKind: (kind) => tools.setSwivelKind(kind),
      setSwivelValleyOn: (valleyOn) => tools.setSwivelValleyOn(valleyOn),
      swivelOtherEnd: () => {
        const { preview, session, view, picking } = live.current;
        if (session.readOnly) return;
        // In the frame its meeting points are found in (`hitTest`).
        const index = picking === undefined ? view.index : picking;
        // The engine's answer for the op it folds: its valley's layer as chosen.
        const first = swivelOtherEndTaken(
          index,
          state(),
          preview.vertex?.answer ?? null,
          preview.locatedLine
        );
        if (!first) return;
        setQueued(null);
        tools.takeOtherEnd(first);
      },

      vertexOtherWay,

      stepEmergent: (delta) => stepFourth(delta),

      takeEmergent: (direction) => {
        const analysis = live.current.preview.vertex?.base?.analysis;
        // A fan's fourth ray, or a swivel's ridge: the one the direction names.
        const listed =
          analysis?.kind === 'swivel-by-edge'
            ? analysis.ridges
            : analysis?.kind === 'rabbit-ear' || analysis?.kind === 'swivel'
              ? analysis.candidates
              : null;
        const k = listed ? nearestDirection(listed, direction) : null;
        if (k !== null) tools.setEmergent(k);
      },

      stepFanLayers: (delta) => {
        const layers = live.current.preview.vertex?.layers ?? 0;
        if (layers <= 1) return;
        const now = state().compound.fanLayers ?? layers;
        const next = ((((now - 1 + delta) % layers) + layers) % layers) + 1;
        tools.setFanLayers(next >= layers ? null : next);
      },

      stepSquashOpening: (delta) => {
        const squash = live.current.preview.vertex?.squash;
        if (!squash) return;
        // Among the openings that land, round and round (the fourth creases' stepping);
        // the step stores one only off the walls (`withOpening`).
        const next = steppedFourth(squash.openings, squash.opening, delta);
        if (next !== null) tools.setSquashOpening(next);
      },

      resetSquashTarget: () => tools.setSquashTarget(null),

      setVertexLineBy: (lineBy) => {
        const now = state();
        if (now.tool === 'petal') tools.setPetalHinge(lineBy);
        else if (now.tool === 'swivel') tools.setSwivelTarget(lineBy);
      },

      precreaseLine: () => {
        const ends = hingeEnds();
        // Precrease the hinge in the petal fold's direction, through its two ends and every layer: the
        // route the engine checked lands before offering it (`precrease_first`).
        tools.setPrecreaseDirection(state().vertexDirection);
        tools.selectTool('precrease');
        tools.setExtent('whole');
        tools.selectLineMode('axiom-1');
        for (const pick of ends ?? []) tools.pick(pick);
        tools.setSeed({ scope: 'all' });
      },

      precreaseKite: () => {
        // A kite crease folds a side edge onto the centre line: the edge-to-edge axiom.
        tools.setPrecreaseDirection(state().vertexDirection);
        tools.selectTool('precrease');
        tools.setExtent('whole');
        tools.selectLineMode('axiom-3');
      },

      petalByEnds: () => {
        const ends = hingeEnds();
        const { flap } = petalPicks();
        if (!ends) return;
        // The same hinge by its ends, and the flap as it was clicked: the fold creases what is missing.
        tools.setPetalHinge('points');
        for (const pick of [...ends, ...(flap ? [flap] : [])]) tools.pick(pick);
      },

      // The sinks'.
      otherSink: (kind) => tools.selectTool(kind === 'open' ? 'open-sink' : 'closed-sink'),

      stepPocket: (delta) =>
        tools.stepPocket(delta, live.current.preview.sink?.pockets.length ?? 0),

      // A precrease's extent.
      setExtent: (extent) => {
        if (!insertBusy()) tools.setExtent(extent);
      },

      cycleExtent: () => {
        const now = state();
        if (now.tool !== 'precrease') return false;
        // Taken, and nothing done, while an insert runs.
        if (!insertBusy()) tools.setExtent(nextExtentMode(now.extent));
        return true;
      },

      useWholeLine: () => {
        if (!insertBusy()) tools.setExtent('whole');
      },

      pinchInstead: () => {
        if (insertBusy()) return;
        // The segment's first point is where the pinch goes.
        const [first] = state().extentPicks;
        tools.setExtent('pinch');
        if (first) tools.pickAlong(first);
      },

      setFreeLineSnap: (enabled) => {
        if (state().freeLineSnap === enabled) return;
        tools.setFreeLineSnap(enabled);
        trackFoldFreeLineSnapChanged(enabled);
      },

      throughAllLayers: () => {
        if (!insertBusy()) tools.setSeed({ scope: 'all' });
      },

      useMovingPoint: () => {
        const fix = live.current.preview.moverFix;
        if (fix && !insertBusy()) tools.swapPoint(fix.from, fix.to);
      },

      useNarrowerSeed: () => {
        const fix = live.current.preview.seedFix;
        if (!fix) return;
        tools.setSeed({ scope: 'flaps', flaps: fix.flaps });
        if (fix.opening > 0) tools.stepOpening(fix.opening, fix.ways);
      },

      pickFlap: (flap) => {
        if (!insertBusy()) tools.setSeed({ scope: 'flaps', flaps: [flap] });
      },

      useLine: (fix) => {
        if (insertBusy()) return;
        const { preview: previewed, view: shown } = live.current;
        if (fix.step) {
          tools.setOverride({ op: fix.step.op, choices: fix.step.choices });
          return;
        }
        // A near miss's landmark line: a model line, stored as the free line
        // through it, the same side moving. A compound fold's too: its tool
        // takes the line from the override — a crimp's first line — and
        // keeps choosing the rest along it (`useFoldReverseStep`,
        // `useFoldCrimpStep`, `useFoldTuckStep`); and a tilted open sink's
        // square line, its pocket and order chosen along it
        // (`useFoldSinkStep`). A fold the engine refused while resolving its
        // layer orders hands on no step (`useFoldOrderResolution`), so its
        // step is the one its picks built.
        const built = previewed.build.status === 'built' ? previewed.build.op : undefined;
        const op = previewed.step?.op ?? built;
        const index = shown.index;
        if (!index) return;
        const sceneLine = transformLine(index.scene.view_transform, fix.line);
        if (!op) {
          // No step to put it in: an axiom whose roots were refused as a
          // near miss, or a swivel whose edge ends before it would turn (its
          // plain fold along the bisector). The line is located as a free
          // line instead, its side the fix's — a swivel's folded the way it
          // was to fold.
          const picks = freePicksAlong(index, sceneLine);
          if (!picks) return;
          const before = state();
          tools.selectLineMode('free');
          if (isVertexTool(before.tool)) {
            tools.selectTool(before.vertexDirection);
          }
          for (const pick of picks) tools.pick(pick);
          if (defaultMovingSign(index, sceneLine, false) !== (fix.side === 'positive' ? 1 : -1))
            tools.swapSide();
          return;
        }
        if (!isAlongLine(op)) return;
        const through = freeLineThrough(index, sceneLine);
        const moving = movingPoint(index, sceneLine, fix.side === 'positive' ? 1 : -1);
        if (!through || !moving) return;
        const { moving: _moving, ...rest } = op;
        const seed = op.seed.scope === 'all' ? { moving: moving.sheet } : {};
        const tool = state().tool;
        if (takesFoldAngle(tool) && (rest.kind === 'valley' || rest.kind === 'mountain')) {
          // A valley's or mountain's line: the Fold angle row stays, and its angle is applied to this line as to
          // the picks' own — so the op is kept at the row's default, with what the angle is read about.
          const placed = state().picks[0]?.placed !== undefined;
          const plain = foldOpAtDefault(
            { ...rest, line: { via: 'free', through }, ...seed },
            tool,
            placed
          );
          tools.setOverride({
            op: plain,
            angled: { sceneLine, movingSign: fix.side === 'positive' ? 1 : -1 },
          });
          return;
        }
        tools.setOverride({ op: { ...rest, line: { via: 'free', through }, ...seed } });
      },

      choosingOrder: () =>
        !!useFoldImportOrderUi.getState().choosing ||
        live.current.preview.orderResolution?.active === true ||
        live.current.preview.repeat?.choosing === true,

      stepChoice: (delta) => {
        const imported = useFoldImportOrderUi.getState();
        if (imported.choosing) {
          const { component, choice, opened } = imported.choosing;
          const part = opened.components[component];
          const count = part?.orders ?? 1;
          const next = (choice[component] ?? 0) + delta;
          imported.flow?.choose(
            component,
            part?.truncated ? Math.max(0, Math.min(count - 1, next)) : (next + count) % count
          );
          return true;
        }
        // The tool's own choices make the crease another: taken, and nothing
        // done, while an insert runs.
        if (insertBusy()) return true;
        // A source operation's matching layer orders, while Repeat has one chosen.
        if (state().tool === 'repeat')
          return live.current.preview.repeat?.stepChoice(delta) ?? false;
        const resolution = live.current.preview.orderResolution;
        if (resolution?.active) {
          resolution.step(delta);
          return true;
        }
        const choice = foldCanvasChoice(live.current.preview, state());
        if (!choice) return false;
        switch (choice.kind) {
          case 'order':
            tools.stepOrder(delta, choice.count);
            break;
          case 'opening':
            tools.stepOpening(delta, choice.count);
            break;
          case 'target': {
            const tuck = live.current.preview.tuck;
            if (tuck)
              tools.setTuckTarget(
                steppedTuckTarget(tuck.targets, tuck.target?.face ?? null, delta)
              );
            break;
          }
          case 'pocket':
            tools.stepPocket(delta, choice.count);
            break;
          case 'root':
            tools.stepRoot(delta, choice.count, live.current.preview.rootLine);
            break;
          case 'emergent':
          case 'ridge':
            stepFourth(delta);
            break;
        }
        return true;
      },

      acceptOrder: () => {
        const accepted = acceptable();
        if (!accepted?.reviewed) return false;
        setQueued(null);
        trackFoldOrderResolved('accepted', 'tool', accepted.count, 'pager');
        commitOp(accepted.step.op, accepted.step.choices);
        return true;
      },
      acceptCollapseOrder: (op, stepKey) => {
        const accepted = acceptable();
        if (!accepted || accepted.step.key !== stepKey || accepted.step.op.kind !== 'collapse')
          return false;
        setQueued(null);
        trackFoldOrderResolved(
          'accepted',
          'tool',
          accepted.count,
          accepted.reviewed ? 'dialog' : 'window'
        );
        commitOp(op, accepted.step.choices);
        return true;
      },
      commit: () => {
        if (useFoldImportOrderUi.getState().choosing) return true;
        // Taken, and nothing done: while an insert refolds Enter waits, and its
        // review is answered by a click (D3), never by Enter.
        if (insertBusy()) return true;
        const current = state();
        // A step that cannot be made from the step on screen — under a newer build's step, or in
        // a read-only sequence — adds nothing, nor waits to: the window's commit is disabled, and
        // its notice says why.
        const built = live.current.preview.step?.op ?? null;
        if (
          foldPlacementNow(foldSession().store.getState(), current, built)?.placement === 'blocked'
        )
          return false;
        // Rotate on a 3D state adds the turn pending on the picture shown, as one step (fold-3d-hold-still.md §5),
        // and nothing else: the flat Rotate's path has no step here, and would queue one for a flat state later.
        // Once the step is added Rotate is put down, as the flat Rotate's Apply puts it down (L30).
        if (current.tool === 'rotate' && live.current.view.placed) {
          const turn = foldTurnVerbs();
          return (
            turn !== null &&
            !live.current.session.readOnly &&
            turn.apply(
              (op) =>
                addFoldStep(adding(), op, undefined, {
                  placement: foldAddedPlacement(foldSession().store.getState()),
                  // Held while it goes in, as every tool's commit holds them (D8).
                  tools: tools.store,
                }),
              () => {
                tools.putDown();
              }
            )
          );
        }
        // The sequence tools commit their own steps: Repeat prepares, chooses
        // and saves; Unfold to step adds its step, or rebuilds a saved one.
        if (current.tool === 'repeat') return live.current.preview.repeat?.primary() ?? false;
        if (current.tool === 'unfold-to') return live.current.preview.unfold?.commit() ?? false;
        // Adjust order's commit opens the Layer order dialog, whose Apply adds the step.
        if (current.tool === 'adjust-order')
          return live.current.preview.adjustOrder?.open() ?? false;
        // Collapse commits only creases that land: nothing set, or set so they do not fold, has no step to wait for.
        if (
          current.tool === 'collapse' &&
          live.current.preview.creaseCollapse?.view.status !== 'landed'
        )
          return false;
        // A swivel by its valley and mountain, or a squash about a drawn
        // hinge: Enter takes the line located — the valley, or the hinge —
        // and the picks go on to the mountain, or the flap's end.
        if (takesLocatedLine(current)) {
          const { locatedLine } = live.current.preview;
          if (
            !locatedLine ||
            foldRefusalOnShow(live.current.preview) ||
            live.current.session.readOnly
          )
            return false;
          setQueued(null);
          tools.takeLine(locatedLine);
          return true;
        }
        const resolution = live.current.preview.orderResolution;
        if (live.current.session.readOnly) return false;
        // A refusal on show (`foldRefusalOnShow`) — this step's, or one held
        // over while this one's answer is on its way — commits nothing, as
        // the window's disabled commit says: Enter is never queued under it,
        // to fold unseen once the answer is in.
        if (foldRefusalOnShow(live.current.preview)) return false;
        // A confirmation made during search must review its answer if ambiguous.
        if (
          resolution &&
          (resolution.waiting || resolution.inputKey !== foldToolInputKey(current))
        ) {
          queue(current);
          return true;
        }
        if (resolution?.required) {
          setQueued(null);
          resolution.resume();
          return true;
        }
        if (resolution?.failed) return false;
        const { step, landing, extent, vertex } = live.current.preview;
        // A fan none of whose fourth creases lands: nothing to fold, or to wait for, until another hinge region is picked.
        if (!step && fanHasNoFourth(vertex?.base ?? null)) return false;
        // A partial precrease whose points along the line are still to be clicked has nothing to commit.
        if (extent?.state.status === 'incomplete') return false;
        // Nor has a fold that stands at the angle it stands at.
        if (!step && live.current.preview.angle?.hinge?.unchanged) return false;
        // Located, its step still being built (a reverse fold's tip, an
        // axiom's roots, being asked about) or still landing: committed once
        // it lands, never silently dropped.
        if (!step ? isLocated(state()) : landing) {
          queue(state());
          return true;
        }
        if (!step) return false;
        commitOp(step.op, step.choices);
        return true;
      },

      cancel: () => {
        // An insert under way stops first, back to the preview it came from;
        // the next Escape lets go of the line.
        if (live.current.session.cancelInsert()) return true;
        if (useFoldImportOrderUi.getState().choosing) {
          useFoldImportUiStore.getState().close();
          return true;
        }
        const resolution = live.current.preview.orderResolution;
        if (resolution?.active) {
          setQueued(null);
          resolution.back();
          return true;
        }
        // Escape steps back along the line first: the last point clicked on it.
        if (tools.unpickAlong()) {
          setQueued(null);
          return true;
        }
        // Repeat steps back on its own ladder (`useFoldRepeatTool`); Unfold
        // to step is put down, back to a saved step it was rebuilding.
        if (state().tool === 'repeat') {
          setQueued(null);
          return live.current.preview.repeat?.cancel() ?? false;
        }
        if (state().tool === 'unfold-to') {
          setQueued(null);
          live.current.preview.unfold?.putDown();
          return true;
        }
        // Collapse steps back on its own ladder: a new line's start placed,
        // then every crease set and line drawn (an edit Undo brings back),
        // and is put down by the next Escape.
        if (state().tool === 'collapse') {
          if (state().collapseStart !== null) {
            setQueued(null);
            tools.placeCollapseStart(null);
            return true;
          }
          if (tools.clearCollapse()) {
            setQueued(null);
            live.current.session.cancel();
            return true;
          }
        }
        // Rotate on a 3D state: a ring in hand goes back first, then the turn pending, the eye with it (L7, L10).
        if (state().tool === 'rotate' && live.current.view.placed && foldTurnVerbs()?.cancel()) {
          setQueued(null);
          return true;
        }
        // Rotate holds its preview from the moment it is in hand: Escape puts it down, and the turn with it.
        if (tools.putDown()) {
          setQueued(null);
          live.current.session.cancel();
          return true;
        }
        const tool = state();
        const held =
          tool.takenLine !== undefined ||
          tool.otherEnd !== undefined ||
          tool.picks.length > 0 ||
          tool.override !== null ||
          tool.seed.scope !== 'top' ||
          tool.swapped;
        if (!held) return false;
        setQueued(null);
        tools.clear();
        live.current.session.cancel();
        return true;
      },

      clearMarks: () => {
        const cursor = live.current.session.cursorId;
        useWorkspaceStore.getState().setFoldMarks(cursor, []);
      },
    };
  }, [tools, commitOp, adding]);

  return { verbs, queued: queuedHere !== null, committing: isCommitting };
}
