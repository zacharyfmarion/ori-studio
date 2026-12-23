/**
 * A CP engine of its own that an editor can hold open: a task session whose
 * every call settles, whatever becomes of the engine, and which says once that
 * the engine is gone. In a plain task session only the work inside `run` hears
 * of a crash; any other call waits for ever.
 */
import type { WasmErrorEnvelope } from '../engine/types';
import { reportError } from '../monitoring';
import type { OristudioCpWorkerApi } from '../workers/oristudioCpWorker';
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
  return codeOf(error) === CP_ENGINE_LOST;
}

export interface CpLongSession extends CpTaskSession {
  readonly client: OristudioCpWorkerApi;
  /**
   * Resolves once, with why, if the engine crashes or never loads; every call
   * has been rejected by then. Closing or stopping the session is not a loss.
   */
  readonly lost: Promise<CpEngineLost>;
}

/** A crash as Sentry sees it: named for this engine, so its crashes group apart. */
export class CpEngineCrash extends Error {
  constructor(cause: string, message: string) {
    super(`${cause}: ${message}`);
    this.name = 'CpEngineCrash';
  }
}

const LOSS_MESSAGES: Record<CpEngineLossReason, string> = {
  crashed: 'The crease pattern engine stopped while it was running.',
  unloaded: 'The crease pattern engine did not load.',
  closed: 'The crease pattern engine was closed.',
};

/** The desktop bridge's words for an engine that panicked, now or earlier, and for a session it no longer has. */
const DESKTOP_CRASHES: ReadonlySet<string> = new Set([
  'engine_task',
  'engine_poisoned',
  'invalid_session',
]);

/** The web worker's code for whatever was thrown without a code of its own: a crash, or a refused call. */
const WEB_UNCODED = 'oristudio_cp_wasm_error';

/** No document's handle: they count up from 0. */
const NO_DOCUMENT = 0xffff_ffff;

function codeOf(error: unknown): string | null {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' ? code : null;
}

function messageOf(error: unknown): string {
  const message = (error as { message?: unknown } | null | undefined)?.message;
  return typeof message === 'string' ? message : String(error);
}

/** Whether a failed call is the engine's end, rather than the engine refusing that one call. */
async function engineCrashed(client: CpTaskSession['client'], error: unknown): Promise<boolean> {
  const code = codeOf(error);
  if (code !== null && code !== WEB_UNCODED) return DESKTOP_CRASHES.has(code);
  // Freeing nothing asks to change the kernel, which a crash in any call leaves
  // locked. Reading would not do: a crash while reading leaves reads answering.
  return client.freeDocument(NO_DOCUMENT).then(
    () => false,
    (refusal: unknown) => (codeOf(refusal) ?? WEB_UNCODED) === WEB_UNCODED
  );
}

/** Rejects when the engine does not start, for its owner to tell the user. Its owner closes it. */
export async function openCpLongSession(signal?: AbortSignal): Promise<CpLongSession> {
  const waiting = new Set<(reason: CpEngineLost) => void>();
  let gone: CpEngineLost | null = null;
  let tell: (loss: CpEngineLost) => void = () => undefined;
  const lost = new Promise<CpEngineLost>((resolve) => {
    tell = resolve;
  });

  /** Every call waiting is rejected, and every later one will be. */
  const end = (reason: CpEngineLossReason): CpEngineLost => {
    if (gone) return gone;
    gone = { code: CP_ENGINE_LOST, reason, message: LOSS_MESSAGES[reason] };
    for (const reject of waiting) reject(gone);
    waiting.clear();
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
  /** The browser could not fetch the worker: the connection's fault, not a defect. */
  let unloaded = false;
  const task = await createCpTaskSession(signal, ({ message, loadFailed }) => {
    unloaded = loadFailed === true;
    lose(unloaded ? 'unloaded' : 'crashed', 'worker_error', message);
    return 'handled';
  }).catch((error: unknown) => {
    if (!unloaded && !signal?.aborted) report('start', messageOf(error));
    throw error;
  });
  opened = task;

  const ask = (method: string, args: unknown[]): Promise<unknown> => {
    // A stop or a time limit closes the session from inside `run`.
    if (!task.isOpen()) end('closed');
    if (gone) return Promise.reject(gone);
    return new Promise((resolve, reject) => {
      waiting.add(reject);
      const engine = task.client as unknown as Record<
        string,
        (...args: unknown[]) => Promise<unknown>
      >;
      engine[method](...args)
        .catch(async (error: unknown) => {
          if (await engineCrashed(task.client, error)) {
            lose('crashed', codeOf(error) ?? WEB_UNCODED, messageOf(error));
          }
          throw error;
        })
        .then(resolve, reject)
        .finally(() => waiting.delete(reject));
    });
  };

  const client = new Proxy({} as OristudioCpWorkerApi, {
    // Without `then`, awaiting the client would call the engine for it.
    get: (_target, name) =>
      typeof name === 'string' && name !== 'then'
        ? (...args: unknown[]) => ask(name, args)
        : undefined,
  });

  return {
    client,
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
