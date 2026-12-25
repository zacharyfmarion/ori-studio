import { expose, type Endpoint } from 'comlink';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_PAPER_STYLE } from '../../lib/paper/paperStyle';
import { FOLD_TURN_VIEW } from '../canvas/placed/foldPlacedViews';
import type { FoldVideoRecording, FoldVideoStudio } from './foldVideo';
import { legOf, marksOf, paperOf, stillOf } from './foldVideoPaper.fixtures';
import { planFoldVideo } from './foldVideoPlan';
import { startFoldVideoStudio } from './foldVideoStudioClient';

const never = () => new Promise<never>(() => undefined);

/** What the worker answers. */
let answers: FoldVideoStudio;
let workers: StubWorker[];

/** A thread of its own in all but name: messages go over a real channel, buffers and all. */
class StubWorker extends EventTarget {
  readonly terminate = vi.fn(() => this.port.close());
  private readonly port: MessagePort;

  constructor() {
    super();
    const { port1, port2 } = new MessageChannel();
    this.port = port1;
    expose(answers, port2 as unknown as Endpoint);
    port1.addEventListener('message', ({ data }) =>
      this.dispatchEvent(new MessageEvent('message', { data }))
    );
    port1.start();
    workers.push(this);
  }

  postMessage(message: unknown, transfer: Transferable[]) {
    this.port.postMessage(message, transfer);
  }
}

class StubErrorEvent extends Event {
  constructor(readonly message: string) {
    super('error', { cancelable: true });
  }
}

beforeEach(() => {
  workers = [];
  answers = {
    open: vi.fn(async () => true),
    addStep: vi.fn(async () => undefined),
    spans: vi.fn(async () => [2]),
    addMarks: vi.fn(async () => undefined),
    draw: vi.fn(async () => null),
    canRecord: vi.fn(async ({ width }) => width < 5000),
    record: vi.fn(never),
    stop: vi.fn(async () => undefined),
  };
  vi.stubGlobal('Worker', StubWorker);
  vi.stubGlobal('ErrorEvent', StubErrorEvent);
});
afterEach(() => vi.unstubAllGlobals());

const RECORDING: FoldVideoRecording = {
  range: { first: 0, last: 0 },
  plan: planFoldVideo([{ number: 1, folds: [1000] }], { rate: 1, diagram: 0 }),
  look: { captions: true, diagrams: false, background: '#ffffff', orbit: FOLD_TURN_VIEW },
  size: { width: 1080, height: 1080 },
};

it('asks the worker, handing it the papers rather than copies of them', async () => {
  const { studio, end } = startFoldVideoStudio();
  // Copies: papers made up for tests share the lists they leave empty.
  const opening = structuredClone(stillOf([[0, 0, 0]]));
  const legs = structuredClone([legOf({ paper: paperOf([[[0, 0, 0]], [[1, 0, 0]]]) }), legOf()]);

  const script = { style: DEFAULT_PAPER_STYLE, steps: [{ number: 1, folds: [1, 1] }] };
  expect(await studio.open(script, opening)).toBe(true);
  expect(await studio.canRecord({ width: 8192, height: 8192 })).toBe(false);
  await studio.addStep(0, { legs, words: 'Fold and unfold.' });
  expect(await studio.spans()).toEqual([2]);
  // Node has no bitmaps. These bytes are handed over as one is.
  const bytes = Uint8Array.of(1, 2, 3).buffer;
  const marks = marksOf({ picture: bytes as unknown as ImageBitmap });
  await studio.addMarks(0, marks);

  expect(vi.mocked(answers.addStep).mock.lastCall).toMatchObject([
    0,
    {
      legs: [{ paper: { places: Float32Array.of(0, 0, 0, 1, 0, 0) } }, { paper: null }],
      words: 'Fold and unfold.',
    },
  ]);
  expect(vi.mocked(answers.addMarks).mock.lastCall).toMatchObject([
    0,
    { picture: Uint8Array.of(1, 2, 3).buffer, right: 1 },
  ]);
  expect(opening.paper.places).toHaveLength(0);
  expect(legs[0]!.paper!.places).toHaveLength(0);
  expect(bytes.byteLength).toBe(0);
  end();
});

it('passes on how far a recording has come', async () => {
  answers.record = async (_, onProgress) => {
    onProgress(0.5);
    return Uint8Array.of(7);
  };
  const { studio, end } = startFoldVideoStudio();
  const progress = vi.fn();
  expect(await studio.record(RECORDING, progress)).toEqual(Uint8Array.of(7));
  await vi.waitFor(() => expect(progress).toHaveBeenCalledWith(0.5));
  end();
});

it('lets go of whoever still waits when it is ended', async () => {
  const { studio, end } = startFoldVideoStudio();
  const recording = studio.record(RECORDING, () => undefined);
  end();
  await expect(recording).rejects.toMatchObject({ name: 'AbortError' });
  await expect(studio.stop()).rejects.toMatchObject({ name: 'AbortError' });
  expect(workers[0]!.terminate).toHaveBeenCalledOnce();
});

it('tells whoever still waits why the worker is gone, and nobody else', async () => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { studio } = startFoldVideoStudio();
  const recording = studio.record(RECORDING, () => undefined);
  const crash = new StubErrorEvent('out of memory');
  workers[0]!.dispatchEvent(crash);
  // Else the page's own message would say it too.
  expect(crash.defaultPrevented).toBe(true);
  await expect(recording).rejects.toThrow('out of memory');
  await expect(studio.stop()).rejects.toThrow('out of memory');
  expect(workers[0]!.terminate).toHaveBeenCalledOnce();
  said.mockRestore();
});
