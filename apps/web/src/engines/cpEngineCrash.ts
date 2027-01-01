/**
 * Telling a crease-pattern engine that has crashed from one that refused a call.
 *
 * A trap in the kernel (a stack overflow, a panic) is caught where the call was
 * made, so the worker lives on and fires no `error` event. But the trap skips
 * the kernel's own clean-up, which leaves it locked: that engine answers nothing
 * again, and only a new one will do.
 */
import type { WasmErrorEnvelope } from '../engine/types';
import type { OristudioCpWorkerApi } from '../workers/oristudioCpWorker';
import type { CpClient } from './cpTaskSession';

/** A crash as Sentry sees it: named for this engine, so its crashes group apart. */
export class CpEngineCrash extends Error {
  constructor(cause: string, message: string) {
    super(`${cause}: ${message}`);
    this.name = 'CpEngineCrash';
  }
}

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

export function errorCodeOf(error: unknown): string | null {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' ? code : null;
}

export function errorMessageOf(error: unknown): string {
  const message = (error as { message?: unknown } | null | undefined)?.message;
  return typeof message === 'string' ? message : String(error);
}

/** Whether a failed call is the engine's end, rather than the engine refusing that one call. */
async function engineCrashed(engine: CpClient, error: unknown): Promise<boolean> {
  const code = errorCodeOf(error);
  if (code !== null && code !== WEB_UNCODED) return DESKTOP_CRASHES.has(code);
  // Freeing nothing asks to change the kernel, which a crash in any call leaves
  // locked. Reading would not do: a crash while reading leaves reads answering.
  return engine.freeDocument(NO_DOCUMENT).then(
    () => false,
    (refusal: unknown) => (errorCodeOf(refusal) ?? WEB_UNCODED) === WEB_UNCODED
  );
}

export interface WatchedCpEngine {
  /** The engine, whose every call settles once {@link end} has been said. */
  readonly client: OristudioCpWorkerApi;
  /**
   * The engine is gone: every call waiting on it is rejected, and every later one.
   * Answers whether any was waiting.
   */
  end(loss: WasmErrorEnvelope): boolean;
}

/**
 * `engine`, with `crashed` told when a call finds that it has crashed. That
 * call is rejected with what its owner {@link WatchedCpEngine.end}s the engine
 * with there. `beforeCall` runs before each call, and may end it too.
 */
export function watchCpEngine(
  engine: CpClient,
  crashed: (cause: string, message: string) => void,
  beforeCall: () => void = () => undefined
): WatchedCpEngine {
  const waiting = new Set<(loss: WasmErrorEnvelope) => void>();
  let ended: WasmErrorEnvelope | null = null;

  const ask = (method: string, args: unknown[]): Promise<unknown> => {
    beforeCall();
    if (ended) return Promise.reject(ended);
    return new Promise((resolve, reject) => {
      waiting.add(reject);
      const methods = engine as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
      methods[method](...args)
        .catch(async (error: unknown) => {
          if (await engineCrashed(engine, error)) {
            crashed(errorCodeOf(error) ?? WEB_UNCODED, errorMessageOf(error));
          }
          throw error;
        })
        .then(resolve, reject)
        .finally(() => waiting.delete(reject));
    });
  };

  return {
    client: new Proxy({} as OristudioCpWorkerApi, {
      // Without `then`, awaiting the client would call the engine for it.
      get: (_target, name) =>
        typeof name === 'string' && name !== 'then'
          ? (...args: unknown[]) => ask(name, args)
          : undefined,
    }),
    end(loss) {
      if (ended) return false;
      ended = loss;
      const told = waiting.size > 0;
      for (const reject of waiting) reject(loss);
      waiting.clear();
      return told;
    },
  };
}
