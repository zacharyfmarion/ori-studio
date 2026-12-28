import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SQUARE_PAPER,
  type FoldPlainOp,
  type FoldRepeatEntry,
  type FoldRepeatOp,
} from '../document/foldSequenceDocument';
import type { FoldEngineCalls } from '../engine/foldEngineCalls';
import type { FoldEngineCompoundCalls } from '../engine/foldEngineCompoundCalls';
import { FoldSearchStopped, runFoldSearch } from '../engine/foldSearch';
import type { FoldEngineOutcome } from '../engine/foldEngineWire';
import {
  fakeFoldEngine,
  foldOpLabel,
  type FakeFoldEngine,
  type FakeFoldEngineOptions,
} from '../session/foldSession.fixtures';
import type { RepeatSegment } from './repeatGeometry';
import type { RepeatPrepared, RepeatRequest } from './repeatPreparation';
import {
  rebuildSavedRepeatSearch,
  type RepeatCandidateCompare,
  type RepeatRebuildInput,
} from './repeatRebuild';

/**
 * A saved Repeat rebuilt from its range: the preparation is faked, answering
 * what each test queues, and the states a choice is decided on are the
 * session's fake engine's, each the labels of the steps that landed it.
 */
const preparation = vi.hoisted(() => ({
  answers: [] as RepeatPrepared[],
  requests: [] as RepeatRequest[],
}));

vi.mock('./repeatPreparation', () => ({
  // eslint-disable-next-line require-yield -- the fake answers at once; the yields counted are the rebuild's own
  *prepareRepeatSearch(_engine: unknown, request: RepeatRequest) {
    preparation.requests.push(request);
    const answer = preparation.answers.shift();
    if (!answer) throw new Error('the preparation ran more often than the test expected');
    return answer;
  },
}));

beforeEach(() => {
  preparation.answers.length = 0;
  preparation.requests.length = 0;
});

type Engine = FoldEngineCalls & FoldEngineCompoundCalls;

/** A valley along the free line y = `y` (`valley@y`), or a mountain there. */
const fold = (y: number, kind: 'valley' | 'mountain' = 'valley'): FoldPlainOp => ({
  kind,
  line: {
    via: 'free',
    through: [
      [0, y],
      [1, y],
    ],
  },
  seed: { scope: 'all' },
  moving: [0.5, y / 2],
});

const landed = (outcome: FoldEngineOutcome<{ state: number }>): number => {
  if (outcome.status !== 'ok') throw new Error(JSON.stringify(outcome.refusal));
  return outcome.state;
};

/** Where `ops` land from `from`: the last state's fingerprint, every state it took let go. */
function landing(fake: FakeFoldEngine, from: number, ops: readonly FoldPlainOp[]): string {
  const made: number[] = [];
  let fingerprint = '';
  for (const op of ops) {
    const step = fake.step(made.at(-1) ?? from, op);
    if (step.status !== 'ok') throw new Error(JSON.stringify(step.refusal));
    made.push(step.state);
    fingerprint = step.fingerprint;
  }
  fake.release(made);
  return fingerprint;
}

/** The sheet's two children the tests fold from: the old parent, `valley@0.5`, and the new, `valley@0.75`. */
function setup(options: FakeFoldEngineOptions = {}) {
  const fake = fakeFoldEngine(options);
  const sheet = landed(fake.sheet(SQUARE_PAPER));
  const oldParent = landed(fake.step(sheet, fold(0.5)));
  const parent = landed(fake.step(sheet, fold(0.75)));
  const trail = (state: number) => fake.trail(state)!.slice(1).join(' > ');
  return { fake, engine: fake as unknown as Engine, oldParent, parent, trail, live: fake.live() };
}

const AXIS = { n: [1, 0] as [number, number], d: 0.5 };

/** The Repeat as saved: the mirrors of source steps s0 and s1, its pins as they were. */
const SAVED: FoldRepeatOp = {
  kind: 'repeat',
  source: { first: 's0', last: 's1', revision: 'fh1:old' },
  parentState: 'fs1:00000000000000aa',
  axis: AXIS,
  steps: [
    { op: fold(0.125), expect: 'fs1:00000000000000a0', sourceStep: 's0' },
    { op: fold(0.25), expect: 'fs1:00000000000000a1', sourceStep: 's1' },
  ],
};

