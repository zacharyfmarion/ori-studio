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
 * The inserted step's own details reach the engine only once the insert is
 * written, so the session hands them in (`known`): a Repeat whose range now
 * holds a fold that moved the frame reads how it moved it.
 *
 * No React, no store.
 */
import type { WasmErrorEnvelope } from '../../engine/types';
import type { FoldRebasePort, FoldRebaseRebuildRepeatInput } from '../document/foldRebase';
import { foldStepLandsAtTurnView, type FoldStepNode } from '../document/foldSequenceDocument';
import { foldStateLostError, type FoldEngineStateHandle } from '../engine/foldEnginePort';
import {
  FOLD_SEARCH_CANCELLED,
  foldSearchTicket,
  type FoldSearchTicket,
} from '../engine/foldSearch';
import type { FoldVec3 } from '../engine/foldEngineSpatialWire';
import { isPlacedFoldState } from '../engine/foldEngineWire';
import {
  foldRebuiltRepeat,
  foldRecordedRepeat,
  rebaseRepeatRequest,
} from '../rebase/foldRebaseCalls';
import type { RepeatSegment } from '../repeat/repeatGeometry';
import { foldDefaultEye } from '../sequence/foldSeenSides';
import type { FoldSessionRuntime, FoldSessionWorker } from './foldSession';
import type { FoldSessionEngine } from './foldSessionEngine';
import type { FoldStateDetails } from './foldSessionState';
import { FOLD_SCENE_QUERY } from './foldStateQueries';

/** The walk's port as the session runs it, and a way to stop what it has searching. */
export interface FoldSessionRebasePort extends FoldRebasePort<
  FoldEngineStateHandle,
  RepeatSegment
> {
  /**
   * Stop every Repeat rebuild still searching, at its next slice, and send no
   * more: each such call rejects with `fold_search_cancelled`. For a cancelled
   * insert, which a search could otherwise hold for seconds.
   */
  cancelSearches(): void;
}

/** A rebuild's search the port never sent, answered as the worker answers one cancelled. */
function searchNotStarted(): WasmErrorEnvelope {
  return { code: FOLD_SEARCH_CANCELLED, message: 'The search was cancelled before it started.' };
}

export function foldRebasePort(
  engine: FoldSessionEngine,
  ask: FoldSessionRuntime['ask'],
  generation: () => number,
  /** Details of a state the engine does not hold yet: the inserted step's. */
  known: (state: FoldEngineStateHandle) => FoldStateDetails | undefined = () => undefined
): FoldSessionRebasePort {
  const searching = new Set<FoldSearchTicket>();
  /** {@link FoldSessionRebasePort.cancelSearches} has run: nothing more is searched. */
  let cancelled = false;
  const detailsOf = (state: FoldEngineStateHandle): FoldStateDetails | undefined =>
    engine.details(state) ?? known(state);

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
    // Asked of the engine where neither it nor the session holds the summary.
    const summary =
      detailsOf(parent)?.summary ?? (await asked([parent], (worker) => worker.summary(parent.id)));
    if (!isPlacedFoldState(summary)) return undefined;
    const scene = await asked([parent], (worker) => FOLD_SCENE_QUERY(worker, parent.id));
    return foldDefaultEye(scene, foldStepLandsAtTurnView(parentNode)) ?? undefined;
  };

  const rebuildRepeat = async (
    input: FoldRebaseRebuildRepeatInput<FoldEngineStateHandle, RepeatSegment>
  ) => {
    const { parent, parentNode, saved, steps, oldParent, inserted } = input;
    const eye = await eyeOf(parent, parentNode);
    const request = rebaseRepeatRequest(
      input,
      (state) => state.id,
      (state) => detailsOf(state)?.rebase,
      eye
    );
    const states = [parent, oldParent, ...steps.flatMap(({ before, after }) => [before, after])];
    // Cancelled while the eye was asked: there was no ticket to stop then, so none is sent. Its
    // ticket is made only now, as the worker runs searches in the order tickets are made.
    if (cancelled) throw searchNotStarted();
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
      cancelled = true;
      for (const ticket of searching) {
        // An engine that has gone took its searches with it.
        ask((worker) => worker.cancelSearch?.(ticket.id) ?? Promise.resolve()).catch(
          () => undefined
        );
      }
    },
  };
}
