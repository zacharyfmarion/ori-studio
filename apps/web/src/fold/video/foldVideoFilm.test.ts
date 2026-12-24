import { describe, expect, it } from 'vitest';
import { DEFAULT_PAPER_STYLE } from '../../lib/paper/paperStyle';
import type { Vec3 } from '../canvas/placed/foldPlacedCamera';
import { FOLD_TURN_VIEW } from '../canvas/placed/foldPlacedViews';
import type { FoldVideoLook, FoldVideoScript } from './foldVideo';
import { FoldVideoFilm, sameFoldVideoFrame } from './foldVideoFilm';
import { BACK, legOf, paperOf, stillOf } from './foldVideoPaper.fixtures';

const SHEET: Vec3[] = [
  [0, 0, 0],
  [1, 0, 0],
  [1, 1, 0],
  [0, 1, 0],
];
const MIDWAY: Vec3[] = [SHEET[0]!, [0.5, 0, 0.5], [0.5, 1, 0.5], SHEET[3]!];
const OVER: Vec3[] = [SHEET[0]!, [0.01, 0, 0], [0.01, 1, 0], SHEET[3]!];

const LOOK: FoldVideoLook = { shape: 'square', captions: true, orbit: FOLD_TURN_VIEW };
const SIZE = { width: 500, height: 500 };
const ALL = { first: 0, last: 2 };

/** A fold there and back, a turn over, and an imported pattern. */
const SCRIPT: FoldVideoScript = {
  style: DEFAULT_PAPER_STYLE,
  steps: [
    { number: 1, folds: [1000, 1000] },
    { number: null, folds: [1000] },
    { number: 2, folds: [600] },
  ],
};
const STEPS = [
  [legOf({ paper: paperOf([SHEET, MIDWAY, OVER]) }), legOf({ paper: paperOf([OVER, SHEET]) })],
  [legOf({ goal_view: BACK })],
  [legOf({ start_view: BACK, goal_view: BACK, cut: 'other_paper', paper: paperOf([OVER]) })],
];
const WORDS = ['Fold and unfold.', 'Turn over.', 'Fold as shown.'];

function filmOf(steps = [0, 1, 2]) {
  const film = new FoldVideoFilm(SCRIPT, stillOf(SHEET));
  for (const step of steps) film.addStep(step, STEPS[step]!, WORDS[step]!);
  return film;
}

/** What shows the given way through a fold. */
function during(film: FoldVideoFilm, step: number, fold: number, share: number) {
  const { start, end } = film.plan.steps[step]!.folds[fold]!;
  return film.frameAt(ALL, start + share * (end - start), LOOK, SIZE)!;
}

describe('a film', () => {
  it('shows nothing until every step is in, whatever order they come in', () => {
    expect(filmOf([2, 0]).frameAt(ALL, 0, LOOK, SIZE)).toBeNull();
    expect(filmOf([2, 0, 1]).frameAt(ALL, 0, LOOK, SIZE)).not.toBeNull();
  });

  it('plays each fold of a step in turn, and says whose paper comes next', () => {
    const film = filmOf();
    const [there, back] = STEPS[0]!;
    const [pattern] = STEPS[2]!;

    const first = during(film, 0, 0, 0.5);
    expect(first.paper).toBe(there!.paper);
    expect(first.progress).toBeCloseTo(0.5);
    expect(first.next).toBe(back!.paper);

    const second = during(film, 0, 1, 0.5);
    expect(second.paper).toBe(back!.paper);
    // The step after only turns the model.
    expect(second.next).toBe(pattern!.paper);

    const last = during(film, 2, 0, 0.5);
    expect(last.paper).toBe(pattern!.paper);
    expect(last.next).toBeNull();
  });

  it('looks no further than the steps it plays for the paper that comes next', () => {
    const { start } = filmOf().plan.steps[0]!.folds[1]!;
    const alone = filmOf().frameAt({ first: 0, last: 0 }, start, LOOK, SIZE)!;
    expect(alone.next).toBeNull();
  });

  it('says what the step says, and nothing without captions', () => {
    const film = filmOf();
    expect(during(film, 0, 0, 0).caption).toMatchObject({ number: 1, sentence: WORDS[0] });
    expect(during(film, 1, 0, 0).caption).toMatchObject({ number: null, sentence: WORDS[1] });
    expect(film.frameAt(ALL, 0, { ...LOOK, captions: false }, SIZE)!.caption).toBeNull();
  });

  it('refuses a step whose motions its script has no time for', () => {
    expect(() => filmOf([]).addStep(0, STEPS[1]!, WORDS[0]!)).toThrow('1 motions for 2');
  });
});

describe('two frames are one picture', () => {
  const film = filmOf();
  const at = (time: number, look = LOOK, size = SIZE) => film.frameAt(ALL, time, look, size)!;

  it('while nothing moves', () => {
    expect(sameFoldVideoFrame(at(0), at(200))).toBe(true);
    const { end } = film.plan.steps[0]!.folds[1]!;
    expect(sameFoldVideoFrame(at(end), at(end + 100))).toBe(true);
  });

  it('but not once the paper, the view, the words or the size differ', () => {
    expect(sameFoldVideoFrame(during(film, 0, 0, 0.4), during(film, 0, 0, 0.5))).toBe(false);
    expect(sameFoldVideoFrame(during(film, 1, 0, 0.4), during(film, 1, 0, 0.5))).toBe(false);
    const { start } = film.plan.steps[1]!;
    // The next step's words come up over the paper the last one left.
    expect(sameFoldVideoFrame(at(start - 1), at(start + 1))).toBe(false);
    expect(sameFoldVideoFrame(at(0), at(0, { ...LOOK, captions: false }))).toBe(false);
    expect(sameFoldVideoFrame(at(0), at(0, LOOK, { width: 600, height: 600 }))).toBe(false);
  });
});
