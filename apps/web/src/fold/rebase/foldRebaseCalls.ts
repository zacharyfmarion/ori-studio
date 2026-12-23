/**
 * Insert's refold beside the engine (`implementation-plans/fold-insert-step.md`,
 * "The worker and the port that runs in-process"): what the walk's port asks
 * of the engine's states besides folding them, composed from the re-seat and
 * the comparison (`foldReseat.ts`, `foldSameStep.ts`) and Repeat's record and
 * rebuild (`repeatRecord.ts`, `repeatRebuild.ts`), states named by their
 * numbers. The worker runs each in one call (`foldSequenceWorker.ts`); the
 * in-process port runs them in place (`foldRebaseInProcess.ts`).
 *
 * Pure orchestration over the engine's calls: no React, no store, no wasm.
 */
import type { FoldRebaseRebuildRepeatInput, FoldRebaseRepeatResult } from '../document/foldRebase';
import type { FoldOp } from '../document/foldSequenceDocument';
import type { FoldEngineCalls } from '../engine/foldEngineCalls';
import type { FoldEngineCompoundCalls } from '../engine/foldEngineCompoundCalls';
import type { FoldRigidMotion, FoldVec3 } from '../engine/foldEngineSpatialWire';
import type { FoldSearch } from '../engine/foldSearch';
import type { RepeatSegment } from '../repeat/repeatGeometry';
import type { RepeatRequest } from '../repeat/repeatPreparation';
import {
  rebuildSavedRepeatSearch,
  repeatCarried,
  type RepeatCandidateCompare,
  type RepeatRebuildInput,
  type RepeatRebuilt,
} from '../repeat/repeatRebuild';
import { recordRepeat, type RepeatRecordInput, type RepeatRecorded } from '../repeat/repeatRecord';
import { posesRepeatState } from '../repeat/repeatState';
import { insertedOf, reseatFoldStep, type FoldReseated, type FoldReseatInput } from './foldReseat';
import {
  compareFoldSteps,
  samePlacement,
  type FoldCompareInput,
  type FoldStepComparison,
} from './foldSameStep';

/** The creases the inserted step made, landing `state`. */
export function rebaseInsertedIn(
  engine: FoldEngineCalls,
  state: number,
  op: FoldOp
): RepeatSegment[] {
  return insertedOf(engine, state, op);
}

/** A step's stored points moved off the inserted creases, and its stored opening chosen again where they cut it. */
export function rebaseReseatIn(
  engine: FoldEngineCalls & FoldEngineCompoundCalls,
  input: FoldReseatInput
): FoldReseated {
  return reseatFoldStep(engine, input);
}

/** Whether a step folded again folds as it did. */
export function rebaseCompareIn(
  engine: FoldEngineCalls,
  input: FoldCompareInput
): FoldStepComparison {
  return compareFoldSteps(engine, input);
}

/** A Repeat whose range does not hold the inserted step, recorded again on its new parent, each entry re-seated. */
export function rebaseRecordRepeatIn(
  engine: FoldEngineCalls & FoldEngineCompoundCalls,
  input: RepeatRecordInput
): RepeatRecorded {
  return recordRepeat(engine, input, (entry) => reseatFoldStep(engine, entry));
}

/**
 * A Repeat whose range now holds the inserted step, built again from its
 * range (D4), as a search. A choice the preparation asks is answered by the
 * candidate that folds as the saved entry did ({@link candidateCompare}),
 * told of the inserted creases and their mirrors. The rebuild asks no
 * comparison before it has mirrored its axis, so the mirrors are read only
 * once there is a line to mirror them across.
 */
export function rebaseRebuildRepeatSearch(
  engine: FoldEngineCalls & FoldEngineCompoundCalls,
  input: RepeatRebuildInput
): FoldSearch<RepeatRebuilt> {
  let compare: RepeatCandidateCompare | null = null;
  return rebuildSavedRepeatSearch(engine, input, (old, now) => {
    compare ??= candidateCompare(engine, repeatCarried(input.saved.axis, input.inserted));
    return compare(old, now);
  });
}

/**
 * The preparation's request for a Repeat built again (`RepeatRequest`), from
 * the walk's input, as both ports send it: each state named to the engine by
 * `numberOf`; each source step with the motion of the model frame its landing
 * carried (D5), as the port kept it (`rebaseOf`); the saved axis; and the eye
 * a parent placed in 3D is drawn from (R8), when there is one.
 */
export function rebaseRepeatRequest<S>(
  {
    parent,
    source,
    steps,
    saved,
    baseline,
  }: Pick<
    FoldRebaseRebuildRepeatInput<S, RepeatSegment>,
    'parent' | 'source' | 'steps' | 'saved' | 'baseline'
  >,
  numberOf: (state: S) => number,
  rebaseOf: (state: S) => FoldRigidMotion | undefined,
  eye: FoldVec3 | undefined
): RepeatRequest {
  return {
    parent: numberOf(parent),
    source,
    steps: steps.map(({ id, before, after, op, choices }) => {
      const rebase = rebaseOf(after);
      return {
        id,
        before: numberOf(before),
        after: numberOf(after),
        op,
        ...(choices ? { choices } : {}),
        ...(rebase ? { rebase } : {}),
      };
    }),
    axis: saved.axis,
    baseline,
    ...(eye ? { eye } : {}),
  };
}

/** A Repeat recorded again ({@link rebaseRecordRepeatIn}), as the walk reads it. */
export function foldRecordedRepeat(
  recorded: RepeatRecorded
): FoldRebaseRepeatResult<RepeatSegment> {
  return recorded.status === 'recorded'
    ? { status: 'ok', op: recorded.op }
    : { status: 'refused', code: recorded.code };
}

/** A Repeat built again ({@link rebaseRebuildRepeatSearch}), as the walk reads it: with what it carries on. */
export function foldRebuiltRepeat(rebuilt: RepeatRebuilt): FoldRebaseRepeatResult<RepeatSegment> {
  return rebuilt.status === 'rebuilt'
    ? { status: 'ok', op: rebuilt.op, carried: rebuilt.carried }
    : { status: 'refused', code: rebuilt.code };
}

/**
 * Whether a candidate the rebuild's preparation offers folds as the saved
 * entry did: the walk's comparison of a step, its parent placed as before
 * when the two parents pass `samePlacement` with the `carried` creases added.
 */
export function candidateCompare(
  engine: FoldEngineCalls,
  carried: readonly RepeatSegment[]
): RepeatCandidateCompare {
  return (old, now) => {
    const parentPlaced = samePlacement(
      posesRepeatState(engine.poses(old.parent)),
      posesRepeatState(engine.poses(now.parent)),
      carried
    ).same;
    return (
      compareFoldSteps(engine, {
        oldParent: old.parent,
        old: old.result,
        oldFingerprint: engine.fingerprint(old.result),
        newParent: now.parent,
        now: now.result,
        nowFingerprint: engine.fingerprint(now.result),
        inserted: carried,
        parentPlaced,
      }).outcome === 'same'
    );
  };
}
