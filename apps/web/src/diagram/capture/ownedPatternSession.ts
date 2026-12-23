/**
 * The kernel under a step's own pattern: an engine of the Diagram's, never
 * Edit's, opened when something is first asked of it and again after a Stop or
 * a crash ended it.
 */
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import { isCpEngineLost, openCpLongSession, type CpLongSession } from '../../engines/cpLongSession';
import { createHandleCounts, type HandleCounts } from '../../lib/handleCounts';
import { foldCancelledError } from '../../store/workspaceStore/oristudioCpRuntime';
import type { CpCaptureRuntime } from './captureFolded';
import { CaptureEngineLostError } from './engineLoss';
import { loadCpDocument, type LoadedCpDocument } from './loadedCpDocument';

/** An engine for patterns steps own: one step's, or one after another's. */
export interface PatternEngine {
  /** The session open now, started if there is none. */
  session(): Promise<CpLongSession>;
  /** The figures folded on it. Its epoch moves on when a session ends, with every figure it held. */
  readonly handles: Pick<HandleCounts, 'retain' | 'release' | 'epoch'>;
  /** Ends it, whatever it is doing. Never rejects. */
  close(): Promise<void>;
}

export function createPatternEngine(): PatternEngine {
  const closing = new AbortController();
  let opening: Promise<CpLongSession> | null = null;
  let current: CpLongSession | null = null;
  const counts = createHandleCounts((handle) =>
    current?.client.freeFoldedFigure(handle).catch(() => undefined)
  );

  /** Let go of the session, and count its figures as gone with it. */
  const drop = () => {
    opening = null;
    current = null;
    void counts.reset();
  };
  const dropEnded = () => {
    if (current && !current.isOpen()) drop();
  };

  return {
    session() {
      dropEnded();
      // Closed, it starts nothing more: the signal has been aborted.
      opening ??= openCpLongSession(closing.signal).then(
        (session) => (current = session),
        () => {
          opening = null;
          throw new CaptureEngineLostError();
        }
      );
      return opening;
    },
    handles: {
      retain(handle) {
        dropEnded();
        counts.retain(handle);
      },
      release(handle) {
        dropEnded();
        counts.release(handle);
      },
      epoch() {
        dropEnded();
        return counts.epoch();
      },
    },
    async close() {
      closing.abort();
      const session = await opening?.catch(() => null);
      drop();
      await session?.close().catch(() => undefined);
    },
  };
}

/** A step's own pattern on an engine: loaded when it is first needed, and again on the engine's next session. */
export interface OwnedPatternSession {
  loaded(): Promise<LoadedCpDocument>;
  /** The kernel's calls, all on the session the first of them finds. */
  runtime(): CpCaptureRuntime;
  /** Work that a Stop ends by closing the engine, and that then reads as a stopped fold. */
  fold<T>(work: (runtime: CpCaptureRuntime) => Promise<T>, stop: AbortSignal): Promise<T>;
  /** Lets go of the pattern, not of the engine. Never rejects. */
  close(): Promise<void>;
}

export function openOwnedPattern(
  document: OristudioCpDocumentSnapshot,
  engine: PatternEngine
): OwnedPatternSession {
  let held: { session: CpLongSession; pattern: Promise<LoadedCpDocument> } | null = null;

  const load = async () => {
    const session = await engine.session();
    if (held?.session !== session) {
      const mine = { session, pattern: loadCpDocument(session.client, document) };
      held = mine;
      mine.pattern.catch(() => {
        if (held === mine) held = null;
      });
    }
    return { session, pattern: await held.pattern };
  };

  return {
    loaded: () => load().then(({ pattern }) => pattern, rethrowLoss),
    runtime() {
      let first: Promise<CpCaptureRuntime> | null = null;
      return captureCalls(() => (first ??= load().then(({ pattern }) => pattern.runtime)));
    },
    async fold(work, stop) {
      try {
        const { session, pattern } = await unlessStopped(load(), stop);
        const runtime = captureCalls(async () => pattern.runtimeFor(session.runId));
        return await session.run(() => work(runtime), stop, null);
      } catch (error) {
        if (stop.aborted) throw foldCancelledError();
        return rethrowLoss(error);
      }
    },
    async close() {
      const was = held;
      held = null;
      const pattern = await was?.pattern.catch(() => null);
      if (pattern) await was?.session.client.freeDocument(pattern.handle).catch(() => undefined);
    },
  };
}

/** A lost engine in the Diagram's terms ({@link CaptureEngineLostError}); anything else as it is. */
export function rethrowLoss(error: unknown): never {
  throw isCpEngineLost(error) ? new CaptureEngineLostError() : error;
}

/** A runtime's calls, each made on the one `bound` gives. */
function captureCalls(bound: () => Promise<CpCaptureRuntime>): CpCaptureRuntime {
  const call = async (name: keyof CpCaptureRuntime, args: unknown[]): Promise<unknown> => {
    try {
      const runtime = await bound();
      return await (runtime[name] as (...args: unknown[]) => Promise<unknown>)(...args);
    } catch (error) {
      // A figure goes with its engine. Thrown from a `finally`, this would hide what ended the engine.
      if (name === 'free' && isCpEngineLost(error)) return undefined;
      return rethrowLoss(error);
    }
  };
  return new Proxy({} as CpCaptureRuntime, {
    // Without `then`, awaiting the runtime would call it.
    get: (_target, name) =>
      typeof name === 'string' && name !== 'then'
        ? (...args: unknown[]) => call(name as keyof CpCaptureRuntime, args)
        : undefined,
  });
}

function unlessStopped<T>(work: Promise<T>, stop: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const stopped = () => reject(foldCancelledError());
    if (stop.aborted) stopped();
    stop.addEventListener('abort', stopped, { once: true });
    work.then(resolve, reject).finally(() => stop.removeEventListener('abort', stopped));
  });
}
