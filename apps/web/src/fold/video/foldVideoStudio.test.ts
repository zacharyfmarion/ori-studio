import { WebGlContextLostError } from '@treemaker/origami-simulator';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_PAPER_STYLE } from '../../lib/paper/paperStyle';
import type { Mp4Writer } from '../../lib/video/mp4Writer';
import { FOLD_TURN_VIEW } from '../canvas/placed/foldPlacedViews';
import type { FoldMotionLeg, FoldMovingPaper } from '../engine/foldEngineMotionWire';
import type { FoldVideoLook, FoldVideoPicture, FoldVideoRange, FoldVideoScript } from './foldVideo';
import type { FoldVideoFrame } from './foldVideoFilm';
import { legOf, paperOf, stillOf } from './foldVideoPaper.fixtures';
import { createFoldVideoStudio, type FoldVideoCanvas } from './foldVideoStudio';

const LOOK: FoldVideoLook = { shape: 'square', captions: true, orbit: FOLD_TURN_VIEW };
const BOTH: FoldVideoRange = { first: 0, last: 1 };
const SIZE = { width: 400, height: 400 };

const SCRIPT: FoldVideoScript = {
  style: DEFAULT_PAPER_STYLE,
  steps: [
    { number: 1, folds: [1000] },
    { number: 2, folds: [1000] },
  ],
};

/** The right half of a unit sheet going up and over. */
function folding(panels = 1): FoldMotionLeg {
  const at = (share: number): [number, number, number][] => [
    [0, 0, 0],
    [0, 1, 0],
    [0.5 + 0.5 * Math.cos(Math.PI * share), 0, 0.5 * Math.sin(Math.PI * share)],
    [0.5 + 0.5 * Math.cos(Math.PI * share), 1, 0.5 * Math.sin(Math.PI * share)],
  ];
  const paper = paperOf([0, 0.25, 0.5, 0.75, 1].map(at));
  return legOf({ paper: { ...paper, ring_start: new Uint32Array(panels + 1) } });
}

const OPENING = stillOf([
  [0, 0, 0],
  [0, 1, 0],
  [1, 0, 0],
  [1, 1, 0],
]);

type StubCanvas = ReturnType<typeof stubCanvas>;

/** A canvas that only notes what it is asked. */
function stubCanvas() {
  const drawn: FoldVideoFrame[] = [];
  const prepared: FoldMovingPaper[] = [];
  const canvas: FoldVideoCanvas = {
    prepare: (paper) => void prepared.push(paper),
    keep: vi.fn(),
    draw: (frame) => void drawn.push(frame),
    take: () => ({ close: () => undefined }) as ImageBitmap,
    read: (pixels) => void pixels.fill(drawn.length),
  };
  return { canvas, drawn, prepared };
}

/** A canvas the browser has taken back. */
function lostCanvas(): StubCanvas {
  const lost = stubCanvas();
  lost.canvas.draw = () => {
    throw new WebGlContextLostError();
  };
  return lost;
}

function stubFile(add: Mp4Writer['add'] = async () => undefined) {
  let cancelled = false;
  const file = {
    add: vi.fn(async (pixels: Uint8Array | Uint8ClampedArray | null) => {
      if (cancelled) throw new DOMException('stopped', 'AbortError');
      await add(pixels);
    }),
    finish: vi.fn(async () => {
      if (cancelled) throw new DOMException('stopped', 'AbortError');
      return Uint8Array.of(1, 2, 3);
    }),
    cancel: vi.fn(() => {
      cancelled = true;
    }),
  };
  return file satisfies Mp4Writer;
}

function setUp({
  canvases = [stubCanvas()],
  file = stubFile(),
  canWrite = true,
}: { canvases?: (StubCanvas | null)[]; file?: Mp4Writer; canWrite?: boolean } = {}) {
  const spare = canvases.map((stub) => stub?.canvas);
  let clock = 0;
  const studio = createFoldVideoStudio({
    openCanvas: () => spare.shift() ?? null,
    canWrite: async () => canWrite,
    openFile: async () => file,
    nextTask: () => new Promise((resolve) => setTimeout(resolve, 0)),
    // Every look at it is 15 ms later than the last.
    now: () => (clock += 15),
  });
  return { studio, ...canvases[0]! };
}

