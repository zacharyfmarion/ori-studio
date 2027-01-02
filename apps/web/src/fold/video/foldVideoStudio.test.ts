import { WebGlContextLostError } from '@treemaker/origami-simulator';
import { describe, expect, it, vi } from 'vitest';
import type { Mp4Writer } from '../../lib/video/mp4Writer';
import { FOLD_TURN_VIEW } from '../canvas/placed/foldPlacedViews';
import type { FoldMotionLeg, FoldMovingPaper } from '../engine/foldEngineMotionWire';
import type {
  FoldVideoPicture,
  FoldVideoRange,
  FoldVideoRecording,
  FoldVideoScript,
} from './foldVideo';
import type { FoldVideoFrame } from './foldVideoFilm';
import { flapOver } from './foldMovingPaper.testSupport';
import { legOf, lookOf, marksOf, paperOf, stillOf } from './foldVideoPaper.fixtures';
import {
  FOLD_VIDEO_END_MS,
  FOLD_VIDEO_LEAD_MS,
  FOLD_VIDEO_REST_MS,
  foldVideoMomentAt,
  planFoldVideo,
} from './foldVideoPlan';
import { createFoldVideoStudio, type FoldVideoCanvas } from './foldVideoStudio';

const LOOK = lookOf();
const BOTH: FoldVideoRange = { first: 0, last: 1 };
const SIZE = { width: 400, height: 400 };

const SCRIPT: FoldVideoScript = {
  steps: [
    { number: 1, folds: [1000], marked: true },
    { number: 2, folds: [1000] },
  ],
};
const NORMAL = planFoldVideo(SCRIPT.steps, { rate: 1, diagram: 0 });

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
/** A picture, or a file of one, that only knows which. */
type Stub = { of: number };
const stubPicture = (of: number) => ({ of, close: vi.fn() }) as Stub as unknown as ImageBitmap;
const pictureOf = (picture: ImageBitmap | Blob) => (picture as unknown as Stub).of;

