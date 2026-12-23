import { describe, expect, it } from 'vitest';
import type { TurnKind } from '../../lib/steps/turn';
import type { DiagramCpRender } from '../document/diagramDocument';
import { cpStep, scenePicture } from '../document/diagramSteps.fixtures';
import {
  bookFold,
  mirrored,
  movedFaces,
  page,
  posed,
  storedFaces,
  turned,
  unfolded,
  type Face,
  type Point,
} from './flatPaper.testSupport';
import {
  carriedFlatPose,
  carriedFlatPoseFrom,
  flatPageOf,
  foldOfPage,
  pageOfFold,
  pagePoseWithCards,
  sameFlatPose,
  type PagePose,
  type PaperMap,
} from './poseCarry';

const VERTICAL: TurnKind = { kind: 'turn-over', axis: 'vertical' };
const HORIZONTAL: TurnKind = { kind: 'turn-over', axis: 'horizontal' };
const QUARTER_CW: TurnKind = { kind: 'rotate', rotate: { amount: 'quarter', direction: 'cw' } };
const EIGHTH_CCW: TurnKind = { kind: 'rotate', rotate: { amount: 'eighth', direction: 'ccw' } };
const EXACT_CCW: TurnKind = {
  kind: 'rotate',
  rotate: { amount: 'degrees', degrees: 33.333, direction: 'ccw' },
};

const SIDES = ['front', 'back'] as const;
const TURNS = [0, 30, 112.5, 359.99];

/** The largest difference between two pages' face maps; infinite when one maps a face the other does not. */
function mapsApart(a: PaperMap, b: PaperMap): number {
  let most = 0;
  a.faces.forEach((face, i) => {
    const other = b.faces[i]!.map;
    if (!face.map || !other) {
      if (face.map !== other) most = Infinity;
      return;
    }
    for (const r of [0, 1]) {
      for (const c of [0, 1]) most = Math.max(most, Math.abs(face.map[r]![c]! - other[r]![c]!));
    }
  });
  return most;
}

/** The fold a step shows at `side` and `degrees`: its page with that turn taken off, as a view is carried onto it. */
const foldShown = (faces: Face[], side: 'front' | 'back', degrees: number): PaperMap =>
  foldOfPage(page(faces, posed(side, degrees)), degrees);

/** The carry from a page posed at `side` and `degrees`, through `cards`, onto `fold` held on `held`. */
const carryFrom = (
  faces: Face[],
  side: 'front' | 'back',
  degrees: number,
  fold: PaperMap,
  held: 'front' | 'back',
  cards: TurnKind[] = []
) =>
  carriedFlatPoseFrom(
    { page: page(faces, posed(side, degrees)), turns: cards },
    degrees,
    fold,
    held
  );

describe('foldOfPage and pageOfFold', () => {
  it('take a page’s turn off and put it back, on either side', () => {
    for (const side of SIDES) {
      for (const degrees of TURNS) {
        const shown = page(bookFold('left'), posed(side, degrees));
        const fold = foldOfPage(shown, degrees);
        expect(mapsApart(fold, page(bookFold('left'), posed(side, 0)))).toBeLessThan(1e-12);
        expect(mapsApart(pageOfFold(fold, degrees), shown)).toBeLessThan(1e-12);
        expect(fold.faces.map(({ ring }) => ring)).toEqual(shown.faces.map(({ ring }) => ring));
        expect([fold.width, fold.height]).toEqual([shown.width, shown.height]);
      }
    }
  });

  it('turn each face’s map clockwise on the page (y down), and leave a face with none', () => {
    const fold: PaperMap = {
      faces: [
        {
          ring: [],
          map: [
            [1, 0],
            [0, 1],
          ],
        },
        { ring: [], map: null },
      ],
      width: 1,
      height: 1,
    };
    const [first, second] = pageOfFold(fold, 90).faces;
    expect(first!.map!.flat().map((value) => Math.round(value))).toEqual([0, -1, 1, 0]);
    expect(second!.map).toBeNull();
  });
});

describe('sameFlatPose', () => {
  it('is one side and turns within 0.005°, read round 360°', () => {
    expect(
      sameFlatPose({ side: 'front', rotationDeg: 30 }, { side: 'front', rotationDeg: 30 })
    ).toBe(true);
    expect(
      sameFlatPose({ side: 'back', rotationDeg: 0 }, { side: 'back', rotationDeg: 359.996 })
    ).toBe(true);
    expect(
      sameFlatPose({ side: 'front', rotationDeg: 0 }, { side: 'front', rotationDeg: 0.006 })
    ).toBe(false);
    expect(
      sameFlatPose({ side: 'front', rotationDeg: 30 }, { side: 'back', rotationDeg: 30 })
    ).toBe(false);
  });
});

