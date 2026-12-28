import { useFoldAxiomCandidates } from './useFoldAxiomCandidates';
import { buildPleatStep, pleatLines } from '../tools/pleat/pleatStep';
import type { FoldCrimpLines } from '../tools/crimp/crimpStep';
import { useFoldRepeatTool, type FoldRepeatTool } from '../repeat/useFoldRepeatTool';
import { useFoldOrderResolution, type FoldOrderResolution } from '../orders/useFoldOrderResolution';
import { useFoldUnfoldTool, type FoldUnfoldTool } from '../return/useFoldUnfoldTool';
import { useFoldAdjustOrderTool, type FoldAdjustOrderTool } from '../order/useFoldAdjustOrderTool';
import {
  useFoldCreaseCollapseTool,
  type FoldCreaseCollapseTool,
} from '../creaseCollapse/useFoldCreaseCollapseTool';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { trackFoldRefused } from '../../analytics';
import { reportError } from '../../monitoring';
import {
  canonicalFoldAngle,
  type FoldChoices,
  type FoldOp,
  type FoldPlainOp,
} from '../document/foldSequenceDocument';
import { foldPreviewWants } from '../engine/foldEnginePreview';
import type { FoldRootSectionHint } from '../engine/foldEngineRoots';
import {
  isPlacedFoldScene,
  type FoldAnalysis,
  type FoldAxiomCandidate,
  type FoldAxiomLine,
  type FoldCrossSection,
  type FoldEngineRefused,
  type FoldLayerGroup,
  type FoldPlacedScene,
  type FoldScene,
  type FoldStateScene,
  type FoldStateSummary,
  type FoldStepSummarised,
} from '../engine/foldEngineWire';
import { foldStepInputKey } from '../session/foldSessionEngine';
import {
  FOLD_PINCH_LENGTH_QUERY,
  FOLD_SCENE_QUERY,
  FOLD_STEP_SUMMARY_QUERY,
  foldActionQuery,
  foldCrossSectionQuery,
} from '../session/foldStateQueries';
import type { FoldSessionSurface } from '../session/useFoldSession';
import {
  axiomLineOfPicks,
  buildFoldStep,
  foldAngleDefault,
  foldLineOpAtAngle,
  locate,
  type FoldAngleAlong,
  type FoldStepBuild,
} from '../tools/foldStepBuilder';
import { foldAngleReach, foldBlockerOf } from '../tools/foldAngleReach';
import type { FoldAngleWindowView } from '../tools/foldAngleWindow';
import { useFoldAngleReach } from './useFoldAngleReach';
import { isFoldKind, isSinkTool, isVertexTool, usesLineMode } from '../tools/foldToolCatalog';
import { locatesWithLineModes } from '../tools/vertex/vertexInputs';
import { storedLine } from '../tools/vertex/vertexStep';
import { lineModeInput } from '../tools/foldToolRegistry';
import { rotateStepOp } from '../tools/rotate/rotateTool';
import {
  FOLD_EVERY_LAYER,
  foldToolInputKey,
  foldToolLineKey,
  picksAlongLine,
  retakesLastPick,
  takesFoldAngle,
  type FoldResolvedSeed,
  type FoldSeededToolState,
  type FoldToolState,
} from '../tools/foldToolState';
import { foldExtentState, type FoldExtentState } from '../tools/precrease/precreaseExtent';
import { picksLayers } from '../tools/precrease/precreaseLayers';
import { usePrecreaseLayerGroups } from '../tools/precrease/usePrecreaseLayerGroups';
import { lineSideKeyOf } from '../tools/topFlapSeed';
import { foldAlongLine, type FoldAlongLine } from './foldAlongLine';
import { sheetToScene, type FoldPick } from './foldPicking';
import { sideOf } from './foldCanvasGeometry';
import { foldHingeAlong } from './foldStandingCreases';
import { foldOpenCreaseAngles } from './foldCreasePatternLines';
import { foldUpSide } from '../tools/needsUpRetry';
import type { FoldMoverFix } from '../tools/moverStays';
import { useFoldMoverFix } from './useFoldMoverFix';
import { useFoldReverseSeedFix } from './useFoldReverseSeedFix';
import type { FoldReverseSeedFix } from '../tools/reverse/reverseSeedFix';
import type { FoldCompoundStepAnswer } from './useFoldCompoundAsk';
import type { FoldHeldAnswer } from './foldHeldPreview';
import type { FoldPreviewStep } from './foldPreviewArrows';
import { useFoldArrowStep } from './useFoldArrowStep';
import { useFoldCrimpStep, type FoldCrimpPreview } from './useFoldCrimpStep';
import { useFoldLineSection } from './useFoldLineSection';
import { useFoldReverseStep, type FoldReversePreview } from './useFoldReverseStep';
import { useFoldSinkStep, type FoldSinkPreview } from './useFoldSinkStep';
import { tuckRefusedWithFlaps, useFoldTuckStep, type FoldTuckPreview } from './useFoldTuckStep';
import { useFoldVertexStep, type FoldVertexPreview } from './vertex/useFoldVertexStep';
import { useFoldUpRetry } from './useFoldUpRetry';
import { foldShownAction, type FoldShownAction } from './placed/foldPlacedArrow';
import type { FoldStateView } from './useFoldStateView';

/** The step a fold tool previews and commits: the document's op and choices, keyed as the session keys them. */
export interface FoldToolStep {
  op: FoldOp;
  choices?: FoldChoices;
  key: string;
}

/** A previewed fold's landed state, including its new creases on the crease-pattern pane. */
export interface FoldLandedPreview<S extends FoldStateScene = FoldScene> {
  scene: S;
  summary: FoldStateSummary;
  /** The landed state's edge ids the fold added: drawn as its instruction. */
  added: ReadonlySet<number>;
}

/** Read the landed scene when the tool previews this kind of geometry. */
function landedSceneOf(
  scene: FoldStateScene | undefined,
  showPlaced: boolean
): FoldStateScene | null {
  if (!scene) return null;
  return isPlacedFoldScene(scene) && !showPlaced ? null : scene;
}

const isFlatLanded = (landed: FoldLandedPreview<FoldStateScene>): landed is FoldLandedPreview =>
  !isPlacedFoldScene(landed.scene);
const isPlacedLanded = (
  landed: FoldLandedPreview<FoldStateScene>
): landed is FoldLandedPreview<FoldPlacedScene> => isPlacedFoldScene(landed.scene);

/**
 * A precrease of part of its line, while it is being made: how far along its
 * points are, and its line ℓ on each pane, where those points are clicked
 * and drawn (`foldAlongLine`). Null for any other fold, for the whole line,
 * and before the line is located.
 */
export interface FoldExtentPreview {
  state: FoldExtentState;
  /** ℓ on the folded pane and on the crease pattern. */
  along: { folded: FoldAlongLine; creasePattern: FoldAlongLine };
}

