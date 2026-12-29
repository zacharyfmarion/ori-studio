/**
 * A sequence read into a video's studio, over the session and a fake engine
 * that is lost, held and refuses as the real one can. The studio only takes
 * notes. The same words over the real engine, beside the strip's:
 * `foldVideoSource.wasm.test.tsx`.
 */
import { afterEach, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { builtInPaperPreset } from '../../lib/paper/paperPresets';
import { initialFoldReaderState, withFoldCursor } from '../document/foldReaderState';
import { precreaseAt, sequenceOf, step, valleyAt } from '../document/foldSequence.fixtures';
import type { FoldPlainOp, FoldSequenceDocument, FoldStep } from '../document/foldSequenceDocument';
import type { FoldEngineCalls } from '../engine/foldEngineCalls';
import type { FoldEngineMotionCalls } from '../engine/foldEngineMotionCalls';
import type { FoldCutReason, FoldMotionLeg } from '../engine/foldEngineMotionWire';
import { diagonalHalfScene, squareScene } from '../sequence/foldScene.fixtures';
import { createFoldSession, type FoldSession } from '../session/foldSession';
import {
  fakeFoldEngine,
  inProcessFoldRuntime,
  memoryFoldDocument,
  type FakeFoldEngineOptions,
} from '../session/foldSession.fixtures';
import { foldStepSentence } from '../stepSentence';
import type { FoldVideoReading, FoldVideoStepFound, FoldVideoStudio } from './foldVideo';
import { BACK, legOf, paperOf, stillOf } from './foldVideoPaper.fixtures';
import { foldVideoReader, FoldVideoReadError } from './foldVideoSource';

const t = i18n.t.bind(i18n);

/** Folded, turned over, folded again, and creased: three numbers over four steps. */
const FOUR_STEPS = [
  step('a', null, valleyAt(0.5)),
  step('b', 'a', { kind: 'turn', axis: 'vertical' }),
  step('c', 'b', valleyAt(0.25)),
  step('d', 'c', precreaseAt(0.1)),
];

interface Reading {
  steps?: readonly FoldStep[];
  document?: FoldSequenceDocument;
  cursor?: string | null;
  engine?: FakeFoldEngineOptions;
  /** Called as the engine is asked how the paper moves to the step at a place in the script. */
  onMotion?: (step: number) => void;
  motion?: (step: number) => readonly FoldMotionLeg[];
  studio?: Partial<FoldVideoStudio>;
  /** Called with each thing the window is told. */
  onTold?: (line: string) => void;
}

let sessions: FoldSession[] = [];
afterEach(() => {
  for (const session of sessions) session.dispose();
  sessions = [];
});

function readerOf({ steps = FOUR_STEPS, cursor = null, ...rest }: Reading = {}) {
  /** What the engine was asked, and what the studio was given and the window told, each in order. */
  const asked: string[] = [];
  const told: string[] = [];
  const words: string[] = [];
  const legs: (readonly FoldMotionLeg[])[] = [];
  /** What is folded on each step's crease pattern, by the role it is drawn in. */
  const patterns: (string[] | undefined)[] = [];
  const found: FoldVideoStepFound[] = [];
  const readings: FoldVideoReading[] = [];
  const tell = (line: string) => {
    told.push(line);
    rest.onTold?.(line);
  };

  const runtime = inProcessFoldRuntime(() => {
    const base = fakeFoldEngine(rest.engine);
    const foldsOf = (state: number) => (base.trail(state)?.length ?? 0) - 1;
    const engine: FoldEngineCalls & FoldEngineMotionCalls = {
      ...base,
      scene: (state) => (foldsOf(state) === 0 ? squareScene() : diagonalHalfScene()),
      still: (state) => {
        asked.push(`still ${foldsOf(state)}`);
        return stillOf([]);
      },
      motion: (state) => {
        const at = foldsOf(state) - 1;
        asked.push(`motion ${at}`);
        rest.onMotion?.(at);
        const creases = steps[at]?.op.kind === 'precrease';
        return [...(rest.motion?.(at) ?? (creases ? [legOf(), legOf()] : [legOf()]))];
      },
      motionBetween: () => {
        throw new Error('a sequence asks for the motion of its steps only');
      },
    };
    return engine;
  });
  const document = rest.document ?? sequenceOf(steps);
  const source = memoryFoldDocument({
    held: { document, readOnlyRaw: null },
    reader: withFoldCursor(initialFoldReaderState(document.id), document, cursor),
  });
  const session = createFoldSession({ document: source, runtime });
  sessions.push(session);

  const studio: FoldVideoStudio = {
    open: async () => {
      told.push('studio opens');
      return true;
    },
    addStep: async (at, taken) => {
      told.push(`studio takes ${at}`);
      words[at] = taken.words;
      legs[at] = taken.legs;
      patterns[at] = taken.pattern?.items.flatMap((item) =>
        item.kind === 'line' && item.role !== 'edge' ? [item.role] : []
      );
    },
    spans: async () => [],
    addDrawing: async () => undefined,
    canRecord: async () => true,
    draw: async () => null,
    record: async () => null,
    stop: async () => undefined,
    ...rest.studio,
  };
  const controller = new AbortController();
  const read = foldVideoReader({ session, t, sentence: foldStepSentence });
  return {
    asked,
    told,
    words,
    legs,
    patterns,
    found,
    readings,
    runtime,
    source,
    stop: () => controller.abort(),
    read: () =>
      read({
        studio,
        signal: controller.signal,
        onOpen: (reading) => {
          readings.push(reading);
          tell('open');
        },
        onStep: (at, learned) => {
          found[at] = learned;
          tell(learned.cut ? `${at} is in, cut: ${learned.cut}` : `${at} is in`);
        },
      }),
  };
}

/** A promise settled from outside. */
function gate() {
  let open = () => {};
  const passed = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { passed, open };
}

/** Lets everything that is ready run. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 5));

const WHOLE = [
  'studio opens',
  'open',
  'studio takes 0',
  '0 is in',
  'studio takes 1',
  '1 is in',
  'studio takes 2',
  '2 is in',
  'studio takes 3',
  '3 is in',
];

describe('reading a sequence for a video', () => {
  it('opens the studio, then hands it each step in order and says so', async () => {
    const reading = readerOf();
    await reading.read();
    expect(reading.told).toEqual(WHOLE);
    expect(reading.asked).toEqual(['still 0', 'motion 0', 'motion 1', 'motion 2', 'motion 3']);
  });

  it('numbers the steps as the strip does, and gives each the time its folds take', async () => {
    const reading = readerOf();
    await reading.read();
    expect(reading.readings).toHaveLength(1);
    expect(reading.readings[0]!.script.steps).toEqual([
      { number: 1, folds: [1050] },
      { number: null, folds: [1400] },
      { number: 2, folds: [1050] },
      { number: 3, folds: [950, 950] },
    ]);
  });

  it.each([
    ['the flat sheet', null, null],
    ['the first step', 'a', 0],
    ['a turn', 'b', 1],
    ['the last step', 'd', 3],
  ])('says which step is on screen: %s', async (_name, cursor, shown) => {
    const reading = readerOf({ cursor });
    await reading.read();
    expect(reading.readings[0]!.shown).toBe(shown);
  });

  it('draws the paper as the sequence keeps it', async () => {
    const { style } = builtInPaperPreset('default');
    const reading = readerOf({
      document: { ...sequenceOf(FOUR_STEPS), style: { preset: 'default', style } },
    });
    await reading.read();
    expect(reading.readings[0]!.style).toEqual({ preset: 'default', style });
  });

  it('follows the branch that is shown', async () => {
    const reading = readerOf({
      steps: [
        step('a', null, valleyAt(0.5)),
        step('b', 'a', valleyAt(0.25)),
        step('other', 'a', { kind: 'turn', axis: 'vertical' }),
      ],
      cursor: 'other',
    });
    await reading.read();
    expect(reading.readings[0]!.script.steps.map((each) => each.number)).toEqual([1, null]);
  });

  it('opens on the paper alone where nothing is folded yet', async () => {
    const reading = readerOf({ steps: [] });
    await reading.read();
    expect(reading.told).toEqual(['studio opens', 'open']);
    expect(reading.readings[0]).toMatchObject({ script: { steps: [] }, shown: null });
  });

  it('says each step by the paper before it and after it', async () => {
    const cornerToCorner: FoldPlainOp = {
      kind: 'valley',
      line: {
        via: 'axiom',
        axiom: 2,
        inputs: [
          { kind: 'point', at: [1, 0] },
          { kind: 'point', at: [0, 1] },
        ],
      },
      seed: { scope: 'all' },
    };
    const reading = readerOf({
      steps: [step('a', null, cornerToCorner), step('b', 'a', { kind: 'turn', axis: 'vertical' })],
      engine: {
        // The half above the line from corner to corner, onto the half below it.
        report: () => ({
          line: { n: [Math.SQRT1_2, -Math.SQRT1_2], d: 0 },
          side: 'negative',
        }),
      },
    });
    await reading.read();
    expect(reading.words).toEqual([
      'Valley fold in half, bringing the top-left corner onto the bottom-right corner, through all layers.',
      'Turn over, side to side.',
    ]);
  });

  it('gives each step the crease pattern of what it folds to, its own fold as the instruction', async () => {
    const reading = readerOf();
    await reading.read();
    expect(reading.patterns).toEqual([['diagram-valley'], ['valley'], ['valley'], ['valley']]);
  });

  it('tells why a step’s paper jumps, whichever of its folds does', async () => {
    const cutAt = (cut: FoldCutReason) => legOf({ cut });
    const reading = readerOf({
      motion: (at) =>
        at === 0 ? [cutAt('strain')] : at === 3 ? [legOf(), cutAt('no_path')] : [legOf()],
    });
    await reading.read();
    expect(reading.told.filter((line) => line.includes('is in'))).toEqual([
      '0 is in, cut: strain',
      '1 is in',
      '2 is in',
      '3 is in, cut: no_path',
    ]);
    // With no motion to follow it takes longer to see.
    expect(reading.found[0]!.folds[0]).toBeGreaterThan(reading.found[2]!.folds[0]!);
  });

  it('plays a fold that also turns the model as two, for the window and the studio alike', async () => {
    const reading = readerOf({
      motion: (at) =>
        at === 3
          ? [legOf(), legOf()]
          : [legOf(at === 2 ? { paper: paperOf([[[0, 0, 0]]]), goal_view: BACK } : {})],
    });
    await reading.read();
    expect(reading.found.map(({ folds }) => folds)).toEqual([
      [1050],
      [1400],
      [1050, 1400],
      [950, 950],
    ]);
    expect(reading.legs.map((made) => made.length)).toEqual([1, 1, 2, 2]);
  });

  it('refuses a motion it has no time for', async () => {
    const reading = readerOf({ motion: () => [legOf(), legOf()] });
    await expect(reading.read()).rejects.toThrow('2 motions');
  });
});

describe('the engine and the studio at work together', () => {
  it('has the engine on the next step while the studio takes one, and no further ahead', async () => {
    const taking = gate();
    const reading = readerOf({ studio: { addStep: () => taking.passed } });
    const done = reading.read();
    await settled();
    expect(reading.asked).toEqual(['still 0', 'motion 0', 'motion 1']);
    expect(reading.told).toEqual(['studio opens', 'open']);
    taking.open();
    await done;
    expect(reading.told.at(-1)).toBe('3 is in');
  });

  it('goes on while the studio finds out what this browser can do', async () => {
    const opening = gate();
    const reading = readerOf({
      studio: {
        open: () => opening.passed.then(() => true),
      },
    });
    let over = false;
    const done = reading.read().then(() => {
      over = true;
    });
    await settled();
    expect(reading.told).toEqual(WHOLE.slice(2));
    expect(over).toBe(false);
    opening.open();
    await done;
    expect(reading.told.at(-1)).toBe('open');
  });

  it('holds the engine for as long as it reads, and no longer', async () => {
    const taking = gate();
    const reading = readerOf({ studio: { addStep: () => taking.passed } });
    const done = reading.read();
    await settled();
    expect(reading.runtime.holders()).toBe(1);
    taking.open();
    await done;
    expect(reading.runtime.holders()).toBe(0);
  });
});

describe('stopping', () => {
  it('ends quietly, though the studio never answers again', async () => {
    const reading = readerOf({ studio: { addStep: () => new Promise(() => {}) } });
    const done = reading.read();
    await settled();
    reading.stop();
    await expect(done).resolves.toBeUndefined();
    expect(reading.runtime.holders()).toBe(0);
    await settled();
    expect(reading.told).toEqual(['studio opens', 'open']);
    expect(reading.asked).toEqual(['still 0', 'motion 0', 'motion 1']);
  });

  it('ends quietly while the engine is at work, and hands nothing on when it answers', async () => {
    const reading = readerOf({
      studio: {
        open: async () => {
          reading.runtime.hold();
          return true;
        },
      },
    });
    const done = reading.read();
    await settled();
    reading.stop();
    await expect(done).resolves.toBeUndefined();
    await reading.runtime.open();
    expect(reading.told).toEqual(['open', 'studio takes 0', '0 is in']);
    expect(reading.runtime.holders()).toBe(0);
  });

  it.each([
    ['open', ['studio opens', 'open']],
    ['1 is in', WHOLE.slice(0, WHOLE.indexOf('studio takes 2'))],
  ])('hands the studio nothing more once it is stopped on hearing “%s”', async (heard, told) => {
    const reading = readerOf({ onTold: (line) => line === heard && reading.stop() });
    await reading.read();
    await settled();
    expect(reading.told).toEqual(told);
  });

  it('ends quietly while the sequence is still being folded', async () => {
    const reading = readerOf();
    reading.runtime.hold();
    const done = reading.read();
    await settled();
    reading.stop();
    await expect(done).resolves.toBeUndefined();
    expect(reading.told).toEqual([]);
    expect(reading.runtime.holders()).toBe(0);
  });

  it('never starts once it is stopped', async () => {
    const reading = readerOf();
    reading.stop();
    await reading.read();
    expect(reading.told).toEqual([]);
    expect(reading.asked).toEqual([]);
  });
});

describe('an engine that goes away', () => {
  /** An engine that crashes as it works on the step at `at`, `times` times. */
  function crashing(at: number, times: number) {
    let left = times;
    const reading = readerOf({
      onMotion: (each) => {
        if (each !== at || left === 0) return;
        left -= 1;
        reading.runtime.lose('crashed');
      },
    });
    return reading;
  }

  it('is waited for once, and the reading goes on from the step it had come to', async () => {
    const reading = crashing(2, 1);
    await reading.read();
    expect(reading.told).toEqual(WHOLE);
    expect(reading.asked).toEqual([
      'still 0',
      'motion 0',
      'motion 1',
      'motion 2',
      'motion 2',
      'motion 3',
    ]);
    expect(reading.runtime.holders()).toBe(0);
  });

  it('is waited for before the first step too', async () => {
    const reading = crashing(0, 1);
    await reading.read();
    expect(reading.told).toEqual(WHOLE);
  });

  it('is not waited for twice', async () => {
    const reading = crashing(2, 2);
    const failure = await reading.read().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(FoldVideoReadError);
    expect(failure).toMatchObject({ why: 'unavailable' });
    expect(reading.told).toEqual(WHOLE.slice(0, WHOLE.indexOf('studio takes 2')));
    expect(reading.runtime.holders()).toBe(0);
  });

  it('is not waited for twice, though it is lost at two steps', async () => {
    const lost = new Set([1, 3]);
    const reading = readerOf({
      onMotion: (at) => {
        if (lost.delete(at)) reading.runtime.lose('crashed');
      },
    });
    await expect(reading.read()).rejects.toMatchObject({ why: 'unavailable' });
    expect(reading.told.at(-1)).toBe('2 is in');
  });

  it('is not asked on about a sequence that changed while it was away', async () => {
    const reading = readerOf({
      onMotion: (at) => {
        if (at !== 1) return;
        reading.runtime.lose('crashed');
        const document = sequenceOf([FOUR_STEPS[0]!, ...FOUR_STEPS.slice(2)]);
        reading.source.set({ held: { document, readOnlyRaw: null } });
      },
    });
    await expect(reading.read()).rejects.toMatchObject({ why: 'unavailable' });
  });
});

describe('a sequence that cannot be read', () => {
  it('says that a step no longer folds, before the studio is opened', async () => {
    const reading = readerOf({
      engine: { refuse: (_op, parent) => (parent.length === 3 ? 'near_miss' : null) },
    });
    const failure = await reading.read().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(FoldVideoReadError);
    expect(failure).toMatchObject({ why: 'path-broken' });
    expect(reading.told).toEqual([]);
    expect(reading.runtime.holders()).toBe(0);
  });

  it('passes on what the engine throws, having handed over the steps before it', async () => {
    const error = { code: 'internal', message: 'no motion today' };
    const reading = readerOf({
      onMotion: (at) => {
        if (at === 1) throw error;
      },
    });
    await expect(reading.read()).rejects.toBe(error);
    expect(reading.told).toEqual(WHOLE.slice(0, WHOLE.indexOf('studio takes 1')));
    expect(reading.runtime.holders()).toBe(0);
  });

  it('passes on a studio that will not open', async () => {
    const error = new Error('no worker');
    const reading = readerOf({ studio: { open: () => Promise.reject(error) } });
    await expect(reading.read()).rejects.toBe(error);
    expect(reading.runtime.holders()).toBe(0);
  });
});
