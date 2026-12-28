import { vi } from 'vitest';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpLineSegment,
} from '../engine/oristudioCpTypes';
import type { CpTaskSession } from '../engines/cpTaskSession';
import type { WorkerFailure } from '../lib/workerDiagnostics';
import { createStarterOristudioCpDocument } from '../lib/oristudioCpStarterDocument';
import { inProcessClient, startCpKernel, type CpWasm } from './inProcessCpKernel.testSupport';
import type { PrivateCpEditor } from './privateCpEditor';

/** An engine an editor started: a real kernel of its own, whose handles count from 0. */
export interface TestEngine {
  readonly wasm: CpWasm;
  /** The kernel's methods, in the order they were called. */
  readonly calls: string[];
  /** Replace a method's answer until told otherwise. */
  readonly instead: Map<string, () => Promise<unknown>>;
  crash(): void;
  /** Its worker turns out never to have loaded. */
  unload(): void;
  closed: boolean;
}

/** Every engine started since the last `resetTestEngines`, in order. */
export const engines: TestEngine[] = [];
/**
 * How the next engines start: `fails`, when set, is why none does, and
 * `instead` is what theirs is from their first call.
 */
export const starting: { fails: Error | null; instead: TestEngine['instead'] } = {
  fails: null,
  instead: new Map(),
};
/** When set, called while an engine is closing. */
export const closing: { meanwhile: (() => void) | null } = { meanwhile: null };

export function resetTestEngines(): void {
  engines.length = 0;
  starting.fails = null;
  starting.instead.clear();
  closing.meanwhile = null;
}

/** Stands in for `createCpTaskSession`, so that the long session round it is the real one. */
export async function testTaskSession(
  signal?: AbortSignal,
  onWorkerFailure?: (failure: WorkerFailure) => void | 'handled'
): Promise<CpTaskSession> {
  vi.resetModules();
  const wasm = await startCpKernel();
  if (starting.fails) throw starting.fails;
  if (signal?.aborted) throw new DOMException('Import cancelled', 'AbortError');
  const die = (loadFailed: boolean) =>
    onWorkerFailure?.({ message: 'unreachable', loadFailed } as WorkerFailure);
  const engine: TestEngine = {
    wasm,
    calls: [],
    instead: new Map(starting.instead),
    crash: () => void die(false),
    unload: () => void die(true),
    closed: false,
  };
  engines.push(engine);
  const client = new Proxy(inProcessClient(wasm), {
    get(target, name: string) {
      const method = target[name as keyof typeof target];
      if (typeof method !== 'function') return undefined;
      return (...args: never[]) => {
        engine.calls.push(name);
        const instead = engine.instead.get(name);
        return instead ? instead() : (method as (...given: never[]) => unknown)(...args);
      };
    },
  }) as unknown as CpTaskSession['client'];
  return {
    client,
    runId: 1,
    isOpen: () => !engine.closed,
    run: (work) => work(),
    close: async () => {
      engine.closed = true;
      closing.meanwhile?.();
    },
  };
}

/** The starter square with creases on it. */
export function square(
  ...creases: [color: string, ax: number, ay: number, bx: number, by: number][]
): OristudioCpDocumentSnapshot {
  const starter = createStarterOristudioCpDocument();
  const { line_segments } = starter.crease_pattern;
  const crease = ([color, ax, ay, bx, by]: (typeof creases)[number]): OristudioCpLineSegment => ({
    ...line_segments[0]!,
    color,
    a: { x: ax, y: ay },
    b: { x: bx, y: by },
  });
  return {
    ...starter,
    crease_pattern: {
      ...starter.crease_pattern,
      line_segments: [...line_segments, ...creases.map(crease)],
    },
  };
}

/** Wait until the editor's state is as `ready` wants it. */
export async function settled(
  editor: PrivateCpEditor,
  ready: (state: ReturnType<PrivateCpEditor['getState']>) => boolean
): Promise<void> {
  await vi.waitFor(() => {
    if (!ready(editor.getState())) throw new Error('The editor has not settled');
  });
}
