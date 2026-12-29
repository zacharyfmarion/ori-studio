/**
 * What a video plays of the steps a recogniser made out, over one that is told
 * what to say. What it says of real steps is in
 * `diagram/recognise/stepRecogniser.wasm.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { precreaseAt, valleyAt } from '../../fold/document/foldSequence.fixtures';
import type { FoldOp } from '../../fold/document/foldSequenceDocument';
import type { FoldEngineStateHandle } from '../../fold/engine/foldEnginePort';
import type { FoldMotionLeg } from '../../fold/engine/foldEngineMotionWire';
import type { FoldView } from '../../fold/engine/foldEngineWire';
import type { FoldSessionWorker } from '../../fold/session/foldSession';
import { legOf, paperOf } from '../../fold/video/foldVideoPaper.fixtures';
import {
  diagramOf,
  foldedStep,
  strip,
  type Drawn,
  type FoldedFace,
} from '../foldLines/foldLines.fixtures';
import type { PatternStep } from '../recognise/stepPaper';
import type { RecognisedStep, StepRecogniser } from '../recognise/stepRecogniser';
import {
  diagramVideoRecognised,
  type BeforeDrawn,
  type DrawnState,
} from './diagramVideoRecognised';

const FLAT: FoldedFace[] = [{ paper: strip(-0.5, 0.5) }];
const across = (at: number): Drawn => ['valley', [-0.5, at], [0.5, at]];
const upright = (at: number): Drawn => ['valley', [at, -0.5], [at, 0.5]];
/** A design, that with one more fold, and another one. */
const PATTERNS = {
  design: [-0.3, -0.1, 0.1, 0.3].map(across),
  later: [-0.3, -0.1, 0, 0.1, 0.3].map(across),
  other: [-0.35, -0.2, 0, 0.45].map(upright),
  /** `later`, drawn a quarter turned. */
  turned: [-0.3, -0.1, 0, 0.1, 0.3].map(upright),
};
const { assets } = diagramOf([], PATTERNS);
const stepOf = (id: keyof typeof PATTERNS) => foldedStep(id, id, FLAT) as PatternStep;

const handle = (id: number): FoldEngineStateHandle => ({ generation: 0, id });
const BEFORE = handle(1);
/** The paper of a step with the creases it tells to make. */
const CREASED = handle(6);
const LANDED = handle(9);
/** How the diagram has the paper lying before the step. */
const LYING: FoldView = { flipped: true, rotation: 0.5 };
/** The paper as the picture of a step has it, or as Fold does. */
const drawnIn = (last: PatternStep): BeforeDrawn => ({ last, lying: LYING, folded: false });
const inFold: BeforeDrawn = { last: null, lying: LYING, folded: false };

/** A step found to have made these folds, their states 2, 3 and so on, its own 9. */
const found = (done: RecognisedStep['done'], ...ops: FoldOp[]) =>
  ({
    done,
    state: LANDED,
    start: null,
    folds: ops.map((op, k) => ({ op, choices: {}, state: handle(2 + k) })),
  }) as unknown as RecognisedStep;
/** The creases that a step tells to make, as these precreases. */
const ownCreases = (...ops: FoldOp[]) => ({ ...found('creased', ...ops), state: CREASED });

const MOVES = legOf({
  paper: { ...paperOf([[[0, 0, 0]], [[1, 0, 0]]]), goal_lean: Float32Array.of(Math.PI, 0) },
});
const JUMPS: FoldMotionLeg = { ...MOVES, cut: 'no_path' };
/** The paper of any state at rest. */
const AT_REST = paperOf([[[1, 1, 0]]]);
/** The paper as the picture of `step` has it, in the state before anything is done to it. */
const stateOf = (step: PatternStep) => ({ at: step, held: BEFORE }) as DrawnState;

/**
 * `step` is all it knows, and `own` the creases that a step tells to make;
 * every motion is `leg`. What it is asked of those is in `asked`, and in `told`
 * what steps are told from.
 */