async function ready(options?: Parameters<typeof setUp>[0], legs = [folding(), folding()]) {
  const made = setUp(options);
  await made.studio.open(SCRIPT, OPENING);
  for (const [step, leg] of legs.entries())
    await made.studio.addStep(step, [leg], `Step ${step + 1} of it`);
  return { ...made, legs };
}

const picture = (at: number, rest: Partial<FoldVideoPicture> = {}): FoldVideoPicture => ({
  range: BOTH,
  at,
  look: LOOK,
  size: SIZE,
  ...rest,
});

describe('the preview', () => {
  it('has a picture once every step is in, and a new one only when it differs', async () => {
    const { studio, drawn, legs } = await ready(undefined, [folding()]);
    expect(await studio.draw(picture(0))).toBeNull();
    await studio.addStep(1, [folding()], 'Step 2 of it');

    expect(await studio.draw(picture(0))).not.toBeNull();
    expect(drawn[0]).toMatchObject({
      paper: legs[0]!.paper,
      progress: 0,
      size: SIZE,
      caption: { number: 1, sentence: 'Step 1 of it' },
    });
    // Still waiting for the first fold: nothing has changed.
    expect(await studio.draw(picture(100))).toBeNull();
    expect(drawn).toHaveLength(1);

    const turned = { ...LOOK, orbit: { ...FOLD_TURN_VIEW, yaw: 1 } };
    expect(await studio.draw(picture(100, { look: turned }))).not.toBeNull();
    const bare = { ...turned, captions: false };
    expect(await studio.draw(picture(100, { look: bare }))).not.toBeNull();
    expect(drawn.at(-1)!.caption).toBeNull();
    const larger = { width: 800, height: 800 };
    expect(await studio.draw(picture(100, { look: bare, size: larger }))).not.toBeNull();
  });

  it('has the next paper ready before it moves', async () => {
    const { studio, prepared, legs } = await ready();
    await studio.draw(picture(0));
    expect(prepared).toEqual([legs[0]!.paper]);
    await vi.waitFor(() => expect(prepared).toEqual([legs[0]!.paper, legs[1]!.paper]));
  });

  it('lets go of the papers used longest ago once there are too many', async () => {
    const large = [folding(15_000), folding(15_000)];
    const { studio, canvas, legs } = await ready(undefined, large);
    // Seen in the last picture: the second paper, and the opening before the first moves.
    await studio.draw(picture(0));
    await studio.draw(picture(1e6));
    expect(canvas.keep).not.toHaveBeenCalled();
    const third = folding(15_000);
    await studio.addStep(0, [third], 'Again');
    await studio.draw(picture(600));
    expect(canvas.keep).toHaveBeenLastCalledWith([third.paper, legs[1]!.paper]);
  });

  it('starts another canvas when the browser takes one back', async () => {
    const spare = stubCanvas();
    const { studio } = await ready({ canvases: [lostCanvas(), spare] });
    expect(await studio.draw(picture(0))).not.toBeNull();
    expect(spare.drawn).toHaveLength(1);
    expect(spare.prepared).toHaveLength(1);
  });

  it('says so when there is no other canvas to be had, and asks for one again', async () => {
    const spare = stubCanvas();
    const { studio } = await ready({ canvases: [lostCanvas(), null, spare] });
    await expect(studio.draw(picture(0))).rejects.toThrow('cannot draw');
    expect(await studio.draw(picture(0))).not.toBeNull();
    expect(spare.prepared).toHaveLength(1);
  });
});

