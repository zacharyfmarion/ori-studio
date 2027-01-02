/**
 * A recorded diagram for the player's tests: a strip of paper whose end is
 * folded over, turned over with the rest, and then shown in two other ways.
 */
import { atRest, flapOver } from '../../fold/video/foldMovingPaper.testSupport';
import { FRONT, legOf, poseOf } from '../../fold/video/foldVideoPaper.fixtures';
import { DEFAULT_PAPER_STYLE } from '../../lib/paper/paperStyle';
import type { Mat3 } from '@treemaker/origami-simulator';
import { AUTHORS_VIEW } from './playerView';
import type {
  RecordedDiagram,
  RecordedDrawing,
  RecordedLayers,
  RecordedMark,
  RecordedSpread,
  RecordedStep,
} from './recordedDiagram';
import type { StageState } from './stageFilm';

/** Seen from behind: turned about what is up. */
export const FROM_BEHIND: Mat3 = [-1, 0, 0, 0, 1, 0, 0, 0, -1];

/** One number for each of the two vertices on each line across the strip. */
const perLine = (values: readonly number[]) => Float32Array.from(values.flatMap((v) => [v, v]));

/** What the strip's two layers open with once its end, from 0.6 on, is over the rest: the front of the rest is up. */
export const flapLayers = (): RecordedLayers => ({
  up: 1,
  lift: {
    heights: perLine([0, 0.5, 1]),
    above: [perLine([-1, -0.5, 0]), perLine([0, 0.5, 1])],
    shifts: [new Float32Array(12), new Float32Array(12)],
  },
  holds: { top: 1, bottom: 0 },
  deep: [perLine([1, 0.5, 0]), perLine([0, 0.5, 1])],
});

/** The strip as it lies flat: one layer, with nothing to open. */
export const sheetLayers = (): RecordedLayers => ({
  up: 1,
  lift: null,
  holds: { top: 0, bottom: 0 },
  deep: [new Float32Array(6), new Float32Array(6)],
});

export const NO_SPREAD: RecordedSpread = {
  ...{ own: null, lift: 1, held: null, isFront: true },
  ...{ before: null, after: null },
};

/** A line across the strip at `x`, on the layer that is at `across` of the sheet. */
export const lineAt = (x: number, across: number | null = x): RecordedMark => {
  const points = [
    [x, 0],
    [x, 1],
  ] as const;
  return {
    svg: '<svg xmlns="http://www.w3.org/2000/svg"/>',
    left: x - 0.01,
    right: x + 0.01,
    bottom: 0,
    top: 1,
    points,
    on: points.map((at) => (across === null ? null : { at, sheet: [across, 0.5] })),
    turns: true,
    isLine: true,
    line: null,
  };
};

export const drawingOf = (
  marks: readonly RecordedMark[],
  drawing: Partial<RecordedDrawing> = {}
): RecordedDrawing => ({
  paper: null,
  marks,
  left: 0,
  right: 1,
  bottom: 0,
  top: 1,
  reach: 0.005,
  ...drawing,
});

export const stepOf = (
  read: RecordedStep['read'],
  step: Partial<Omit<RecordedStep, 'read'>> = {}
): RecordedStep => ({
  isTurn: false,
  read,
  folds: read.legs.map(() => 1000),
  apart: false,
  drawing: null,
  spread: NO_SPREAD,
  ...step,
});

export const recordedOf = (steps: readonly RecordedStep[]): RecordedDiagram => {
  let number = 0;
  return {
    version: 1,
    style: DEFAULT_PAPER_STYLE,
    script: {
      steps: steps.map(({ isTurn, folds }) => ({
        number: isTurn ? null : (number += 1),
        folds: [...folds],
      })),
    },
    steps,
    patterns: null,
  };
};

/** The stage as somebody has it who has done nothing yet. */
export const stageStateOf = (state: Partial<StageState> = {}): StageState => ({
  step: 0,
  folded: 0,
  pass: null,
  view: AUTHORS_VIEW,
  opened: new Map(),
  style: DEFAULT_PAPER_STYLE,
  background: '#ffffff',
  covered: 0,
  ...state,
});

/** The steps of {@link recordedStrip}, by what there is to do with them. */
export const STRIP = { folds: 0, turns: 1, stands: 2, jumps: 3, picture: 4 };

/**
 * 1. Its end is folded over. It is turned over. 2. Nothing is done to it, and
 * its author has its layers apart. 3. It comes to lie another way, with no
 * telling how. 4. A picture of something else.
 */
export function recordedStrip(): RecordedDiagram {
  const paper = flapOver(9);
  const sheet = { ...atRest(paper), places: paper.places.slice(0, 18), goal: paper.start! };
  const [front, behind] = [poseOf(), poseOf({ rotation: FROM_BEHIND })];
  const before = sheetLayers();
  const after = flapLayers();
  return recordedOf([
    stepOf(
      {
        opening: { view: FRONT, paper: sheet },
        legs: [legOf({ paper })],
        words: 'Fold the end over.',
        pose: front,
      },
      { drawing: drawingOf([lineAt(0.6)]), spread: { ...NO_SPREAD, before, after } }
    ),
    stepOf(
      {
        legs: [legOf()],
        words: 'Turn the model over.',
        pose: { ...front, turned: FROM_BEHIND },
      },
      { isTurn: true }
    ),
    stepOf(
      { legs: [legOf()], words: 'It looks like this.', pose: behind },
      {
        drawing: drawingOf([lineAt(-0.3, 0.9)], { left: -1, right: 0 }),
        spread: {
          ...NO_SPREAD,
          isFront: false,
          own: { kind: 'depth', amount: 0.05, toward: 'right' },
          before: after,
        },
      }
    ),
    stepOf(
      {
        legs: [legOf({ cut: 'other_paper', paper: atRest(flapOver()) })],
        words: 'Fold it some other way.',
        pose: behind,
      },
      { spread: { ...NO_SPREAD, isFront: false, before: after, after: flapLayers() } }
    ),
    stepOf(
      { opening: null, legs: [legOf()], words: 'The finished model.', pose: front },
      {
        apart: true,
        drawing: drawingOf([], { paper: '<svg xmlns="http://www.w3.org/2000/svg"/>' }),
      }
    ),
  ]);
}