function recognisedAs(step: RecognisedStep | null, leg = MOVES, own: RecognisedStep | null = null) {
  const asked: string[] = [];
  const told: { from: number | null; lying: FoldView | null }[] = [];
  const kept: (readonly FoldEngineStateHandle[])[] = [];
  const engine = {
    still: async (state: number) => {
      asked.push(`still ${state}`);
      return { view: LYING, paper: AT_REST };
    },
    motion: async (state: number) => {
      asked.push(`${state} and back`);
      return [leg, leg];
    },
    motionBetween: async (from: number, to: number) => {
      asked.push(`${from} to ${to}`);
      return leg;
    },
  } as unknown as FoldSessionWorker;
  const recogniser: StepRecogniser = {
    recognise: async (from, _step, lying = null) => {
      told.push({ from: from && from.id, lying });
      return step;
    },
    tellsToCrease: () => own !== null,
    creased: async (from) => {
      if (own) asked.push(`${from.id} creased`);
      return own;
    },
    ask: async (_states, call) => call(engine),
    keepOnly: (states) => void kept.push(states),
    end: () => undefined,
  };
  return { ...diagramVideoRecognised(recogniser, assets), asked, told, kept };
}

describe('a step that was recognised', () => {
  it('is played fold by fold, and leaves the paper that its picture shows', async () => {
    const step = stepOf('later');
    const { folded, asked, told } = recognisedAs(found('folded', valleyAt(0.1), valleyAt(0.2)));
    const played = await folded(BEFORE, step, drawnIn(stepOf('design')));
    expect(told).toEqual([{ from: 1, lying: LYING }]);
    expect(asked).toEqual(['1 to 2', '2 to 9']);
    expect(played!.folds).toEqual([
      { legs: [MOVES], folds: [1050] },
      { legs: [MOVES], folds: [1050] },
    ]);
    expect(played!.state).toMatchObject({ at: step, held: LANDED });
  });

  it('goes there and back for a crease', async () => {
    const { folded, asked } = recognisedAs(found('creased', precreaseAt(0.4)));
    const played = await folded(BEFORE, stepOf('design'), inFold);
    expect(asked).toEqual(['2 and back']);
    expect(played!.folds).toEqual([{ legs: [MOVES, MOVES], folds: [950, 950] }]);
  });

  it('jumps where all it does is put layers in another order, which nothing is seen to do', async () => {
    const order: FoldOp = { kind: 'adjust-order', orderJson: '{}' };
    for (const done of ['folded', 'undone'] as const) {
      const { folded, asked } = recognisedAs(found(done, order));
      const played = await folded(BEFORE, stepOf('later'), drawnIn(stepOf('design')));
      expect(asked).toEqual(['1 to 9', 'still 9']);
      const leg = { ...MOVES, cut: 'order', paper: AT_REST };
      expect(played!.folds).toEqual([{ legs: [leg], folds: [2200] }]);
    }
  });

  it('has its creases only come up where the step has folded the paper by then', async () => {
    const { folded, asked } = recognisedAs(found('creased', precreaseAt(0.4)));
    const played = await folded(BEFORE, stepOf('design'), { ...inFold, folded: true });
    expect(asked).toEqual(['1 to 9']);
    expect(played!.folds).toEqual([{ legs: [MOVES], folds: [1000 / 30] }]);
    expect(played!.state.held).toBe(LANDED);

    // Folds are its own to make, whatever came before them.
    const fold = recognisedAs(found('folded', valleyAt(0.1)));
    const made = await fold.folded(BEFORE, stepOf('design'), { ...inFold, folded: true });
    expect(made!.folds).toEqual([{ legs: [MOVES], folds: [1050] }]);
  });

  it('has what comes up on paper that lies still do so at once', async () => {
    // Creases that no single step is known to make.
    const creases = recognisedAs(found('creased'));
    const played = await creases.folded(BEFORE, stepOf('design'), inFold);
    expect(creases.asked).toEqual(['1 to 9']);
    expect(played!.folds).toEqual([{ legs: [MOVES], folds: [1000 / 30] }]);

    // Layers that the pictures before this one hid, put as it shows them: from there it went nowhere.
    const start = handle(5);
    const layers = recognisedAs({ ...found('nothing'), start });
    const put = await layers.folded(BEFORE, stepOf('design'), inFold);
    expect(layers.asked).toEqual(['5 to 9']);
    expect(put).toMatchObject({ folds: [{ folds: [1000 / 30] }], state: { held: LANDED } });

    // And the same paper again has nothing to come up.
    const same = recognisedAs(found('nothing'));
    expect((await same.folded(BEFORE, stepOf('design'), inFold))!.folds).toEqual([]);
    expect(same.asked).toEqual([]);
  });

  it('has the paper at rest, for a step that starts anew', async () => {
    const step = stepOf('design');
    const { still, asked } = recognisedAs(found('nothing'));
    expect(await still(step)).toMatchObject({ state: { at: step, held: LANDED }, opening: {} });
    expect(asked).toEqual(['still 9']);
    expect(await recognisedAs(null).still(step)).toBeNull();
  });
});