/**
 * A located valley's or mountain's fold angle (`implementation-plans/fold-3d-folds.md`,
 * "Setting the angle"): the row's value, what the fold is along, and what its
 * reach offers.
 */
export interface FoldAnglePreview {
  /** The tools' angle, or the default (`foldAngleDefault`). */
  value: number;
  along: FoldAngleAlong;
  /** What the reach offers, what is in the way named; null while it is asked, or where the engine gave none. */
  reach: FoldAngleWindowView['reach'];
  /** The reach is still being asked. */
  asking: boolean;
  /**
   * A fold along a crease of a 3D state (plan, "Changing a fold that
   * stands", "Swap and Layers along a crease"): `unchanged` while the row is
   * at the angle the crease stands at, where there is nothing to commit;
   * `made` when the crease is folded already, flat or standing. Absent for
   * any other fold.
   */
  hinge?: { unchanged: boolean; made: boolean };
}

/** The angle a fold's reach is asked at: any short of flat, so the op names its reference face as an angled one does. */
const REACH_ANGLE = 90;

/** Two angles a step would store the same (`canonicalFoldAngle`). */
const sameFoldAngle = (a: number, b: number) => canonicalFoldAngle(a) === canonicalFoldAngle(b);

/** Everything the canvas knows of the fold the tools describe, tier by tier (plan D14). */
export interface FoldToolPreview {
  /** A located valley's or mountain's fold angle; null for any other fold, and before the line is located. */
  angle?: FoldAnglePreview | null;
  pleatLines?: FoldCrimpLines | null;
  /**
   * The line the picks locate for a construction of the line modes' own
   * (`locatesTakenLine`): a swivel by its valley and mountain's valley until
   * that is taken, then its mountain; a squash's drawn hinge until it is
   * taken. Null while none is located.
   */
  locatedLine?: NonNullable<FoldToolState['takenLine']> | null;
  orderResolution?: FoldOrderResolution | null;
  /** The axiom's roots for the picks, once the engine has named them; null for no axiom, or not yet. */
  candidates: readonly FoldAxiomCandidate[] | null;
  rootLine?: 'first' | 'second';
  build: FoldStepBuild;
  /**
   * The seed every step is built with: the tools' own, or its default flap
   * resolved against the section at the line (`useFoldLineSection`). Null
   * while that section is still being asked, when there is no step yet.
   */
  seed: FoldResolvedSeed | null;
  /** What a commit appends; null while nothing is located. */
  step: FoldToolStep | null;
  /** Tier 2: what moves. */
  analysis: FoldAnalysis | null;
  /** Tier 2: the layers at the line, with their flaps. */
  section: FoldCrossSection | null;
  /** The fold's picture on the state on screen: its line and its arrow; on a 3D state, with the plane it is drawn in. */
  action: FoldShownAction | null;
  /** What its arrows are drawn from on a flat state, once it has landed or been refused (`useFoldArrowStep`). */
  arrowStep?: FoldPreviewStep | null;
  /** Tier 3: the state it lands, once it has. Flat: a 3D landing's is `landedPlaced`, or none. */
  landed: FoldLandedPreview | null;
  /**
   * The spatial result of a Repeat, Pleat or Squash. Its new creases are the
   * instruction shown on the crease-pattern pane.
   */
  landedPlaced?: FoldLandedPreview<FoldPlacedScene> | null;
  /** Why it does not land; null while it does, or has not been asked. */
  refused: FoldEngineRefused | null;
  /**
   * Refused as its point staying put: the point at the same spot on paper
   * that folds, which lands it (`useFoldMoverFix`); null while none is known.
   */
  moverFix?: FoldMoverFix | null;
  /**
   * A reverse fold refused for its tip with more flaps than its drawn line
   * crosses: those flaps alone, which land it (`useFoldReverseSeedFix`);
   * null while none is known.
   */
  seedFix?: FoldReverseSeedFix | null;
  /** Tier 3 is in flight: nothing to commit yet. */
  landing: boolean;
  /**
   * The last answer for the same line on the same state, while a new seed's
   * step — or another kind, opening or order — is still being worked out or
   * landing: what the panes and the window show in place of the answers not
   * in yet (`foldShownPreview`). Null once this preview has its own answer,
   * and for another line.
   */
  held?: FoldHeldAnswer | null;
  /**
   * A refused line's answer, while the line a retake put in its place
   * (`FoldToolState.retakeOf`) is asked for and something is still to come
   * for it: what the window shows, dimmed, in place of the answers not in yet
   * (`foldWindowShown`). The panes draw the new line alone. Null once it has
   * its own answer, and once nothing is coming for it — a crease left at the
   * angle it stands at.
   */
  retaken?: FoldHeldAnswer | null;
  /** The reverse tool's: the tip as the engine described it, and the kind, opening and order taken. */
  reverse: FoldReversePreview | null;
  /** The crimp tool's: its tip at ℓ1 and both lines, and the kind, opening and order taken. */
  crimp: FoldCrimpPreview | null;
  /** The tuck tool's: the layers listed to tuck against, and the target and order taken. */
  tuck: FoldTuckPreview | null;
  /** A vertex tool's: its flap, line or fan as the engine described it, and the choices taken. */
  vertex: FoldVertexPreview | null;
  /** The sink tools': the point or sunk points as the engine described them, and the pocket and order taken. */
  sink: FoldSinkPreview | null;
  /** A partial precrease's: its points along the line, and the line on each pane. */
  extent: FoldExtentPreview | null;
  /**
   * A precrease's: the layers it can only crease together, each one pick of
   * its Layers section, with the creases that join them
   * (`tools/precrease/usePrecreaseLayerGroups`). Null for any other tool,
   * and while they are asked.
   */
  layerGroups?: readonly FoldLayerGroup[] | null;
  /**
   * The Rotate tool's: the state on screen as the rotation lands it — the
   * same model, seen turned — which the folded pane shows in its place.
   * Null for any other tool, and until it has landed. The crease pattern,
   * front up, does not turn: a rotation leaves `landed` null.
   */
  turned: FoldScene | null;
  /**
   * Unfold to step's, while it is in hand (`fold/return/useFoldUnfoldTool`):
   * its step is this preview's, previewed as any tool's.
   */
  unfold?: FoldUnfoldTool | null;
  /**
   * Repeat's, while it is in hand (`fold/repeat/useFoldRepeatTool`): it
   * prepares its own step and asks the session to preview it; `step` is the
   * one it previews, so its landed state is read here as any tool's is.
   */
  repeat?: FoldRepeatTool | null;
  /**
   * Adjust order's, while it is in hand (`fold/order/useFoldAdjustOrderTool`):
   * whether the Layer order dialog can open on the step on screen, and its
   * opening. It previews nothing.
   */
  adjustOrder?: FoldAdjustOrderTool | null;
  /**
   * Collapse's, while it is in hand (`fold/creaseCollapse/useFoldCreaseCollapseTool`):
   * the creases set and where they stand, its clicks, and its step — the
   * creases set and the order shown — previewed as any tool's.
   */
  creaseCollapse?: FoldCreaseCollapseTool | null;
}

