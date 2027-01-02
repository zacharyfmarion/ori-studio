import { describe, expect, it } from 'vitest';
import type { PaperScene } from '../../lib/paper/paperScene';
import { DEFAULT_PAPER_STYLE } from '../../lib/paper/paperStyle';
import type { Vec3 } from '../canvas/placed/foldPlacedCamera';
import type {
  FoldVideoDrawing,
  FoldVideoLook,
  FoldVideoScript,
  FoldVideoStepRead,
} from './foldVideo';
import { FoldVideoFilm, sameFoldVideoFrame, type FoldVideoFrame } from './foldVideoFilm';
import { foldedStrip } from './foldMovingPaper.testSupport';
import {
  BACK,
  legOf,
  lookOf,
  marksOf,
  paperOf,
  poseOf,
  stillOf,
  windowOf,
} from './foldVideoPaper.fixtures';
import { foldVideoLayout } from './foldVideoLayout';
import {
  FOLD_VIDEO_FADE_MS,
  FOLD_VIDEO_LEAD_MS,
  foldVideoMomentAt,
  planFoldVideo,
} from './foldVideoPlan';

const SHEET: Vec3[] = [
  [0, 0, 0],
  [1, 0, 0],
  [1, 1, 0],
  [0, 1, 0],
];
const MIDWAY: Vec3[] = [SHEET[0]!, [0.5, 0, 0.5], [0.5, 1, 0.5], SHEET[3]!];
const OVER: Vec3[] = [SHEET[0]!, [0.01, 0, 0], [0.01, 1, 0], SHEET[3]!];

const LOOK = lookOf();
const SIZE = { width: 500, height: 500 };
const ALL = { first: 0, last: 2 };

