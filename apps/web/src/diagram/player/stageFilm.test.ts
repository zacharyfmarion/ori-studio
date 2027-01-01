import { describe, expect, it } from 'vitest';
import type { FoldMovingPaper } from '../../fold/engine/foldEngineMotionWire';
import { AUTHORS_VIEW, turnedBy } from './playerView';
import type { RecordedDiagram } from './recordedDiagram';
import {
  drawingOf,
  lineAt,
  recordedStrip,
  stageStateOf,
  STRIP,
} from './recordedDiagram.testSupport';
import { StageFilm, type StageLayer, type StageState } from './stageFilm';
import { boxOf } from './stageRoom';

const size = { width: 600, height: 400 };
const TURNED = turnedBy(AUTHORS_VIEW, 0.6, 0.2);

function shownBy(diagram: RecordedDiagram, hasPictures = true) {
  const film = new StageFilm(diagram);
  return (state: Partial<StageState> = {}) =>
    film.layersAt(stageStateOf(state), size, () => hasPictures);
}

/** The strip's steps, the first with its author's own picture of the paper, which can have an arrow beside that. */
function drawnStrip(right = 1): RecordedDiagram {
  const strip = recordedStrip();
  const [first, ...others] = strip.steps;
  const drawing = drawingOf([lineAt(0.6)], { paper: '<svg/>', right });
  return { ...strip, steps: [{ ...first!, drawing }, ...others] };
}

const only = (layers: readonly StageLayer[]) => {
  expect(layers).toHaveLength(1);
  return layers[0]!;
};
/** Copies change as they are opened: what one has now. */
const placesNow = ({ places }: FoldMovingPaper) => [...places];
const leftOf = ({ paper }: StageLayer) => boxOf(paper!.shot, paper!.paper.places).left;

describe('a step as its author has it', () => {
  it('is their own picture of it, and its marks', () => {
    const layer = only(shownBy(drawnStrip())());
    expect(layer).toMatchObject({ step: STRIP.folds, picture: expect.anything() });
    expect(layer.paper).toBeNull();
    expect(layer.marks).toHaveLength(1);
  });

  it('is the paper itself where they drew none, or their picture is not there yet', () => {
    for (const layers of [shownBy(recordedStrip())(), shownBy(drawnStrip(), false)()]) {
      const layer = only(layers);
      expect(layer.picture).toBeNull();
      expect(layer.paper).not.toBeNull();
      expect(layer.marks).toHaveLength(1);
    }
  });

  it('folds, without its marks', () => {
    const at = shownBy(drawnStrip());
    const layer = only(at({ folded: 0.6 }));
    expect(layer.paper!.progress).toBeGreaterThan(0);
    expect(layer.picture).toBeNull();
    expect(layer.marks).toEqual([]);
  });

  it('has its layers as they have them', () => {
    const at = shownBy(recordedStrip());
    const placesAt = (state: Partial<StageState>) =>
      placesNow(only(at({ step: STRIP.stands, ...state })).paper!.paper);
    expect(placesAt({})).not.toEqual(placesAt({ apart: 0 }));
  });
});

describe('a step that is turned by hand', () => {
  it('has the paper itself under their flat picture, which goes as it turns', () => {
    const at = shownBy(drawnStrip());
    const [own, over] = at({ view: turnedBy(AUTHORS_VIEW, 0.05, 0) });
    expect(own!.paper).not.toBeNull();
    expect(own!.marks).toHaveLength(1);
    expect(over!.picture).not.toBeNull();
    expect(over!.share).toBeGreaterThan(0.5);
    expect(over!.share).toBeLessThan(1);
    expect(only(at({ view: TURNED })).picture).toBeNull();
  });

  it('stays its picture where there is no paper to turn', () => {
    const at = shownBy(recordedStrip());
    const layer = only(at({ step: STRIP.picture, view: TURNED }));
    expect(layer).toMatchObject({ step: STRIP.picture, picture: expect.anything() });
  });

  it('has layers that lie over each other apart in depth', () => {
    const at = shownBy(recordedStrip());
    const highest = (state: Partial<StageState>) => {
      const places = placesNow(only(at({ folded: 1, ...state })).paper!.paper);
      return Math.max(...places.filter((_, k) => k % 3 === 2));
    };
    const flat = highest({ apart: 1 });
    expect(highest({ apart: 1, view: TURNED })).toBeGreaterThan(2 * flat);
  });
});

describe('layers that a reader opens', () => {
  const way = { kind: 'depth', pad: [1, 0], keep: 'top' } as const;

  it('take the marks on them along', () => {
    const diagram = recordedStrip();
    const at = shownBy(diagram);
    const state = { step: STRIP.stands, view: TURNED };
    const shotOfMark = (apart: number) => only(at({ ...state, way, apart })).marks[0]!;
    // It is drawn on the strip's end, which from behind is the deep one of its two layers.
    expect(shotOfMark(0.8).centre).not.toEqual(shotOfMark(0).centre);
  });

  it('leave the author’s picture for the paper itself, where there is something to open', () => {
    const at = shownBy(drawnStrip());
    // The sheet has one layer: the picture of it is as good as ever.
    expect(only(at({ way, apart: 0.5 })).picture).not.toBeNull();
    const diagram = drawnStrip();
    const [first, second, third, ...rest] = diagram.steps;
    const drawing = { ...third!.drawing!, paper: '<svg/>' };
    const steps = [first!, second!, { ...third!, drawing }, ...rest];
    const opened = shownBy({ ...diagram, steps })({ step: STRIP.stands, way, apart: 0.5 });
    expect(only(opened).picture).toBeNull();
  });

  it('close as the paper moves, and are open again once it lies still', () => {
    const at = shownBy(recordedStrip());
    /** How far the strip's own end, which is under the other, is from where it lies. */
    const openAt = (folded: number) => placesShown(only(at({ folded, way, apart: 1 })))[0]!;
    expect(openAt(0.7)).toBe(0);
    expect(openAt(0.9)).toBeGreaterThan(0);
    expect(openAt(1)).toBeGreaterThan(openAt(0.9));
  });

  it('are known for the end that a fold is nearer to', () => {
    const film = new StageFilm(recordedStrip());
    const inkind = (folded: number) => film.layersIn(stageStateOf({ folded }))!.layers;
    const { spread } = film.steps[STRIP.folds]!;
    expect([inkind(0.3), inkind(0.7)]).toEqual([spread.before, spread.after]);
    expect(film.layersIn(stageStateOf({ step: STRIP.picture }))).toBeNull();
  });

  it('are as the next step’s picture has them where a step leaves them for it', () => {
    const film = new StageFilm(recordedStrip());
    // The fold is followed by a turn and a picture of the same paper, whose author spread it to the right.
    expect(film.layersIn(stageStateOf({ folded: 1 }))!.way.kind).toBe('depth');
    expect(film.layersIn(stageStateOf({ folded: 0 }))!.way.kind).toBe('connected');
  });
});

