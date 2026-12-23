import { attachWorkerDiagnostics, type WorkerFailure } from '../lib/workerDiagnostics';
import * as Comlink from 'comlink';
import { invoke } from '@tauri-apps/api/core';
import { createOristudioCpNativeClient } from '../engine/oristudioCpNativeClient';
import { isDesktopRuntime } from '../platform/runtime';
import type { OristudioCpWorkerApi } from '../workers/oristudioCpWorker';

export type CpClient = OristudioCpWorkerApi | Comlink.Remote<OristudioCpWorkerApi>;

/** A task that ran past its budget, told apart from one the engine failed. */
export class CpTaskTimeoutError extends Error {
  constructor() {
    super('Preparation exceeded its time limit');
    this.name = 'CpTaskTimeoutError';
  }
}

/** An independently owned instance of the existing CP engine, never Edit's singleton. */
export interface CpTaskSession {
  client: CpClient;
  /** Every fold in this session uses this id; a cancelled session is disposed, never reused. */
  runId: number;
  /**
   * Work that closes the session when `signal` aborts or `timeoutMs` passes: 30 s
   * when left out, and null for no limit, for a fold the user can stop.
   */
  run<T>(work: () => Promise<T>, signal: AbortSignal, timeoutMs?: number | null): Promise<T>;
  /** False once it was closed, stopped or timed out, or its worker died: the next work needs a new one. */
  isOpen(): boolean;
  close(): Promise<void>;
}

/**
 * `onWorkerFailure` hears the session's own worker die, and answers `'handled'`
 * when it tells the user itself (`attachWorkerDiagnostics`). The desktop app has
 * no worker.
 */
export async function createCpTaskSession(
  signal?: AbortSignal,
  onWorkerFailure?: (failure: WorkerFailure) => void | 'handled'
): Promise<CpTaskSession> {
  if (signal?.aborted) throw new DOMException('Import cancelled', 'AbortError');
  let fail: (error: Error) => void = () => undefined;
  const failure = new Promise<never>((_, reject) => {
    fail = reject;
  });
  void failure.catch(() => undefined);
  let client: CpClient;
  let stop: () => void | Promise<void>;
  let dispose: () => Promise<void>;
  let workerDied = false;
  const runId = 1;
  if (isDesktopRuntime()) {
    const sessionId = await invoke<number>('cp_create_session');
    client = createOristudioCpNativeClient(sessionId);
    stop = () => invoke<void>('cp_fold_cancel', { sessionId, runId });
    dispose = () => invoke('cp_close_session', { sessionId });
  } else {
    const worker = new Worker(new URL('../workers/oristudioCpWorker.ts', import.meta.url), {
      type: 'module',
    });
    const detach = attachWorkerDiagnostics(worker, 'cp-task', (info) => {
      workerDied = true;
      fail(new Error(info.message));
      return onWorkerFailure?.(info);
    });
    client = Comlink.wrap<OristudioCpWorkerApi>(worker);
    const shared =
      typeof SharedArrayBuffer === 'function' && globalThis.crossOriginIsolated
        ? new SharedArrayBuffer(16)
        : null;
    if (shared) {
      const abort = () => fail(new DOMException('Import cancelled', 'AbortError'));
      signal?.addEventListener('abort', abort, { once: true });
      const timer = setTimeout(() => fail(new Error('CP engine startup timed out')), 30_000);
      try {
        await Promise.race([client.setCancelBuffer(shared), failure]);
      } catch (error) {
        detach();
        worker.terminate();
        throw error;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
      }
    }
    stop = () => {
      if (shared) Atomics.store(new Int32Array(shared), 0, runId);
    };
    // Termination is safe here: all handles belong to this disposable session.
    dispose = async () => {
      detach();
      worker.terminate();
    };
  }
  let closed = false;
  let closing: Promise<void> | null = null;
  const close = async () => {
    if (closing) return closing;
    closed = true;
    closing = (async () => {
      try {
        await stop();
      } finally {
        await dispose();
      }
    })();
    return closing;
  };
  if (signal?.aborted) {
    await close();
    throw new DOMException('Import cancelled', 'AbortError');
  }
  return {
    client,
    runId,
    isOpen: () => !closed && !workerDied,
    close,
    async run<T>(
      work: () => Promise<T>,
      signal: AbortSignal,
      timeoutMs: number | null = 30_000
    ): Promise<T> {
      if (closed || signal.aborted) throw new DOMException('Import cancelled', 'AbortError');
      let timer: ReturnType<typeof setTimeout> | undefined;
      let abort: () => void = () => undefined;
      const interrupted = new Promise<never>((_, reject) => {
        abort = () => {
          void close().catch(() => undefined);
          reject(new DOMException('Import cancelled', 'AbortError'));
        };
        signal.addEventListener('abort', abort, { once: true });
        // Not `Infinity`: `setTimeout` takes it as 0.
        if (timeoutMs === null) return;
        timer = setTimeout(() => {
          void close().catch(() => undefined);
          reject(new CpTaskTimeoutError());
        }, timeoutMs);
      });
      try {
        return await Promise.race([work(), interrupted, failure]);
      } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
      }
    },
  };
}