/** A fold there and back, a turn over, and an imported pattern. */
const SCRIPT: FoldVideoScript = {
  steps: [
    { number: 1, folds: [1000, 1000] },
    { number: null, folds: [1000] },
    { number: 2, folds: [600] },
  ],
};
const PLAN = planFoldVideo(SCRIPT.steps, { rate: 1, diagram: 0 });
const STEPS: readonly FoldVideoStepRead[] = [
  {
    opening: stillOf(SHEET),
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
  const film = new FoldVideoFilm(SCRIPT);
  for (const step of steps) film.addStep(step, STEPS[step]!);
  return film;
}

/** Marks as the studio hands them on. */
function mark(film: FoldVideoFilm, step: number, { paper, marks, ...place }: FoldVideoDrawing) {
  film.addDrawing(step, { place, paper: paper !== null, marks: marks !== null });
  return place;
}

/** The paper of a frame, which has the step's marks on it where they show. */
const shownIn = ({ layers }: FoldVideoFrame) => layers.at(-1)!.paper!;
const marksIn = ({ layers }: FoldVideoFrame) => {
  const { drawing, paper, share } = layers.at(-1)!;
  return drawing && { marks: drawing.drawing, under: paper!.paper, shown: share };
};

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
    expect(shownIn(first).paper).toBe(there!.paper);
    expect(shownIn(first).progress).toBeCloseTo(0.5);
    expect(first.next).toBe(back!.paper);

    const second = during(film, 0, 1, 0.5);
    expect(shownIn(second).paper).toBe(back!.paper);
    // The step after only turns the model.
    expect(second.next).toBe(pattern!.paper);

    const last = during(film, 2, 0, 0.5);
    expect(shownIn(last).paper).toBe(pattern!.paper);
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

  it('writes no number before what it says for a diagram that hides them', () => {
    const film = new FoldVideoFilm({ ...SCRIPT, hidesNumbers: true });
    STEPS.forEach((read, step) => film.addStep(step, read));
    expect(during(film, 0, 0, 0).caption).toMatchObject({
      number: null,
      sentence: 'Fold and unfold.',
    });
  });

  it('has the background and the paper style asked for', () => {
    expect(frameAt(filmOf(), 0, { ...LOOK, background: '#102030' })!.background).toBe('#102030');
    const style = { ...DEFAULT_PAPER_STYLE, erode: 0.01 };
    const frame = frameAt(filmOf(), 0, { ...LOOK, style })!;
    expect(frame.style).toBe(style);
    expect(shownIn(frame).style).toBe(style);
  });

  it('says how much of its paper each step is seen with', () => {
    expect(() => filmOf([0, 1]).spans()).toThrow(Error);
    const film = filmOf();
    const seen = SCRIPT.steps.map((_, step) => shownIn(during(film, step, 0, 0)).shot.scale);
    film.spans().forEach((span, step) => expect(span).toBeCloseTo(SIZE.width / seen[step]!, 9));
  });

  it('refuses a step its script does not have', () => {
    expect(() => filmOf().addStep(3, STEPS[1]!)).toThrow(RangeError);
    expect(() => mark(filmOf(), -1, marksOf())).toThrow(RangeError);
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
    const layersOf = (moment: typeof standing, look: FoldVideoLook) =>
      film
        .frameAt({ ...picture, moment, look })!
        .layers.map(({ share, drawing }) => ({ share, marks: drawing?.drawing ?? null }));
    const bare = { share: 1, marks: null };
    expect(layersOf(standing, diagrams)).toEqual([bare]);
    const marks = mark(film, 0, marksOf());
    expect(layersOf(standing, diagrams)).toEqual([{ share: 1, marks }]);
    expect(layersOf(standing, LOOK)).toEqual([bare]);
    expect(layersOf({ ...standing, marks: 0.25 }, diagrams)).toEqual([
      bare,
      { share: 0.25, marks },
    ]);
    expect(layersOf({ ...standing, marks: 0 }, diagrams)).toEqual([bare]);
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
    const film = new FoldVideoFilm({ steps: SCRIPT.steps.slice(0, 1) });
    const leg = legOf({ start_view: BACK, goal_view: BACK, paper: strip });
    film.addStep(0, { opening: stillOf(SHEET, BACK), legs: [leg], words: '' });
    const underThem = (lines: number[]) => {
      mark(film, 0, marksOf({ left: -1, right: 0, lines: Float32Array.from(lines) }));
      const shown = (share: number) =>
        film.frameAt({
          range: { first: 0, last: 0 },
          moment: { ...standing, marks: share },
          look: diagrams,
          size: SIZE,
        })!;
      const { under } = marksIn(shown(1))!;
      expect(marksIn(shown(1))!.under).toBe(under);
      // And its own paper as they go.
      expect(shown(0.5).layers[0]!.paper!.paper).toBe(strip);
      return under;
    };
    expect(underThem([-0.6, 0.5, 0, 0.5])).not.toBe(strip);
    expect(underThem([0, 0.5, 0.6, 0.5])).toBe(strip);
    expect(underThem([])).toBe(strip);
  });

  it('make room for themselves, and only where they show', () => {
    const film = filmOf();
    const scaleOf = (look: FoldVideoLook) =>
      shownIn(film.frameAt({ ...picture, look })!).shot.scale;
    const usual = scaleOf(LOOK);
    mark(film, 0, marksOf());
    expect(scaleOf(diagrams)).toBeCloseTo(usual, 9);
    mark(film, 0, marksOf({ left: -1, right: 2 }));
    expect(scaleOf(diagrams)).toBeLessThan(usual * 0.95);
    expect(scaleOf(LOOK)).toBeCloseTo(usual, 9);
  });
});

