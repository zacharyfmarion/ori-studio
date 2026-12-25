import { describe, expect, it } from 'vitest';
import { DEFAULT_PAPER_STYLE } from '../../lib/paper/paperStyle';
import type { Vec3 } from '../canvas/placed/foldPlacedCamera';
import { FOLD_TURN_VIEW } from '../canvas/placed/foldPlacedViews';
import type { FoldVideoLook, FoldVideoScript, FoldVideoStepRead } from './foldVideo';
import { FoldVideoFilm, sameFoldVideoFrame } from './foldVideoFilm';
import { foldedStrip } from './foldMovingPaper.testSupport';
import { BACK, legOf, marksOf, paperOf, stillOf } from './foldVideoPaper.fixtures';
import { FOLD_VIDEO_LEAD_MS, foldVideoMomentAt, planFoldVideo } from './foldVideoPlan';

const SHEET: Vec3[] = [
  [0, 0, 0],
  [1, 0, 0],
  [1, 1, 0],
  [0, 1, 0],
];
const MIDWAY: Vec3[] = [SHEET[0]!, [0.5, 0, 0.5], [0.5, 1, 0.5], SHEET[3]!];
const OVER: Vec3[] = [SHEET[0]!, [0.01, 0, 0], [0.01, 1, 0], SHEET[3]!];

const LOOK: FoldVideoLook = {
  captions: true,
  diagrams: false,
  background: '#ffffff',
  orbit: FOLD_TURN_VIEW,
};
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
const PLAN = planFoldVideo(SCRIPT.steps, { rate: 1, diagram: 0 });
const STEPS: readonly FoldVideoStepRead[] = [
  {
    legs: [
      legOf({ paper: paperOf([SHEET, MIDWAY, OVER]) }),
      legOf({ paper: paperOf([OVER, SHEET]) }),
    ],
    words: 'Fold and unfold.',
  },
  { legs: [legOf({ goal_view: BACK })], words: 'Turn over.' },
  {
    legs: [
      legOf({ start_view: BACK, goal_view: BACK, cut: 'other_paper', paper: paperOf([OVER]) }),
    ],
    words: 'Fold as shown.',
  },
];

function filmOf(steps = [0, 1, 2]) {
  const film = new FoldVideoFilm(SCRIPT, stillOf(SHEET));
  for (const step of steps) film.addStep(step, STEPS[step]!);
  return film;
}

const frameAt = (film: FoldVideoFilm, at: number, look = LOOK, size = SIZE, range = ALL) =>
  film.frameAt({ range, moment: foldVideoMomentAt(PLAN, range, at), look, size });

/** What shows the given way through a fold. */
function during(film: FoldVideoFilm, step: number, fold: number, share: number) {
  const { start, end } = PLAN.steps[step]!.folds[fold]!;
  return frameAt(film, start + share * (end - start))!;
}

describe('a film', () => {
  it('shows nothing until every step is in, whatever order they come in', () => {
    expect(frameAt(filmOf([2, 0]), 0)).toBeNull();
    expect(frameAt(filmOf([2, 0, 1]), 0)).not.toBeNull();
  });

  it('plays each fold of a step in turn, and says whose paper comes next', () => {
    const film = filmOf();
    const [there, back] = STEPS[0]!.legs;
    const [pattern] = STEPS[2]!.legs;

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
    const { start } = PLAN.steps[0]!.folds[1]!;
    const alone = frameAt(filmOf(), start, LOOK, SIZE, { first: 0, last: 0 })!;
    expect(alone.next).toBeNull();
  });

  it('says what the step says, and nothing without captions', () => {
    const film = filmOf();
    expect(during(film, 0, 0, 0).caption).toMatchObject({
      number: 1,
      sentence: 'Fold and unfold.',
    });
    expect(during(film, 1, 0, 0).caption).toMatchObject({ number: null, sentence: 'Turn over.' });
    expect(frameAt(film, 0, { ...LOOK, captions: false })!.caption).toBeNull();
  });

  it('has the background asked for', () => {
    expect(frameAt(filmOf(), 0, { ...LOOK, background: '#102030' })!.background).toBe('#102030');
  });

  it('says how much of its paper each step is seen with', () => {
    expect(() => filmOf([0, 1]).spans()).toThrow(Error);
    const film = filmOf();
    const seen = SCRIPT.steps.map((_, step) => during(film, step, 0, 0).shot.scale);
    film.spans().forEach((span, step) => expect(span).toBeCloseTo(SIZE.width / seen[step]!, 9));
  });

  it('refuses a step its script does not have', () => {
    expect(() => filmOf().addStep(3, STEPS[1]!)).toThrow(RangeError);
    expect(() => filmOf().addMarks(-1, marksOf())).toThrow(RangeError);
  });
});