describe('pagePoseWithCards', () => {
  type M2 = [number, number, number, number];
  const times = (a: M2, b: M2): M2 => [
    a[0] * b[0] + a[1] * b[2],
    a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2],
    a[2] * b[1] + a[3] * b[3],
  ];
  const turn = (degrees: number): M2 => {
    const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
    return [c, -s, s, c];
  };
  /** A pose's page matrix: R(degrees) clockwise (y down), after the mirror x ↦ −x. */
  const matrixOf = ({ mirrored: flipped, degrees }: PagePose): M2 =>
    times(turn(degrees), flipped ? [-1, 0, 0, 1] : [1, 0, 0, 1]);
  /** What a card does to the page, as a reader turns the model. */
  const cardMatrix = (card: TurnKind): M2 => {
    if (card.kind === 'turn-over') return card.axis === 'vertical' ? [-1, 0, 0, 1] : [1, 0, 0, -1];
    const amount =
      card.rotate.amount === 'degrees'
        ? card.rotate.degrees
        : { eighth: 45, quarter: 90, half: 180 }[card.rotate.amount];
    return turn(card.rotate.direction === 'cw' ? amount : -amount);
  };

  it('is each card’s matrix after the pose’s, in order', () => {
    const cardSets: TurnKind[][] = [
      [VERTICAL],
      [HORIZONTAL],
      [QUARTER_CW],
      [EIGHTH_CCW],
      [EXACT_CCW],
      [VERTICAL, QUARTER_CW, HORIZONTAL, EXACT_CCW],
    ];
    for (const flipped of [false, true]) {
      for (const degrees of [...TURNS, 33.333]) {
        const pose = { mirrored: flipped, degrees };
        for (const cards of cardSets) {
          const expected = cards.reduce((m, card) => times(cardMatrix(card), m), matrixOf(pose));
          const got = matrixOf(pagePoseWithCards(pose, cards));
          got.forEach((value, k) => expect(value).toBeCloseTo(expected[k]!, 12));
        }
      }
    }
  });

  it('adds turns in exact degrees, unwrapped', () => {
    expect(pagePoseWithCards({ mirrored: false, degrees: 33.333 }, [QUARTER_CW])).toEqual({
      mirrored: false,
      degrees: 123.333,
    });
    expect(pagePoseWithCards({ mirrored: false, degrees: 33.333 }, [EXACT_CCW])).toEqual({
      mirrored: false,
      degrees: 0,
    });
    expect(pagePoseWithCards({ mirrored: true, degrees: 350 }, [QUARTER_CW])).toEqual({
      mirrored: true,
      degrees: 440,
    });
    expect(pagePoseWithCards({ mirrored: false, degrees: 30 }, [VERTICAL])).toEqual({
      mirrored: true,
      degrees: -30,
    });
    expect(pagePoseWithCards({ mirrored: false, degrees: 30 }, [HORIZONTAL])).toEqual({
      mirrored: true,
      degrees: 150,
    });
    expect(pagePoseWithCards({ mirrored: true, degrees: 12.5 }, [])).toEqual({
      mirrored: true,
      degrees: 12.5,
    });
  });
});

