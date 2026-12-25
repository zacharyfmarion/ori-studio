import { describe, expect, it } from 'vitest';
import type {
  PaperItem,
  PaperLineItem,
  PaperLineWhole,
  PaperScene,
  ScenePoint,
} from './paperScene';
import { face, line, sceneOf } from './paperScene.fixtures';
import { figureDrawsLine } from './paperSvg';
import {
  creaseJoins,
  isAuxLine,
  joinedCreases,
  runAlong,
  sceneCutTo,
  wholeCreases,
  withCreasesStated,
  withWholeCreases,
  type CreaseStretch,
} from './wholeCreases';

/** A sheet 1000 px across: the shortest crease drawn is 7.5 px long. */
const SHEET = 1000;
const NEITHER: [boolean, boolean] = [false, false];
const BOTH: [boolean, boolean] = [true, true];

/** A stretch of an aux crease on face 0, `onBoundary` its ends on the outline. */
function aux(
  a: ScenePoint,
  b: ScenePoint,
  onBoundary: [boolean, boolean] = NEITHER,
  options: Partial<PaperLineItem> = {}
): PaperLineItem {
  return line('aux', a, b, { onBoundary, face: 0, ...options });
}

const auxLines = (scene: PaperScene) => withWholeCreases(scene).items.filter(isAuxLine);
/** Per aux line of a scene, the crease the painters take it to be of. */
const creases = (scene: PaperScene) => auxLines(scene).map((item) => item.whole!);
const length = ({ a, b }: Pick<PaperLineWhole, 'a' | 'b'>) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const lengths = (scene: PaperScene) =>
  creases(scene).map((crease) => Math.round(length(crease) * 1e6) / 1e6);
/** Per aux line, whether a figure with no gap at its crease ends draws it. */
const drawn = (scene: PaperScene) =>
  auxLines(scene).map((item) => figureDrawsLine(item, 0, scene.sheet));

