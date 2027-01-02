import { describe, expect, it } from 'vitest';
import type { SpreadKeep } from '../../cp-workspace/folded/foldedLayerSpread';
import {
  DEFAULT_CONNECTED_SPREAD,
  SPREAD_AMOUNT_RANGE,
} from '../../cp-workspace/folded/layerSpreadSettings';
import type { FoldMovingPaper } from '../../fold/engine/foldEngineMotionWire';
import { atRest, flapOver, foldedStrip } from '../../fold/video/foldMovingPaper.testSupport';
import { FRONT, legOf, poseOf, windowOf } from '../../fold/video/foldVideoPaper.fixtures';
import { wayOf } from './layerWays';
import { AUTHORS_VIEW, turnedBy } from './playerView';
import type {
  RecordedDiagram,
  RecordedLayers,
  RecordedSpread,
  RecordedStep,
} from './recordedDiagram';
import {
  drawingOf,
  flapLayers,
  lineAt,
  NO_SPREAD,
  recordedOf,
  recordedStrip,
  stageStateOf,
  stepOf,
  STRIP,
} from './recordedDiagram.testSupport';
import { StageFilm, type OpenedSteps, type StageLayer, type StageState } from './stageFilm';
import { boxOf } from './stageRoom';

const size = { width: 600, height: 400 };
const TURNED = turnedBy(AUTHORS_VIEW, 0.6, 0.2);

function shownBy(diagram: RecordedDiagram, hasPictures = true) {
  const film = new StageFilm(diagram);
  return (state: Partial<StageState> = {}) =>
    film.layersAt(stageStateOf(state), size, () => hasPictures);
}

/** The strip with something else about some of its steps. */
function stripWith(
  changes: Readonly<Record<number, (step: RecordedStep) => Partial<RecordedStep>>>
): RecordedDiagram {
  const strip = recordedStrip();
  const steps = strip.steps.map((step, k) => ({ ...step, ...changes[k]?.(step) }));
  return { ...strip, steps };
}

/** The strip's steps, the first with its author's own picture of the paper, which can have an arrow beside that. */
const drawnStrip = (right = 1) =>
  stripWith({
    [STRIP.folds]: () => ({ drawing: drawingOf([lineAt(0.6)], { paper: '<svg/>', right }) }),
  });

/** The reader has the layers of these steps, and of no other, this far apart: the deep ones show on the right. */
const opened = (apart: number, ...steps: readonly number[]): OpenedSteps =>
  new Map(steps.map((step) => [step, { way: { kind: 'depth', pad: [1, 0] }, apart }]));

