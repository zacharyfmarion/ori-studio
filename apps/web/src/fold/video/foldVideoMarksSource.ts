/**
 * Reads what the Diagram draws on the paper of each step of the sequence on
 * screen into a video's studio (`foldVideoSource.ts` reads the steps
 * themselves). Drawing them takes a while and most videos do without, so they
 * are read when they are asked for.
 */
import type { TFunction } from 'i18next';
import { foldPathReady } from '../io/foldSessionWaits';
import type { FoldSession } from '../session/foldSession';
import type { FoldVideoMarks, ReadFoldVideoMarks } from './foldVideo';
import { FoldVideoReadError } from './foldVideoSource';
import { unlessStopped } from './unlessStopped';

/** A step, and how much of its paper a picture is across as it starts (`FoldVideoStudio.spans`). */
export interface FoldVideoMarkedStep {
  sequence: string;
  step: string;
  span: number;
}

/** What the Diagram draws on a step's paper; null where it draws nothing. Handed in, since Fold does not import the Diagram. */
export type FoldVideoMarksOf = (
  session: FoldSession,
  step: FoldVideoMarkedStep,
  t: TFunction
) => Promise<FoldVideoMarks | null>;

export function foldVideoMarksReader({
  session,
  t,
  marksOf,
}: {
  session: FoldSession;
  t: TFunction;
  marksOf: FoldVideoMarksOf;
}): ReadFoldVideoMarks {
  return async ({ studio, signal, onStep }) => {
    if (signal.aborted) return;
    const wait = unlessStopped(signal);
    const release = session.retain();
    try {
      const path = await wait(foldPathReady(session));
      const sequence = session.store.getState().sequence?.id;
      if (path.status !== 'ready' || sequence === undefined)
        throw new FoldVideoReadError('unavailable');
      const spans = await wait(studio.spans());
      for (const [step, { id }] of path.steps.entries()) {
        const marks = await wait(marksOf(session, { sequence, step: id, span: spans[step]! }, t));
        if (marks) await wait(studio.addMarks(step, marks));
        onStep(step, marks !== null);
      }
    } catch (error) {
      if (!signal.aborted) throw error;
    } finally {
      release();
    }
  };
}