describe('withWholeCreases', () => {
  it('puts a crease cut in pieces back together, laid along each piece', () => {
    const scene = sceneOf(
      [
        aux([0, 10], [40, 10], [true, false]),
        // Cut the other way round.
        aux([60, 10], [40, 10]),
        aux([60, 10], [100, 10], [false, true]),
      ],
      SHEET
    );
    const whole = { a: [0, 10], b: [100, 10], onBoundary: BOTH };
    expect(creases(scene)).toEqual([whole, { a: [100, 10], b: [0, 10], onBoundary: BOTH }, whole]);
  });

  it('takes the part on each side of a fold for a crease of its own', () => {
    const scene = sceneOf(
      [aux([0, 10], [50, 10], BOTH), aux([50, 10], [56, 10], BOTH, { face: 1 })],
      SHEET
    );
    expect(lengths(scene)).toEqual([50, 6]);
    expect(drawn(scene)).toEqual([true, false]);
  });

  it('runs straight on through a crossing, and ends where only another crease passes', () => {
    const scene = sceneOf(
      [
        // Two creases that cross at (50, 50), one 100 long and one 6.
        aux([0, 50], [50, 50], [true, false]),
        aux([50, 50], [100, 50], [false, true]),
        aux([50, 47], [50, 50]),
        aux([50, 50], [50, 53]),
        // One 5 long that stops on the first.
        aux([80, 55], [80, 50]),
      ],
      SHEET
    );
    expect(lengths(scene)).toEqual([100, 100, 6, 6, 5]);
    expect(drawn(scene)).toEqual([true, true, false, false, false]);
  });

  it('runs on into the next face over a crease left flat between them', () => {
    const scene = sceneOf(
      [aux([0, 10], [4, 10], [true, false]), aux([4, 10], [9, 10], [false, true], { face: 1 })],
      SHEET
    );
    expect(lengths(scene)).toEqual([9, 9]);
  });

  it('keeps to its own layer where another’s crease meets it at the same place', () => {
    const scene = sceneOf(
      [
        aux([0, 10], [50, 10], [true, false]),
        aux([50, 10], [80, 10], [false, true]),
        aux([50, 10], [400, 10], [false, true], { face: 1 }),
      ],
      SHEET
    );
    expect(lengths(scene).slice(0, 2)).toEqual([80, 80]);
  });

  it('follows a crease round a bend in the paper, and not round a corner', () => {
    const turned = (degrees: number) => {
      const angle = (degrees * Math.PI) / 180;
      return sceneOf(
        [
          aux([0, 0], [5, 0], [true, false]),
          aux([5, 0], [5 + 5 * Math.cos(angle), 5 * Math.sin(angle)], [false, true]),
        ],
        SHEET
      );
    };
    expect(lengths(turned(10))).toEqual([10, 10]);
    expect(lengths(turned(30))).toEqual([5, 5]);
  });

  it('comes to an end on a crease that runs round into itself', () => {
    const corner = (k: number): ScenePoint => [
      Math.cos((k * Math.PI) / 18),
      Math.sin((k * Math.PI) / 18),
    ];
    const ring = sceneOf(
      Array.from({ length: 36 }, (_, k) => aux(corner(k), corner(k + 1))),
      SHEET
    );
    for (const found of lengths(ring)) expect(found).toBeLessThan(2 * 2 * Math.PI);
  });

  it('takes an end from a piece too short to have a direction', () => {
    // A spread clipped to what shows ends in a piece of no length, which alone is on the outline.
    const scene = sceneOf([aux([0, 10], [50, 10]), aux([50, 10], [50, 10], [false, true])], SHEET);
    expect(creases(scene)[0]).toEqual({ a: [0, 10], b: [50, 10], onBoundary: [false, true] });
  });

  it('takes no end from another crease that meets it there', () => {
    // Pictures made before the outline was read per place have a centre where one of the creases retreats.
    const scene = sceneOf([aux([0, 10], [50, 10]), aux([50, 10], [50, 60], [true, false])], SHEET);
    expect(creases(scene).map(({ onBoundary }) => onBoundary)).toEqual([NEITHER, [true, false]]);
  });

  describe('a picture kept with only what shows', () => {
    // 4 px that show of a crease from the outline at x = 20.
    const stub = (options: Partial<PaperLineItem> = {}) =>
      aux([20, 20], [24, 20], [true, false], options);
    /** What covers the paper from x = 24 on, and its rim. */
    const flap = face([
      [
        [24, 0],
        [60, 0],
        [60, 40],
        [24, 40],
      ],
    ]);
    const rim = line('edge', [24, 0], [24, 40]);

    it('takes an end in plain view for the crease’s own', () => {
      const elsewhere = line('edge', [30, 0], [30, 40]);
      expect(drawn(sceneOf([elsewhere, stub()], SHEET))).toEqual([false]);
      // Nor does another crease it stops on cover it.
      const crossed = aux([24, 0], [24, 40], BOTH);
      expect(drawn(sceneOf([elsewhere, stub(), crossed], SHEET))).toEqual([false, true]);
    });

    it('draws a crease that ends where a flap begins, and may go on under it', () => {
      expect(drawn(sceneOf([flap, rim, stub()], SHEET))).toEqual([true]);
    });

    it('draws one that stops short of the stretch it was cut from', () => {
      const whole: PaperLineWhole = { a: [20, 20], b: [25, 20], onBoundary: [true, false] };
      expect(drawn(sceneOf([stub({ whole })], SHEET))).toEqual([true]);
    });

    it('draws one a face is painted over, whose rest may be left out', () => {
      const cover = face([
        [
          [22, 0],
          [60, 0],
          [60, 40],
          [22, 40],
        ],
      ]);
      expect(drawn(sceneOf([stub(), cover], SHEET))).toEqual([true]);
      expect(drawn(sceneOf([cover, stub()], SHEET))).toEqual([false]);
    });

    it('measures one that ends on the outline at both ends, whatever meets it there', () => {
      const own = aux([20, 20], [24, 20], BOTH);
      expect(drawn(sceneOf([flap, rim, own], SHEET))).toEqual([false]);
    });

    it('draws one that joins another line where none goes straight on, as it may round a bend', () => {
      const round = (options: Partial<PaperLineItem> = {}) =>
        stub({ joined: [false, true], ...options });
      // The rest of it turns out of its line there, or is left out.
      const turning = aux([24, 20], [24, 60], [false, true], { joined: [true, false] });
      expect(drawn(sceneOf([round(), turning], SHEET))).toEqual([true, true]);
      expect(drawn(sceneOf([round()], SHEET))).toEqual([true]);
      // One that states its crease is taken at its word.
      const whole: PaperLineWhole = { a: [20, 20], b: [24, 20], onBoundary: [true, false] };
      expect(drawn(sceneOf([round({ whole }), turning], SHEET))).toEqual([false, true]);
    });

    it('measures every crease of one that keeps the lines it covers', () => {
      const under = aux([24, 20], [26, 20], NEITHER, { hidden: true });
      expect(drawn(sceneOf([flap, rim, stub(), under], SHEET))).toEqual([false, false]);
    });
  });

  it('takes a producer’s word for the crease a line is of, however that bends', () => {
    // A 40 px crease in two edges, the second round a corner and cut in the middle.
    const scene = sceneOf(
      [
        aux([0, 10], [20, 10], [true, false], {
          run: { before: 0, after: 1, onBoundary: [true, false] },
        }),
        aux([20, 15], [20, 20], NEITHER, {
          whole: { a: [20, 10], b: [20, 20], onBoundary: NEITHER },
          run: { before: 2, after: 1, onBoundary: [true, false] },
        }),
      ],
      SHEET
    );
    const ends = { onBoundary: [true, false] };
    expect(creases(scene)).toEqual([
      { a: [0, 10], b: [40, 10], ...ends },
      { a: [20, -10], b: [20, 30], ...ends },
    ]);
  });

  it('is read off a scene once, and says the same of any part of it', () => {
    const pieces = [
      aux([0, 10], [40, 10], [true, false]),
      aux([40, 10], [42, 10]),
      aux([42, 10], [90, 10], [false, true]),
    ];
    const scene = sceneOf(pieces, SHEET);
    const read = withWholeCreases(scene);
    expect(withWholeCreases(scene)).toBe(read);
    expect(withWholeCreases(read)).toBe(read);
    // The 2 px in the middle, all a small window leaves of the crease, are still of one 90 long.
    const window = sceneCutTo(read, [read.items[1]!]);
    expect(withWholeCreases(window)).toBe(window);
    expect(drawn(window)).toEqual([true]);
    expect(drawn(sceneOf([pieces[1]!], SHEET))).toEqual([false]);
  });

  it('leaves the scene itself, and every other line, as they are', () => {
    const whole: PaperLineWhole = { a: [0, 0], b: [100, 0], onBoundary: NEITHER };
    const items = [
      face([
        [
          [0, 0],
          [100, 0],
          [100, 100],
        ],
      ]),
      line('mountain', [0, 0], [40, 0], { whole }),
      aux([0, 10], [40, 10]),
    ];
    const scene = sceneOf(items, SHEET);
    const read = withWholeCreases(scene);
    expect(read.items.slice(0, 2)).toEqual(items.slice(0, 2));
    expect(scene.items[2]).toEqual(aux([0, 10], [40, 10]));
  });
});