describe('the way from one step to another', () => {
  it('fades the one that was there, as it was left, out over the new one', () => {
    const at = shownBy(recordedStrip());
    const pass = { kind: 'fades', from: STRIP.folds, folded: 0.6 } as const;
    const [came, went] = at({ step: STRIP.picture, pass: { ...pass, share: 0.25 } });
    expect(came).toMatchObject({ step: STRIP.picture, picture: expect.anything() });
    expect(went!.step).toBe(STRIP.folds);
    expect(went!.paper!.progress).toBeGreaterThan(0);
    expect(went!.share).toBeGreaterThan(0.5);
  });

  it('is one paper where the one takes up what the other leaves', () => {
    const at = shownBy(recordedStrip());
    const join = (share: number) =>
      only(at({ step: STRIP.stands, pass: { kind: 'joins', early: STRIP.turns, share } }));
    expect(join(0.25).paper).not.toBeNull();
    expect(join(1).marks).toHaveLength(1);
  });
});

describe('a stage that something lies over the right of', () => {
  const covered = 200;
  /** Where the sheet's own rectangle is, by each of the shots there are of it. */
  const sheetsIn = (layers: readonly StageLayer[]) =>
    layers.flatMap(({ paper, picture }) =>
      [paper?.shot, picture].flatMap((shot) => (shot ? boxOf(shot, [0, 0, 0, 1, 1, 0]) : []))
    );

  it('has the model beside that, in the middle of what is left', () => {
    const at = shownBy(drawnStrip());
    const [free] = sheetsIn(at({ covered: 0 }));
    const [beside] = sheetsIn(at({ covered }));
    expect(free!.left + free!.right).toBeCloseTo(0);
    expect((beside!.left + beside!.right) / 2).toBeCloseTo(-covered / 2);
    expect(beside!.left).toBeGreaterThan(-size.width / 2);
    expect(beside!.right).toBeLessThan(size.width / 2 - covered);
  });

  it('has the author’s picture and the paper in one place, and keeps it there through a step', () => {
    const diagram = drawnStrip(1.6);
    const at = shownBy(diagram);
    const { timelines } = new StageFilm(diagram);
    const going = at({ covered, folded: 0.3 * timelines[STRIP.folds]!.lead });
    expect(going).toHaveLength(2);
    const sheets = [0, 0.6, 1].flatMap((folded) => sheetsIn(at({ covered, folded })));
    const [first, ...others] = [...sheetsIn(going), ...sheets];
    for (const other of others) {
      for (const side of ['left', 'right', 'top', 'bottom'] as const)
        expect(other[side]).toBeCloseTo(first![side], 3);
    }
  });

  it('takes it from step to step without a jump', () => {
    const at = shownBy(recordedStrip());
    const pass = { kind: 'joins', early: STRIP.turns } as const;
    const lefts = Array.from({ length: 101 }, (_, k) =>
      leftOf(at({ step: STRIP.stands, covered, pass: { ...pass, share: k / 100 } })[0]!)
    );
    const jumps = lefts.slice(1).map((left, k) => Math.abs(left - lefts[k]!));
    expect(Math.max(...jumps)).toBeLessThan(6);
  });
});

describe('the stage', () => {
  it('knows how large a step’s picture is on it, for the picture to be as sharp', () => {
    const film = new StageFilm(recordedStrip());
    const scale = film.pictureScale(STRIP.folds, size)!;
    expect(film.pictureScale(STRIP.folds, { width: 1200, height: 800 })).toBeCloseTo(2 * scale);
    expect(film.pictureScale(STRIP.turns, size)).toBeNull();
  });

  it('keeps the papers of the steps that are near, and what it made of them', () => {
    const diagram = recordedStrip();
    const film = new StageFilm(diagram);
    film.layersAt(stageStateOf({ folded: 1, apart: 1 }), size, () => true);
    const fold = diagram.steps[STRIP.folds]!.read.legs[0]!.paper!;
    const near = film.papersFor(new Set([STRIP.folds, STRIP.turns]));
    expect(near).toContain(fold);
    expect(near.length).toBeGreaterThan(2);
    expect(film.papersFor(new Set([STRIP.picture]))).toEqual([]);
  });
});

/** Where a paper's vertices are as it is drawn, at the moment nearest to that. */
function placesShown({ paper: shown }: StageLayer): number[] {
  const { paper, progress } = shown!;
  const count = 1.5 * paper.sheet.length;
  const moment = Math.round(progress * (paper.moments.length - 1));
  return [...paper.places.subarray(count * moment, count * (moment + 1))];
}
