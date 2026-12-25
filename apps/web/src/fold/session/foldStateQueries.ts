/**
 * The pure queries every Fold surface asks of a landed state, one function
 * each, so the session asks the engine once per state however many surfaces
 * want the answer (`FoldSession.query`): the canvas reads the scene, the
 * strip builds its frames from it, and the Step pane
 * and the tool's preview read the same step summary — a committed preview's
 * answers are the committed step's.
 */
import { canonicalJson } from '../document/foldDigest';
import type {
  FoldChoices,
  FoldModelLine,
  FoldPaperSide,
  FoldWorkingPlane,
  SheetPoint,
} from '../document/foldSequenceDocument';
import type { FoldPlaneLandmarks } from '../engine/foldEnginePlaneCalls';
import { foldStepActionAnswer, foldStepSummaryAnswer } from '../engine/foldEnginePreview';
import type { FoldReached } from '../engine/foldEngineReachWire';
import { isFoldPlacedParent } from '../engine/foldEngineSpatialWire';
import {
  type FoldActed,
  type FoldActionGeometry,
  type FoldAnalysed,
  type FoldEngineOp,
  type FoldEngineOutcome,
  type FoldLandmarks,
  type FoldLayerGrouped,
  type FoldSectioned,
  type FoldSide,
  type FoldStateScene,
  type FoldStepSummarised,
} from '../engine/foldEngineWire';
import type { FoldStateCall } from './foldSession';
import { foldStepInputKey } from './foldSessionEngine';

/** The state's scene, flat or 3D: a flat surface narrows it (`flatSceneOf`). */
export const FOLD_SCENE_QUERY: FoldStateCall<FoldStateScene> = (engine, state) =>
  engine.scene(state);

/** The pinch length a partial precrease's tool offers on the state's sheet (`defaultPinchLength`). */
export const FOLD_PINCH_LENGTH_QUERY: FoldStateCall<number> = (engine, state) =>
  engine.defaultPinchLength(state);

/** A call as it came out, to be read where its failure is dealt with. */
const settled = <T>(call: Promise<T>): Promise<() => T> =>
  call.then(
    (outcome) => () => outcome,
    (error: unknown) => () => {
      throw error;
    }
  );

/**
 * The engine's summary of the step that landed a state: its counts, its diff
 * and its layers (plan D14). None when refused, or when the state's parent is
 * no longer held: a surface shows what it knows without it.
 */
export const FOLD_STEP_SUMMARY_QUERY: FoldStateCall<FoldStepSummarised> = async (engine, state) =>
  foldStepSummaryAnswer(await settled(engine.stepSummary(state)));

/**
 * The engine's picture of the step that landed a state, which its arrow is
 * drawn from (`stepAction`): unlike a fold's picture asked before it is made
 * ({@link foldActionQuery}), it says what lies over the arrow's head. None for
 * a step with no picture, and where {@link FOLD_STEP_SUMMARY_QUERY} has none.
 */
export const FOLD_STEP_ACTION_QUERY: FoldStateCall<FoldActionGeometry | null> = async (
  engine,
  state
) => foldStepActionAnswer(await settled(engine.stepAction(state)));

/**
 * How many queries with arguments are kept of each kind: a pointer that snaps
 * keeps landing on the same few lines. A query let go takes its answers with
 * it (`foldSessionAnswers.ts` keeps them by the query).
 */
const ARGUMENT_QUERIES_KEPT = 64;

/**
 * Queries that take arguments, one function per set of them: the same
 * function for the same key, so every asker shares one answer per state, and
 * an answer the engine gave with another call is found under it.
 */
function argumentQueries<T>(): (key: string, make: () => FoldStateCall<T>) => FoldStateCall<T> {
  const queries = new Map<string, FoldStateCall<T>>();
  return (key, make) => {
    const known = queries.get(key);
    if (known) {
      queries.delete(key);
      queries.set(key, known);
      return known;
    }
    const query = make();
    queries.set(key, query);
    for (const oldest of queries.keys()) {
      if (queries.size <= ARGUMENT_QUERIES_KEPT) break;
      queries.delete(oldest);
    }
    return query;
  };
}

const actionQueries = argumentQueries<FoldEngineOutcome<FoldActed>>();

/**
 * A fold's picture on the state it folds from (`action`): the tool's preview
 * asks it, and a preview's turn in the worker answers it with the orders
 * (`foldEnginePreview.ts`).
 */
export function foldActionQuery(
  op: FoldEngineOp,
  choices?: FoldChoices
): FoldStateCall<FoldEngineOutcome<FoldActed>> {
  return actionQueries(
    foldStepInputKey({ op, choices }),
    () => (engine, state) => engine.action(state, op, choices)
  );
}

const analysisQueries = argumentQueries<FoldEngineOutcome<FoldAnalysed>>();

/**
 * What a fold would move from a state, or why the engine refuses it
 * (`analyse`), as a pure query: what a 3D state's lines are judged by before
 * they light (`placed/foldPlacedRefusedLines.ts`). The tool's own preview
 * asks through `FoldSession.analyse`, which keeps one line's at a time.
 */