describe('carriedFlatPoseFrom', () => {
  it('copies the source’s pose exactly where the paper did not move, front and back', () => {
    for (const side of SIDES) {
      for (const degrees of [...TURNS, 33.333]) {
        // The target shows its fold its own way: the carry depends on its fold alone.
        for (const [held, own] of [
          ['front', 0],
          ['back', 200],
        ] as const) {
          const fold = foldShown(bookFold('left'), held, own);
          expect(carryFrom(bookFold('left'), side, degrees, fold, held)).toEqual({
            status: 'carried',
            side,
            rotationDeg: degrees,
            kept: 1,
          });
        }
      }
    }
    // The vote alone keeps a hundredth.
    const fold = foldShown(bookFold('left'), 'front', 0);
    const source = { page: page(bookFold('left'), turned(33.333)), turns: [] };
    expect(carriedFlatPose(source, fold, 'front')).toMatchObject({ rotationDeg: 33.33 });
  });

  it('applies the cards in exact degrees, kept to a thousandth', () => {
    const fold = foldShown(bookFold('left'), 'front', 0);
    const carry = (cards: TurnKind[]) =>
      carryFrom(bookFold('left'), 'front', 33.333, fold, 'front', cards);
    expect(carry([QUARTER_CW])).toMatchObject({ side: 'front', rotationDeg: 123.333 });
    expect(carry([EXACT_CCW])).toMatchObject({ side: 'front', rotationDeg: 0 });
    expect(carry([VERTICAL])).toMatchObject({ side: 'back', rotationDeg: 326.667 });
    expect(carry([HORIZONTAL])).toMatchObject({ side: 'back', rotationDeg: 146.667 });
    expect(carry([EIGHTH_CCW, VERTICAL])).toMatchObject({ side: 'back', rotationDeg: 11.667 });
  });

  it('turns the view over when the target holds the other half, exactly', () => {
    // Held from the right half, the front pass shows the other side of the folded model.
    const fold = foldShown(bookFold('right'), 'front', 0);
    expect(carryFrom(bookFold('left'), 'front', 33.333, fold, 'front')).toEqual({
      status: 'carried',
      side: 'back',
      rotationDeg: 33.333,
      kept: 1,
    });
  });

  it('carries a Fold turn-over kept in the next state’s fold: 30° on the front is 330° on the front', () => {
    // Fold's Turn Over turns the state's own fold over; the card between says the same.
    const fold = foldShown(movedFaces(bookFold('left'), mirrored), 'front', 0);
    expect(carryFrom(bookFold('left'), 'front', 30, fold, 'front', [VERTICAL])).toEqual({
      status: 'carried',
      side: 'front',
      rotationDeg: 330,
      kept: 1,
    });
    expect(carryFrom(bookFold('left'), 'front', 33.333, fold, 'front', [VERTICAL])).toMatchObject({
      side: 'front',
      rotationDeg: 326.667,
    });
  });

  it('carries a move of an eighth of a turn’s multiple exactly, and any other by the vote', () => {
    const eighth = foldShown(movedFaces(bookFold('left'), turned(45)), 'front', 0);
    expect(carryFrom(bookFold('left'), 'front', 33.333, eighth, 'front')).toMatchObject({
      side: 'front',
      rotationDeg: 348.333,
    });
    const other = foldShown(movedFaces(bookFold('left'), turned(30)), 'front', 0);
    const source = { page: page(bookFold('left'), turned(33.333)), turns: [] };
    expect(carryFrom(bookFold('left'), 'front', 33.333, other, 'front')).toEqual(
      carriedFlatPose(source, other, 'front')
    );
    expect(carriedFlatPose(source, other, 'front')).toMatchObject({ rotationDeg: 3.33 });
  });

  it('keeps the paper most of the paper agrees on, and says its share', () => {
    const fold = foldShown(unfolded(), 'front', 0);
    expect(carryFrom(bookFold('left'), 'front', 30, fold, 'front')).toEqual({
      status: 'carried',
      side: 'front',
      rotationDeg: 30,
      kept: 0.5,
    });
  });

  it('carries nothing between papers of two sizes', () => {
    const big = bookFold('left').map((face) => ({
      ...face,
      paper: face.paper.map(([x, y]): Point => [x * 2, y * 2]),
    }));
    expect(carryFrom(bookFold('left'), 'front', 30, foldShown(big, 'front', 0), 'front')).toEqual({
      status: 'not-carried',
      why: 'paper-size',
      kept: 0,
    });
  });
});

describe('flatPageOf', () => {
  const FLAT: DiagramCpRender = {
    mode: 'folded-flat',
    side: 'front',
    rotationDeg: 30,
    foldCase: 1,
  };

  it('reads each stored picture’s page once', () => {
    const step = cpStep('a', FLAT, {
      ...scenePicture('scene-a'),
      paperFaces: JSON.stringify(storedFaces(bookFold('left'), turned(30))),
    });
    const first = flatPageOf(step);
    expect(typeof first).toBe('object');
    expect(flatPageOf(step)).toBe(first);
    expect(flatPageOf({ ...step })).toBe(first);
    // A new picture is read anew, to the same page.
    const again = flatPageOf({ ...step, picture: { ...step.picture! } });
    expect(again).not.toBe(first);
    expect(again).toEqual(first);
  });

  it('remembers a picture that keeps no faces as such', () => {
    const step = cpStep('b', FLAT, scenePicture('scene-b'));
    expect(flatPageOf(step)).toBe('no-faces');
    expect(flatPageOf(step)).toBe('no-faces');
    expect(flatPageOf(cpStep('c'))).toBe('not-flat');
  });
});