describe('the steps of a diagram', () => {
  /** A fold, a zoomed step that stands on what that comes to, one with no paper, and one that starts on another. */
  const steps = [
    { number: 1, folds: [1000], marked: true },
    { number: 2, folds: [], marked: true },
    { number: 3, folds: [], marked: true, apart: true },
    { number: 4, folds: [1000], marked: true, apart: true },
  ];
  const fold = legOf({ paper: paperOf([SHEET, MIDWAY, OVER]) });
  const window = windowOf({ centre: [0, 0] });
  const light = { ...DEFAULT_PAPER_STYLE.light, azimuth: 1 };
  const reads: FoldVideoStepRead[] = [
    { opening: stillOf(SHEET), legs: [fold], words: '', pose: poseOf() },
    { legs: [legOf()], words: '', pose: poseOf({ window }), light },
    { opening: null, legs: [legOf()], words: '', pose: poseOf() },
    { opening: stillOf(OVER), legs: [fold], words: '', pose: poseOf() },
  ];
  const range = { first: 0, last: 3 };
  const plan = planFoldVideo(steps, { rate: 1, diagram: 2000 });
  const drawing = (rest: Partial<FoldVideoDrawing> = {}) =>
    marksOf({ paper: {} as ImageBitmap, ...rest });

  function filmed(drawn: readonly number[] = [0, 1, 2, 3]) {
    const film = new FoldVideoFilm({ steps });
    reads.forEach((read, step) => film.addStep(step, read));
    const places = steps.map((_, step) =>
      drawn.includes(step) ? mark(film, step, drawing()) : undefined
    );
    const at = (time: number, diagrams = true) =>
      film.frameAt({
        range,
        moment: foldVideoMomentAt(plan, range, time),
        look: { ...LOOK, diagrams },
        size: SIZE,
      });
    /** What each layer is of. */
    const layersAt = (time: number, diagrams = true) =>
      at(time, diagrams)!.layers.map(({ share, paper, drawing, window }) => ({
        share,
        paper: paper?.paper ?? null,
        drawn: drawing && {
          step: places.indexOf(drawing.drawing),
          paper: drawing.paper,
          marks: drawing.marks,
        },
        window: window?.window ?? null,
      }));
    return { film, at, layersAt };
  }
  const start = (step: number) => plan.steps[step]!.start;
  const standing = (step: number) => plan.steps[step]!.stands.start + 1000;
  const all = (step: number) => ({ step, paper: true, marks: true });

  it('stand as their own drawings, paper and all, with nothing of the video’s own behind them', () => {
    const { layersAt } = filmed();
    expect(layersAt(standing(0))).toEqual([{ share: 1, paper: null, drawn: all(0), window: null }]);
    // As they fade, the paper that is about to move comes up under them.
    const [under, over] = layersAt(plan.steps[0]!.stands.end + FOLD_VIDEO_FADE_MS / 2);
    expect(under).toEqual({ share: 1, paper: fold.paper, drawn: null, window: null });
    expect(over!.share).toBeCloseTo(0.5, 9);
    expect(over!.drawn).toEqual(all(0));
  });

  it('show the paper through the outline of one that is zoomed, which comes as the camera goes there', () => {
    const { at, layersAt } = filmed();
    expect(layersAt(standing(1), false)).toEqual([
      { share: 1, paper: fold.paper, drawn: null, window },
    ]);
    expect(layersAt(standing(1))).toEqual([{ share: 1, paper: null, drawn: all(1), window }]);
    const coming = layersAt(start(1), false);
    expect(coming.map(({ window }) => window)).toEqual([null, window]);
    expect(coming[1]!.share).toBeGreaterThan(0.1);
    expect(coming[1]!.share).toBeLessThan(0.9);
    // It lies on the paper: about the corner that has not moved.
    const { paper, window: shown } = at(standing(1), false)!.layers[0]!;
    const { r, t } = { r: shown!.shot.rotation, t: shown!.shot.centre };
    expect(r).toEqual(paper!.shot.rotation);
    t.forEach((value, k) => expect(value).toBeCloseTo(paper!.shot.centre[k]!, 9));
  });

  it('show one paper as either of two on the way between them, where an outline or a light is only one’s', () => {
    const own = [{}, { pose: poseOf({ window }) }, {}, { light }, { light: { ...light } }];
    const film = new FoldVideoFilm({ steps: own.map((_, number) => ({ number, folds: [] })) });
    own.forEach((rest, step) =>
      film.addStep(step, {
        ...(step === 0 && { opening: stillOf(SHEET) }),
        legs: [legOf()],
        words: '',
        pose: poseOf(),
        ...rest,
      })
    );
    const halfwayFrom = (step: number) =>
      film
        .frameAt({
          range: { first: 0, last: 4 },
          moment: {
            ...{ step, marks: 0, fold: 0, progress: 1 },
            camera: { from: step, to: step + 1, settled: 0.5 },
          },
          look: LOOK,
          size: SIZE,
        })!
        .layers.map(({ share, paper, window }) => ({
          share,
          window: window?.window ?? null,
          style: paper!.style,
        }));
    const { style } = LOOK;
    const lit = { ...style, light };
    const half = { share: 0.5, window: null, style };
    expect(halfwayFrom(0)).toEqual([
      { ...half, share: 1 },
      { ...half, window },
    ]);
    expect(halfwayFrom(1)).toEqual([{ ...half, share: 1, window }, half]);
    expect(halfwayFrom(2)).toEqual([
      { ...half, share: 1 },
      { ...half, style: lit },
    ]);
    expect(halfwayFrom(3)).toEqual([{ ...half, share: 1, style: lit }]);
  });

  it('are in the light of their own, and one style for as long as they show', () => {
    const { at } = filmed();
    const styleAt = (time: number) => at(time, false)!.layers.at(-1)!.paper!.style;
    expect(styleAt(standing(0))).toBe(LOOK.style);
    expect(styleAt(standing(1))).toEqual({ ...LOOK.style, light });
    expect(styleAt(standing(1) + 100)).toBe(styleAt(standing(1)));
  });

  it('are only their drawing where they have no paper, with its marks where those show', () => {
    const { layersAt } = filmed();
    expect(layersAt(standing(2))).toEqual([{ share: 1, paper: null, drawn: all(2), window: null }]);
    expect(layersAt(standing(2), false)).toEqual([
      { share: 1, paper: null, drawn: { ...all(2), marks: false }, window: null },
    ]);
  });

  it.each([true, false])(
    'are marks alone where there is no paper at all, asked for (%s) or not',
    (diagrams) => {
      const film = new FoldVideoFilm({ steps: steps.slice(2, 3) });
      film.addStep(0, reads[2]!);
      const place = mark(film, 0, marksOf());
      const one = { first: 0, last: 0 };
      const pace = { rate: 1, diagram: diagrams ? 2000 : 0 };
      const moment = foldVideoMomentAt(planFoldVideo(steps.slice(2, 3), pace), one, 1000);
      const { layers } = film.frameAt({
        range: one,
        moment,
        look: { ...LOOK, diagrams },
        size: SIZE,
      })!;
      expect(layers.at(-1)).toMatchObject({ share: 1, paper: null, drawing: { marks: true } });
      expect(layers.at(-1)!.drawing!.drawing).toBe(place);
    }
  );

  it('fade into one that does not go on from them', () => {
    const { layersAt } = filmed();
    const before = layersAt(start(3) - 1e-6);
    expect(before.map(({ drawn }) => drawn)).toEqual([all(2), all(3)]);
    const after = layersAt(start(3));
    expect(after.map(({ drawn }) => drawn)).toEqual([all(3), all(2)]);
    expect(before[1]!.share).toBeCloseTo(1 - after[1]!.share, 6);
    const bare = layersAt(start(3), false);
    expect(bare.map(({ paper }) => paper)).toEqual([fold.paper, null]);
  });

  it('are seen up to one with no paper and no drawing yet, as it comes and goes too', () => {
    const { at } = filmed([0, 1, 3]);
    expect(at(0, false)).not.toBeNull();
    expect(at(standing(1), false)).not.toBeNull();
    for (const time of [start(2) - 1e-6, standing(2), start(3)]) expect(at(time, false)).toBeNull();
    expect(at(standing(3), false)).not.toBeNull();
    expect(filmed([2]).at(standing(2), false)).not.toBeNull();
  });

  it('say which paper comes next, the one a step starts with too where no fold moves it', () => {
    const { film, at } = filmed();
    expect(at(standing(1))!.next).toBe(fold.paper);
    const cut = legOf({ cut: 'no_path', paper: paperOf([SHEET]) });
    film.addStep(3, { ...reads[3]!, legs: [cut] });
    expect(at(standing(1))!.next).toBe(reads[3]!.opening!.paper);
  });
});