const only = (layers: readonly StageLayer[]) => {
  expect(layers).toHaveLength(1);
  return layers[0]!;
};
/** Copies change as they are opened: what one has now. */
const placesNow = ({ places }: FoldMovingPaper) => [...places];
/** Where each corner of a paper is on the stage: how far right, and how far down. */
const cornersOn = (layer: StageLayer) => {
  const places = placesShown(layer);
  return Array.from({ length: places.length / 3 }, (_, v) => {
    const { left, top } = boxOf(layer.paper!.shot, places.slice(3 * v, 3 * v + 3));
    return [left, top] as const;
  });
};
/** The farthest that any corner goes at once on the way from the end of a step to the start of the next. */
const mostAtOnce = (at: ReturnType<typeof shownBy>, early: number, state: Partial<StageState>) => {
  const passes = Array.from({ length: 201 }, (_, k): Partial<StageState> => {
    return { step: early + 1, pass: { kind: 'joins', early, share: k / 200 } };
  });
  // Each as it is asked for: it is the same copy of the paper, which changes with the next.
  const way = [{ step: early, folded: 1 }, ...passes, { step: early + 1 }].map((one) =>
    cornersOn(at({ ...state, ...one })[0]!)
  );
  const jumps = way
    .slice(1)
    .flatMap((corners, k) =>
      corners.map(([x, y], v) => Math.hypot(x - way[k]![v]![0], y - way[k]![v]![1]))
    );
  return Math.max(...jumps);
};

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
    expect(placesAt({})).not.toEqual(placesAt({ opened: opened(0, STRIP.stands) }));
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

  it('has no marks beside a model that stands out of their plane, but from where that was drawn', () => {
    const standing = (angle: number) => {
      const paper = foldedStrip({
        columns: [0, 0.6, 1],
        folds: [[angle, 180]],
        start: angle === 0 ? [[0, 1]] : [[0], [1]],
        goal: [[0], [1]],
      });
      return shownBy(
        stripWith({
          [STRIP.folds]: ({ read }) => ({
            read: { ...read, opening: undefined, legs: [legOf({ paper })] },
          }),
        })
      );
    };
    /** How much of its marks shows, as its layers are laid over each other. */
    const marksFrom = (angle: number, view: StageState['view']) =>
      standing(angle)({ view }).reduce(
        (shown, { share, marks }) => shown * (1 - share) + marks.length * share,
        0
      );
    const closer = { ...AUTHORS_VIEW, zoom: 3, x: 40 };
    const near = turnedBy(AUTHORS_VIEW, 0.02, 0);
    const views = [AUTHORS_VIEW, closer, near, turnedBy(AUTHORS_VIEW, 0.07, 0), TURNED];
    expect(views.map((view) => marksFrom(0, view))).toEqual([1, 1, 1, 1, 1]);
    const shown = views.map((view) => marksFrom(90, view));
    expect(shown).toEqual([1, 1, expect.any(Number), 0, 0]);
    expect(shown[2]).toBeGreaterThan(0.5);
    expect(shown[2]).toBeLessThan(0.95);
  });

  it('has layers that lie over each other apart in depth', () => {
    const at = shownBy(recordedStrip());
    const highest = (state: Partial<StageState>) => {
      const places = placesNow(only(at({ folded: 1, ...state })).paper!.paper);
      return Math.max(...places.filter((_, k) => k % 3 === 2));
    };
    const apart = { opened: opened(1, STRIP.folds) };
    expect(highest({ ...apart, view: TURNED })).toBeGreaterThan(2 * highest(apart));
  });
});