const sectionKey = (analysis: FoldAnalysis) =>
  `${analysis.line.n[0]},${analysis.line.n[1]},${analysis.line.d}:${analysis.side}`;

/** The line and the side a built step folds, as the tools located them: what a new seed leaves alone. */
const lineSideKey = (build: FoldStepBuild) =>
  build.status === 'built' ? lineSideKeyOf(build.sceneLine, build.movingSign) : null;

/** The axiom line a fold's picks locate, once every click of it is in. */
function axiomLineOf({
  tool,
  lineMode,
  picks,
  swivelInput,
  squashHinge,
  takenLine,
}: Pick<
  FoldToolState,
  'tool' | 'lineMode' | 'picks' | 'swivelInput' | 'squashHinge' | 'takenLine'
>): FoldAxiomLine | null {
  const construction = { swivelInput, squashHinge, lineTaken: takenLine !== undefined };
  return usesLineMode(tool, construction)
    ? axiomLineOfPicks(lineMode, picks.slice(0, lineModeInput(lineMode).steps.length))
    : null;
}

/** No step built: a vertex fold builds none of a fold along a line's. */
const UNLOCATED: FoldStepBuild = { status: 'unlocated' };

/**
 * The fold the tools describe, through the session's pipeline (plan D14):
 * the axiom's roots, then the step built from the picks (`buildFoldStep`),
 * analysed (what moves), sectioned (the layers at the line), pictured (its
 * line and arrow) and previewed (the landed state), each asked once per
 * change and each answer kept only while it is for the step on screen.
 *
 * The session owns the preview and the analysis — the latest request wins,
 * and a move of the cursor lets them go — so a commit finds the very state
 * the folder saw. This hook asks for them and reads them back.
 */
