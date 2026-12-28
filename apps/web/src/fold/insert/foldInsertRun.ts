/**
 * An insert run from a surface that adds a step (`implementation-plans/fold-insert-step.md`,
 * D1, D5, D8): every verb's, through `foldAddStep`. The session folds the
 * later steps again and asks before it writes (`insertStep`, `insertLanded`);
 * this keeps what the surface must around it.
 *
 * - **The tools are held**, for a step the tools made. The verbs hold what
 *   makes the step while it runs; whatever reaches the tools past them — a
 *   tool or a line mode from the rail or a menu, a late answer to a click —
 *   stops it, so it never writes a step other than the one on screen. Its
 *   own write puts the cursor on its step, where the tools start over: that
 *   asks for no other.
 * - **It asks where the surface can** (`foldInsertAsker`): in the verb's
 *   own window, or — a verb with none — in the insert's own dialog.
 * - **`fold insert ended` is sent once**, as the insert ends: the refold's
 *   last progress is kept for it, as the snapshot is idle again by the time
 *   the session answers (`foldInsertEndedOf`).
 *
 * No React: the session and the tools' store are handed in.
 */
import type { StoreApi } from 'zustand/vanilla';
import { foldInsertEndedOf, trackFoldInsertEnded } from '../../analytics/trackFold';
import type { FoldSession } from '../session/foldSession';
import type { FoldInsertOutcome, FoldInsertProgress } from '../session/foldSessionInsert';
import type { FoldSessionSnapshot } from '../session/foldSessionState';
import { foldToolInputKey, type FoldToolState } from '../tools/foldToolState';
import { claimFoldInsertAsker, type FoldInsertAsker } from './foldInsertAsker';

/** The session, as far as an insert run asks it. */
export interface FoldInsertRunSession {
  /** The session's snapshot: the insert's progress, and the step on screen. */
  readonly store: StoreApi<FoldSessionSnapshot>;
  readonly cancelInsert: FoldSession['cancelInsert'];
}

export interface FoldInsertRunOptions {
  /** The tools that made the step, held while it runs. */
  readonly tools?: StoreApi<FoldToolState>;
  /** Where it asks: the verb's own window (the default), or the insert's dialog. */
  readonly asks?: FoldInsertAsker;
}

/**
 * Run the insert `start` begins — the session's `insertStep` or
 * `insertLanded` — with the tools that made its step held while it runs,
 * asking where `asks` says, and say how it ended (`fold insert ended`). Its
 * outcome, as the session answered it; a failure is passed on.
 */
export function runFoldInsert(
  session: FoldInsertRunSession,
  start: () => Promise<FoldInsertOutcome>,
  { tools, asks = 'window' }: FoldInsertRunOptions = {}
): Promise<FoldInsertOutcome> {
  let refold: FoldInsertProgress = session.store.getState().insert;
  const follow = session.store.subscribe((snapshot) => {
    if (snapshot.insert.status !== 'idle') refold = snapshot.insert;
  });
  const hold = tools ? holdTools(session, tools) : () => undefined;
  const release = claimFoldInsertAsker(asks);
  const done = () => {
    follow();
    hold();
    release();
  };
  let started: Promise<FoldInsertOutcome>;
  try {
    started = start();
  } catch (error) {
    done();
    throw error;
  }
  return started.then(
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

/** Stop the insert when the tools' input changes under it on the same step on screen. Returns the unsubscribe. */
function holdTools(session: FoldInsertRunSession, tools: StoreApi<FoldToolState>): () => void {
  const from = session.store.getState().cursor;
  const asked = foldToolInputKey(tools.getState());
  return tools.subscribe((now) => {
    if (session.store.getState().cursor !== from) return;
    if (foldToolInputKey(now) !== asked) session.cancelInsert();
  });
}
