/**
 * An insert run from a surface that adds a step (`implementation-plans/fold-insert-step.md`,
 * D1, D5): the canvas's commit, and Repeat's. The session folds the later
 * steps again and asks before it writes (`insertStep`); this keeps what the
 * surface must around it.
 *
 * - **The tools are held.** The verbs hold what makes the step while it
 *   runs; whatever reaches the tools past them — a tool or a line mode from
 *   the rail or a menu, a late answer to a click — stops it, so it never
 *   writes a step other than the one on screen. Its own write puts the
 *   cursor on its step, where the tools start over: that asks for no other.
 * - **`fold insert ended` is sent once**, as the insert ends: the refold's
 *   last progress is kept for it, as the snapshot is idle again by the time
 *   `insertStep` answers (`foldInsertEndedOf`).
 *
 * No React: the session and the tools' store are handed in.
 */
import type { StoreApi } from 'zustand/vanilla';
import { foldInsertEndedOf, trackFoldInsertEnded } from '../../analytics/trackFold';
import type { FoldChoices, FoldOp } from '../document/foldSequenceDocument';
import type { FoldSession } from '../session/foldSession';
import type { FoldInsertOutcome, FoldInsertProgress } from '../session/foldSessionInsert';
import type { FoldSessionSnapshot } from '../session/foldSessionState';
import { foldToolInputKey, type FoldToolState } from '../tools/foldToolState';

/** The session, as far as an insert run asks it. */
export interface FoldInsertRunSession {
  /** The session's snapshot: the insert's progress, and the step on screen. */
  readonly store: StoreApi<FoldSessionSnapshot>;
  readonly insertStep: FoldSession['insertStep'];
  readonly cancelInsert: FoldSession['cancelInsert'];
}

/**
 * Put `op` in before the next step on the path, the tools held while it
 * runs, and say how it ended (`fold insert ended`). Its outcome, as
 * `insertStep` answered it; a failure is passed on.
 */
export function runFoldInsert(
  session: FoldInsertRunSession,
  tools: StoreApi<FoldToolState>,
  op: FoldOp,
  choices?: FoldChoices
): Promise<FoldInsertOutcome> {
  let refold: FoldInsertProgress = session.store.getState().insert;
  const follow = session.store.subscribe((snapshot) => {
    if (snapshot.insert.status !== 'idle') refold = snapshot.insert;
  });
  const asked = foldToolInputKey(tools.getState());
  const from = session.store.getState().cursor;
  const hold = tools.subscribe((now) => {
    if (session.store.getState().cursor !== from) return;
    if (foldToolInputKey(now) !== asked) session.cancelInsert();
  });
  const done = () => {
    follow();
    hold();
  };
  return session.insertStep(op, choices).then(
    (outcome) => {
      done();
      const ended = foldInsertEndedOf(outcome, refold);
      if (ended) trackFoldInsertEnded(ended);
      return outcome;
    },
    (error: unknown) => {
      done();
      throw error;
    }
  );
}