export function useFoldToolPreview(
  session: FoldSessionSurface,
  view: FoldStateView,
  tools: FoldToolState
): FoldToolPreview {
  const { index } = view;
  // The session's verbs keep their identity across renders; the surface
  // object does not (its snapshot fields change with every answer), so the
  // effects below depend on the verbs alone, or each answer would ask again.
  const { analyse, preview, cancel, query, peek } = session;
  const state = session.cursor.state;
  const stateKey = state ? `${state.generation}:${state.id}` : null;

  // --- The axiom's roots, once per set of picks on a state: a root stepped
  // through, a flap hovered or a side swapped asks nothing. The picks change
  // identity only with a pick or a restart.
  const { tool, lineMode, picks, swivelInput, squashHinge, takenLine } = tools;
  const axiomLine = useMemo(
    () => axiomLineOf({ tool, lineMode, picks, swivelInput, squashHinge, takenLine }),
    [tool, lineMode, picks, swivelInput, squashHinge, takenLine]
  );
  // A fold that takes the top flap asks the layers at the root it takes next
  // (`useFoldLineSection`): they are asked with the roots.
  const viewTransform = index?.scene.view_transform ?? null;
  const hinted = viewTransform !== null && (isFoldKind(tool) || tool === 'tuck') && !tools.override;
  const sectionHint = useMemo<FoldRootSectionHint | null>(
    () =>
      hinted && viewTransform ? { viewTransform, root: tools.root, swapped: tools.swapped } : null,
    [hinted, viewTransform, tools.root, tools.swapped]
  );
  // On a 3D state the roots are those of the plane the first pick fixed.
  const ownRoots = useFoldAxiomCandidates(
    session,
    axiomLine,
    sectionHint,
    picks[0]?.placed?.on ?? null
  );
  const candidate = ownRoots?.candidates?.[tools.root] ?? ownRoots?.candidates?.[0] ?? null;
  const { secondLineMode } = tools;
  const secondAxiom = useMemo(
    () =>
      tool === 'pleat'
        ? axiomLineOfPicks(secondLineMode, picks.slice(lineModeInput(lineMode).steps.length))
        : null,
    [tool, secondLineMode, picks, lineMode]
  );
  const secondRoots = useFoldAxiomCandidates(
    session,
    secondAxiom,
    null,
    picks[0]?.placed?.on ?? null
  );
  const secondCandidate =
    secondRoots?.candidates?.[tools.secondRoot ?? 0] ?? secondRoots?.candidates?.[0] ?? null;
  // Keep the mountain's root picker available until valley picks begin.
  // Once they do, only the valley's independently stored choice can change.
  const rootLine =
    tool === 'pleat' && picks.length > lineModeInput(lineMode).steps.length ? 'second' : 'first';
  const candidates = (rootLine === 'second' ? secondRoots : ownRoots)?.candidates ?? null;

  // --- The section at the located line, and the seed resolved against it:
  // a fold that takes the top flap or the material at a picked tip has no
  // step until the section says which flap that is. Every step below is
  // built with the resolved seed, so what is previewed is what commits.
  const lineSection = useFoldLineSection(session, index, tools, candidate, secondCandidate);
  const findingSeed = lineSection.seed === null;
  const resolvedSeed = lineSection.seed ?? FOLD_EVERY_LAYER;
  const seeded = useMemo<FoldSeededToolState>(
    () => ({ ...tools, seed: resolvedSeed }),
    [tools, resolvedSeed]
  );

  // --- The step, built from the picks and every choice made since: a
  // plain fold's at once, a compound fold's once the engine has described
  // it — a reverse fold's tip (`useFoldReverseStep`), a crimp's
  // (`useFoldCrimpStep`), a tuck's targets (`useFoldTuckStep`), a sink's
  // point (`useFoldSinkStep`).
  const reverseStep = useFoldReverseStep(
    session,
    index,
    seeded,
    candidate,
    tools.tool === 'inside-reverse' && !findingSeed
  );
  const crimpStep = useFoldCrimpStep(session, index, seeded, candidate, tools.tool === 'crimp');
  // A tuck's targets are asked with its seed: not until its top flap is known.
  const tuckStep = useFoldTuckStep(
    session,
    index,
    seeded,
    candidate,
    tools.tool === 'tuck' && !findingSeed
  );
  const sinkStep = useFoldSinkStep(session, index, seeded, candidate, isSinkTool(tools.tool));
  const compoundStep: FoldCompoundStepAnswer | null =
    tools.tool === 'inside-reverse'
      ? reverseStep
      : tools.tool === 'crimp'
        ? crimpStep
        : tools.tool === 'tuck'
          ? tuckStep
          : isSinkTool(tools.tool)
            ? sinkStep
            : null;
  // A vertex fold's, once the engine has described its flap, line or fan.
  const vertexing = isVertexTool(tools.tool);
  // A swivel by its valley and mountain locates each line as a fold's line
  // is; a squash its drawn hinge, until it is taken.
  const locating =
    isVertexTool(tool) &&
    locatesWithLineModes(tool, { swivelInput, squashHinge, lineTaken: takenLine !== undefined });
  const located = useMemo(
    () =>
      index && locating
        ? locate({ lineMode, picks, candidate, swapped: false, seed: FOLD_EVERY_LAYER }, index)
        : null,
    [index, locating, lineMode, picks, candidate]
  );
  const locatedLine = useMemo(
    () =>
      located && !('status' in located)
        ? {
            line: located.line,
            ...(located.choices?.root ? { root: located.choices.root } : {}),
            sceneLine: located.sceneLine,
            ...(located.picked ? { picked: located.picked } : {}),
          }
        : null,
    [located]
  );
  // A swivel's line located now, as the op stores it: its mountain once the valley is taken, or a line at its other end.
  const swivelLocated = useMemo(
    () => (tool === 'swivel' ? storedLine(locatedLine ?? undefined) : undefined),
    [tool, locatedLine]
  );
  const vertexStep = useFoldVertexStep(session, index, tools, vertexing, swivelLocated);
  // A precrease of part of its line: its points along the line, and a pinch's
  // length, which the engine names for the state's sheet.
  const along = picksAlongLine(tools);
  const pinchLength = usePinchLength(session, along && tools.extent === 'pinch');
  const extentState = useMemo(
    () => (along ? foldExtentState(tools.extent, tools.extentPicks, pinchLength) : WHOLE),
    [along, tools.extent, tools.extentPicks, pinchLength]
  );
  // --- A valley's or mountain's reach each way, once per located line: the
  // Fold angle row's range, its detents and what is in the way. Asked of the
  // fold as it stores an angle (with its reference face), whatever the row
  // shows, since the query sets the angle aside.
  // A line a fix put in place of the picks' (a near miss's) takes the row's angle as theirs does.
  const overrideLine = takesFoldAngle(seeded.tool) ? (tools.override?.angled ?? null) : null;
  const angled = takesFoldAngle(seeded.tool) && (!tools.override || overrideLine !== null);
  const placedPicks = seeded.picks[0]?.placed !== undefined;
  // The side or the layers chosen (Swap, a flap or layer picked, a depth
  // clicked): a folded crease of a 3D state picked with neither turns the
  // flap clicked (`foldThatStands`).
  const chosen = tools.swapped || tools.seed.scope !== 'top';
  // The fix's line at an angle: what is previewed and committed in place of the picks' fold, and asked its reach.
  const overrideAt = useCallback(
    (angle: number | null): FoldPlainOp | null => {
      const override = tools.override;
      if (!override || !overrideLine || !index || !takesFoldAngle(seeded.tool)) return null;
      return foldLineOpAtAngle(override.op as FoldPlainOp, seeded.tool, angle, {
        index,
        ...overrideLine,
        placed: placedPicks,
      });
    },
    [tools.override, overrideLine, index, seeded.tool, placedPicks]
  );
  const reachAsk = useMemo(() => {
    if (!index || !angled || !takesFoldAngle(seeded.tool)) return null;
    if (overrideLine) {
      const op = overrideAt(REACH_ANGLE);
      const choices = tools.override?.choices;
      return op ? { op, ...(choices ? { choices } : {}) } : null;
    }
    if (findingSeed) return null;
    const built = buildFoldStep(
      {
        kind: seeded.tool,
        lineMode: seeded.lineMode,
        picks: seeded.picks,
        candidate,
        swapped: seeded.swapped,
        seed: seeded.seed,
        precreaseDirection: seeded.precreaseDirection,
        angle: REACH_ANGLE,
        chosen,
      },
      index
    );
    if (built.status !== 'built' || (built.op.kind !== 'valley' && built.op.kind !== 'mountain'))
      return null;
    return { op: built.op, ...(built.choices ? { choices: built.choices } : {}) };
  }, [
    index,
    angled,
    overrideLine,
    overrideAt,
    tools.override,
    findingSeed,
    seeded.tool,
    seeded.lineMode,
    seeded.picks,
    candidate,
    seeded.swapped,
    seeded.seed,
    seeded.precreaseDirection,
    chosen,
  ]);
  const reachOp = reachAsk?.op ?? null;
  const reachAnswer = useFoldAngleReach(session, reachAsk);
  const reached = reachAnswer?.status === 'reached' ? reachAnswer.reached : null;
  const offer = useMemo(
    () => (reached && reachOp ? foldAngleReach(reached, reachOp) : null),
    [reached, reachOp]
  );
  // Where a crease stands now, with the op's letter: what the row starts at (`foldAngleDefault`).
  const standing = offer?.standing ?? null;
  // A crease that stands open starts at its angle with either letter: with
  // the other letter that angle is the crease swung through flat to the
  // other side, so switching the letter keeps the row's number.
  const open =
    reached?.standing && reached.standing.angle > 0 && reached.standing.angle < 180
      ? reached.standing.angle
      : null;
  const placedScene = view.placedScene ?? null;
  // The angle the crease picked first stands open at on a 3D state, read off
  // the state on screen: where the row starts before the reach says it.
  const firstPick = seeded.picks[0];
  const sceneOpen = useMemo(
    () =>
      placedScene && firstPick?.kind === 'segment' && !firstPick.creaseMark
        ? (foldOpenCreaseAngles(placedScene.spatial).get(firstPick.edge) ?? null)
        : null,
    [placedScene, firstPick]
  );
  const startAt = standing ?? open ?? sceneOpen;
  const plainBuild = useMemo<FoldStepBuild>(() => {
    if (index && seeded.tool === 'pleat')
      return buildPleatStep({ ...seeded, candidate, secondCandidate }, index);
    if (!index || !isFoldKind(seeded.tool)) return { status: 'unlocated' };
    return buildFoldStep(
      {
        kind: seeded.tool,
        lineMode: seeded.lineMode,
        picks: seeded.picks,
        candidate,
        swapped: seeded.swapped,
        seed: seeded.seed,
        precreaseDirection: seeded.precreaseDirection,
        ...(extentState.status === 'ready' ? { extent: extentState.extent } : {}),
        ...(takesFoldAngle(seeded.tool) ? { angle: seeded.angle, standing: startAt, chosen } : {}),
      },
      index
    );
  }, [index, seeded, candidate, secondCandidate, extentState, startAt, chosen]);
  // A fold along a crease of a 3D state (`implementation-plans/fold-3d-folds.md`,
  // "Changing a fold that stands", "Swap and Layers along a crease"; Unfold
  // and Refold there): Existing crease mode's own fold, its side and layers
  // chosen as along a line. At the angle the crease stands at there is
  // nothing to commit, and while the reach has yet to say where that is,
  // nothing is built, so neither the unset op nor a guess is shown. A crease
  // standing open is at its own angle (`sceneOpen`) until the reach says so:
  // the row reads it and offers nothing to commit meanwhile.
  const hingeAlong =
    angled && !tools.override && placedPicks && plainBuild.status === 'built'
      ? plainBuild.along
      : undefined;
  const hinge = hingeAlong !== undefined && hingeAlong !== 'line';
  const rowAngle =
    hingeAlong !== undefined ? (seeded.angle ?? foldAngleDefault(hingeAlong, startAt)) : null;
  const standsAt = standing ?? (reachAnswer === null ? sceneOpen : null);
  const unchanged =
    hinge && rowAngle !== null && standsAt !== null && sameFoldAngle(rowAngle, standsAt);
  const hingeIdle = unchanged || (hinge && seeded.angle === null && reachAnswer === null);
  const angle = useMemo<FoldAnglePreview | null>(() => {
    // A fix's line is a line; the picks' own fold says what it is along.
    const along = overrideLine
      ? 'line'
      : plainBuild.status === 'built'
        ? plainBuild.along
        : undefined;
    if (!angled || !along) return null;
    // What is in the way is named on the state on screen, whose faces the reach names.
    const scene = view.placed ? placedScene : null;
    return {
      value: seeded.angle ?? foldAngleDefault(along, startAt),
      along,
      reach: offer
        ? {
            ...offer,
            below: foldBlockerOf(offer.below, scene),
            above: foldBlockerOf(offer.above, scene),
          }
        : null,
      asking: reachAnswer === null,
      ...(hinge ? { hinge: { unchanged, made: hingeAlong === 'bend' } } : {}),
    };
  }, [
    angled,
    overrideLine,
    plainBuild,
    seeded.angle,
    startAt,
    offer,
    reachAnswer,
    view.placed,
    placedScene,
    hinge,
    unchanged,
    hingeAlong,
  ]);
  // A precrease's Layers section picks layers a group at a time: the layers
  // its line can only crease together. Flat paper's alone: a 3D state's
  // precrease picks flaps (`picksLayers`), and the engine has no groups there.
  const layerGroups = usePrecreaseLayerGroups(session, plainBuild, picksLayers(tools));
  // While its points are still being clicked, the whole line's build stands
  // in for it: what moves and the layers at the line are the whole
  // precrease's (the engine marks through the same layers), but nothing is
  // previewed or committed until the extent is whole.
  const extentPending = extentState.status === 'incomplete' || extentState.status === 'length';
  const pleatDrawing = useMemo(
    () =>
      index && tools.tool === 'pleat'
        ? pleatLines({ ...seeded, candidate, secondCandidate }, index)
        : null,
    [index, tools.tool, seeded, candidate, secondCandidate]
  );
  const compounding = compoundStep !== null || tools.tool === 'pleat';
  const build = compoundStep ? compoundStep.build : vertexing ? UNLOCATED : plainBuild;
  const vertexBuilt = vertexStep.step;
  // The sequence tools: Unfold to step's step is built from its target, from
  // the moment it is in hand; Repeat prepares its own and previews it (a line
  // drawn on the folded pane read on the top layer of the state on screen).
  const unfold = useFoldUnfoldTool(session, tools);
  // On a 3D picture, Repeat finds its axes on the paper as drawn (the settled frame's map) and asks a drawn line's
  // roots of the state the picture shows.
  const repeatPlaced = view.placed
    ? { map: view.placedMap ?? null, state: view.shownState ?? null }
    : null;
  const repeat = useFoldRepeatTool(session, tools, index, repeatPlaced);
  // Adjust order previews nothing: its step is chosen in the Layer order dialog.
  const adjustOrder = useFoldAdjustOrderTool(session, tools);
  // Collapse's step is the creases set and the order shown, previewed as any step's: in 3D when folded short of flat,
  // where it reads the folded pane's planes through the settled frame's map, as Repeat does.
  const collapsePlaced = useMemo(
    () => (view.placed ? { map: view.placedMap ?? null, scene: view.placedScene ?? null } : null),
    [view.placed, view.placedMap, view.placedScene]
  );
  const creaseCollapse = useFoldCreaseCollapseTool(session, tools, view.scene, collapsePlaced);
  const collapsing = tools.tool === 'collapse';
  const collapseStep = creaseCollapse?.step ?? null;
  // A click changes the creases set, and Collapse has no step until the engine answers for them: the session keeps
  // the Collapse it last landed meanwhile, so the panes do not drop to the step on screen and back between clicks
  // (flat to 3D and back, its frame settling again). A refusal, or nothing set, lets it go.
  const collapseComing = creaseCollapse?.coming === true;
  const unfolding = tools.tool === 'unfold-to';
  const repeating = tools.tool === 'repeat';
  const showPlacedLanding = repeating || compounding || vertexing;
  const unfoldStep = unfold?.step ?? null;
  const repeatStep = repeat?.step ?? null;
  // Rotate's step is its rotation, from the moment it is in hand: it locates nothing. On a 3D state it
  // turns the model in 3D instead, which the folded pane previews itself (fold-3d-hold-still.md §5).
  const rotating = tools.tool === 'rotate' && !view.placed;
  const rotation = tools.rotation;
  const baseStep = useMemo<FoldToolStep | null>(() => {
    if (repeating) return repeatStep;
    if (unfolding) return unfoldStep;
    if (collapsing) return collapseStep;
    if (rotating) {
      const op = rotateStepOp(rotation);
      return { op, key: foldStepInputKey({ op }) };
    }
    if (extentPending) return null;
    // A plain fold's override is the whole step; a compound fold's is its
    // line, which its build already folds along. A vertex fold's step is
    // its own, built from the engine's answers.
    const held = compounding || vertexing ? null : tools.override;
    // A valley's or mountain's fix line, at the Fold angle row's angle.
    const lined = held && overrideLine ? overrideAt(seeded.angle) : null;
    if (held && overrideLine && !lined) return null;
    const override =
      held && lined ? { op: lined, ...(held.choices ? { choices: held.choices } : {}) } : held;
    // Until the top flap is known, the build is every layer's, which is not what will fold.
    // A fold that stands at its own angle, or before the reach says it, is no step.
    const built =
      build.status === 'built' && !findingSeed && !hingeIdle
        ? { op: build.op, choices: build.choices }
        : null;
    const chosen = override ?? (vertexing ? vertexBuilt : built);
    if (!chosen) return null;
    return {
      op: chosen.op,
      ...(chosen.choices ? { choices: chosen.choices } : {}),
      key: foldStepInputKey(chosen),
    };
  }, [
    repeating,
    repeatStep,
    unfolding,
    unfoldStep,
    collapsing,
    collapseStep,
    rotating,
    rotation,
    extentPending,
    compounding,
    vertexing,
    tools.override,
    overrideLine,
    overrideAt,
    seeded.angle,
    build,
    findingSeed,
    hingeIdle,
    vertexBuilt,
  ]);
  // A fold that leaves the model flat off the table is asked again with `up`:
  // the side D5 names, the staying paper's side that faced the camera (`foldUpSide`).
  const upSide = useMemo(() => {
    const op = baseStep?.op;
    const first = picks[0]?.placed;
    if (!first || !op || (op.kind !== 'valley' && op.kind !== 'mountain')) return first?.seen;
    if (!placedScene) return first.seen;
    // Whether the face at `on` moves: on the side that moves, along a line
    // or a crease alike, now that a crease's side is the tools' to choose.
    const along = overrideLine ?? (plainBuild.status === 'built' ? plainBuild : null);
    const at = index && op.on ? sheetToScene(index.scene, op.on) : null;
    if (!along || !index || !at) return first.seen;
    const moves = Math.sign(sideOf(along.sceneLine, at)) === along.movingSign;
    // Along a crease, the crease itself; along a line, the crease that stands along it.
    const crease = picks[0]?.kind === 'segment' && !picks[0].creaseMark ? picks[0].edge : null;
    const hinge =
      op.line.via === 'crease' ? crease : foldHingeAlong(placedScene, index, along.sceneLine);
    return foldUpSide(op, { scene: placedScene, first, hinge, moves });
  }, [baseStep, picks, placedScene, overrideLine, plainBuild, index]);
  const upRetry = useFoldUpRetry(baseStep, upSide);
  const resolvedOrders = useFoldOrderResolution(session, upRetry.step, foldToolInputKey(tools));
  const step = resolvedOrders.step;
  // --- The last answer for the tools' line, which stands in while a new
  // seed's is on its way (`held`): a flap picked or unpicked asks for another
  // step along the same line, and until that one is answered the last stays —
  // on the panes, in the window, and with the session.
  const toolLine = stateKey !== null ? `${stateKey}|${foldToolLineKey(tools)}` : null;
  // A refused line's last click made again (`FoldTools.retake`): the line it
  // took the place of, whose refusal stays until this line's own answer is in.
  const retakenLine =
    stateKey !== null && tools.retakeOf !== undefined ? `${stateKey}|${tools.retakeOf}` : null;
  const [answered, setAnswered] = useState<{ line: string; answer: FoldHeldAnswer } | null>(null);
  const sameLine = answered !== null && answered.line === toolLine;
  // No step yet, but one coming: its orders being resolved, a compound fold's tip described.
  const stepWaits =
    step === null &&
    ((baseStep !== null && resolvedOrders.resolution?.waiting === true) ||
      (compoundStep !== null &&
        compoundStep.build.status === 'unlocated' &&
        compoundStep.refused === null));
  const stepComing = stepWaits && sameLine;
  // Something still to come for the tools' line: its step, or before one is built its roots, its top flap or
  // a crease's reach. A crease left at the angle it stands at has nothing coming (`unchanged`).
  const asking =
    (axiomLine !== null && ownRoots === null) ||
    (secondAxiom !== null && secondRoots === null) ||
    findingSeed ||
    (hinge && seeded.angle === null && reachAsk !== null && reachAnswer === null);
  const coming = step !== null || stepWaits || asking;
  // The refused line stands in while the line in its place is asked for, whatever it waits on first.
  const retakeHeld =
    answered !== null && answered.line === retakenLine && retakesLastPick(tools) && coming;
  // The located line on each pane, while points are clicked along it.
  const sceneLine = along && plainBuild.status === 'built' ? plainBuild.sceneLine : null;
  const lineKey = sceneLine ? `${sceneLine.n[0]},${sceneLine.n[1]},${sceneLine.d}` : null;
  const alongPanes = useMemo(
    () =>
      index && sceneLine
        ? {
            folded: foldAlongLine(index, sceneLine, 'folded'),
            creasePattern: foldAlongLine(index, sceneLine, 'crease-pattern'),
          }
        : null,
    // The line is read through its key: an equal line must not index again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [index, lineKey]
  );
  const extent = useMemo<FoldExtentPreview | null>(
    () => (alongPanes ? { state: extentState, along: alongPanes } : null),
    [alongPanes, extentState]
  );

  // --- Tier 2 and 3, asked whenever the step changes; let go when there is none.
  // A rotation moves no paper: nothing to analyse, no line or arrow to
  // picture. The folded pane shows the model turned instead (`turned`). A
  // vertex fold folds along no one line: there is no plain fold's analysis
  // to ask of it (its tool draws its own creases). Its picture — along the
  // one crease that tells it best — it has, like every fold
  // (`foldPreviewWants`, which a preview's turn in the worker reads too).
  const wants = step ? foldPreviewWants(step.op) : null;
  // The picture is a pure query on the state on screen: an order
  // resolution's turn may have answered it already (`FoldSession.resolveOrders`).
  const actionQuery = useMemo(
    () => (step && wants?.action ? foldActionQuery(step.op, step.choices) : null),
    // The step is read through its key: an equal step is the same query.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [step?.key, wants?.action]
  );
  const heldAction = state && actionQuery ? peek(state, actionQuery) : null;
  const asked = useRef<string | null>(null);
  const [action, setAction] = useState<{ key: string; action: FoldShownAction | null } | null>(
    null
  );
  useEffect(() => {
    // Repeat asks for its previews itself (`useFoldRepeatTool`): this asks for none, and lets none go.
    if (repeating) {
      asked.current = null;
      return undefined;
    }
    if (!step) {
      // The next step for this line is coming, or Collapse's next: the session
      // keeps the last until that one supersedes it (`FoldSession.preview`).
      if (stepComing || collapseComing) return undefined;
      if (asked.current !== null) cancel();
      asked.current = null;
      return undefined;
    }
    asked.current = step.key;
    void preview(step.op, step.choices);
    if (wants?.analysis) void analyse(step.op, step.choices);
    if (!actionQuery || !state || peek(state, actionQuery)) return undefined;
    let current = true;
    void query(state, actionQuery).then(
      (answer) => {
        if (!current || answer.status !== 'answered') return;
        setAction({
          key: step.key,
          action: answer.value.status === 'ok' ? foldShownAction(answer.value) : null,
        });
      },
      (error: unknown) => reportError(error, { surface: 'fold:action' })
    );
    return () => {
      current = false;
    };
    // The step is read through its key: an equal step must not ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    repeating,
    analyse,
    preview,
    cancel,
    query,
    actionQuery,
    step?.key,
    stateKey,
    stepComing,
    collapseComing,
  ]);
  const shownAction = heldAction
    ? heldAction.value.status === 'ok'
      ? foldShownAction(heldAction.value)
      : null
    : action && step && action.key === step.key
      ? action.action
      : null;

  // --- With no step, a compound tool's refused fold may still show its
  // layers (`FoldCompoundStepAnswer.layers`), and a precrease whose extent's
  // points are still being clicked the whole line's: asked what it moves,
  // after the effect above has let the last step go, and never previewed.
  // So does a fold whose orders the engine refused to resolve — a reverse
  // fold, crimp or sink that lands no way at the opening or pocket taken —
  // its base step's: the layers stay on show for its flaps to be picked
  // again (owner feedback, 2026-11-04).
  const extentLayers =
    extentPending && !findingSeed && plainBuild.status === 'built'
      ? { op: plainBuild.op, choices: plainBuild.choices }
      : null;
  const unresolved =
    resolvedOrders.refused && baseStep && foldPreviewWants(baseStep.op).analysis
      ? { op: baseStep.op, ...(baseStep.choices ? { choices: baseStep.choices } : {}) }
      : null;
  const layersAsk = step ? null : (compoundStep?.layers ?? unresolved ?? extentLayers);
  const layersKey = layersAsk ? foldStepInputKey(layersAsk) : null;
  useEffect(() => {
    if (layersAsk) void analyse(layersAsk.op, layersAsk.choices);
    // The ask is read through its key: an equal ask must not ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analyse, layersKey, stateKey]);
  const analysedKey = step?.key ?? layersKey;

  const analysisSlot = session.analysis;
  const analysisFor =
    analysedKey !== null &&
    analysisSlot.status !== 'idle' &&
    foldStepInputKey({ op: analysisSlot.op, choices: analysisSlot.choices }) === analysedKey
      ? analysisSlot
      : null;
  const analysis = analysisFor?.status === 'analysed' ? analysisFor.analysis : null;

  // --- The section, once per line and side on a state: a new seed of the
  // same line asks nothing. A fold that takes the top flap has it from the
  // line as soon as it is located (`useFoldLineSection`); any other, and a
  // fix's line, from what its step's analysis says it folds along.
  const lineSide = tools.override ? null : lineSideKey(build);
  const [section, setSection] = useState<{
    key: string;
    lineSide: string | null;
    section: FoldCrossSection;
  } | null>(null);
  // Two planes can have the same line in their respective frames. The
  // viewed side also matters: turning the paper over reverses the rows.
  const sectionOp = (step ?? layersAsk)?.op;
  const plane =
    (sectionOp && 'plane' in sectionOp ? sectionOp.plane : undefined) ?? picks[0]?.placed;
  const frameKey = stateKey && [stateKey, plane?.on.join(','), plane?.seen, ''].join('|');
  const wantedSection = analysis && frameKey ? frameKey + sectionKey(analysis) : null;
  const sectionQuery = analysis ? foldCrossSectionQuery(analysis.line, analysis.side, plane) : null;
  const locatedSection = lineSection.section;
  useEffect(() => {
    if (
      locatedSection ||
      !state ||
      !sectionQuery ||
      wantedSection === null ||
      section?.key === wantedSection
    )
      return undefined;
    let current = true;
    void query(state, sectionQuery).then(
      (answer) => {
        if (!current || answer.status !== 'answered' || answer.value.status !== 'ok') return;
        setSection({ key: wantedSection, lineSide, section: answer.value.section });
      },
      (error: unknown) => reportError(error, { surface: 'fold:cross-section' })
    );
    return () => {
      current = false;
    };
  }, [query, state, sectionQuery, wantedSection, section?.key, lineSide, locatedSection]);
  // A new seed of the same line and side is the same section: it stays on
  // show while that seed is analysed, so the picker the folder is pressing
  // (and the focus in it) is not taken away and put back under them.
  const analysing =
    analysedKey !== null && (analysisFor === null || analysisFor.status === 'working');
  const shownSection =
    locatedSection ??
    (section &&
    (section.key === wantedSection ||
      (analysing &&
        lineSide !== null &&
        section.lineSide === lineSide &&
        frameKey !== null &&
        section.key.startsWith(frameKey)))
      ? section.section
      : null);

  // --- The landed state's scene and its added creases, for the crease-pattern pane.
  // Asked as every surface asks them (`FoldSession.query`), so a commit of
  // this preview finds the committed step's scene and summary already in.
  const pending = session.pending;
  const pendingFor =
    step && pending.status !== 'idle' && foldStepInputKey(pending.request) === step.key
      ? pending
      : null;
  const landedState = pendingFor?.status === 'landed' ? pendingFor : null;
  // The crease-pattern pane can show a multi-crease step's spatial result directly.
  const [landed, setLanded] = useState<{
    key: string;
    landed: FoldLandedPreview<FoldStateScene> | null;
  } | null>(null);
  const landedKey = landedState ? `${landedState.state.generation}:${landedState.state.id}` : null;
  // Answered in the preview's own turn, as a preview's always are: shown on
  // the render that brings the landed state, without asking.
  const heldScene = landedState ? peek(landedState.state, FOLD_SCENE_QUERY) : null;
  const heldSummary = landedState ? peek(landedState.state, FOLD_STEP_SUMMARY_QUERY) : null;
  // The step the preview is folded from: what a step with no summary of its own added is what came after it.
  const parentStep = session.cursor.summary?.step ?? null;
  const heldLanded = useMemo(() => {
    const scene = landedSceneOf(heldScene?.value, showPlacedLanding);
    return landedState && scene && heldSummary
      ? landedPreviewOf(landedState.summary, scene, heldSummary.value, parentStep)
      : null;
  }, [landedState, heldScene, heldSummary, parentStep, showPlacedLanding]);
  useEffect(() => {
    if (!landedState || landedKey === null || heldLanded) return undefined;
    let current = true;
    const { state: handle, summary } = landedState;
    void Promise.all([
      query(handle, FOLD_SCENE_QUERY),
      query(handle, FOLD_STEP_SUMMARY_QUERY),
    ]).then(
      ([scene, stepSummary]) => {
        if (!current || scene.status !== 'answered') return;
        const shown = landedSceneOf(scene.value, showPlacedLanding);
        setLanded({
          key: landedKey,
          landed: shown
            ? landedPreviewOf(
                summary,
                shown,
                stepSummary.status === 'answered' ? stepSummary.value : null,
                parentStep
              )
            : null,
        });
      },
      (error: unknown) => reportError(error, { surface: 'fold:landed-preview' })
    );
    return () => {
      current = false;
    };
  }, [query, landedState, landedKey, heldLanded, parentStep, showPlacedLanding]);

  // A tuck no layer takes is offered its flaps once its layers are analysed.
  const compoundRefused =
    tools.tool === 'tuck'
      ? tuckRefusedWithFlaps(tuckStep.refused, analysis)
      : compoundStep?.refused;
  // A repeat's refusals are its own, in Repeat's words, and counted with its op kind (`useFoldRepeatTool`).
  const answeredRefusal = repeating
    ? null
    : (resolvedOrders.refused ??
      (build.status === 'refused' ? build.refused : null) ??
      ownRoots?.refused ??
      secondRoots?.refused ??
      compoundRefused ??
      (located && 'status' in located ? located : null) ??
      vertexStep.refused ??
      (analysisFor?.status === 'refused' ? analysisFor.refused : null) ??
      (pendingFor?.status === 'refused' ? pendingFor.refused : null));
  // A `needs_up` about to be asked again with its `up` is no refusal to show.
  const refused = upRetry.retrying(answeredRefusal) ? null : answeredRefusal;
  // A point that stays put, swapped for one at its spot that folds: a plain fold's, from its picks.
  const moverFix = useFoldMoverFix(
    session,
    index,
    step,
    refused,
    tools.override ? NO_PICKS : picks
  );
  // A reverse fold's tip refused with more flaps than its drawn line crosses: those alone, when they land.
  const seedFix = useFoldReverseSeedFix(session, index, seeded, candidate, shownSection, refused);

  // Each refusal shown is counted once, by what the tools asked for — a
  // vertex fold or a tuck refused before any step is built has no step to
  // key it by — and counted again once it has gone and is shown anew: the
  // same click after Escape is another refusal seen.
  const counted = useRef<string | null>(null);
  useEffect(() => {
    if (!refused) {
      counted.current = null;
      return;
    }
    const key = `${stateKey ?? ''}|${foldToolInputKey(tools)}:${refused.refusal.code}`;
    if (counted.current === key) return;
    counted.current = key;
    trackFoldRefused(refused.refusal.code);
  }, [refused, stateKey, tools]);

  const shownLanded = heldLanded ?? (landed && landed.key === landedKey ? landed.landed : null);
  const landedPreview = shownLanded && isFlatLanded(shownLanded) ? shownLanded : null;
  const landedPlaced = shownLanded && isPlacedLanded(shownLanded) ? shownLanded : null;
  const landing = step !== null && (pendingFor === null || pendingFor.status === 'working');
  const arrowStep = useFoldArrowStep(session, wants?.action ? step : null, {
    parent: view.placed ? null : (index?.scene ?? null),
    landed: landedState?.state ?? null,
    asked: landing ? null : shownAction,
  });
  const answer: FoldHeldAnswer = {
    analysis,
    section: shownSection,
    action: shownAction,
    arrowStep,
    // A rotation's landed state is the folded pane's, not the crease pattern's: the pattern does not turn.
    landed: rotating ? null : landedPreview,
    landedPlaced,
    refused,
    moverFix,
    seedFix,
    reverse: reverseStep.reverse,
    crimp: crimpStep.crimp,
    tuck: tuckStep.tuck,
    vertex: vertexStep.vertex,
    sink: sinkStep.sink,
  };
  // Its own answer is in once it lands or is refused: kept for its line, and
  // let go when the line changes before the next is — but to the line a retake
  // put in its place, until nothing is coming for that one.
  const settled = refused !== null || (step !== null && !landing);
  // A refusal by what it says: a tuck no layer takes is refused anew on every render.
  const refusal = refused ? JSON.stringify(refused.refusal) : null;
  useEffect(() => {
    if (settled && toolLine !== null) setAnswered({ line: toolLine, answer });
    else
      setAnswered((was) =>
        was && was.line !== toolLine && (was.line !== retakenLine || !coming) ? null : was
      );
    // An answer is kept by its step and what each surface shows of it; the
    // compound and vertex descriptions, rebuilt on every render, are final
    // once their step is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    settled,
    toolLine,
    retakenLine,
    coming,
    step?.key,
    analysis,
    shownSection,
    shownAction,
    arrowStep,
    landedPreview,
    landedPlaced,
    refusal,
    moverFix,
    seedFix,
  ]);
  const held =
    !settled && answered !== null && sameLine && (step !== null || stepComing)
      ? answered.answer
      : null;
  const retaken = !settled && answered !== null && !sameLine && retakeHeld ? answered.answer : null;

  return {
    angle,
    pleatLines: pleatDrawing,
    locatedLine,
    // Collapse's orders are its own ‹ n of m ›, chosen in the same chooser.
    orderResolution: collapsing ? (creaseCollapse?.resolution ?? null) : resolvedOrders.resolution,
    candidates,
    rootLine,
    build,
    seed: lineSection.seed,
    step,
    ...answer,
    turned: rotating ? (landedPreview?.scene ?? null) : null,
    landing,
    held,
    retaken,
    extent,
    layerGroups,
    unfold,
    repeat,
    adjustOrder,
    creaseCollapse,
  };
}

const WHOLE: FoldExtentState = { status: 'whole' };
const NO_PICKS: readonly FoldPick[] = [];

/** A landed preview as the crease-pattern pane draws it: the creases the step adds or reverses are its instruction. */
export function landedPreviewOf<S extends FoldStateScene>(
  summary: FoldStateSummary,
  scene: S,
  stepSummary: FoldStepSummarised | null,
  parentStep: number | null = null
): FoldLandedPreview<S> {
  const diff = stepSummary?.summary ?? null;
  // A step the engine keeps no summary for — a repeat, whose operations the engine counts one by one — adds
  // the creases made after the step it is folded from (`parentStep`); else, the ones made at its own.
  const made = (at: number) => (parentStep === null ? at === summary.step : at > parentStep);
  const added = diff
    ? [...diff.diff.added, ...diff.diff.reversed]
    : scene.creases
        .filter((crease) => crease.letter !== null && made(crease.made_at))
        .map((crease) => crease.id);
  return { scene, summary, added: new Set(added) };
}

/**
 * The pinch length the engine offers on the sheet of the state on screen
 * (`FOLD_PINCH_LENGTH_QUERY`), asked once per state while a pinch is being
 * made: null until it answers, and while none is.
 */
function usePinchLength(session: FoldSessionSurface, wanted: boolean): number | null {
  const { query } = session;
  const handle = wanted ? session.cursor.state : null;
  const key = handle ? `${handle.generation}:${handle.id}` : null;
  const [length, setLength] = useState<{ key: string; length: number } | null>(null);
  useEffect(() => {
    if (!handle || key === null || length?.key === key) return undefined;
    let current = true;
    void query(handle, FOLD_PINCH_LENGTH_QUERY).then(
      (answer) => {
        if (current && answer.status === 'answered') setLength({ key, length: answer.value });
      },
      (error: unknown) => reportError(error, { surface: 'fold:pinch-length' })
    );
    return () => {
      current = false;
    };
    // The handle is read through its key: an equal state must not ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, key, length?.key]);
  return length && length.key === key ? length.length : null;
}
