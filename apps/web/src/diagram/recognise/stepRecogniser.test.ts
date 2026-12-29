import { describe, expect, it } from 'vitest';
import { valleyAt } from '../../fold/document/foldSequence.fixtures';
import type { FoldDrawnStep, FoldRecognised } from '../../fold/engine/foldEngineRecogniseWire';
import type { FoldEngineOutcome, FoldView } from '../../fold/engine/foldEngineWire';
import { fakeFoldEngine, inProcessFoldRuntime } from '../../fold/session/foldSession.fixtures';
import type { DiagramStep } from '../document/diagramDocument';
import { cpStep } from '../document/diagramSteps.fixtures';
import type { StepPaper } from './stepPaper';
import { createStepRecogniser } from './stepRecogniser';

/**
 * What the recogniser holds of an engine, and what it does when that stops, is
 * asked of one that only counts. What a real one answers is in
 * `stepRecogniser.wasm.test.ts`.
 */
const PAPER: StepPaper = {
  drawn: {
    lines: new Float64Array(),
    kinds: new Uint8Array(),
    faces: new Float64Array(),
    painted: new Float64Array(),
    paintedEnds: new Uint32Array(),
    over: new Uint32Array(),
  },
  creased: null,
  scale: 1,
  places: [{ at: [0, 0], seen: [0, 0] }],
};

/** A square with nothing folded, its middle at the pattern's. */
const SCENE = {
  faces: [{ outline: [], points: [0, 1, 2, 3], front_up: true, edges: [] }],
  face_transforms: [[1, 0, 0, 1, 0, 0]],
  sheet_points: [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ],
  view: { flipped: false, rotation: 0 },
};

type Answer = Omit<FoldRecognised, 'state' | 'start' | 'folds'> & { starts?: true; folds?: number };

function recogniserOver({
  answer = () => ({ done: 'nothing', laid: [1, 0, 0.5, 0, -1, 0.5] }),
  paperOf = () => PAPER,
}: {
  answer?: (from: number | null) => Answer | 'refused' | Error;
  paperOf?: (step: DiagramStep) => StepPaper | null;
} = {}) {
  const asked: (number | null)[] = [];
  const told: FoldDrawnStep[] = [];
  const lying: (FoldView | null)[] = [];
  const runtime = inProcessFoldRuntime(() => {
    const engine = fakeFoldEngine();
    const landed = () => {
      const sheet = engine.sheet({ shape: { kind: 'square' } } as never);
      if (sheet.status !== 'ok') throw new Error('a sheet that does not land');
      return { state: sheet.state, report: null, summary: sheet.summary };
    };
    const recognise = (
      from: number | null,
      step: FoldDrawnStep,
      before: FoldView | null
    ): FoldEngineOutcome<FoldRecognised> => {
      asked.push(from);
      told.push(step);
      lying.push(before);
      const given = answer(from);
      if (given instanceof Error) throw given;
      if (given === 'refused')
        return { status: 'refused', refusal: { code: 'import_empty' }, fixes: [] } as never;
      const { starts, folds = 0, ...rest } = given;
      return {
        status: 'ok',
        ...rest,
        start: starts ? landed().state : null,
        folds: Array.from({ length: folds }, () => ({
          op: valleyAt(0.5),
          choices: {},
          ...landed(),
        })),
        state: landed().state,
      };
    };
    return { ...engine, recognise, scene: () => SCENE as never };
  });
  const recogniser = createStepRecogniser({ runtime, paperOf });
  return { runtime, recogniser, asked, told, lying, live: () => runtime.engine().live() };
}

const STEP = cpStep('step');

it('asks what was done to the paper as the diagram has it lying by then', async () => {
  const { recogniser, lying } = recogniserOver();
  const first = await recogniser.recognise(null, STEP);
  const over = { flipped: true, rotation: 1 };
  await recogniser.recognise(first!.state, STEP, over);
  expect(lying).toEqual([null, over]);
});

it('makes the creases a step tells to make on its own paper, as that lies', async () => {
  const creased: FoldDrawnStep = { ...PAPER.drawn, kinds: Uint8Array.of(3) };
  const tells = cpStep('tells');
  const { recogniser, asked, told, lying } = recogniserOver({
    paperOf: (step) => (step === tells ? { ...PAPER, creased } : PAPER),
  });
  expect([tells, STEP].map(recogniser.tellsToCrease)).toEqual([true, false]);
  const { state } = (await recogniser.recognise(null, tells, { flipped: true, rotation: 0 }))!;
  expect(await recogniser.creased(state, tells)).toMatchObject({ done: 'nothing' });
  expect(asked).toEqual([null, state.id]);
  expect(told).toEqual([PAPER.drawn, creased]);
  expect(lying.at(-1)).toBeNull();
  // One that tells of none has nothing done to it.
  expect(await recogniser.creased(state, STEP)).toBeNull();
  expect(asked).toHaveLength(2);
});

