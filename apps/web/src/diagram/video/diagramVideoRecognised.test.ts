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
import { legOf, paperOf, stillOf } from '../../fold/video/foldVideoPaper.fixtures';
import {
  diagramOf,
  foldedStep,
  strip,
  type Drawn,
  type FoldedFace,
} from '../foldLines/foldLines.fixtures';
import type { PatternStep } from '../recognise/stepPaper';
import type { RecognisedStep, StepRecogniser } from '../recognise/stepRecogniser';
import { diagramVideoRecognised } from './diagramVideoRecognised';

const FLAT: FoldedFace[] = [{ paper: strip(-0.5, 0.5) }];
const across = (at: number): Drawn => ['valley', [-0.5, at], [0.5, at]];
const upright = (at: number): Drawn => ['valley', [at, -0.5], [at, 0.5]];
/** A design, that with one more fold, and another one. */
const PATTERNS = {
  design: [-0.3, -0.1, 0.1, 0.3].map(across),
  later: [-0.3, -0.1, 0, 0.1, 0.3].map(across),
  other: [-0.3, -0.1, 0.1, 0.3].map(upright),
};
const { assets } = diagramOf([], PATTERNS);
const stepOf = (id: keyof typeof PATTERNS) => foldedStep(id, id, FLAT) as PatternStep;

const handle = (id: number): FoldEngineStateHandle => ({ generation: 0, id });
const BEFORE = handle(1);
const LANDED = handle(9);
/** How the diagram has the paper lying before the step. */
const LYING: FoldView = { flipped: true, rotation: 0.5 };

/** A step found to have made these folds, their states 2, 3 and so on, its own 9. */
const found = (done: RecognisedStep['done'], ...ops: FoldOp[]) =>
  ({
    done,
    state: LANDED,
    start: null,
    folds: ops.map((op, k) => ({ op, choices: {}, state: handle(2 + k) })),
  }) as unknown as RecognisedStep;

const MOVES = legOf({ paper: paperOf([[[0, 0, 0]], [[1, 0, 0]]]) });
const JUMPS: FoldMotionLeg = { ...MOVES, cut: 'no_path' };

/** `step` is all it knows, and every motion is `leg`; what it is asked of those is in `asked`. */
function recognisedAs(step: RecognisedStep | null, leg = MOVES) {
  const asked: string[] = [];
  const told: (FoldView | null)[] = [];
  const kept: (readonly FoldEngineStateHandle[])[] = [];
  const engine = {
    still: async (state: number) => {
      asked.push(`still ${state}`);
      return stillOf([]);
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
    recognise: async (_from, _step, lying) => {
      told.push(lying ?? null);
      return step;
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
    const played = await folded(BEFORE, stepOf('design'), step, LYING);
    expect(told).toEqual([LYING]);
    expect(asked).toEqual(['1 to 2', '2 to 9']);
    expect(played!.folds).toEqual([
      { legs: [MOVES], folds: [1050] },
      { legs: [MOVES], folds: [1050] },
    ]);
    expect(played!.state).toMatchObject({ at: step, held: LANDED });
  });

  it('goes there and back for a crease', async () => {
    const { folded, asked } = recognisedAs(found('creased', precreaseAt(0.4)));
    const played = await folded(BEFORE, null, stepOf('design'), LYING);
    expect(asked).toEqual(['2 and back']);
    expect(played!.folds).toEqual([{ legs: [MOVES, MOVES], folds: [950, 950] }]);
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
    expect(await folded(BEFORE, design, other, LYING)).toBeNull();
    expect(told).toEqual([]);
  });

  it('may be led to where there is no pattern to tell it by', async () => {
    const gone = { ...design, source: { ...design.source, pattern: 'gone' } } as PatternStep;
    const { leadsTo, folded } = recognisedAs(found('folded', valleyAt(0.1)));
    expect(leadsTo(gone, other)).toBe(true);
    expect(await folded(BEFORE, gone, other, LYING)).not.toBeNull();
  });
});

describe('a step that no fold known explains', () => {
  const [design, later] = [stepOf('design'), stepOf('later')];

  it('moves as the paper can be shown to, whatever it was before', async () => {
    for (const last of [design, null]) {
      const { folded, asked } = recognisedAs(found('unknown'));
      const played = await folded(BEFORE, last, later, LYING);
      expect(asked).toEqual(['1 to 9']);
      expect(played!.folds).toEqual([{ legs: [MOVES], folds: [1900] }]);
    }
  });

  it('jumps where nothing shows that, to a later step of the same model only', async () => {
    const jump = (last: PatternStep | null, done = found('unknown')) =>
      recognisedAs(done, JUMPS).folded(BEFORE, last, later, LYING);
    expect((await jump(design))!.folds).toEqual([{ legs: [JUMPS], folds: [2200] }]);
    // Of paper that Fold has there is no telling.
    expect(await jump(null)).toBeNull();
    // A fold that is known is known to be of this paper.
    const fold = await jump(null, found('folded', valleyAt(0.1)));
    expect(fold!.folds).toEqual([{ legs: [JUMPS], folds: [2200] }]);
  });

  it('is not known to lead anywhere where it does not read', async () => {
    expect(await recognisedAs(null).folded(BEFORE, design, later, LYING)).toBeNull();
  });
});

describe('the way from one state to another', () => {
  it('is one the paper can be shown to take, or none', async () => {
    const { between, asked } = recognisedAs(null);
    expect(await between(BEFORE, LANDED)).toEqual({ legs: [MOVES], folds: [1900] });
    expect(asked).toEqual(['1 to 9']);
    expect(await recognisedAs(null, JUMPS).between(BEFORE, LANDED)).toBeNull();
  });
});

it('holds on to the paper it has come to, and to no other', async () => {
  const { folded, keepOnly, kept } = recognisedAs(found('nothing'));
  const { state } = (await folded(BEFORE, null, stepOf('design'), LYING))!;
  keepOnly(state);
  keepOnly(null);
  expect(kept).toEqual([[LANDED], []]);
});