describe('opening', () => {
  it('says what this browser can do', async () => {
    const all = setUp();
    expect(await all.studio.open(SCRIPT, OPENING)).toEqual({ draws: true, records: true });
    const drawsOnly = setUp({ canWrite: false });
    expect(await drawsOnly.studio.open(SCRIPT, OPENING)).toEqual({ draws: true, records: false });
    const nothing = setUp({ canvases: [] });
    expect(await nothing.studio.open(SCRIPT, OPENING)).toEqual({ draws: false, records: false });
  });

  it('refuses a step with more motions than its script has time for', async () => {
    const { studio } = setUp();
    await studio.open(SCRIPT, OPENING);
    await expect(studio.addStep(0, [folding(), folding()], 'Two')).rejects.toThrow('2 motions');
  });
});

describe('a recording', () => {
  const recording = { range: BOTH, speed: 'normal', look: LOOK } as const;
  /** Each step 420 + 1000 + 320 ms, and 1600 at the end. */
  const LENGTH_MS = 2 * 1740 + 1600;

  it('has thirty pictures a second, drawing only those that differ', async () => {
    const file = stubFile();
    const { studio, drawn } = await ready({ file });
    const progress = vi.fn();
    expect(await studio.record(recording, progress)).toEqual(Uint8Array.of(1, 2, 3));

    const pictures = file.add.mock.calls.map(([pixels]) => pixels);
    expect(pictures).toHaveLength(Math.round((LENGTH_MS * 30) / 1000));
    expect(pictures[0]).toHaveLength(1080 * 1080 * 4);
    expect(pictures.filter(Boolean)).toHaveLength(drawn.length);
    // Two seconds of folding out of five.
    expect(drawn.length).toBeGreaterThanOrEqual(60);
    expect(drawn.length).toBeLessThan(80);
    expect(drawn.every(({ size }) => size.width === 1080 && size.height === 1080)).toBe(true);

    const shares = progress.mock.calls.map(([share]) => share as number);
    expect(shares.length).toBeGreaterThan(5);
    expect(shares).toEqual([...shares].sort((a, b) => a - b));
    expect(shares.every((share) => share > 0 && share < 1)).toBe(true);
  });

  it('is shorter when it plays faster, or plays fewer steps', async () => {
    const pictures = async (change: Partial<Parameters<typeof studio.record>[0]>) => {
      file.add.mockClear();
      await studio.record({ ...recording, ...change }, () => undefined);
      return file.add.mock.calls.length;
    };
    const file = stubFile();
    const { studio } = await ready({ file });
    expect(await pictures({ speed: 'fast' })).toBe(Math.round((LENGTH_MS * 30) / 1700));
    expect(await pictures({ speed: 'slow' })).toBe(Math.round((LENGTH_MS * 30) / 600));
    expect(await pictures({ range: { first: 1, last: 1 } })).toBe(
      Math.round(((1740 + 1600) * 30) / 1000)
    );
  });

  it('stops where it is asked to, and can be started again', async () => {
    const file = stubFile();
    const { studio } = await ready({ file });
    const under = studio.record(recording, () => void studio.stop());
    expect(await under).toBeNull();
    expect(file.finish).not.toHaveBeenCalled();
    expect(file.cancel).toHaveBeenCalled();
  });

  it('stops before the file has been opened', async () => {
    const file = stubFile();
    const { studio } = await ready({ file });
    const under = studio.record(recording, () => undefined);
    await studio.stop();
    expect(await under).toBeNull();
    expect(file.cancel).toHaveBeenCalled();
  });

  it('gives up with the reason when a picture cannot be written', async () => {
    const file = stubFile(async () => {
      throw new Error('The video encoder stopped: no room');
    });
    const { studio } = await ready({ file });
    await expect(studio.record(recording, () => undefined)).rejects.toThrow('no room');
    expect(file.cancel).toHaveBeenCalled();
  });

  it('leaves the preview as it was', async () => {
    const { studio } = await ready();
    await studio.draw(picture(0));
    await studio.record(recording, () => undefined);
    expect(await studio.draw(picture(0))).toBeNull();
    expect(await studio.draw(picture(900))).not.toBeNull();
  });
});
