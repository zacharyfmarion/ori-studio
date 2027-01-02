import { describe, expect, it } from 'vitest';
import type { Ends } from '../../fold/sequence/creaseStretches';
import { changedCreases, isLaterStep, laterStep, type ChangedCrease } from './changedCreases';
import type { CreaseRole, SheetCrease, StepPattern } from './stepPattern';

type Crease = [role: CreaseRole, x1: number, y1: number, x2: number, y2: number];

const BORDER: Crease[] = [
  ['edge', -0.5, -0.5, 0.5, -0.5],
  ['edge', 0.5, -0.5, 0.5, 0.5],
  ['edge', 0.5, 0.5, -0.5, 0.5],
  ['edge', -0.5, 0.5, -0.5, -0.5],
];

const pattern = (creases: Crease[], patch: Partial<StepPattern> = {}): StepPattern => ({
  creases: [...BORDER, ...creases].map(([role, x1, y1, x2, y2]): SheetCrease => ({
    from: { x: x1, y: y1 },
    to: { x: x2, y: y2 },
    role,
  })),
  width: 1,
  height: 1,
  unit: 100,
  rounding: 0,
  ...patch,
});

const say = (creases: readonly ChangedCrease[]) =>
  creases.map(({ letter, from, to }) =>
    [
      letter ?? 'flat',
      ...[from.x, from.y, to.x, to.y].map((v) => Math.round(v * 1000) / 1000),
    ].join(' ')
  );
/** What changes, in words. */
const change = (now: Crease[], next: Crease[], patch?: Partial<StepPattern>) => {
  const found = changedCreases(pattern(now), pattern(next, patch));
  return (
    found && {
      folds: say(found.folds),
      turned: say(found.turned),
      creases: say(found.creases),
    }
  );
};

const ACROSS: Crease = ['valley', -0.5, 0, 0.5, 0];

describe('what a next pattern changes', () => {
  it('is nothing between the same creases, however each cuts them up and whichever way it draws them', () => {
    const same = { folds: [], turned: [], creases: [] };
    expect(change([ACROSS], [ACROSS])).toEqual(same);
    const pieces: Crease[] = [
      ['valley', 0.5, 0, 0.1, 0],
      ['valley', -0.5, 0, 0.1, 0],
    ];
    expect(change([ACROSS], pieces)).toEqual(same);
    expect(change(pieces, [ACROSS])).toEqual(same);
  });

  it('is a fold where there was no crease, or one lying flat', () => {
    expect(change([], [ACROSS])).toMatchObject({ folds: ['valley -0.5 0 0.5 0'], turned: [] });
    expect(change([['flat', -0.5, 0, 0.5, 0]], [ACROSS])).toMatchObject({
      folds: ['valley -0.5 0 0.5 0'],
      creases: [],
    });
  });

  it('is only the stretch of a crease that is new', () => {
    const half: Crease = ['valley', -0.5, 0, -0.1, 0];
    expect(change([half], [ACROSS])!.folds).toEqual(['valley -0.1 0 0.5 0']);
  });

  it('tells a fold that turns the other way from a new one', () => {
    const over: Crease = ['mountain', -0.5, 0, 0.5, 0];
    expect(change([ACROSS], [over])).toEqual({
      folds: [],
      turned: ['mountain -0.5 0 0.5 0'],
      creases: [],
    });
    // The stretch it adds past it is new; what it had turns.
    expect(change([['valley', -0.5, 0, 0, 0]], [over])).toEqual({
      folds: ['mountain 0 0 0.5 0'],
      turned: ['mountain -0.5 0 0 0'],
      creases: [],
    });
  });

  it('is a crease left lying flat only where the paper had none, its edge among them', () => {
    const flat: Crease = ['flat', 0, -0.5, 0, 0.5];
    expect(change([], [flat])).toEqual({ folds: [], turned: [], creases: ['flat 0 -0.5 0 0.5'] });
    expect(change([['valley', 0, -0.5, 0, 0.5]], [flat])).toMatchObject({ creases: [] });
    expect(change([], [['flat', -0.5, -0.5, 0.5, -0.5]])).toMatchObject({ creases: [] });
  });

  it('is nothing for a fold that opens or a crease that goes', () => {
    expect(change([ACROSS, ['flat', 0, -0.5, 0, 0.5]], [])).toEqual({
      folds: [],
      turned: [],
      creases: [],
    });
  });

  it('takes creases a hair apart as one, and two drawings each rounded for as much as they are', () => {
    const near: Crease = ['valley', -0.5, 0.0009, 0.5, -0.0009];
    expect(change([ACROSS], [near])!.folds).toEqual([]);
    const off: Crease = ['valley', -0.5, 0.0016, 0.5, 0.0016];
    expect(change([ACROSS], [off])!.folds).toHaveLength(1);
    expect(change([ACROSS], [off], { rounding: 7e-4 })!.folds).toEqual([]);
  });

  it('is unknown on a sheet of another shape', () => {
    expect(change([], [ACROSS], { height: 0.5 })).toBeNull();
  });

  describe('of another design', () => {
    const rows = (role: CreaseRole, ...at: number[]): Crease[] =>
      at.map((y) => [role, -0.5, y, 0.5, y]);
    const columns = (role: CreaseRole, ...at: number[]): Crease[] =>
      at.map((x) => [role, x, -0.5, x, 0.5]);

    it('is unknown when most of four folds or more are gone from it', () => {
      const now = rows('valley', -0.3, -0.1, 0.1, 0.3);
      expect(change(now, columns('valley', -0.3, 0.3))).toBeNull();
      expect(change(now, [...rows('valley', -0.3), ...columns('valley', 0)])).toBeNull();
      // Half of them there still, or all of them unfolded: the same paper, further on.
      expect(change(now, [...rows('valley', -0.3, 0.3), ...columns('valley', 0)])).not.toBeNull();
      expect(
        change(now, [...rows('flat', -0.3, -0.1, 0.1, 0.3), ...columns('valley', 0)])
      ).not.toBeNull();
    });

    it('is never said of a fold or two, however many pieces they are drawn in', () => {
      const pieces: Crease[] = [
        ['valley', -0.5, 0, -0.3, 0],
        ['valley', -0.3, 0, -0.1, 0],
        ['valley', -0.1, 0, 0.2, 0],
        ['valley', 0.2, 0, 0.5, 0],
      ];
      expect(change(pieces, columns('valley', 0))!.folds).toHaveLength(1);
    });
  });
});

