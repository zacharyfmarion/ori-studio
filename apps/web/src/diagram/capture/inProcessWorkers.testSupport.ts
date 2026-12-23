/**
 * The app's workers in Node, for `vi.stubGlobal('Worker', InProcessWorker)`: a
 * step's own crease pattern engine over the real kernel, the simulator, and the
 * Layer order engine. All but the thread is the app's, comlink and the sessions
 * round it included.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expose, type Endpoint } from 'comlink';
import { vi } from 'vitest';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpLineSegment,
} from '../../engine/oristudioCpTypes';
import { degreesToFoldMagnitude } from '../../lib/foldAngle';
import { createStarterOristudioCpDocument } from '../../lib/oristudioCpStarterDocument';
import { createSimulatorSession } from '../../simulator/simulatorSession';
import { createLayerOrderBridgeBackend } from '../../workers/layerOrderBridgeBackend';
import { createLayerOrderWorkerApi } from '../../workers/layerOrderWorkerApi';
import type { OristudioCpWorkerApi } from '../../workers/oristudioCpWorkerApi';

const GENERATED = resolve(process.cwd(), 'src/generated');
const WASM = resolve(GENERATED, 'oristudio-cp-wasm/oristudio_cp_wasm_bg.wasm');
const FOLD_WASM = resolve(GENERATED, 'oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');

/** Another kernel than any before it, whose handles count from 0. */
async function startKernel(): Promise<OristudioCpWorkerApi> {
  vi.resetModules();
  const wasm = await import('../../generated/oristudio-cp-wasm/oristudio_cp_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  return (await import('../../workers/oristudioCpWorkerApi')).oristudioCpWorkerApi;
}

/** The Fold engine a Layer order worker loads on its first call. */
async function startLayerOrder() {
  const fold = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  fold.initSync({ module: readFileSync(FOLD_WASM) });
  return createLayerOrderBridgeBackend(new fold.FoldEngine());
}

/** One end of a channel that delivers a task later, as a worker's does. */
class Port extends EventTarget {
  other: Port | null = null;
  postMessage(message: unknown): void {
    const data: unknown = structuredClone(message);
    setTimeout(() => this.other?.dispatchEvent(new MessageEvent('message', { data })), 0);
  }
}

export class InProcessWorker extends Port {
  /** Every crease pattern engine started since the last {@link reset}, in order. */
  static readonly engines: InProcessWorker[] = [];
  /** What every engine answers instead of its kernel, by method. */
  static readonly instead = new Map<string, () => Promise<unknown>>();
  /** Set, no engine's script loads. */
  static offline = false;

  /** How many of them are still running. */
  static running(): number {
    return InProcessWorker.engines.filter((engine) => !engine.terminated).length;
  }

  static reset(): void {
    InProcessWorker.engines.length = 0;
    InProcessWorker.instead.clear();
    InProcessWorker.offline = false;
  }

  /** The kernel's methods, in the order they were called. */
  readonly calls: string[] = [];
  terminated = false;

  constructor(url: URL) {
    super();
    const inside = new Port();
    this.other = inside;
    inside.other = this;
    if (url.href.includes('simulatorWorker')) {
      expose(createSimulatorSession(), inside as unknown as Endpoint);
      return;
    }
    if (url.href.includes('layerOrderWorker')) {
      expose(createLayerOrderWorkerApi(startLayerOrder), inside as unknown as Endpoint);
      return;
    }
    InProcessWorker.engines.push(this);
    if (InProcessWorker.offline) {
      setTimeout(() => this.dispatchEvent(new Event('error')), 0);
      return;
    }
    let kernel: Promise<OristudioCpWorkerApi> | null = null;
    const answers = new Proxy(
      {},
      {
        get:
          (_target, name: string) =>
          async (...args: unknown[]) => {
            this.calls.push(name);
            const instead = InProcessWorker.instead.get(name);
            if (instead) return instead();
            kernel ??= startKernel();
            const method = (await kernel)[name as keyof OristudioCpWorkerApi];
            return (method as (...args: unknown[]) => unknown)(...args);
          },
      }
    );
    expose(answers, inside as unknown as Endpoint);
  }

  /** The kernel traps while it works: the worker says so, and answers nothing more. */
  crash(): void {
    this.other = null;
    this.dispatchEvent(new WorkerErrorEvent('unreachable'));
  }

  terminate(): void {
    this.terminated = true;
    this.other = null;
  }
}

/** `ErrorEvent`, which Node lacks: a worker that threw while it ran, rather than one that never loaded. */
export class WorkerErrorEvent extends Event {
  constructor(readonly message: string) {
    super('error');
  }
}

export type Line = [
  ax: number,
  ay: number,
  bx: number,
  by: number,
  color: string,
  degrees?: number,
];

/** A sheet of these lines, every one ending where it meets another, as the kernel folds them. */
export function sheetOf(lines: readonly Line[]): OristudioCpDocumentSnapshot {
  const document = createStarterOristudioCpDocument();
  const [edge] = document.crease_pattern.line_segments;
  document.crease_pattern.line_segments = lines.map(
    ([ax, ay, bx, by, color, degrees]): OristudioCpLineSegment => ({
      ...edge!,
      a: { x: ax, y: ay },
      b: { x: bx, y: by },
      color,
      ...(degrees === undefined ? {} : { fold_magnitude: degreesToFoldMagnitude(degrees)! }),
    })
  );
  return document;
}

/** The border of a square, cut where the creases below end on it. */
const RIM: readonly Line[] = [
  [-200, -200, 0, -200, 'Black0'],
  [0, -200, 200, -200, 'Black0'],
  [200, -200, 200, 200, 'Black0'],
  [200, 200, 0, 200, 'Black0'],
  [0, 200, -200, 200, 'Black0'],
  [-200, 200, -200, -200, 'Black0'],
];
/** An aux line across one half. */
export const AUX: Line = [30, -40, 160, 90, 'Cyan3'];

/** Folded in half down its middle, and to a right angle down its middle. */
export const HALVED = sheetOf([...RIM, [0, -200, 0, 200, 'Blue2']]);
export const RAISED = sheetOf([...RIM, [0, -200, 0, 200, 'Blue2', 90], AUX]);

const LETTER_LINES: readonly Line[] = [
  [-200, -200, -70, -200, 'Black0'],
  [-70, -200, 70, -200, 'Black0'],
  [70, -200, 200, -200, 'Black0'],
  [200, -200, 200, 200, 'Black0'],
  [200, 200, 70, 200, 'Black0'],
  [70, 200, -70, 200, 'Black0'],
  [-70, 200, -200, 200, 'Black0'],
  [-200, 200, -200, -200, 'Black0'],
  [-70, -200, -70, 200, 'Blue2'],
  [70, -200, 70, 200, 'Blue2'],
];
/** Both sides folded over the middle and over each other: either may lie on top. */
export const LETTER = sheetOf(LETTER_LINES);
/** The same with an aux line on the middle, which changes no fold. */
export const SCORED_LETTER = sheetOf([...LETTER_LINES, [-30, -40, 40, 60, 'Cyan3']]);