/** The range now: s0, the inserted step sX, then s1. */
function requestOn(parent: number): RepeatRequest {
  return {
    parent,
    source: { first: 's0', last: 's1', revision: 'fh1:new' },
    steps: ['s0', 'sX', 's1'].map((id) => ({ id, before: parent, after: parent, op: fold(0.125) })),
    axis: AXIS,
    baseline: null,
    eye: [0, 0, 1],
  };
}

const INSERTED: readonly RepeatSegment[] = [
  { a: { x: 0.25, y: 0 }, b: { x: 0.25, y: 1 } },
  { a: { x: 0, y: 0.5 }, b: { x: 0.5, y: 0.5 } },
];

const READY_OP: FoldRepeatOp = {
  ...SAVED,
  parentState: 'fs1:00000000000000bb',
  source: { first: 's0', last: 's1', revision: 'fh1:new' },
};
const READY: RepeatPrepared = { status: 'ready', op: READY_OP, matched: [0, 0, 0] };

/**
 * The preparation's choice at s1 (index 2): the prefix holds s0's mirror,
 * `valley@0.375`, and the candidates are `valley@0.625` and `mountain@0.625`,
 * each recorded at the fingerprint it lands on the new parent.
 */
function choiceAtS1(fake: FakeFoldEngine, parent: number) {
  const prefixEntry: FoldRepeatEntry = {
    op: fold(0.375),
    expect: landing(fake, parent, [fold(0.375)]),
    sourceStep: 's0',
  };
  const candidate = (kind: 'valley' | 'mountain'): FoldRepeatEntry => ({
    op: fold(0.625, kind),
    expect: landing(fake, parent, [fold(0.375), fold(0.625, kind)]),
    sourceStep: 's1',
  });
  const [valley, mountain] = [candidate('valley'), candidate('mountain')];
  const choice: RepeatPrepared = {
    status: 'choice',
    step: 2,
    prefix: { ...SAVED, steps: [prefixEntry] },
    candidates: [valley, mountain],
  };
  return { choice, valley, mountain };
}

function rebuilt(engine: Engine, input: RepeatRebuildInput, compare: RepeatCandidateCompare) {
  return runFoldSearch(rebuildSavedRepeatSearch(engine, input, compare), 5000);
}

/** Rounded to the bit's neighbourhood, −0 read as 0, so segments compare as numbers. */
const rounded = (segments: readonly RepeatSegment[]) =>
  segments.map(({ a, b }) => [a.x, a.y, b.x, b.y].map((v) => Math.round(v * 1e9) / 1e9 + 0));