describe('what a recogniser holds', () => {
  it('is every state it was answered with, until it lets them go', async () => {
    const { recogniser, runtime, live } = recogniserOver({
      answer: (from) => ({
        done: from === null ? 'nothing' : 'folded',
        laid: [1, 0, 0.5, 0, -1, 0.5],
        ...(from === null ? {} : { starts: true, folds: 2 }),
      }),
    });
    const first = await recogniser.recognise(null, STEP);
    expect(live()).toBe(1);
    const second = await recogniser.recognise(first!.state, STEP);
    // Its own paper, where its folds start, and what each of the two made.
    expect(live()).toBe(5);
    expect(second!.folds).toHaveLength(2);
    recogniser.keepOnly([second!.state]);
    await runtime.open();
    expect(live()).toBe(1);
    expect(await recogniser.ask([second!.state], (engine) => engine.live())).toBe(1);

    const other = runtime.engine();
    recogniser.end();
    expect(runtime.holders()).toBe(0);
    await runtime.open();
    expect(other.live()).toBe(0);
    // Once is enough: the engine may be another's by now.
    runtime.retain();
    recogniser.end();
    expect(runtime.holders()).toBe(1);
  });

  it('is let go of also when it is ended while the engine is at work', async () => {
    const { recogniser, runtime, live } = recogniserOver();
    runtime.retain();
    runtime.hold();
    const answer = recogniser.recognise(null, STEP);
    recogniser.end();
    await runtime.open();
    expect(await answer).toBeNull();
    await runtime.open();
    expect(live()).toBe(0);
    expect(runtime.holders()).toBe(1);
  });
});

describe('a step that is not recognised', () => {
  it('is one whose paper is not known, which the engine is not asked about', async () => {
    const { recogniser, asked } = recogniserOver({ paperOf: () => null });
    expect(await recogniser.recognise(null, STEP)).toBeNull();
    expect(asked).toEqual([]);
  });

  it('is one the engine refuses, or whose picture is not of the paper it folds', async () => {
    const refused = recogniserOver({ answer: () => 'refused' });
    expect(await refused.recogniser.recognise(null, STEP)).toBeNull();
    expect(refused.live()).toBe(0);

    const places: StepPaper['places'] = [
      { at: [0, 0], seen: [0, 0] },
      { at: [0.25, 0], seen: [0.5, 0] },
    ];
    const elsewhere = recogniserOver({ paperOf: () => ({ ...PAPER, places }) });
    expect(await elsewhere.recogniser.recognise(null, STEP)).toBeNull();
  });

  it('says so when a call of the engine fails, rather than that nothing is known', async () => {
    const broken = recogniserOver({ answer: () => new Error('no such call') });
    await expect(broken.recogniser.recognise(null, STEP)).rejects.toThrow('no such call');
  });
});

describe('an engine that stops', () => {
  it('answers nothing for the step at work, and starts again for the next', async () => {
    const { recogniser, runtime, asked } = recogniserOver();
    const first = await recogniser.recognise(null, STEP);
    runtime.hold();
    const second = recogniser.recognise(first!.state, STEP);
    runtime.lose('crashed');
    expect(await second).toBeNull();
    await runtime.open();
    // The state it was to be told from went with it.
    const before = asked.length;
    expect(await recogniser.recognise(first!.state, STEP)).toBeNull();
    expect(asked).toHaveLength(before);
    expect(await recogniser.recognise(null, STEP)).not.toBeNull();
  });

  it('is left alone once it has stopped at this twice', async () => {
    const { recogniser, runtime, asked } = recogniserOver();
    // Put away and started again for another reason: that does not count.
    runtime.lose('released');
    runtime.lose('crashed');
    expect(await recogniser.recognise(null, STEP)).not.toBeNull();
    runtime.lose('crashed');
    const before = asked.length;
    expect(await recogniser.recognise(null, STEP)).toBeNull();
    // Whoever asks next is told so too: the engine goes on for others, who are not to lose it.
    recogniser.end();
    const next = createStepRecogniser({ runtime, paperOf: () => PAPER });
    expect(await next.recognise(null, STEP)).toBeNull();
    expect(asked).toHaveLength(before);
    next.end();
    expect(await recogniserOver().recogniser.recognise(null, STEP)).not.toBeNull();
  });
});