describe('withCreasesStated', () => {
  const crease = (
    [from, to]: [number, number],
    onBoundary: [boolean, boolean] = BOTH
  ): PaperLineWhole => ({ a: [from, 10], b: [to, 10], onBoundary });
  /** 3 px that show of a crease from the outline. */
  const first = aux([0, 10], [3, 10], [true, false]);
  /** The edge of paper that begins where they end. */
  const rim = line('edge', [3, 0], [3, 40]);
  /** What each aux line kept states, `creases` their own. */
  const stated = (kept: PaperItem[], creases: PaperLineWhole[]) =>
    withCreasesStated(sceneOf(kept, SHEET), creases).items.flatMap((item) =>
      isAuxLine(item) ? [item.whole] : []
    );

  it('states a short crease that paper covers in part', () => {
    expect(stated([first, rim], [crease([0, 6])])).toEqual([crease([0, 6])]);
  });

  it('states one longer than any a gap can leave too short only where it would pass for shorter', () => {
    // 0.75% of the sheet, and the widest gap Settings offers (4%) at both ends.
    expect(stated([first, rim], [crease([0, 87])])).toEqual([crease([0, 87])]);
    expect(stated([first, rim], [crease([0, 88])])).toEqual([undefined]);
    // Out of sight round a bend, with nothing there to show it.
    expect(stated([first], [crease([0, 88])])).toEqual([crease([0, 88])]);
  });

  it('states every line of a crease once the one that said where it ends states it', () => {
    // The sliver, too short to have a direction in a picture, says only of the rest that it ends there.
    const long = aux([0, 10], [5, 10]);
    const sliver = aux([5, 10], [5.005, 10], [false, true]);
    const whole = crease([0, 5.005], [false, true]);
    expect(stated([long, sliver], [whole, whole])).toEqual([whole, whole]);
  });

  it('states a crease drawn shorter than its lines say, as a spread draws one', () => {
    const piece = aux([1, 10], [2, 10], NEITHER, { whole: crease([0, 3]) });
    expect(stated([piece], [crease([0.1, 2.9])])).toEqual([crease([0.1, 2.9])]);
  });

  it('states none that the lines kept say all of', () => {
    const lines = [aux([0, 10], [3, 10], BOTH), aux([0, 30], [50, 30], BOTH)];
    expect(stated(lines, lines)).toEqual([undefined, undefined]);
  });

  it('states none that would be taken for a longer one all the same', () => {
    // It ends at the rim, on no outline of its own: nothing it states says it goes no farther.
    expect(stated([first, rim], [crease([0, 3], [true, false])])).toEqual([undefined]);
    // Unless the picture would have it shorter than it is, and so leave it out.
    const ends = crease([0, 20], [true, false]);
    expect(stated([first], [ends])).toEqual([ends]);
  });

  it('states a crease as the picture keeps its points', () => {
    const kept = withCreasesStated(sceneOf([first, rim], SHEET), [crease([0.004, 6.004])], () =>
      crease([0, 6])
    );
    expect(kept.items[0]).toEqual({ ...first, whole: crease([0, 6]) });
  });
});