export function foldAnalyseQuery(
  op: FoldEngineOp,
  choices?: FoldChoices
): FoldStateCall<FoldEngineOutcome<FoldAnalysed>> {
  return analysisQueries(
    foldStepInputKey({ op, choices }),
    () => (engine, state) => engine.analyse(state, op, choices)
  );
}

const landmarkQueries = argumentQueries<FoldLandmarks | null>();

/**
 * A state's landmarks, with the Divide-line marks at `marks` (sheet points)
 * as point landmarks: what the canvas picks among (`useFoldStateView`). A
 * landed preview's are asked ahead with the marks on screen — the step it
 * becomes shows the same marks — so a commit finds them in.
 *
 * None for a 3D state: its landmarks are its planes' (the plane view,
 * `implementation-plans/fold-3d-folds.md`, Phase 2), so the engine throws
 * `placed_parent` for it, which is this answer, not a failure to report.
 */
export function foldLandmarksQuery(
  marks: readonly SheetPoint[]
): FoldStateCall<FoldLandmarks | null> {
  return landmarkQueries(
    canonicalJson(marks),
    () => (engine, state) =>
      engine.landmarks(state, marks).catch((error: unknown) => {
        if (isFoldPlacedParent(error)) return null;
        throw error;
      })
  );
}

const reachQueries = argumentQueries<FoldEngineOutcome<FoldReached>>();

/**
 * How far a valley or mountain fold can turn each way from a state
 * (`reach`, `foldEngineReachWire.ts`): the fold angle control's range, its
 * detent and what is in the way. The engine sets the op's `angle` and
 * `landing` aside, so ops that differ only there share one query and one
 * answer: moving the control asks nothing (the plan's "One run per located
 * line").
 */
export function foldReachQuery(
  op: FoldEngineOp,
  choices?: FoldChoices
): FoldStateCall<FoldEngineOutcome<FoldReached>> {
  const located =
    op.kind === 'valley' || op.kind === 'mountain'
      ? { ...op, angle: undefined, landing: undefined }
      : op;
  return reachQueries(
    foldStepInputKey({ op: located, choices }),
    () => (engine, state) => engine.reach(state, op, choices)
  );
}

const planeLandmarkQueries = argumentQueries<FoldPlaneLandmarks>();

/**
 * One plane's landmarks on a 3D state (`planeLandmarks`): the plane of the
 * face at the sheet point `on`, seen from that face's `seen` side, with the
 * Divide-line marks at `marks`. What the 3D pane picks among on that plane
 * (`placed/foldPlacedPicking.ts`), once nearer paper of other planes is
 * taken away by the camera.
 */
export function foldPlaneLandmarksQuery(
  on: SheetPoint,
  seen: FoldPaperSide,
  marks: readonly SheetPoint[]
): FoldStateCall<FoldPlaneLandmarks> {
  return planeLandmarkQueries(
    canonicalJson({ on, seen, marks }),
    () => (engine, state) => engine.planeLandmarks(state, on, seen, marks)
  );
}

const sectionQueries = argumentQueries<FoldEngineOutcome<FoldSectioned>>();

/**
 * The layers along a line of a 3D state's plane on one side of it
 * (`planeCrossSection`): the plane of the face at `on`, seen from that
 * face's `seen` side, the line in the plane's frame. What a fold located on
 * that plane reads its top flap from, as {@link foldCrossSectionQuery} is on
 * flat paper.
 */
export function foldPlaneCrossSectionQuery(
  on: SheetPoint,
  line: FoldModelLine,
  side: FoldSide,
  seen: FoldPaperSide
): FoldStateCall<FoldEngineOutcome<FoldSectioned>> {
  return sectionQueries(
    `plane|${canonicalJson({ on, line, side, seen })}`,
    () => (engine, state) => engine.planeCrossSection(state, on, line, side, seen)
  );
}

/**
 * The layers along a line on its moving side, in the first pick's working
 * plane on standing paper, or the model frame on flat paper.
 */
export function foldCrossSectionQuery(
  line: FoldModelLine,
  side: FoldSide,
  plane?: FoldWorkingPlane | null
): FoldStateCall<FoldEngineOutcome<FoldSectioned>> {
  if (plane) return foldPlaneCrossSectionQuery(plane.on, line, side, plane.seen);
  return sectionQueries(
    `${canonicalJson(line)}|${side}`,
    () => (engine, state) => engine.crossSection(state, line, side)
  );
}

const layerGroupQueries = argumentQueries<FoldEngineOutcome<FoldLayerGrouped>>();

/**
 * The layers a precrease along a line (within its extent) can only crease
 * together (`chosenLayerGroups`): what each pick of its Layers section
 * creases (`tools/precrease/usePrecreaseLayerGroups`). Asked under `key`,
 * the line, side and extent alone, since the op's seed does not change the
 * answer.
 */
export function foldLayerGroupsQuery(
  key: string,
  op: FoldEngineOp,
  choices?: FoldChoices
): FoldStateCall<FoldEngineOutcome<FoldLayerGrouped>> {
  return layerGroupQueries(
    key,
    () => (engine, state) => engine.chosenLayerGroups(state, op, choices)
  );
}