describe('the marks of a step', () => {
  const standing = foldVideoMomentAt(
    planFoldVideo([{ number: 1, folds: [1000, 1000], marked: true }, ...SCRIPT.steps.slice(1)], {
      rate: 1,
      diagram: 2000,
    }),
    ALL,
    FOLD_VIDEO_LEAD_MS + 500
  );
  const picture = { range: ALL, moment: standing, size: SIZE };
  const diagrams = { ...LOOK, diagrams: true };

  it('show for as much as the moment says, in the videos that have them', () => {
    const film = filmOf();
    expect(film.frameAt({ ...picture, look: diagrams })!.marks).toBeNull();
    const drawn = marksOf();
    film.addMarks(0, drawn);
    expect(film.frameAt({ ...picture, look: diagrams })!.marks).toMatchObject({
      marks: drawn,
      shown: 1,
    });
    expect(film.frameAt({ ...picture, look: LOOK })!.marks).toBeNull();
    const fading = { ...standing, marks: 0.25 };
    expect(film.frameAt({ ...picture, moment: fading, look: diagrams })!.marks!.shown).toBe(0.25);
    const gone = { ...standing, marks: 0 };
    expect(film.frameAt({ ...picture, moment: gone, look: diagrams })!.marks).toBeNull();
  });

  it('lie on the paper without the lines they are drawn along, as the step’s own view has them', () => {
    // Turned over, a crease along the strip is seen from its other end.
    const strip = foldedStrip({
      columns: [0, 0.6, 1],
      rows: [0, 0.5, 1],
      folds: [[0, 180]],
      start: [[0, 1]],
      goal: [[0], [1]],
    });
    const film = new FoldVideoFilm(
      { ...SCRIPT, steps: SCRIPT.steps.slice(0, 1) },
      stillOf(SHEET, BACK)
    );
    const leg = legOf({ start_view: BACK, goal_view: BACK, paper: strip });
    film.addStep(0, { legs: [leg], words: '' });
    const underThem = (lines: number[]) => {
      film.addMarks(0, marksOf({ left: -1, right: 0, lines: Float32Array.from(lines) }));
      const shown = () =>
        film.frameAt({
          range: { first: 0, last: 0 },
          moment: standing,
          look: diagrams,
          size: SIZE,
        })!;
      const { paper, marks } = shown();
      expect(paper).toBe(strip);
      expect(shown().marks!.under).toBe(marks!.under);
      return marks!.under;
    };
    expect(underThem([-0.6, 0.5, 0, 0.5])).not.toBeNull();
    expect(underThem([0, 0.5, 0.6, 0.5])).toBeNull();
    expect(underThem([])).toBeNull();
  });

  it('make room for themselves, and only where they show', () => {
    const film = filmOf();
    const scaleOf = (look: FoldVideoLook) => film.frameAt({ ...picture, look })!.shot.scale;
    const usual = scaleOf(LOOK);
    film.addMarks(0, marksOf());
    expect(scaleOf(diagrams)).toBeCloseTo(usual, 9);
    film.addMarks(0, marksOf({ left: -1, right: 2 }));
    expect(scaleOf(diagrams)).toBeLessThan(usual * 0.95);
    expect(scaleOf(LOOK)).toBeCloseTo(usual, 9);
  });
});

describe('two frames are one picture', () => {
  const film = filmOf();
  const at = (time: number, look = LOOK, size = SIZE) => frameAt(film, time, look, size)!;

  it('while nothing moves', () => {
    expect(sameFoldVideoFrame(at(0), at(200))).toBe(true);
    const { end } = PLAN.steps[0]!.folds[0]!;
    expect(sameFoldVideoFrame(at(end), at(end + 100))).toBe(true);
  });

  it('but not once the paper, the view, the words, the background or the size differ', () => {
    expect(sameFoldVideoFrame(during(film, 0, 0, 0.4), during(film, 0, 0, 0.5))).toBe(false);
    expect(sameFoldVideoFrame(during(film, 1, 0, 0.4), during(film, 1, 0, 0.5))).toBe(false);
    const { start } = PLAN.steps[1]!;
    // The next step's words come up over the paper the last one left.
    expect(sameFoldVideoFrame(at(start - 1), at(start + 1))).toBe(false);
    expect(sameFoldVideoFrame(at(0), at(0, { ...LOOK, captions: false }))).toBe(false);
    expect(sameFoldVideoFrame(at(0), at(0, { ...LOOK, background: '#000000' }))).toBe(false);
    expect(sameFoldVideoFrame(at(0), at(0, LOOK, { width: 600, height: 600 }))).toBe(false);
  });

  it('nor while marks come up or go', () => {
    const marked = filmOf();
    marked.addMarks(0, marksOf());
    const shown = (share: number) =>
      marked.frameAt({
        range: ALL,
        moment: { ...foldVideoMomentAt(PLAN, ALL, 0), marks: share },
        look: { ...LOOK, diagrams: true },
        size: SIZE,
      })!;
    expect(sameFoldVideoFrame(shown(1), shown(1))).toBe(true);
    expect(sameFoldVideoFrame(shown(1), shown(0.5))).toBe(false);
    expect(sameFoldVideoFrame(shown(0.5), shown(0))).toBe(false);
  });
});