describe('runAlong', () => {
  it('has a line cut from a stretch say the crease that stretch is of', () => {
    const whole: PaperLineWhole = { a: [10, 10], b: [30, 10], onBoundary: NEITHER };
    const crease: PaperLineWhole = { a: [5, 10], b: [60, 10], onBoundary: [false, true] };
    const run = runAlong(whole, crease);
    expect(run).toEqual({ before: 0.25, after: 1.5, onBoundary: [false, true] });
    expect(creases(sceneOf([aux([12, 10], [13, 10], NEITHER, { whole, run })], SHEET))).toEqual([
      crease,
    ]);
  });
});

describe('creaseJoins', () => {
  const stretch = (a: ScenePoint, b: ScenePoint, options: Partial<CreaseStretch> = {}) => ({
    a,
    b,
    onBoundary: NEITHER,
    layer: 0,
    ...options,
  });

  it('is found once for a figure, and measures it in any pose', () => {
    const joins = creaseJoins(
      [
        stretch([0, 0], [3, 0], { onBoundary: [true, false] }),
        stretch([3, 0], [7, 0], { onBoundary: [false, true] }),
      ],
      1e-3
    );
    // Spread apart, so the ends no longer meet, and the first longer than it lies flat.
    const pose = [
      { a: [0, 0] as ScenePoint, b: [4, 0] as ScenePoint },
      { a: [4.5, 1] as ScenePoint, b: [8.5, 1] as ScenePoint },
    ];
    expect(joinedCreases(pose, joins)).toEqual([
      { a: [0, 0], b: [8, 0], onBoundary: BOTH },
      { a: [0.5, 1], b: [8.5, 1], onBoundary: BOTH },
    ]);
  });

  it('leaves the layer only where asked to', () => {
    const stretches = [stretch([0, 0], [3, 0]), stretch([3, 0], [7, 0], { layer: 1 })];
    const measured = (elsewhere: boolean) =>
      joinedCreases(stretches, creaseJoins(stretches, 1e-3, { elsewhere })).map(length);
    expect(measured(false)).toEqual([3, 4]);
    expect(measured(true)).toEqual([7, 7]);
  });

  it('carries on past an end neither joined nor on the outline by as much as it is told', () => {
    const stretches = [
      stretch([0, 0], [3, 0], { onBoundary: [true, false] }),
      stretch([3, 0], [5, 0]),
    ];
    const joins = creaseJoins(stretches, 1e-3);
    const crease = { a: [0, 0], b: [105, 0], onBoundary: [true, false] };
    // Asked of the second stretch's far end alone.
    const past = (end: number) => (end === 3 ? 100 : NaN);
    expect(joinedCreases(stretches, joins, past)).toEqual([crease, crease]);
  });
});

describe('wholeCreases', () => {
  it('reads a piece by the stretch it was cut from', () => {
    // A 40 px stretch in two visible pieces, and the 30 px that carry it on.
    const whole: PaperLineWhole = { a: [0, 10], b: [40, 10], onBoundary: [true, false] };
    const pieces = [
      aux([0, 10], [5, 10], [true, false], { whole }),
      aux([20, 10], [30, 10], NEITHER, { whole }),
      aux([40, 10], [70, 10], [false, true]),
    ];
    const crease = { a: [0, 10], b: [70, 10], onBoundary: BOTH };
    expect(wholeCreases(pieces, SHEET)).toEqual([crease, crease, crease]);
  });
});