describe('a next pattern drawn turned round', () => {
  const upright = (x: number): Crease => ['valley', x, -0.5, x, 0.5];
  const DESIGN = [-0.4, -0.25, 0.1, 0.3].map(upright);
  /** Turned by quarters about the middle, as a whole sheet is. */
  const turned = (creases: Crease[], quarters: number): Crease[] =>
    quarters === 0
      ? creases
      : turned(
          creases.map(([role, x1, y1, x2, y2]): Crease => [role, -y1, x1, -y2, x2]),
          quarters - 1
        );

  it('is a later step of the same paper, with a fold more or without', () => {
    for (const quarters of [0, 1, 2, 3]) {
      const next = pattern(turned([...DESIGN, ACROSS], quarters));
      expect(isLaterStep(pattern(DESIGN), next), `${quarters} quarters`).toBe(true);
    }
    expect(isLaterStep(pattern(DESIGN), pattern([-0.35, -0.1, 0.2, 0.45].map(upright)))).toBe(
      false
    );
  });

  it('is so on a sheet that is longer one way, which lies the other way then', () => {
    const [wide, tall] = [{ height: 0.6 }, { width: 0.6 }];
    expect(isLaterStep(pattern([], wide), pattern([], tall))).toBe(true);
    expect(isLaterStep(pattern([], wide), pattern([], { width: 0.7 }))).toBe(false);
  });

  it('is laid as the paper is: as it is drawn, unless only a turned copy has its creases', () => {
    const near = (ends: Ends) =>
      [ends.from.x, ends.from.y, ends.to.x, ends.to.y].map((at) => +at.toFixed(6) + 0);
    const folded = (now: Crease[], next: Crease[]) =>
      laterStep(pattern(now), pattern(next))!.change.folds.map(near);
    for (const quarters of [0, 1, 2, 3]) {
      const copy = pattern(turned([...DESIGN, ACROSS], quarters));
      const later = laterStep(pattern(DESIGN), copy)!;
      expect(later.change.folds.map(near), `${quarters} quarters`).toEqual([ACROSS.slice(1)]);
      expect(near(later.pattern.creases.at(-1)!)).toEqual(ACROSS.slice(1));
      // It says where a crease is in the copy, too.
      expect(near(later.asDrawn(later.change.folds[0]!))).toEqual(near(copy.creases.at(-1)!));
    }
    // A few folds can have been opened again, and made the other way.
    const few = [upright(-0.4), upright(0.1)];
    expect(folded(few, turned(few, 2))).toEqual(turned(few, 2).map((crease) => crease.slice(1)));
    // As it is drawn, where it has all the creases that way, though turned it would have them too.
    const both = [-0.4, -0.2, 0.2, 0.4].map(upright);
    expect(folded(both, [...both, upright(-0.3)])).toEqual([upright(-0.3).slice(1)]);
    expect(laterStep(pattern(DESIGN), pattern([-0.35, -0.1, 0.2, 0.45].map(upright)))).toBeNull();
  });
});
