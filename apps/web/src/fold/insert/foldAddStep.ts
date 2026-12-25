/**
 * Adding a step from the step on screen, as every verb that adds one does it
 * (`implementation-plans/fold-insert-step.md`, D7, D8): at the active path's
 * tip it is appended (`commitStep`, `commitLanded`); anywhere else it goes
 * in before the next step on the path (`insertStep`, `insertLanded`), and
 * the steps after it fold again on top of it. No verb decides on its own
 * where its step goes, so none can start a branch, or refuse a step that
 * could go in.
 *
 * - **Where it goes is read before anything moves the cursor** (`placement`,
 *   `foldAddedPlacement`): the verb reads it as it runs, as its analytics do.
 * - **A commit turned down as `not-at-tip`** — a redo put a step back after
 *   the step on screen while it folded — goes in before that step instead,
 *   folded again. A landed step cannot be landed again: it adds nothing.
 * - **An insert that failed and was answered with Insert anyway** added its
 *   step too, in before the next step, the first later step that no longer
 *   folded deleted with what follows it (`insert`, D9).
 * - **Under a newer build's step** nothing goes in, and a toast says why.
 *
 * No React: the session and the tools' store are handed in.
 */
import type { StoreApi } from 'zustand/vanilla';
import { refuseFoldStep } from '../canvas/foldToolGate';
import type { FoldStateFingerprint } from '../document/foldDigest';
import type { FoldChoices, FoldOp } from '../document/foldSequenceDocument';
import type { FoldCommitOutcome, FoldLandedStep, FoldSession } from '../session/foldSession';
import type { FoldInsertOutcome } from '../session/foldSessionInsert';
import type { FoldToolState } from '../tools/foldToolState';
import type { FoldInsertAsker } from './foldInsertAsker';
import type { FoldAddedPlacement } from './foldInsertPlacement';
import { runFoldInsert, type FoldInsertRunSession } from './foldInsertRun';

/** The session, as far as adding a step the session folds asks it. */
export interface FoldAddStepSession extends FoldInsertRunSession {
  readonly commitStep: FoldSession['commitStep'];
  readonly insertStep: FoldSession['insertStep'];
}

/** The session, as far as adding a step the engine already landed asks it. */
export interface FoldAddLandedSession extends FoldInsertRunSession {
  readonly commitLanded: FoldSession['commitLanded'];
  readonly insertLanded: FoldSession['insertLanded'];
}

/**
 * The session a surface holds (`useFoldSession`'s verbs) with the snapshot
 * store, as adding a step asks it: for a surface whose verbs a test fakes.
 */
export function foldAddSession(
  verbs: Pick<
    FoldSession,
    'commitStep' | 'commitLanded' | 'insertStep' | 'insertLanded' | 'cancelInsert'
  >,
  store: FoldInsertRunSession['store']
): FoldAddStepSession & FoldAddLandedSession {
  return {
    store,
    commitStep: (op, choices) => verbs.commitStep(op, choices),
    commitLanded: (landed) => verbs.commitLanded(landed),
    insertStep: (op, choices) => verbs.insertStep(op, choices),
    insertLanded: (landed) => verbs.insertLanded(landed),
    cancelInsert: () => verbs.cancelInsert(),
  };
}

/** How adding a step went: added, where, as which step; or not, and the session's answer why. */
export type FoldStepAdded =
  | {
      readonly status: 'added';
      readonly stepId: string;
      readonly fingerprint: FoldStateFingerprint;
      readonly placement: FoldAddedPlacement;
    }
  | { readonly status: 'not-added'; readonly outcome: FoldCommitOutcome | FoldInsertOutcome };

export interface FoldAddStepOptions {
  /** Where the step goes, read before anything moved the cursor (`foldAddedPlacement`). */
  placement: FoldAddedPlacement;
  /** The tools whose input made the step: a change to it stops an insert (`runFoldInsert`). */
  tools?: StoreApi<FoldToolState>;
  /** Where an insert asks: the verb's own window (the default), or, for a verb with none, the insert's dialog. */
  asks?: FoldInsertAsker;
  /** Aborted before the step is added, nothing is. */
  signal?: AbortSignal;
}

/** Add `op`, folded from the step on screen: appended at the tip, put in before the next step anywhere else. */
export async function addFoldStep(
  session: FoldAddStepSession,
  op: FoldOp,
  choices: FoldChoices | undefined,
  { placement, tools, asks, signal }: FoldAddStepOptions
): Promise<FoldStepAdded> {
  if (signal?.aborted) return { status: 'not-added', outcome: { status: 'stale' } };
  if (placement === 'append') {
    const outcome = await session.commitStep(op, choices, signal);
    if (outcome.status === 'committed') return added(outcome, 'append');
    // A redo put a step back after the step on screen while this one folded: in before it instead.
    if (outcome.status !== 'not-at-tip') return { status: 'not-added', outcome };
  }
  const run = runFoldInsert(session, () => session.insertStep(op, choices), { tools, asks });
  const stop = () => session.cancelInsert();
  signal?.addEventListener('abort', stop);
  try {
    return inserted(await run);
  } finally {
    signal?.removeEventListener('abort', stop);
  }
}

/** Add a step the engine already landed after the step on screen, as it landed. */
export async function addLandedFoldStep(
  session: FoldAddLandedSession,
  landed: FoldLandedStep,
  { placement, asks }: Pick<FoldAddStepOptions, 'placement' | 'asks'>
): Promise<FoldStepAdded> {
  if (placement === 'append') {
    const outcome = await session.commitLanded(landed);
    return outcome.status === 'committed'
      ? added(outcome, 'append')
      : { status: 'not-added', outcome };
  }
  return inserted(await runFoldInsert(session, () => session.insertLanded(landed), { asks }));
}

function added(
  { stepId, fingerprint }: { stepId: string; fingerprint: FoldStateFingerprint },
  placement: FoldAddedPlacement
): FoldStepAdded {
  return { status: 'added', stepId, fingerprint, placement };
}

function inserted(outcome: FoldInsertOutcome): FoldStepAdded {
  // An insert that deleted the steps that no longer folded too (D9).
  if (outcome.status === 'inserted') return added(outcome, 'insert');
  // Under a newer build's step nothing goes in: said, as a key to a tool greyed out says why.
  if (outcome.status === 'blocked' && outcome.code === 'insert_locked_later')
    refuseFoldStep('locked');
  return { status: 'not-added', outcome };
}