/** A canvas that only notes what it is asked. */
function stubCanvas() {
  const drawn: FoldVideoFrame[] = [];
  /** The marks over each picture; null where there are none. */
  const marked: (ImageBitmap | null)[] = [];
  const prepared: FoldMovingPaper[] = [];
  const canvas: FoldVideoCanvas = {
    prepare: (paper) => void prepared.push(paper),
    keep: vi.fn(),
    draw: (frame, drawings) => {
      drawn.push(frame);
      const { drawing } = frame.layers.at(-1)!;
      marked.push((drawing && drawings.get(drawing.drawing)?.marks) ?? null);
    },
    take: () => ({ close: () => undefined }) as ImageBitmap,
    read: () => Uint8Array.of(drawn.length),
  };
  return { canvas, drawn, marked, prepared };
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
    add: vi.fn(async (picture: Uint8Array) => {
      if (cancelled) throw new DOMException('stopped', 'AbortError');
      await add(picture);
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
  const packPicture = vi.fn(
    async (picture: ImageBitmap) => ({ of: pictureOf(picture) }) as Stub as unknown as Blob
  );
  const openPicture = vi.fn(async (packed: Blob) => stubPicture(pictureOf(packed)));
  const openFile = vi.fn(async () => file);
  const studio = createFoldVideoStudio({
    openCanvas: () => spare.shift() ?? null,
    canWrite: async ({ width }) => canWrite && width <= 4096,
    openFile,
    packPicture,
    openPicture,
    nextTask: () => new Promise((resolve) => setTimeout(resolve, 0)),
    // Every look at it is 15 ms later than the last.
    now: () => (clock += 15),
  });
  return { studio, openFile, packPicture, openPicture, ...canvases[0]! };
}

async function ready(options?: Parameters<typeof setUp>[0], legs = [folding(), folding()]) {
  const made = setUp(options);
  await made.studio.open(SCRIPT);
  for (const [step, leg] of legs.entries())
    await made.studio.addStep(step, {
      ...(step === 0 && { opening: OPENING }),
      legs: [leg],
      words: `Step ${step + 1} of it`,
    });
  return { ...made, legs };
}

const picture = (at: number, rest: Partial<FoldVideoPicture> = {}): FoldVideoPicture => ({
  range: BOTH,
  moment: foldVideoMomentAt(NORMAL, BOTH, at),
  look: LOOK,
  size: SIZE,
  ...rest,
});

describe('the preview', () => {
  it('has a picture once every step is in, and a new one only when it differs', async () => {
    const { studio, drawn, legs } = await ready(undefined, [folding()]);
    expect(await studio.draw(picture(0))).toBeNull();
    await studio.addStep(1, { legs: [folding()], words: 'Step 2 of it' });

    expect(await studio.draw(picture(0))).not.toBeNull();
    expect(drawn[0]).toMatchObject({
      layers: [{ share: 1, paper: { paper: legs[0]!.paper, progress: 0 } }],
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

  it('keeps to one style until it is asked for another, though every message brings a copy', async () => {
    const { studio, drawn } = await ready();
    const asked = (at: number, erode = LOOK.style.erode) =>
      picture(at, { look: { ...LOOK, style: { ...structuredClone(LOOK.style), erode } } });
    await studio.draw(asked(0));
    expect(await studio.draw(asked(100))).toBeNull();
    await studio.draw(asked(900));
    expect(drawn[1]!.style).toBe(drawn[0]!.style);
    expect(await studio.draw(asked(900, 0.01))).not.toBeNull();
    expect(drawn[2]!.style.erode).toBe(0.01);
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
    await studio.addStep(0, { opening: OPENING, legs: [third], words: 'Again' });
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

describe('what this browser can do', () => {
  it('is said on opening, and for each size of the file', async () => {
    const { studio } = setUp();
    expect(await studio.open(SCRIPT)).toBe(true);
    expect(await studio.canRecord({ width: 1080, height: 1080 })).toBe(true);
    expect(await studio.canRecord({ width: 8192, height: 8192 })).toBe(false);
    expect(await setUp({ canvases: [] }).studio.open(SCRIPT)).toBe(false);
  });
});

describe('the marks of a step', () => {
  const plan = planFoldVideo(
    SCRIPT.steps.map((step) => ({ ...step, marked: true })),
    { rate: 1, diagram: 1000 }
  );
  const numbered = (step: number) => marksOf({ marks: stubPicture(step) });
  const asked = (at: number) =>
    picture(0, {
      moment: foldVideoMomentAt(plan, BOTH, at),
      look: { ...LOOK, diagrams: true },
    });

  it('are packed as they come, opened once they show, and kept until another’s do', async () => {
    const { studio, packPicture, openPicture, marked } = await ready();
    await studio.addDrawing(0, numbered(0));
    await studio.addDrawing(1, numbered(1));
    expect(packPicture).toHaveBeenCalledTimes(2);
    await studio.draw(asked(plan.steps[0]!.folds[0]!.start));
    expect(openPicture).not.toHaveBeenCalled();
    expect(marked.at(-1)).toBeNull();

    // Coming up, standing, and going.
    const { start, end } = plan.steps[1]!.stands;
    for (const at of [start - 100, start, end + 100]) await studio.draw(asked(at));
    expect(openPicture).toHaveBeenCalledOnce();
    const last = marked.at(-1)!;
    expect(pictureOf(last)).toBe(1);
    expect(marked.slice(1)).toEqual([last, last, last]);

    await studio.draw(asked(0));
    expect(last.close).toHaveBeenCalledOnce();
    expect(pictureOf(marked.at(-1)!)).toBe(0);
  });

  it('have the paper ready with and without the lines they are drawn along', async () => {
    const { studio, drawn, prepared } = await ready();
    const paper = flapOver();
    await studio.addStep(0, { opening: OPENING, legs: [legOf({ paper })], words: '' });
    await studio.addDrawing(0, marksOf({ lines: Float32Array.of(0, 0, 0.5, 0) }));
    // On their way out: over the paper as it is without them.
    await studio.draw(asked(plan.steps[0]!.stands.end + 100));
    const papers = drawn.at(-1)!.layers.map((layer) => layer.paper!.paper);
    expect(papers).toEqual([paper, expect.anything()]);
    expect(papers[1]).not.toBe(paper);
    expect(prepared).toEqual([papers[1], paper]);
  });

  it('of two steps are both open for as long as one fades into the other', async () => {
    const canvas = stubCanvas();
    const shown: (number | null)[][] = [];
    canvas.canvas.draw = ({ layers }, drawings) => {
      shown.push(
        layers.map(({ drawing }) => {
          const marks = drawing && drawings.get(drawing.drawing)?.marks;
          return marks ? pictureOf(marks) : null;
        })
      );
    };
    const { studio, openPicture } = await ready({ canvases: [canvas] });
    await studio.addStep(1, { opening: OPENING, legs: [legOf()], words: '' });
    for (const step of [0, 1])
      await studio.addDrawing(step, { ...numbered(step), paper: stubPicture(step) });
    const steps = [0, 1].map((number) => ({ number, folds: [], marked: true, apart: number > 0 }));
    const stills = planFoldVideo(steps, { rate: 1, diagram: 1000 });
    const { start } = stills.steps[1]!;
    for (const at of [start - 400, start - 10, start + 10, start + 1000])
      await studio.draw({ ...asked(0), moment: foldVideoMomentAt(stills, BOTH, at) });
    expect(shown).toEqual([[0], [0, 1], [1, 0], [1]]);
    // The paper and the marks of each, once.
    expect(openPicture).toHaveBeenCalledTimes(4);
  });

  it('go into the file', async () => {
    const { studio, drawn } = await ready();
    await studio.addDrawing(1, numbered(1));
    const look = { ...LOOK, diagrams: true };
    await studio.record({ range: BOTH, plan, look, size: SIZE }, () => undefined);
    const shares = drawn.flatMap(({ layers }) =>
      layers.flatMap(({ drawing, share }) => (drawing ? share : []))
    );
    expect(shares).toContain(1);
    // Up, and down again.
    expect(shares.filter((share) => share < 1).length).toBeGreaterThan(10);
  });
});

describe('a recording', () => {
  const recording: FoldVideoRecording = {
    range: BOTH,
    plan: NORMAL,
    look: LOOK,
    size: { width: 64, height: 48 },
  };
  /** Each step has one fold of 1000 ms. */
  const STEP_MS = FOLD_VIDEO_LEAD_MS + 1000 + FOLD_VIDEO_REST_MS;
  const LENGTH_MS = 2 * STEP_MS + FOLD_VIDEO_END_MS;

  it('has thirty pictures a second, drawing only those that differ', async () => {
    const file = stubFile();
    const { studio, drawn, openFile } = await ready({ file });
    const progress = vi.fn();
    expect(await studio.record(recording, progress)).toEqual(Uint8Array.of(1, 2, 3));

    const pictures = file.add.mock.calls.map(([[number]]) => number);
    expect(pictures).toHaveLength(Math.round((LENGTH_MS * 30) / 1000));
    expect(openFile).toHaveBeenCalledWith(recording.size);
    // Each in its place, and shown again for as long as nothing changes.
    expect([...new Set(pictures)]).toEqual(drawn.map((_, k) => k + 1));
    // Two seconds of folding, and after each fold three quarters of one for the camera, out of five.
    expect(drawn.length).toBeGreaterThanOrEqual(60);
    expect(drawn.length).toBeLessThan(60 + 2 * 25);
    expect(drawn.every(({ size }) => size === recording.size)).toBe(true);

    const shares = progress.mock.calls.map(([share]) => share as number);
    expect(shares.length).toBeGreaterThan(5);
    expect(shares).toEqual([...shares].sort((a, b) => a - b));
    expect(shares.every((share) => share > 0 && share < 1)).toBe(true);
  });

  it('is shorter when it plays faster, or plays fewer steps', async () => {
    const at = (rate: number) => ({ plan: planFoldVideo(SCRIPT.steps, { rate, diagram: 0 }) });
    const pictures = async (change: Partial<FoldVideoRecording>) => {
      file.add.mockClear();
      await studio.record({ ...recording, ...change }, () => undefined);
      return file.add.mock.calls.length;
    };
    const file = stubFile();
    const { studio } = await ready({ file });
    expect(await pictures(at(1.7))).toBe(Math.round((LENGTH_MS * 30) / 1700));
    expect(await pictures(at(0.6))).toBe(Math.round((LENGTH_MS * 30) / 600));
    expect(await pictures({ range: { first: 1, last: 1 } })).toBe(
      Math.round(((STEP_MS + FOLD_VIDEO_END_MS) * 30) / 1000)
    );
  });

  it('draws a picture again that the browser took back before it was read', async () => {
    const [gone, spare] = [stubCanvas(), stubCanvas()];
    gone.canvas.read = () => {
      throw new WebGlContextLostError();
    };
    const file = stubFile();
    const { studio } = await ready({ canvases: [gone, spare], file });
    await studio.record(recording, () => undefined);
    expect(spare.drawn[0]).toBe(gone.drawn[0]);
    expect(file.add.mock.calls[0]).toEqual([Uint8Array.of(1)]);
    expect(file.add).toHaveBeenCalledTimes(Math.round((LENGTH_MS * 30) / 1000));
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

  it('has nothing to record until every step is in', async () => {
    const file = stubFile();
    const { studio } = await ready({ file }, [folding()]);
    await expect(studio.record(recording, () => undefined)).rejects.toThrow('lacks some');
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
