/**
 * Insert's refold over the engine in-process
 * (`implementation-plans/fold-insert-step.md`, "In-process port"): the walk's
 * port (`FoldRebasePort`) over the bridge's calls, states named by their
 * numbers, for Node tests and the corpus script.
 *
 * It is a replay's port too (`FoldEnginePort`). Replay a document over it and
 * insert into that replay, and every state the walk reads is one it landed,
 * with the motion of the model frame each step's answer carried (D5), which a
 * rebuilt Repeat's source steps take (`RepeatSourceStep.rebase`).
 *
 * Folding goes through `createFoldEnginePort`, as the replay's does, over one
 * engine whose generation never moves; the rest is `foldRebaseCalls.ts`, run
 * in place. The eye a rebuild onto a 3D parent sends (R8) is the caller's to
 * give (`eyeOf`): working it out reads the simulator's camera
 * (`foldSeenSides.ts`), which nothing the worker loads may import.
 *
 * No React, no store, no wasm of its own.
 */
import type { FoldRebasePort } from '../document/foldRebase';
import type { FoldEngineOutcome, FoldEnginePort } from '../document/foldReplay';
import type { FoldStepNode } from '../document/foldSequenceDocument';
import type { FoldEngineCalls } from '../engine/foldEngineCalls';
import type { FoldEngineCompoundCalls } from '../engine/foldEngineCompoundCalls';
import { createFoldEnginePort, type FoldEngineStateHandle } from '../engine/foldEnginePort';
import type { FoldRigidMotion, FoldVec3 } from '../engine/foldEngineSpatialWire';
import {
  isPlacedFoldState,
  type FoldEngineOutcome as FoldEngineAnswer,
} from '../engine/foldEngineWire';
import { runFoldSearch } from '../engine/foldSearch';
import type { RepeatSegment } from '../repeat/repeatGeometry';
import { REPEAT_PREPARATION_MS, type RepeatRequest } from '../repeat/repeatPreparation';
import {
  foldRebuiltRepeat,
  foldRecordedRepeat,
  rebaseCompareIn,
  rebaseInsertedIn,
  rebaseRebuildRepeatSearch,
  rebaseRecordRepeatIn,
  rebaseReseatIn,
} from './foldRebaseCalls';

export interface FoldRebaseInProcessOptions {
  /**
   * The eye a rebuilt Repeat's preparation reads its parent's card camera
   * from (`RepeatRequest.eye`), asked only of a 3D parent; none unless given.
   * A test builds one with `foldDefaultEye` over the engine's scene.
   */
  eyeOf?: (parent: number, parentNode: FoldStepNode | null) => FoldVec3 | undefined;
  /** The engine's version, which a replay's cache keeps beside each state; 0 unless given. */
  engineVersion?: number;
}

/** The walk's port, and a replay's, over one engine in-process. */
export type FoldRebaseInProcess = FoldRebasePort<number, RepeatSegment> & FoldEnginePort<number>;

export function createFoldRebaseInProcess(
  engine: FoldEngineCalls & FoldEngineCompoundCalls,
  options: FoldRebaseInProcessOptions = {}
): FoldRebaseInProcess {
  /** How each step that landed a state moved the model frame (D5), by the state. */
  const rebases = new Map<number, FoldRigidMotion>();
  const keeping = <T extends { state: number; rebase?: FoldRigidMotion }>(
    answer: FoldEngineAnswer<T>
  ): FoldEngineAnswer<T> => {
    if (answer.status === 'ok' && answer.rebase) rebases.set(answer.state, answer.rebase);
    return answer;
  };
  const port = createFoldEnginePort(
    {
      generation: () => 0,
      sheet: async (paper) => engine.sheet(paper),
      step: async (state, op, choices) => keeping(engine.step(state, op, choices)),
      returnTo: async (current, target, history) =>
        keeping(engine.returnTo(current, target, history)),
      release: async (states) => {
        for (const state of states) rebases.delete(state);
        return engine.release(states);
      },
    },
    options.engineVersion ?? 0
  );
  const handle = (id: number): FoldEngineStateHandle => ({ generation: 0, id });
  const numbered = (
    outcome: FoldEngineOutcome<FoldEngineStateHandle>
  ): FoldEngineOutcome<number> =>
    outcome.landed ? { ...outcome, state: outcome.state.id } : outcome;
  const eyeOf = (parent: number, parentNode: FoldStepNode | null): FoldVec3 | undefined =>
    isPlacedFoldState(engine.summary(parent)) ? options.eyeOf?.(parent, parentNode) : undefined;

  return {
    engineVersion: port.engineVersion,
    sheet: async (paper) => numbered(await port.sheet(paper)),
    step: async (parent, step) => numbered(await port.step(handle(parent), step)),
    returnTo: async (parent, target, history, step) => {
      const returned = port.returnTo
        ? await port.returnTo(handle(parent), handle(target), history.map(handle), step)
        : { landed: false as const, code: 'return_unavailable' };
      return numbered(returned);
    },
    release: (state) => port.release?.(handle(state)),

    inserted: async (state, op) => rebaseInsertedIn(engine, state, op),
    reseat: async ({ op, choices, inserted, oldParent, oldResult, newParent }) => {
      const reseated = rebaseReseatIn(engine, {
        op,
        ...(choices ? { choices } : {}),
        inserted,
        oldParent,
        oldResult,
        newParent,
      });
      return { op: reseated.op, choices: reseated.choices };
    },
    compare: async (input) => rebaseCompareIn(engine, input),
    recordRepeat: async ({ parent, oldParent, op, revision, inserted }) =>
      foldRecordedRepeat(
        rebaseRecordRepeatIn(engine, { parent, oldParent, op, revision, inserted })
      ),
    rebuildRepeat: async ({
      parent,
      parentNode,
      saved,
      source,
      steps,
      baseline,
      oldParent,
      inserted,
    }) => {
      const eye = eyeOf(parent, parentNode);
      const request: RepeatRequest = {
        parent,
        source,
        steps: steps.map(({ id, before, after, op, choices }) => {
          const rebase = rebases.get(after);
          return {
            id,
            before,
            after,
            op,
            ...(choices ? { choices } : {}),
            ...(rebase ? { rebase } : {}),
          };
        }),
        axis: saved.axis,
        baseline,
        ...(eye ? { eye } : {}),
      };
      const search = rebaseRebuildRepeatSearch(engine, { request, saved, oldParent, inserted });
      return foldRebuiltRepeat(runFoldSearch(search, REPEAT_PREPARATION_MS));
    },
  };
}
