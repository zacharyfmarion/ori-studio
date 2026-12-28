/**
 * A Diagram step's capture from a Fold step, run against the store (plan
 * D17): the step marked capturing, its picture captured from the Fold
 * session's replay (`captureFoldStep`), and committed to the step by id as
 * one undo step — or folded into an entry already made (Refresh all, a pull
 * that captures as it adds).
 *
 * The same guard as every capture's (`beginCaptureRun`): a result is dropped
 * when the diagram was replaced while it ran, or the step is gone or its
 * source changed under it. Nothing is folded here — the session lands every
 * state — so there is no fold run to show or stop.
 *
 * The capture and the session are Fold's code, loaded the first time a step
 * is captured from Fold (`foldGateway`): the store holds every workspace's
 * slices, and Diagram's capture from Fold is not a reason for all of them to
 * download it.
 */
import i18n from '../../i18n';
import type { FoldStepCaptureRequest } from '../../diagram/fold/foldStepCapture';
import type { DiagramCpRender } from '../../diagram/document/diagramDocument';
import type { FoldSession } from '../../fold/session/foldSession';
import { loadFold } from '../../workspaces/foldGateway';
import type { PaperLight } from '../../lib/paper/paperStyle';
import {
  beginCaptureRun,
  commitStepCapture,
  endStepCapture,
  type DiagramCaptureStore,
  type DiagramCommit,
  type SpreadFailure,
} from './diagramCapture';

export interface DiagramFoldCaptureRequest extends FoldStepCaptureRequest {
  /** Hold the Pose viewport while a discrete change captures its replacement picture. */
  blocksPose?: boolean;
  /** The undo step's name. */
  label: string;
  /** Whether this camera edit is still the newest pending view. */
  current?: () => boolean;
  /** An undo entry to fold this capture into while it is still the newest (Refresh all's). */
  joinEntry?: object;
  /** Stops the capture where it can, as `discarded`: a press on the Pose view it was captured from. */
  signal?: AbortSignal;
  /**
   * A light the capture gives the step, drawn in and committed with its
   * picture as one undo step (`implementation-plans/diagram-step-light.md`,
   * D7): null for the diagram's. Absent, the step's own as it is.
   */
  light?: PaperLight | null;
}

export type DiagramFoldCaptureOutcome =
  | {
      status: 'captured';
      /** False when the capture changed nothing, and no undo step was recorded. */
      changed: boolean;
      render: DiagramCpRender;
      /** Too detailed to keep as vector; kept as a bitmap. */
      tooDetailed: boolean;
      /** Asked spread by Default, its layers could not be spread ({@link SpreadFailure}); null when they were, or not asked. */
      spreadFailed: SpreadFailure | null;
      /** Marks the fold brought that the author had edited, swapped for its own (RM6). */
      replaced: number;
    }
  | { status: 'missing' }
  /** `placed`: a run of steps drawn as one passes through paper standing out of flat, which a merged step does not picture (`foldStepCapture.ts`). */
  | { status: 'unknown'; why: 'not-shown' | 'locked' | 'unavailable' | 'placed' }
  | { status: 'discarded' }
  | { status: 'busy' }
  | { status: 'read-only' }
  | { status: 'failed'; code: string; message: string };

/** Capture a step's picture from its Fold step as it is now, and commit it. `session` defaults to the app's. */
export async function runDiagramFoldCapture(
  store: DiagramCaptureStore,
  commit: DiagramCommit,
  stepId: string,
  request: DiagramFoldCaptureRequest,
  session?: FoldSession
): Promise<DiagramFoldCaptureOutcome> {
  const start = beginCaptureRun(store, stepId, request.blocksPose, request.light);
  if ('status' in start) return start;
  start.guard.current = request.current;
  try {
    const fold = await loadFold();
    // A 3D state is drawn in the step's light, as a linked pattern's is: its own, or the diagram's.
    const result = await fold.captureFoldStep(session ?? fold.foldSession(), request, {
      t: i18n.t.bind(i18n),
      style: start.style,
      ...(request.signal ? { signal: request.signal } : {}),
    });
    if (result.status !== 'captured') return result;
    if (request.signal?.aborted) return { status: 'discarded' };
    const committed = await commitStepCapture(
      store,
      commit,
      start,
      { source: result.source, picture: result.captured, marks: result.marks },
      request.label,
      request.joinEntry
    );
    if (!committed) return { status: 'discarded' };
    return {
      status: 'captured',
      changed: committed.changed,
      render: result.source.render,
      tooDetailed: committed.tooDetailed,
      spreadFailed: committed.spreadFailed ?? null,
      replaced: committed.replaced ?? 0,
    };
  } catch (error) {
    // Stopped by its signal: not a failure, and nothing to say.
    if (error instanceof DOMException && error.name === 'AbortError' && request.signal?.aborted)
      return { status: 'discarded' };
    // The worker rejects with a plain envelope, `{ code, message }`.
    const envelope =
      error && typeof error === 'object' ? (error as { code?: unknown; message?: unknown }) : {};
    return {
      status: 'failed',
      code: typeof envelope.code === 'string' ? envelope.code : 'fold_capture',
      message: typeof envelope.message === 'string' ? envelope.message : String(error),
    };
  } finally {
    endStepCapture(store, stepId);
  }
}
