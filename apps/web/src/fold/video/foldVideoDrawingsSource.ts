/**
 * Reads what the Diagram draws on the paper of each step of the sequence on
 * screen into a video's studio (`foldVideoSource.ts` reads the steps
 * themselves). Drawing them takes a while and most videos do without, so they
 * are read when they are asked for.
 */
import type { TFunction } from 'i18next';
import type { PaperStyle } from '../../lib/paper/paperStyle';
import { foldPathReady } from '../io/foldSessionWaits';
import type { FoldSession } from '../session/foldSession';
import type { FoldVideoDrawing, ReadFoldVideoDrawings } from './foldVideo';
import { FoldVideoReadError } from './foldVideoSource';
import { unlessStopped } from './unlessStopped';

/** A step, and how it is to be drawn. */
export interface FoldVideoDrawnStep {
  sequence: string;
  step: string;
  /** How much of its paper a picture is across as it starts (`FoldVideoStudio.spans`). */
  span: number;
  style: PaperStyle;
}

/** What the Diagram draws on a step's paper; null where it draws nothing. Handed in, since Fold does not import the Diagram. */
export type FoldVideoDrawingOf = (
  session: FoldSession,
  step: FoldVideoDrawnStep,
  t: TFunction
) => Promise<FoldVideoDrawing | null>;

export function foldVideoDrawingsReader({
  session,
  t,
  drawingOf,
}: {
  session: FoldSession;
  t: TFunction;
  drawingOf: FoldVideoDrawingOf;
}): ReadFoldVideoDrawings {
  return async ({ studio, signal, style, all, onStep }) => {
    // Every step of a sequence has paper: none needs its drawing.
    if (signal.aborted || !all) return;
    const wait = unlessStopped(signal);
    const release = session.retain();
    try {
      const path = await wait(foldPathReady(session));
      const sequence = session.store.getState().sequence?.id;
      if (path.status !== 'ready' || sequence === undefined)
        throw new FoldVideoReadError('unavailable');
      const spans = await wait(studio.spans());
      for (const [step, { id }] of path.steps.entries()) {
        const asked = { sequence, step: id, span: spans[step]!, style };
        const drawing = await wait(drawingOf(session, asked, t));
        if (drawing) await wait(studio.addDrawing(step, drawing));
        onStep(step, drawing !== null);
      }
    } catch (error) {
      if (!signal.aborted) throw error;
    } finally {
      release();
    }
  };
}
