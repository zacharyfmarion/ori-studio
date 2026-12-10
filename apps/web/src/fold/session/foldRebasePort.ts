/**
 * Insert's refold as the Fold session runs it
 * (`implementation-plans/fold-insert-step.md`, "Session: insertStep"): the
 * walk's port (`FoldRebasePort`) over the session's engine and the worker.
 *
 * Folding goes through the session engine's port, as the replay's does, so
 * every state the walk lands keeps the details its answer carried
 * (`FoldSessionEngine.details`), a release is batched, and a handle of an
 * engine that has gone is refused rather than read as another state. The
 * reads and the Repeats run in the worker (its `rebase*` calls,
 * `fold/rebase/foldRebaseCalls.ts`), asked with the states' numbers; a handle
 * of an engine that has since gone makes the call reject before it is asked,
 * so the walk stops there.
 *
 * A rebuilt Repeat's preparation reads two things only the main thread has:
 * how each source step moved the model frame (D5), kept with its details,
 * and, for a parent placed in 3D, the eye its card is drawn from (R8),
 * worked out from its scene as the Repeat tool works it out
 * (`useFoldRepeatTool.ts`). That reads the simulator's camera
 * (`foldSeenSides.ts`), which is why this lives here and not in the worker.
 *
 * No React, no store.
 */
import type { FoldRebasePort, FoldRebaseRebuildRepeatInput } from '../document/foldRebase';
import { foldStepLandsAtTurnView, type FoldStepNode } from '../document/foldSequenceDocument';
import { foldStateLostError, type FoldEngineStateHandle } from '../engine/foldEnginePort';
import { foldSearchTicket, type FoldSearchTicket } from '../engine/foldSearch';
import type { FoldVec3 } from '../engine/foldEngineSpatialWire';
import { isPlacedFoldState } from '../engine/foldEngineWire';
import { foldRebuiltRepeat, foldRecordedRepeat } from '../rebase/foldRebaseCalls';
import type { RepeatSegment } from '../repeat/repeatGeometry';
import type { RepeatRequest } from '../repeat/repeatPreparation';
import { foldDefaultEye } from '../sequence/foldSeenSides';
import type { FoldSessionRuntime, FoldSessionWorker } from './foldSession';
import type { FoldSessionEngine } from './foldSessionEngine';
import { FOLD_SCENE_QUERY } from './foldStateQueries';

/** The walk's port as the session runs it, and a way to stop what it has searching. */
export interface FoldSessionRebasePort extends FoldRebasePort<
  FoldEngineStateHandle,
  RepeatSegment
> {
  /**
   * Stop every Repeat rebuild still searching, at its next slice: its call
   * rejects with `fold_search_cancelled`. For a cancelled insert, which a
   * search could otherwise hold for seconds.
   */
  cancelSearches(): void;
}

export function foldRebasePort(
  engine: FoldSessionEngine,
  ask: FoldSessionRuntime['ask'],
  generation: () => number
): FoldSessionRebasePort {
  const searching = new Set<FoldSearchTicket>();

  /** `call`, asked of the worker, unless a handle it names belongs to an engine that has gone. */
  const asked = <T>(
    handles: readonly (FoldEngineStateHandle | null)[],
    call: (worker: FoldSessionWorker) => Promise<T>
  ): Promise<T> => {
    const now = generation();
    const lost = handles.find((handle) => handle !== null && handle.generation !== now);
    return lost ? Promise.reject(foldStateLostError(lost)) : ask(call);
  };

  /**
   * The eye a rebuild onto `parent` sends: its default view's, for a parent
   * placed in 3D; none for a flat one, whose card looks straight down.
   */
  const eyeOf = async (
    parent: FoldEngineStateHandle,
    parentNode: FoldStepNode | null
  ): Promise<FoldVec3 | undefined> => {
    // X's details reach the session only once it is written: an insert's own state is asked.
    const summary =
      engine.details(parent)?.summary ??
      (await asked([parent], (worker) => worker.summary(parent.id)));
    if (!isPlacedFoldState(summary)) return undefined;
    const scene = await asked([parent], (worker) => FOLD_SCENE_QUERY(worker, parent.id));
    return foldDefaultEye(scene, foldStepLandsAtTurnView(parentNode)) ?? undefined;
  };

  const rebuildRepeat = async ({
    parent,
    parentNode,
    saved,
    source,
    steps,
    baseline,
    oldParent,
    inserted,
  }: FoldRebaseRebuildRepeatInput<FoldEngineStateHandle, RepeatSegment>) => {
    const eye = await eyeOf(parent, parentNode);
    const request: RepeatRequest = {
      parent: parent.id,
      source,
      steps: steps.map(({ id, before, after, op, choices }) => {
        const rebase = engine.details(after)?.rebase;
        return {
          id,
          before: before.id,
          after: after.id,
          op,
          ...(choices ? { choices } : {}),
          ...(rebase ? { rebase } : {}),
        };
      }),
      axis: saved.axis,
      baseline,
      ...(eye ? { eye } : {}),
    };
    const states = [parent, oldParent, ...steps.flatMap(({ before, after }) => [before, after])];
    const ticket = foldSearchTicket();
    searching.add(ticket);
    try {
      return foldRebuiltRepeat(
        await asked(states, (worker) =>
          worker.rebaseRebuildRepeat({ request, saved, oldParent: oldParent.id, inserted }, ticket)
        )
      );
    } finally {
      searching.delete(ticket);
    }
  };

  return {
    step: (parent, step) => engine.port.step(parent, step),
    returnTo: (parent, target, history, step) =>
      engine.port.returnTo
        ? engine.port.returnTo(parent, target, history, step)
        : Promise.resolve({ landed: false, code: 'return_unavailable' }),
    release: (state) => engine.port.release?.(state),

    inserted: (state, op) => asked([state], (worker) => worker.rebaseInserted(state.id, op)),

    reseat: async ({ op, choices, inserted, oldParent, oldResult, newParent }) => {
      const reseated = await asked([oldParent, oldResult, newParent], (worker) =>
        worker.rebaseReseat({
          op,
          ...(choices ? { choices } : {}),
          inserted,
          oldParent: oldParent?.id ?? null,
          oldResult: oldResult?.id ?? null,
          newParent: newParent.id,
        })
      );
      return { op: reseated.op, choices: reseated.choices };
    },

    compare: ({ oldParent, old, newParent, now, ...rest }) =>
      asked([oldParent, old, newParent, now], (worker) =>
        worker.rebaseCompare({
          ...rest,
          oldParent: oldParent?.id ?? null,
          old: old.id,
          newParent: newParent?.id ?? null,
          now: now.id,
        })
      ),

    recordRepeat: async ({ parent, oldParent, op, revision, inserted }) =>
      foldRecordedRepeat(
        await asked([parent, oldParent], (worker) =>
          worker.rebaseRecordRepeat({
            parent: parent.id,
            oldParent: oldParent.id,
            op,
            revision,
            inserted,
          })
        )
      ),

    rebuildRepeat,

    cancelSearches() {
      for (const ticket of searching) {
        // An engine that has gone took its searches with it.
        ask((worker) => worker.cancelSearch?.(ticket.id) ?? Promise.resolve()).catch(
          () => undefined
        );
      }
    },
  };
}