describe('a step of another design', () => {
  const [design, later, other] = [stepOf('design'), stepOf('later'), stepOf('other')];

  it('is not one that the step before it leads to, and nobody asks the engine', async () => {
    const { leadsTo, folded, told } = recognisedAs(found('folded', valleyAt(0.1)));
    expect(leadsTo(design, later)).toBe(true);
    expect(leadsTo(design, other)).toBe(false);
    expect(await folded(BEFORE, other, drawnIn(design))).toBeNull();
    expect(told).toEqual([]);
  });

  it('is not what a turned copy of the one before shows', async () => {
    const turned = stepOf('turned');
    const { leadsTo, folded } = recognisedAs(found('folded', valleyAt(0.1)));
    expect(leadsTo(design, turned)).toBe(true);
    expect(await folded(BEFORE, turned, drawnIn(design))).not.toBeNull();
  });

  it('may be led to where there is no pattern to tell it by', async () => {
    const gone = { ...design, source: { ...design.source, pattern: 'gone' } } as PatternStep;
    const { leadsTo, folded } = recognisedAs(found('folded', valleyAt(0.1)));
    expect(leadsTo(gone, other)).toBe(true);
    expect(await folded(BEFORE, other, drawnIn(gone))).not.toBeNull();
  });
});

describe('a step that no fold known explains', () => {
  const [design, later] = [stepOf('design'), stepOf('later')];

  it('moves as the paper can be shown to, whatever it was before', async () => {
    for (const before of [drawnIn(design), inFold]) {
      const { folded, asked } = recognisedAs(found('unknown'));
      const played = await folded(BEFORE, later, before);
      expect(asked).toEqual(['1 to 9']);
      expect(played!.folds).toEqual([{ legs: [MOVES], folds: [1900] }]);
    }
  });

  it('jumps where nothing shows that, to a later step of the same model only', async () => {
    const jump = (before: BeforeDrawn, done = found('unknown')) =>
      recognisedAs(done, JUMPS).folded(BEFORE, later, before);
    expect((await jump(drawnIn(design)))!.folds).toEqual([{ legs: [JUMPS], folds: [2200] }]);
    // Of paper that Fold has there is no telling.
    expect(await jump(inFold)).toBeNull();
    // A fold that is known is known to be of this paper.
    const fold = await jump(inFold, found('folded', valleyAt(0.1)));
    expect(fold!.folds).toEqual([{ legs: [JUMPS], folds: [2200] }]);
  });

  it('is not known to lead anywhere where it does not read', async () => {
    expect(await recognisedAs(null).folded(BEFORE, later, drawnIn(design))).toBeNull();
  });
});

