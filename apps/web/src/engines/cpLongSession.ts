/**
 * A CP engine of its own that an editor can hold open: a task session whose
 * every call settles, whatever becomes of the engine, and which says once that
 * the engine is gone. In a plain task session only the work inside `run` hears
 * of a crash; any other call waits for ever.
 */
import type { WasmErrorEnvelope } from '../engine/types';
import { reportError } from '../monitoring';
import type { OristudioCpWorkerApi } from '../workers/oristudioCpWorker';
import {
  CpEngineCrash,
  errorCodeOf,
  errorMessageOf,
  watchCpEngine,
  type WatchedCpEngine,
} from './cpEngineCrash';
import { createCpTaskSession, type CpTaskSession } from './cpTaskSession';

export const CP_ENGINE_LOST = 'cp_engine_lost';

/** The engine crashed, its worker never loaded (offline, say), or its owner closed or stopped it. */
export type CpEngineLossReason = 'crashed' | 'unloaded' | 'closed';

/** What a call rejects with when its engine is gone, or goes before it answers. */
export interface CpEngineLost extends WasmErrorEnvelope {
  readonly code: typeof CP_ENGINE_LOST;
  readonly reason: CpEngineLossReason;
}

export function isCpEngineLost(error: unknown): error is CpEngineLost {
  return errorCodeOf(error) === CP_ENGINE_LOST;
}

export interface CpLongSession extends CpTaskSession {
  readonly client: OristudioCpWorkerApi;
  /**
   * Resolves once, with why, if the engine crashes or never loads; every call
   * has been rejected by then. Closing or stopping the session is not a loss.
   */
  readonly lost: Promise<CpEngineLost>;
}

const LOSS_MESSAGES: Record<CpEngineLossReason, string> = {
  crashed: 'The crease pattern engine stopped while it was running.',
  unloaded: 'The crease pattern engine did not load.',
  closed: 'The crease pattern engine was closed.',
};

/** Rejects when the engine does not start, for its owner to tell the user. Its owner closes it. */
export async function openCpLongSession(signal?: AbortSignal): Promise<CpLongSession> {
  let gone: CpEngineLost | null = null;
  let tell: (loss: CpEngineLost) => void = () => undefined;
  const lost = new Promise<CpEngineLost>((resolve) => {
    tell = resolve;
  });

  /** Every call waiting is rejected, and every later one will be. */
  const end = (reason: CpEngineLossReason): CpEngineLost => {
    if (gone) return gone;
    gone = { code: CP_ENGINE_LOST, reason, message: LOSS_MESSAGES[reason] };
    engine?.end(gone);
    return gone;
  };

  const report = (cause: string, message: string) =>
    reportError(new CpEngineCrash(cause, message), {
      surface: 'cp-editor:engine',
      tags: { reason: cause },
    });

  /** The engine went on its own: tell the owner, and give back its worker or its place. */
  const lose = (reason: 'crashed' | 'unloaded', cause: string, message: string) => {
    if (gone || !opened) return;
    tell(end(reason));
    void opened.close().catch(() => undefined);
    if (reason === 'crashed') report(cause, message);
  };

  let opened: CpTaskSession | null = null;
  let engine: WatchedCpEngine | null = null;
  /** The browser could not fetch the worker: the connection's fault, not a defect. */
  let unloaded = false;
  const task = await createCpTaskSession(signal, ({ message, loadFailed }) => {
    unloaded = loadFailed === true;
    lose(unloaded ? 'unloaded' : 'crashed', 'worker_error', message);
    return 'handled';
  }).catch((error: unknown) => {
    if (!unloaded && !signal?.aborted) report('start', errorMessageOf(error));
    throw error;
  });
  opened = task;

  engine = watchCpEngine(
    task.client,
    (cause, message) => lose('crashed', cause, message),
    // A stop or a time limit closes the session from inside `run`.
    () => {
      if (!task.isOpen()) end('closed');
    }
  );

  return {
    client: engine.client,
    runId: task.runId,
    lost,
    isOpen: () => !gone && task.isOpen(),
    async run<T>(work: () => Promise<T>, signal: AbortSignal, timeoutMs?: number | null) {
      const crashed = () => (gone && gone.reason !== 'closed' ? gone : null);
      const before = crashed();
      if (before) throw before;
      try {
        return await task.run<T>(work, signal, timeoutMs);
      } catch (error) {
        const loss = crashed();
        if (loss) throw loss;
        if (!task.isOpen()) end('closed');
        throw error;
      }
    },
    close() {
      end('closed');
      return task.close();
    },
  };
}