describe('rebuildSavedRepeatSearch', () => {
  it('gives the prepared op, and carries the inserted creases with their mirrors across the saved axis', () => {
    const { engine, parent, oldParent, fake, live } = setup();
    preparation.answers.push(READY);
    const request = requestOn(parent);

    const result = rebuilt(engine, { request, saved: SAVED, oldParent, inserted: INSERTED }, () => {
      throw new Error('no choice was asked');
    });

    if (result.status !== 'rebuilt') throw new Error(JSON.stringify(result));
    expect(result.op).toEqual(READY_OP);
    // The mirror across x = 1/2 takes x to 1 − x.
    expect(rounded(result.carried)).toEqual([
      [0.25, 0, 0.25, 1],
      [0, 0.5, 0.5, 0.5],
      [0.75, 0, 0.75, 1],
      [1, 0.5, 0.5, 0.5],
    ]);
    expect(preparation.requests).toEqual([{ ...request, selections: {} }]);
    expect(fake.live()).toBe(live);
  });

  it('takes the one candidate that folds as the saved entry did, and prepares again with it chosen', () => {
    const { engine, parent, oldParent, fake, trail, live } = setup();
    const { choice, mountain } = choiceAtS1(fake, parent);
    preparation.answers.push(choice, READY);
    const asked: { old: string[]; now: string[] }[] = [];

    const result = rebuilt(
      engine,
      { request: requestOn(parent), saved: SAVED, oldParent, inserted: INSERTED },
      (old, now) => {
        asked.push({
          old: [trail(old.parent), trail(old.result)],
          now: [trail(now.parent), trail(now.result)],
        });
        return trail(now.result).endsWith('mountain@0.625');
      }
    );

    expect(result).toMatchObject({ status: 'rebuilt', op: READY_OP });
    // The saved entry for s1 between the old states its entries folded through; each candidate on the prefix now.
    const old = ['valley@0.5 > valley@0.125', 'valley@0.5 > valley@0.125 > valley@0.25'];
    const prefix = 'valley@0.75 > valley@0.375';
    expect(asked).toEqual([
      { old, now: [prefix, `${prefix} > valley@0.625`] },
      { old, now: [prefix, `${prefix} > mountain@0.625`] },
    ]);
    expect(preparation.requests.map((request) => request.selections)).toEqual([
      {},
      { 2: mountain.expect },
    ]);
    expect(fake.live()).toBe(live);
  });

  it('keeps every choice it answered, one more each round, until the preparation is ready', () => {
    const { engine, parent, oldParent, fake, trail, live } = setup();
    /** The entry folding the last of `ops`, recorded where `ops` land on the new parent. */
    const entry = (ops: readonly FoldPlainOp[], sourceStep: string): FoldRepeatEntry => ({
      op: ops.at(-1)!,
      expect: landing(fake, parent, ops),
      sourceStep,
    });
    // At s0, a valley or a mountain at 3/8 on the parent; at s1, either at 5/8 on s0's mountain.
    const atS0 = [entry([fold(0.375)], 's0'), entry([fold(0.375, 'mountain')], 's0')] as const;
    const atS1 = [
      entry([fold(0.375, 'mountain'), fold(0.625)], 's1'),
      entry([fold(0.375, 'mountain'), fold(0.625, 'mountain')], 's1'),
    ] as const;
    preparation.answers.push(
      {
        status: 'choice',
        step: 0,
        prefix: { ...SAVED, steps: [] },
        candidates: [...atS0],
      },
      {
        status: 'choice',
        step: 2,
        prefix: { ...SAVED, steps: [atS0[1]] },
        candidates: [...atS1],
      },
      READY
    );
    const asked: { old: string[]; now: string[] }[] = [];

    const result = rebuilt(
      engine,
      { request: requestOn(parent), saved: SAVED, oldParent, inserted: INSERTED },
      (old, now) => {
        asked.push({
          old: [trail(old.parent), trail(old.result)],
          now: [trail(now.parent), trail(now.result)],
        });
        return /mountain@[\d.]+$/.test(trail(now.result));
      }
    );

    expect(result).toMatchObject({ status: 'rebuilt', op: READY_OP });
    expect(preparation.requests.map((request) => request.selections)).toEqual([
      {},
      { 0: atS0[1].expect },
      { 0: atS0[1].expect, 2: atS1[1].expect },
    ]);
    // Each choice against its own saved entry: s0's between the old parent and its first landing, s1's after it.
    const s0 = ['valley@0.5', 'valley@0.5 > valley@0.125'];
    const s1 = ['valley@0.5 > valley@0.125', 'valley@0.5 > valley@0.125 > valley@0.25'];
    const kept = 'valley@0.75 > mountain@0.375';
    expect(asked).toEqual([
      { old: s0, now: ['valley@0.75', 'valley@0.75 > valley@0.375'] },
      { old: s0, now: ['valley@0.75', kept] },
      { old: s1, now: [kept, `${kept} > valley@0.625`] },
      { old: s1, now: [kept, `${kept} > mountain@0.625`] },
    ]);
    expect(fake.live()).toBe(live);
  });

  it('yields between the folds it decides a choice by, so a stop or a cancel never waits on a run of them', () => {
    const { engine, parent, oldParent, fake, trail, live } = setup();
    const { choice } = choiceAtS1(fake, parent);
    preparation.answers.push(choice, READY);
    const folds = () => fake.log.filter((call) => call.startsWith('step:')).length;
    const search = rebuildSavedRepeatSearch(
      engine,
      { request: requestOn(parent), saved: SAVED, oldParent, inserted: INSERTED },
      (_old, now) => trail(now.result).endsWith('mountain@0.625')
    );

    // The folds made in each slice of the search, from one yield to the next.
    const slices: number[] = [];
    let before = folds();
    let next = search.next();
    for (;;) {
      slices.push(folds() - before);
      before = folds();
      if (next.done) break;
      next = search.next();
    }

    expect(next.value).toMatchObject({ status: 'rebuilt', op: READY_OP });
    // Two old states, the prefix's one, then the two candidates: one fold a slice.
    expect(slices.reduce((sum, made) => sum + made, 0)).toBe(5);
    expect(Math.max(...slices)).toBe(1);
    expect(fake.live()).toBe(live);
  });

  it('lets an engine failure through while it decides a choice, every trial state let go', () => {
    let armed = false;
    const { engine, parent, oldParent, fake, live } = setup({
      fail: (op) =>
        armed && foldOpLabel(op) === 'mountain@0.625'
          ? { code: 'engine_trap', message: 'the engine failed' }
          : null,
    });
    preparation.answers.push(choiceAtS1(fake, parent).choice);
    armed = true;

    let thrown: unknown = null;
    try {
      rebuilt(
        engine,
        { request: requestOn(parent), saved: SAVED, oldParent, inserted: INSERTED },
        () => false
      );
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toMatchObject({ code: 'engine_trap' });
    // It failed at the second candidate: the old states, the prefix and the first candidate were held.
    expect(fake.log.filter((call) => call.startsWith('step:')).slice(-1)).toEqual([
      'step:mountain@0.625',
    ]);
    expect(fake.live()).toBe(live);
  });

  it('lets a comparison that throws through, every trial state let go', () => {
    const { engine, parent, oldParent, fake, live } = setup();
    preparation.answers.push(choiceAtS1(fake, parent).choice);
    const failure = new Error('the comparison failed');

    expect(() =>
      rebuilt(
        engine,
        { request: requestOn(parent), saved: SAVED, oldParent, inserted: INSERTED },
        () => {
          throw failure;
        }
      )
    ).toThrow(failure);
    expect(fake.live()).toBe(live);
  });

  it.each([
    ['none', false],
    ['both', true],
  ] as const)(
    'refuses the choice where %s of the candidates fold as the saved entry did',
    (_label, answer) => {
      const { engine, parent, oldParent, fake, live } = setup();
      preparation.answers.push(choiceAtS1(fake, parent).choice);

      expect(
        rebuilt(
          engine,
          { request: requestOn(parent), saved: SAVED, oldParent, inserted: INSERTED },
          () => answer
        )
      ).toEqual({ status: 'refused', code: 'repeat_choice', step: 2 });
      expect(preparation.requests).toHaveLength(1);
      expect(fake.live()).toBe(live);
    }
  );

  it('counts a candidate only where it lands the fingerprint the preparation recorded for it', () => {
    const { engine, parent, oldParent, fake, trail, live } = setup();
    const { choice, mountain } = choiceAtS1(fake, parent);
    if (choice.status !== 'choice') throw new Error('a choice');
    const misrecorded = { ...choice.candidates[0]!, expect: 'fs1:0000000000000000' };
    preparation.answers.push({ ...choice, candidates: [misrecorded, mountain] }, READY);
    const compared: string[] = [];

    const result = rebuilt(
      engine,
      { request: requestOn(parent), saved: SAVED, oldParent, inserted: INSERTED },
      (_old, now) => {
        compared.push(trail(now.result));
        return true;
      }
    );

    expect(result).toMatchObject({ status: 'rebuilt' });
    expect(compared).toEqual(['valley@0.75 > valley@0.375 > mountain@0.625']);
    expect(preparation.requests[1]!.selections).toEqual({ 2: mountain.expect });
    expect(fake.live()).toBe(live);
  });

  it.each([
    ['the inserted step, which no saved entry repeats', 1, SAVED],
    [
      'a step two saved entries repeat',
      2,
      { ...SAVED, steps: [...SAVED.steps, { ...SAVED.steps[1]!, expect: 'fs1:00000000000000a2' }] },
    ],
  ] as const)('refuses a choice at %s, folding nothing', (_label, step, saved) => {
    const { engine, parent, oldParent, fake, live } = setup();
    const { choice } = choiceAtS1(fake, parent);
    preparation.answers.push({ ...choice, step } as RepeatPrepared);
    const asked = fake.log.length;

    expect(
      rebuilt(
        engine,
        { request: requestOn(parent), saved, oldParent, inserted: INSERTED },
        () => true
      )
    ).toEqual({ status: 'refused', code: 'repeat_choice', step });
    expect(fake.log.slice(asked)).toEqual([]);
    expect(fake.live()).toBe(live);
  });

  it('answers a choice at most once per source step', () => {
    const { engine, parent, oldParent, fake, trail, live } = setup();
    const { choice } = choiceAtS1(fake, parent);
    preparation.answers.push(choice, choice);

    expect(
      rebuilt(
        engine,
        { request: requestOn(parent), saved: SAVED, oldParent, inserted: INSERTED },
        (_old, now) => trail(now.result).endsWith('mountain@0.625')
      )
    ).toEqual({ status: 'refused', code: 'repeat_choice', step: 2 });
    expect(preparation.requests).toHaveLength(2);
    expect(fake.live()).toBe(live);
  });

  it('refuses where the preparation is blocked, by its code and step', () => {
    const { engine, parent, oldParent, fake, live } = setup();
    preparation.answers.push({ status: 'blocked', step: 1, code: 'witness_not_in_face' });

    expect(
      rebuilt(
        engine,
        { request: requestOn(parent), saved: SAVED, oldParent, inserted: INSERTED },
        () => true
      )
    ).toEqual({ status: 'refused', code: 'witness_not_in_face', step: 1 });
    expect(fake.live()).toBe(live);
  });

  it('refuses an axis that is no line before preparing anything', () => {
    const { engine, parent, oldParent, fake, live } = setup();

    expect(
      rebuilt(
        engine,
        {
          request: requestOn(parent),
          saved: { ...SAVED, axis: { n: [0, 0], d: 0 } },
          oldParent,
          inserted: INSERTED,
        },
        () => true
      )
    ).toEqual({ status: 'refused', code: 'repeat_axis' });
    expect(preparation.requests).toEqual([]);
    expect(fake.live()).toBe(live);
  });

  /**
   * Each yield of the choice at s1's decision, a yield before each fold: how
   * many it takes to reach it, and the trial states held there.
   */
  const YIELDS = [
    ['before the first saved entry folds', 1, 0],
    ['between the saved entries', 2, 1],
    ['before the prefix folds', 3, 2],
    ['before the first candidate', 4, 3],
    ['before the second candidate', 5, 4],
  ] as const;

  it.each(YIELDS)(
    'out of time %s while it decides a choice, is refused as too long, every trial state let go',
    (_at, yields, held) => {
      const { engine, parent, oldParent, fake, live } = setup();
      preparation.answers.push(choiceAtS1(fake, parent).choice);
      const search = rebuildSavedRepeatSearch(
        engine,
        { request: requestOn(parent), saved: SAVED, oldParent, inserted: INSERTED },
        () => true
      );

      for (let k = 0; k < yields; k += 1) expect(search.next().done).toBe(false);
      expect(fake.live()).toBe(live + held);
      expect(search.throw(new FoldSearchStopped('budget'))).toEqual({
        done: true,
        value: { status: 'refused', code: 'repeat_limit', step: 2 },
      });
      expect(fake.live()).toBe(live);
    }
  );

  it.each(YIELDS)(
    'cancelled %s while it decides a choice, lets the cancel through, every trial state let go',
    (_at, yields, held) => {
      const { engine, parent, oldParent, fake, live } = setup();
      preparation.answers.push(choiceAtS1(fake, parent).choice);
      const search = rebuildSavedRepeatSearch(
        engine,
        { request: requestOn(parent), saved: SAVED, oldParent, inserted: INSERTED },
        () => true
      );

      for (let k = 0; k < yields; k += 1) expect(search.next().done).toBe(false);
      expect(fake.live()).toBe(live + held);
      expect(() => search.throw(new FoldSearchStopped('cancelled'))).toThrow(FoldSearchStopped);
      expect(fake.live()).toBe(live);
    }
  );
});