describe('a step that tells to make creases', () => {
  const step = stepOf('design');
  const own = ownCreases(precreaseAt(0.4));
  const MADE = { legs: [MOVES, MOVES], folds: [950, 950] };

  it('makes them on its own paper, there and back', async () => {
    const { creased, tellsToCrease, asked } = recognisedAs(null, MOVES, own);
    expect(tellsToCrease(step)).toBe(true);
    const played = await creased(stateOf(step));
    expect(asked).toEqual(['1 creased', '2 and back']);
    expect(played!.folds).toEqual([MADE]);
    expect(played!.state).toMatchObject({ at: step, held: CREASED });
  });

  it('has them come up where nobody can be shown to make them', async () => {
    const { creased, asked } = recognisedAs(null, MOVES, ownCreases());
    expect((await creased(stateOf(step)))!.folds).toEqual([{ legs: [MOVES], folds: [1000 / 30] }]);
    expect(asked).toEqual(['1 creased', '1 to 6']);
  });

  it('is any but one without such lines, which has nothing done to it', async () => {
    const { creased, tellsToCrease, asked } = recognisedAs(found('creased', precreaseAt(0.4)));
    expect(tellsToCrease(step)).toBe(false);
    expect(await creased(stateOf(step))).toBeNull();
    expect(asked).toEqual([]);
  });

  it('goes on from there, and is seen to make them where that is all it does', async () => {
    const next = stepOf('later');
    const goesOn = async (then: RecognisedStep, creased: RecognisedStep = own) => {
      const { folded, asked, told } = recognisedAs(then, MOVES, creased);
      const played = await folded(BEFORE, next, drawnIn(step));
      expect(told).toEqual([{ from: 6, lying: LYING }]);
      expect(played!.state).toMatchObject({ at: next, held: LANDED });
      return { asked, folds: played!.folds };
    };
    expect(await goesOn(found('nothing'))).toEqual({
      asked: ['1 creased', '2 and back'],
      folds: [MADE],
    });
    // The next picture has creases that it does not tell of.
    expect(await goesOn(found('creased'))).toEqual({
      asked: ['1 creased', '2 and back', '6 to 9'],
      folds: [MADE, { legs: [MOVES], folds: [1000 / 30] }],
    });
    // Where paper moves it starts without them, and lands with them.
    expect(await goesOn(found('folded', valleyAt(0.1), valleyAt(0.2)))).toEqual({
      asked: ['1 creased', '1 to 2', '2 to 9'],
      folds: [
        { legs: [MOVES], folds: [1050] },
        { legs: [MOVES], folds: [1050] },
      ],
    });
    expect(await goesOn(found('unknown'))).toEqual({
      asked: ['1 creased', '1 to 9'],
      folds: [{ legs: [MOVES], folds: [1900] }],
    });
    // Turned as nobody could tell for the creases, it goes on so.
    const turned = { ...own, start: handle(5) };
    expect((await goesOn(found('folded', valleyAt(0.1)), turned)).asked).toEqual([
      '1 creased',
      '5 to 9',
    ]);
  });
});

describe('the way to a state of the sequence', () => {
  const from = stateOf(stepOf('design'));
  const TO = handle(7);
  /** The same paper as before, with other creases. */
  const STAYS = legOf({ paper: AT_REST });

  it('is one the paper can be shown to take, or none', async () => {
    const { between, asked } = recognisedAs(null, MOVES, ownCreases(precreaseAt(0.4)));
    // Whatever the picture tells to make comes up on the way.
    expect(await between(from, TO)).toEqual([{ legs: [MOVES], folds: [1900] }]);
    expect(asked).toEqual(['1 to 7']);
    expect(await recognisedAs(null, JUMPS).between(from, TO)).toBeNull();
  });

  it('is what the picture tells to make, where the paper goes nowhere', async () => {
    const { between, asked } = recognisedAs(null, STAYS, ownCreases(precreaseAt(0.4)));
    expect(await between(from, TO)).toEqual([
      { legs: [STAYS, STAYS], folds: [950, 950] },
      { legs: [STAYS], folds: [1000 / 30] },
    ]);
    expect(asked).toEqual(['1 to 7', '1 creased', '2 and back', '6 to 7']);
    // Where it tells of nothing, there is nothing to see but what comes up.
    const plain = recognisedAs(null, STAYS);
    expect(await plain.between(from, TO)).toEqual([{ legs: [STAYS], folds: [1000 / 30] }]);
  });
});

it('holds on to the paper it has come to, and to no other', async () => {
  const { folded, keepOnly, kept } = recognisedAs(found('nothing'));
  const { state } = (await folded(BEFORE, stepOf('design'), inFold))!;
  keepOnly(state);
  keepOnly(null);
  expect(kept).toEqual([[LANDED], []]);
});