describe('layers that a reader opens', () => {
  /** Where its mark is, which is drawn on the strip's end: from behind, that is the deep one of its two layers. */
  const markOn = (layers: readonly StageLayer[]) => {
    const { left, top } = boxOf(only(layers).marks[0]!, [-0.3, 0.5, 0]);
    return [left, top];
  };
  /** The strip with two steps that have the same mark, in pictures that have the paper in two places; brought closer, or not. */
  const marked = (isClose: boolean) => {
    const drawing = drawingOf([lineAt(-0.3, 0.9)], { left: -1, right: 0 });
    const from =
      (x: number) =>
      ({ read }: RecordedStep) => {
        const window = isClose ? windowOf({ centre: [-0.3, 0.5] }) : null;
        return {
          read: { ...read, pose: { ...read.pose!, origin: [x, 0, 0] as const, window } },
          drawing,
        };
      };
    return stripWith({ [STRIP.stands]: from(0), [STRIP.jumps]: from(-0.3) });
  };

  it('take the marks on them along', () => {
    const at = shownBy(recordedStrip());
    const markAt = (apart: number) =>
      markOn(at({ step: STRIP.stands, opened: opened(apart, STRIP.stands) }));
    expect(markAt(0.8)[0]).toBeGreaterThan(markAt(0)[0]! + 5);
  });

  it('are those of one step, and no other', () => {
    const film = new StageFilm(recordedStrip());
    const layersOf = (step: number, open: OpenedSteps) =>
      film.layersIn(stageStateOf({ step, folded: 0, opened: open }))!;
    const own = opened(1, STRIP.stands);
    expect(layersOf(STRIP.stands, own).apart).toBe(1);
    const { way, apart } = layersOf(STRIP.jumps, own);
    expect({ way, apart }).toMatchObject({
      way: layersOf(STRIP.jumps, new Map()).way,
      apart: layersOf(STRIP.jumps, new Map()).apart,
    });
  });

  it('open round what the marks are on where the step is brought closer', () => {
    const at = shownBy(marked(true));
    const shownAt = (apart: number) =>
      at({ step: STRIP.stands, opened: opened(apart, STRIP.stands) });
    const [flat, open] = [shownAt(0), shownAt(1)];
    expect(markOn(open)).toEqual(markOn(flat).map((place) => expect.closeTo(place, 3)));
    // The other layer is the one that goes.
    const [was, is] = [flat, open].map((layers) => cornersOn(only(layers))[0]![0]);
    expect(is).toBeLessThan(was! - 5);
  });

  it.each([
    ['as a whole', false],
    ['brought closer', true],
  ])(
    'are as they are, and the marks on them, from wherever one comes to them: %s',
    (_, isClose) => {
      const open = opened(1, STRIP.turns, STRIP.stands, STRIP.jumps);
      const see = (layers: readonly StageLayer[]) => [
        ...cornersOn(only(layers)).flat(),
        ...markOn(layers),
      ];
      for (const step of [STRIP.stands, STRIP.jumps]) {
        const straight = see(shownBy(marked(isClose))({ step, opened: open }));
        for (const early of [step - 1, step]) {
          const at = shownBy(marked(isClose));
          for (let k = 0; early < STRIP.jumps && k <= 20; k += 1)
            at({ step, opened: open, pass: { kind: 'joins', early, share: k / 20 } });
          expect(see(at({ step, opened: open }))).toEqual(
            straight.map((place) => expect.closeTo(place, 3))
          );
        }
      }
    }
  );

  it('leave the author’s picture for the paper itself, where there is something to open', () => {
    const at = shownBy(drawnStrip());
    // The sheet has one layer: the picture of it is as good as ever.
    expect(only(at({ opened: opened(0.5, STRIP.folds) })).picture).not.toBeNull();
    const drawn = stripWith({
      [STRIP.stands]: ({ drawing }) => ({ drawing: { ...drawing!, paper: '<svg/>' } }),
    });
    const stands = { step: STRIP.stands, opened: opened(0.5, STRIP.stands) };
    expect(only(shownBy(drawn)(stands)).picture).toBeNull();
  });

  it('close as the paper moves, and are open again once it lies still', () => {
    const at = shownBy(recordedStrip());
    /** How far the strip's own end, which is under the other, is from where it lies. */
    const openAt = (folded: number) =>
      placesShown(only(at({ folded, opened: opened(1, STRIP.folds) })))[0]!;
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

  it('start each kind as the nearest picture before has it, or else as the app does', () => {
    const own = { kind: 'affine', amount: 0.1, keep: 'bottom', skew: 0.5, axisDeg: 25 } as const;
    const film = new StageFilm(
      stripWith({ [STRIP.stands]: ({ spread }) => ({ spread: { ...spread, own } }) })
    );
    const { amount, ...way } = own;
    const apart = amount / SPREAD_AMOUNT_RANGE.affine.max;
    for (const step of [STRIP.stands, STRIP.jumps])
      expect(film.startOf('affine', step)).toEqual({ way, apart });
    const first = film.startOf('affine', STRIP.turns);
    expect(first).toEqual({
      way: { kind: 'affine', keep: 'top', skew: 1, axisDeg: 81 },
      apart: expect.closeTo(0.03 / SPREAD_AMOUNT_RANGE.affine.max),
    });
    expect(film.startOf('depth', STRIP.jumps).way.kind).toBe('depth');
  });

  it('rise twice as far as they are set where Default is drawn in perspective, and straight up', () => {
    const own = DEFAULT_CONNECTED_SPREAD;
    const diagram = (lift: number) =>
      stripWith({
        [STRIP.stands]: ({ read, spread }) => ({
          read: { ...read, pose: { ...read.pose!, radius: 1 } },
          spread: { ...spread, own, lift },
        }),
      });
    const film = new StageFilm(diagram(2));
    const straightUp = { way: { kind: 'connected', pad: [0, 0] }, apart: expect.closeTo(0.07) };
    expect(film.layersIn(stageStateOf({ step: STRIP.stands }))).toMatchObject(straightUp);
    expect(film.startOf('connected', STRIP.stands)).toEqual(straightUp);
    // A later step goes on from what its author set, and not from what perspective made of it.
    expect(film.startOf('connected', STRIP.jumps)).toEqual({ ...straightUp, way: wayOf(own) });

    const highest = (lift: number, open?: OpenedSteps) => {
      const layers = shownBy(diagram(lift))({ step: STRIP.stands, ...(open && { opened: open }) });
      const places = placesShown(only(layers));
      return Math.max(...places.filter((_, k) => k % 3 === 2));
    };
    expect([1, 2].map((lift) => highest(lift))).toEqual([0.14, 0.28].map((z) => expect.closeTo(z)));
    // What the reader sets means as much there as what the author did.
    const further = new Map([
      [STRIP.stands, { ...film.startOf('connected', STRIP.stands), apart: 0.5 }],
    ]);
    expect(highest(2, further)).toBeCloseTo(2);
  });
});

describe('the layer that Affine keeps still', () => {
  const affine = (keep: SpreadKeep) => ({ kind: 'affine', keep, skew: 0, axisDeg: 0 }) as const;
  /** Before a turn of the model, on the card that says so as it starts and once it is done, and in the step after. */
  const ABOUT_A_TURN = [
    { step: STRIP.folds, folded: 1 },
    { step: STRIP.turns, folded: 0 },
    { step: STRIP.turns, folded: 1 },
    { step: STRIP.stands, folded: 0 },
  ];
  /** Which of the strip's two panels does not go anywhere as its layers open: its end, 1, is over the rest, 0. */
  const keptIn = (
    diagram: RecordedDiagram,
    keep: SpreadKeep | null,
    about: readonly Partial<StageState>[] = ABOUT_A_TURN
  ) =>
    about
      .map((state) => {
        const shown = (apart: number) => {
          const steps = diagram.steps.map(
            (_, step) => [step, { way: affine(keep!), apart }] as const
          );
          const opened: OpenedSteps = new Map(keep || apart === 0 ? steps : []);
          return placesShown(only(shownBy(diagram)({ ...state, opened })));
        };
        const [flat, open] = [shown(0), shown(0.5)];
        const stays = (line: number) => Math.abs(open[6 * line]! - flat[6 * line]!) < 1e-6;
        expect(stays(1)).toBe(true);
        return [0, 1].filter((panel) => stays(2 * panel));
      })
      .flat();
  const after = (spread: Partial<RecordedSpread>) =>
    stripWith({ [STRIP.stands]: ({ spread: has }) => ({ spread: { ...has, ...spread } }) });

  it.each([
    ['layers that lie as they are folded', null],
    ['layers that go by Depth', { kind: 'depth', amount: 0.05, toward: 'right' }],
    ['layers that go by Affine', { amount: 0.05, ...affine('bottom') }],
  ] as const)('is the same one all through a turn, before a step with %s', (_, own) => {
    expect(keptIn(after({ own }), 'top')).toEqual([1, 1, 1, 1]);
    expect(keptIn(after({ own }), 'bottom')).toEqual([0, 0, 0, 0]);
  });

  it('is the same one through two turns in a row', () => {
    const { steps } = after({ own: null });
    const again = STRIP.turns + 1;
    const diagram = recordedOf([
      ...steps.slice(0, again),
      steps[STRIP.turns]!,
      ...steps.slice(again),
    ]);
    const about = [0, 1].map((folded) => ({ step: again, folded }));
    expect(keptIn(diagram, 'top', about)).toEqual([1, 1]);
    expect(keptIn(diagram, 'bottom', about)).toEqual([0, 0]);
  });

  it('is the one that the next picture keeps, where the author opened them for that', () => {
    const own = (keep: SpreadKeep) => ({ amount: 0.05, ...affine(keep) });
    expect(keptIn(after({ own: own('top') }), null)).toEqual([1, 1, 1, 1]);
    expect(keptIn(after({ own: own('bottom') }), null)).toEqual([0, 0, 0, 0]);
  });

  it('is one that is on top now, and not the one that was before the step was folded', () => {
    // Before it, the sheet has one layer, and its author’s picture keeps the larger part of that.
    const own = { amount: 0.05, ...affine('top') };
    const held = { keep: 'top', at: [0.2, 0.5] } as const;
    const diagram = stripWith({
      [STRIP.folds]: ({ spread }) => ({ spread: { ...spread, own, held } }),
      [STRIP.stands]: ({ spread }) => ({ spread: { ...spread, own: null } }),
    });
    expect(keptIn(diagram, 'top')).toEqual([1, 1, 1, 1]);
  });

  it('goes by the front of what is in the picture, which can be the paper’s back', () => {
    // As one that was folded anew from a crease pattern, and is seen from in front.
    const anew = after({ own: null, isFront: true });
    expect(keptIn(anew, 'top')).toEqual([1, 1, 1, 0]);
    expect(keptIn(anew, 'bottom')).toEqual([0, 0, 0, 1]);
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

  it.each([
    ['its author', []],
    ['their reader, both of them', [STRIP.folds, STRIP.turns, STRIP.stands, STRIP.jumps]],
    ['their reader, one and not the next', [STRIP.folds, STRIP.stands]],
    ['their reader, the next and not the one', [STRIP.turns, STRIP.jumps]],
  ])('takes the layers from how the one has them to how the next does: as %s', (_, steps) => {
    const own = { kind: 'depth', amount: 0.3, toward: 'left' } as const;
    const at = shownBy(
      stripWith({ [STRIP.jumps]: ({ spread }) => ({ spread: { ...spread, own } }) })
    );
    for (const early of [STRIP.folds, STRIP.turns, STRIP.stands])
      expect(mostAtOnce(at, early, { opened: opened(1, ...steps) })).toBeLessThan(4);
  });

  it('moves nothing where both have the same layer hold still, on paper that the next has creased further', () => {
    const creased = foldedStrip({
      columns: [0, 0.3, 0.6, 1],
      folds: [
        [0, 0],
        [0, 180],
      ],
      start: [[0, 1, 2]],
      goal: [[0, 1], [2]],
    });
    const perLine = (...values: number[]) => Float32Array.from(values.flatMap((v) => [v, v]));
    const layers: RecordedLayers = {
      up: 1,
      lift: null,
      // The end that is folded over is the third of its panels, and the second of the other's.
      holds: { top: 2, bottom: 0 },
      deep: [perLine(1, 1, 0.5, 0), perLine(0, 0, 0.5, 1)],
    };
    const stands = (paper: FoldMovingPaper, before: RecordedLayers) =>
      stepOf(
        {
          opening: { view: FRONT, paper: atRest(paper) },
          legs: [legOf()],
          words: '',
          pose: poseOf(),
        },
        {
          spread: {
            ...NO_SPREAD,
            own: { kind: 'affine', amount: 0.3, keep: 'top', skew: 0, axisDeg: 0 },
            before,
          },
        }
      );
    const at = shownBy(recordedOf([stands(flapOver(), flapLayers()), stands(creased, layers)]));
    const sidesAt = (share: number) => {
      const { paper } = at({ step: 1, pass: { kind: 'joins', early: 0, share } })[0]!;
      const { left, right } = boxOf(paper!.shot, paper!.paper.places);
      return [left, right];
    };
    for (const share of [0.25, 0.49, 0.51, 0.75, 1])
      expect(sidesAt(share)).toEqual(sidesAt(0).map((side) => expect.closeTo(side, 2)));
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
    expect(mostAtOnce(at, STRIP.turns, { covered })).toBeLessThan(4);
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
    film.layersAt(stageStateOf({ folded: 1, opened: opened(1, 0) }), size, () => true);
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