describe('the crease pattern of a step', () => {
  const TALL = { width: 360, height: 640 };
  const WIDE = { width: 640, height: 360 };
  const ABOVE: FoldVideoLook = { ...LOOK, pattern: 'above', phone: true };
  const BESIDE: FoldVideoLook = { ...LOOK, pattern: 'beside' };
  const sheet = (size: number): PaperScene => ({
    items: [],
    sheet: size,
    bounds: { minX: 0, minY: 0, maxX: size, maxY: size },
  });
  const PATTERNS = [sheet(1), null, sheet(1)];
  const film = new FoldVideoFilm(SCRIPT);
  STEPS.forEach((read, step) =>
    film.addStep(step, { ...read, pattern: PATTERNS[step] ?? undefined })
  );
  const at = (step: number, look = ABOVE, size = TALL) =>
    frameAt(film, PLAN.steps[step]!.start + 1, look, size)!;

  it.each([
    ['above', ABOVE, TALL],
    ['beside', BESIDE, WIDE],
  ])('shows %s the model where it is asked for, in steps that have one', (_, look, size) => {
    const { pattern: box } = foldVideoLayout(look, size);
    expect(at(0, look, size).pattern).toEqual({ step: 0, pattern: PATTERNS[0], box });
    expect(at(0, look, size).pattern!.pattern).toBe(PATTERNS[0]);
    expect(at(1, look, size).pattern).toBeNull();
    expect(at(2, look, size).pattern!.pattern).toBe(PATTERNS[2]);
    expect(at(0, { ...look, pattern: null }, size).pattern).toBeNull();
  });

  it('makes another picture of the same paper', () => {
    const shown = at(0);
    expect(sameFoldVideoFrame(shown, at(0))).toBe(true);
    expect(sameFoldVideoFrame(shown, { ...shown, pattern: at(2).pattern })).toBe(false);
    expect(sameFoldVideoFrame(shown, { ...shown, pattern: null })).toBe(false);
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

  it('but not once the paper, its style, the view, the words, the background or the size differ', () => {
    expect(sameFoldVideoFrame(during(film, 0, 0, 0.4), during(film, 0, 0, 0.5))).toBe(false);
    expect(sameFoldVideoFrame(during(film, 1, 0, 0.4), during(film, 1, 0, 0.5))).toBe(false);
    const { start } = PLAN.steps[1]!;
    // The next step's words come up over the paper the last one left.
    expect(sameFoldVideoFrame(at(start - 1), at(start + 1))).toBe(false);
    expect(sameFoldVideoFrame(at(0), at(0, { ...LOOK, captions: false }))).toBe(false);
    expect(sameFoldVideoFrame(at(0), at(0, { ...LOOK, background: '#000000' }))).toBe(false);
    const style = { ...DEFAULT_PAPER_STYLE, erode: 0.01 };
    expect(sameFoldVideoFrame(at(0), at(0, { ...LOOK, style }))).toBe(false);
    expect(sameFoldVideoFrame(at(0), at(0, LOOK, { width: 600, height: 600 }))).toBe(false);
  });

  it('nor while marks come up or go', () => {
    const marked = filmOf();
    mark(marked, 0, marksOf());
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

  it('nor through outlines drawn in two ways', () => {
    const edges = ['cut', 'whole', 'whole'] as const;
    const film = new FoldVideoFilm({ steps: edges.map((_, number) => ({ number, folds: [] })) });
    edges.forEach((edge, step) => {
      const opening = step === 0 ? stillOf(SHEET) : undefined;
      const pose = poseOf({ window: windowOf({ edge }) });
      film.addStep(step, { opening, legs: [legOf()], words: '', pose });
    });
    const shown = (step: number) =>
      film.frameAt({
        range: ALL,
        moment: {
          ...{ step, marks: 0, fold: 0, progress: 1 },
          camera: { from: step, to: step, settled: 1 },
        },
        look: { ...LOOK, captions: false },
        size: SIZE,
      })!;
    expect(sameFoldVideoFrame(shown(0), shown(0))).toBe(true);
    expect(sameFoldVideoFrame(shown(0), shown(1))).toBe(false);
  });
});
