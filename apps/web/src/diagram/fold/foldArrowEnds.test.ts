import { describe, expect, it } from 'vitest';

import { ARROW_BEND, arrowApex, type PicturePoint } from '../annotate/annotationModel';
import { mmInPictureUnits } from '../annotate/canvasInk';
import type { DiagramAnnotationKind, KnownDiagramAnnotation } from '../document/diagramDocument';
import {
  laidFoldArrows,
  setInEnds,
  type PictureLine,
  type StepArrowPicture,
  type StepFoldArrow,
} from './foldArrowLooks';

/**
 * Where a plain arc's ends go (`foldArrowLooks.ts`, round 6): a tip loop too
 * short to read drawn as a plain arc (rule 5), no end of a plain arc on an
 * edge (rule 1), and an arc moved off a line bowing away from it and never
 * put on another (rule 9). Every picture is built here, in picture units, y
 * down.
 */

const mm = mmInPictureUnits;

/** A square picture whose paper is all of it, seen from the front. */
const SQUARE: StepArrowPicture = {
  frame: { width: 1, height: 1 },
  onPaper: ([u, v]) => u >= 0 && u <= 1 && v >= 0 && v <= 1,
  front: true,
  paperArea: 1,
};

let ids = 0;
function arrow(
  kind: DiagramAnnotationKind,
  from: PicturePoint,
  to: PicturePoint,
  rest: Partial<KnownDiagramAnnotation> = {}
): KnownDiagramAnnotation {
  return { id: `annotation-${(ids += 1)}`, kind, from, to, bend: ARROW_BEND, ...rest };
}

const distance = (a: PicturePoint, b: PicturePoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);

const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** The way `degrees` points, y down. */
const towards = (degrees: number): PicturePoint => [
  Math.cos(radians(degrees)),
  Math.sin(radians(degrees)),
];

/** `point` moved `by` the way `way` points. */
const moved = (point: PicturePoint, way: PicturePoint, by: number): PicturePoint => [
  point[0] + way[0] * by,
  point[1] + way[1] * by,
];

/**
 * A corner of paper at `apex`, `degrees` wide, its middle the way `middle`
 * (in degrees, y down), its sides `reach` long: a triangle.
 */
function corner(apex: PicturePoint, middle: number, degrees: number, reach = 0.3): PicturePoint[] {
  return [
    apex,
    moved(apex, towards(middle - degrees / 2), reach),
    moved(apex, towards(middle + degrees / 2), reach),
  ];
}

/** Whether `point` is inside a convex ring or on its edge. */
function inRing(ring: readonly PicturePoint[], [u, v]: PicturePoint): boolean {
  const crosses = ring.map(([ax, ay], k) => {
    const [bx, by] = ring[(k + 1) % ring.length]!;
    return (bx - ax) * (v - ay) - (by - ay) * (u - ax);
  });
  return crosses.every((cross) => cross >= -1e-12) || crosses.every((cross) => cross <= 1e-12);
}

/** A line the picture draws: an edge of the paper, or a crease. */
const line = (a: PicturePoint, b: PicturePoint, edge = false): PictureLine => ({ a, b, edge });

/** The square drawing `lines`, as the page shows them and whole, which plain arcs are moved off (rule 9). */
const drawing = (lines: readonly PictureLine[]): StepArrowPicture => ({
  ...SQUARE,
  lines,
  drawnLines: lines.map(({ a, b }) => [a, b] as const),
});

/** Which way an arc bows from its chord, down the page (1) or up it (−1). */
const bowsDown = (mark: KnownDiagramAnnotation) =>
  Math.sign(
    arrowApex(mark.from, mark.to, mark.bend ?? ARROW_BEND)[1] - (mark.from[1] + mark.to[1]) / 2
  );

describe('a mountain tip loop too short to read, drawn as a plain arc', () => {
  // A right-angled tip at the top of the paper, pointing up the page, folded behind: its loop lands `reach` below it.
  const TIP: PicturePoint = [0.5, 0.2];
  const paper = corner(TIP, 90, 90, 0.7);
  const picture: StepArrowPicture = { ...SQUARE, onPaper: (point) => inRing(paper, point) };
  const flap = corner(TIP, 90, 90, mm(8));
  const folded = (reach: number) =>
    arrow('mountain-arrow', TIP, [TIP[0], TIP[1] + reach], { behind: { to: 1 } });
  const facts: StepFoldArrow[] = [{ index: 0, tip: true, tail: { on: 'corner', flap: [flap] } }];

  it('runs from the tip to where it lands, nearer than 15 mm, as a mountain arc bowed 0.134, dotted behind as any', () => {
    const [laid] = laidFoldArrows([folded(mm(10))], facts, picture);
    expect(laid!.kind).toBe('mountain-arrow');
    expect(laid!.hook).toBeUndefined();
    expect(Math.abs(laid!.bend!)).toBeCloseTo(ARROW_BEND, 12);
    expect(laid!.to).toEqual([TIP[0], TIP[1] + mm(10)]);
    expect(laid!.behind).toEqual({ to: 1 });
  });

  it('sets its tail in along the middle of the tip, and on till it is 1.5 mm clear of the tip’s edges', () => {
    const [laid] = laidFoldArrows([folded(mm(10))], facts, picture);
    const { from } = laid!;
    expect(from[0]).toBeCloseTo(TIP[0], 12);
    const depth = from[1] - TIP[1];
    // Past a fifth of the arrow, its set-in, and a quarter of it at most.
    expect(depth).toBeGreaterThan(mm(2));
    expect(depth).toBeLessThanOrEqual(mm(2.5) + 1e-12);
    // The tip's edges run 45° either side of its middle.
    expect(depth * Math.SQRT1_2).toBeGreaterThanOrEqual(mm(1.5));
  });

  it('keeps its loop where the tip lands 15 mm away or more', () => {
    const [laid] = laidFoldArrows([folded(mm(16))], facts, picture);
    expect(laid!.hook).toBe('tip');
    expect(laid!.from).toEqual(TIP);
  });

  it('bows round the outside of the paper, whichever way it was laid', () => {
    // The paper's top right corner, a strip along its top folded behind, the corner landing 10 mm down the paper's
    // right edge: bowed to the right of the page, the arc goes behind none of it.
    const CORNER: PicturePoint = [0.5, 0.1];
    const left: StepArrowPicture = {
      ...SQUARE,
      onPaper: ([u, v]) => u >= 0 && u <= 0.5 && v >= 0.1 && v <= 1,
    };
    const strip: PicturePoint[] = [
      [0, 0.1],
      [0.5, 0.1],
      [0.5, 0.1 + mm(5)],
      [0, 0.1 + mm(5)],
    ];
    for (const bend of [ARROW_BEND, -ARROW_BEND]) {
      const [laid] = laidFoldArrows(
        [arrow('mountain-arrow', CORNER, [0.5, 0.1 + mm(10)], { bend })],
        [{ index: 0, tip: true, tail: { on: 'corner', flap: [strip] } }],
        left
      );
      expect(laid!.hook).toBeUndefined();
      expect(laid!.bend).toBeCloseTo(ARROW_BEND, 12);
    }
  });

  it('bows away from the paper where the tip lands clear of it, off the page side of the tip', () => {
    // A 30° tip pointing right, its top edge level, folded behind up over that edge: it lands 9 mm up and to the
    // left, on open page, where neither way round goes behind the paper.
    const POINT: PicturePoint = [0.6, 0.5];
    const tip = corner(POINT, 165, 30, 0.5);
    const open: StepArrowPicture = { ...SQUARE, onPaper: (point) => inRing(tip, point) };
    const lands = moved(POINT, towards(225), mm(9));
    for (const bend of [ARROW_BEND, -ARROW_BEND]) {
      const [laid] = laidFoldArrows(
        [arrow('mountain-arrow', POINT, lands, { bend })],
        [{ index: 0, tip: true, tail: { on: 'corner', flap: [corner(POINT, 165, 30, mm(8))] } }],
        open
      );
      expect(laid!.hook).toBeUndefined();
      const apex = arrowApex(laid!.from, laid!.to, laid!.bend!);
      // Up and to the right of its chord: away from the paper, which is below the tip and to its left.
      expect(apex[0]).toBeGreaterThan((laid!.from[0] + laid!.to[0]) / 2);
      expect(apex[1]).toBeLessThan((laid!.from[1] + laid!.to[1]) / 2);
    }
  });
});

describe('a plain arc’s tail kept off the edges', () => {
  it('goes on in along the middle of a narrow corner till it is 1.5 mm clear of the outline', () => {
    // A 30° corner of the paper that moves at the square's bottom left, one side along the bottom edge: set in 3 mm,
    // its tail is 0.78 mm from that edge.
    const flap = corner([0, 1], -15, 30);
    const { from } = setInEnds(
      arrow('valley-arrow', [0, 1], [0.6, 0.6]),
      { on: 'corner', flap: [flap] },
      [],
      SQUARE.onPaper
    );
    expect(Math.atan2(from[1] - 1, from[0])).toBeCloseTo(radians(-15), 9);
    // In 0.1 mm steps past the set-in, to the first 1.5 mm clear: 1.5 / sin 15° is 5.8 mm in.
    expect(distance(from, [0, 1])).toBeCloseTo(mm(5.8), 9);
    expect(1 - from[1]).toBeGreaterThanOrEqual(mm(1.5));
  });

  // A 30° corner of the paper that moves lying in the middle of the square: the paper goes on all round it, but its
  // own two edges are drawn over the paper under it.
  const C: PicturePoint = [0.5, 0.5];
  const middle = towards(-15);
  const flap = corner(C, -15, 30);
  const tail = { on: 'corner' as const, flap: [flap] };
  const edges = [line(C, flap[1]!, true), line(C, flap[2]!, true)];
  const long = arrow('valley-arrow', C, [0.95, 0.2]);

  it('keeps clear of the edges of layers lying over other paper, among the lines the picture draws', () => {
    expect(distance(setInEnds(long, tail, [], SQUARE.onPaper).from, C)).toBeCloseTo(mm(3), 12);
    expect(distance(setInEnds(long, tail, [], SQUARE.onPaper, edges).from, C)).toBeCloseTo(
      mm(5.8),
      9
    );
  });

  it('is not kept from an edge that runs along its way in, which going on brings it no clearer of', () => {
    // Raw edges meeting down the middle of a tip, say: one 1 mm off the middle, along it.
    const beside = moved(C, [-middle[1], middle[0]], mm(1));
    const alongside = line(beside, moved(beside, middle, 0.3), true);
    const { from } = setInEnds(long, tail, [], SQUARE.onPaper, [...edges, alongside]);
    expect(distance(from, C)).toBeCloseTo(mm(5.8), 9);
  });

  it('goes no deeper than a quarter of the arrow, nor off the paper that moves: as clear as it gets there', () => {
    // A 16 mm arrow: set in 3 mm, then on to 4 mm at most, 1.04 mm clear.
    const short = arrow('valley-arrow', C, moved(C, middle, mm(16)));
    expect(distance(setInEnds(short, tail, [], SQUARE.onPaper, edges).from, C)).toBeCloseTo(
      mm(4),
      9
    );
    // A corner whose paper reaches 4.35 mm along its middle: on to its end, to within a tenth of a millimetre.
    const small = corner(C, -15, 30, mm(4.5));
    const smallEdges = [line(C, small[1]!, true), line(C, small[2]!, true)];
    const { from } = setInEnds(
      long,
      { on: 'corner', flap: [small] },
      [],
      SQUARE.onPaper,
      smallEdges
    );
    expect(distance(from, C)).toBeGreaterThan(mm(3));
    expect(distance(from, C)).toBeLessThanOrEqual(mm(4.5) * Math.cos(radians(15)) + mm(0.1));
  });

  // The same corner farther left, its arrow along its middle to the square's right edge.
  const LEFT: PicturePoint = [0.3, 0.5];
  const leftFlap = corner(LEFT, 0, 30);
  const leftEdges = [line(LEFT, leftFlap[1]!, true), line(LEFT, leftFlap[2]!, true)];

  it('goes on in once the step’s arrows are laid: its head keeps the place it was set from the tail set in 3 mm', () => {
    const [laid] = laidFoldArrows(
      [arrow('valley-arrow', LEFT, [1, 0.5])],
      [{ index: 0, plain: true, tail: { on: 'corner', flap: [leftFlap] } }],
      drawing(leftEdges)
    );
    // Stopped 3 mm short of the edge it lands on, along the arrow from the tail as set in.
    expect(laid!.to[0]).toBeCloseTo(1 - mm(3), 12);
    expect(laid!.to[1]).toBeCloseTo(0.5, 12);
    expect(laid!.from[0]).toBeCloseTo(LEFT[0] + mm(5.8), 9);
    expect(laid!.from[1]).toBeCloseTo(0.5, 12);
  });

  it('keeps a fold-and-unfold arc’s tail clear too, and a mountain arc’s from the corner that travels farthest', () => {
    for (const [kind, facts] of [
      ['fold-unfold-arrow', { plain: true as const }],
      ['mountain-arrow', {}],
    ] as const) {
      const [laid] = laidFoldArrows(
        [arrow(kind, LEFT, [1, 0.5])],
        [{ index: 0, ...facts, tail: { on: 'corner', flap: [leftFlap] } }],
        drawing(leftEdges)
      );
      expect(laid!.hook).toBeUndefined();
      expect(laid!.from[0]).toBeCloseTo(LEFT[0] + mm(5.8), 9);
    }
  });
});

describe('a plain arc moved off a line it lies along', () => {
  // A crease across the middle of the square, and an arc along it from nowhere in particular.
  const CREASE = line([0, 0.5], [1, 0.5]);
  const along = arrow('valley-arrow', [0.2, 0.5], [0.8, 0.5]);
  const lay = (lines: readonly PictureLine[]) =>
    laidFoldArrows([along], [{ index: 0, plain: true }], drawing(lines))[0]!;
  /** A crease across the square, `off` down the page from the middle one. */
  const across = (off: number) => line([0, 0.5 + off], [1, 0.5 + off]);

  it('moves 1.5 mm off it toward the side it bows to', () => {
    const laid = lay([CREASE]);
    const side = bowsDown(laid);
    expect(side).not.toBe(0);
    expect(laid.from[0]).toBeCloseTo(0.2, 12);
    expect(laid.from[1]).toBeCloseTo(0.5 + side * mm(1.5), 12);
  });

  it('moves the other way where its own would put its tail on another line, and bows then to the side it moved to', () => {
    const side = bowsDown(lay([CREASE]));
    // 2 mm off the middle crease on that side: moved 1.5 mm toward it, its tail would be 0.5 mm from it.
    const laid = lay([CREASE, across(side * mm(2))]);
    expect(laid.from[1]).toBeCloseTo(0.5 - side * mm(1.5), 12);
    expect(bowsDown(laid)).toBe(-side);
  });

  it('moves the other way where its own would lay a stretch of it along another line', () => {
    const free = lay([CREASE]);
    const side = bowsDown(free);
    // A short line under where the moved arc's middle runs: its ends far from either of the arc's.
    const apex = arrowApex(free.from, free.to, free.bend!);
    const laid = lay([CREASE, line([0.4, apex[1]], [0.6, apex[1]])]);
    expect(laid.from[1]).toBeCloseTo(0.5 - side * mm(1.5), 12);
    expect(bowsDown(laid)).toBe(-side);
  });

  it('stays where it is where every move, both ways, would put its ends on another line', () => {
    // Rule 9 now tries 1.5, 2, 2.5 and 3 mm (round 6b): a crease at each, on both sides. Nothing within 3 mm of its
    // tail is 0.75 mm clear of them, so rule 1 leaves it on the crease too.
    const side = bowsDown(lay([CREASE]));
    const ladder = [1.5, 2, 2.5, 3].flatMap((each) => [across(mm(each)), across(-mm(each))]);
    const laid = lay([CREASE, ...ladder]);
    expect(laid.from).toEqual(along.from);
    expect(bowsDown(laid)).toBe(side);
  });

  it('moves along a line its tail was already that near, which it does not bring it nearer', () => {
    // The paper's top edge 1 mm above the arc's tail, square to the way it moves: before and after, 1 mm from it.
    const tailNear = arrow('valley-arrow', [0.3, 0.2], [0.3, 0.6]);
    const vertical = line([0.3, 0], [0.3, 1]);
    const top = line([0, 0.2 - mm(1)], [1, 0.2 - mm(1)], true);
    const [laid] = laidFoldArrows(
      [tailNear],
      [{ index: 0, plain: true }],
      drawing([vertical, top])
    );
    expect(Math.abs(laid!.from[0] - 0.3)).toBeCloseTo(mm(1.5), 12);
    expect(laid!.from[1]).toBeCloseTo(0.2, 12);
  });

  it('does not count the lines its tail starts from, which rule 1 keeps it off as far as it can', () => {
    // A 60° corner of the paper that moves on the crease, its middle along it, its arrow 20 mm along the crease. Moved
    // 1.5 mm off, its tail comes within 0.2 mm of one of its corner's edges, and going on in to a quarter of the
    // arrow takes it no farther than 1.2 mm from it.
    const C: PicturePoint = [0.2, 0.5];
    const flap = corner(C, 0, 60);
    const edges = [line(C, flap[1]!, true), line(C, flap[2]!, true)];
    const [laid] = laidFoldArrows(
      [arrow('valley-arrow', C, [0.2 + mm(20), 0.5])],
      [{ index: 0, plain: true, tail: { on: 'corner', flap: [flap] } }],
      drawing([CREASE, ...edges])
    );
    expect(Math.abs(laid!.from[1] - 0.5)).toBeCloseTo(mm(1.5), 12);
    expect(laid!.from[0]).toBeCloseTo(0.2 + mm(5), 9);
  });

  it('is judged from its tail as rule 1 draws it: gone on in clear of its corner’s edge, which it then leaves', () => {
    // The square's top-left corner, its arrow 30 mm along a crease 30° down from it, another crease 2 mm below. Moved
    // up off the crease, its tail is set in 0.15 mm under the top edge, where its first stretch would run along it;
    // but rule 1 takes it on in 1.5 mm clear of that edge before it is drawn, and from there it leaves the edge.
    // Round 6 judged it from the tail as set in, and left it on the crease; rule 9 now judges the arc as drawn.
    const C: PicturePoint = [0, 0];
    const way = towards(30);
    const up: PicturePoint = [way[1], -way[0]];
    const below = moved(C, [-way[1], way[0]], mm(2));
    const edges = [line(C, [1, 0], true), line(C, [0, 1], true)];
    const [laid] = laidFoldArrows(
      [arrow('valley-arrow', C, moved(C, way, mm(30)))],
      [{ index: 0, plain: true, tail: { on: 'corner', flap: [corner(C, 45, 90)] } }],
      drawing([line(C, moved(C, way, 0.9)), line(below, moved(below, way, 0.9)), ...edges])
    );
    // Moved up off the crease, its head 1.5 mm and more, bowing up; its tail, taken on in, above the crease and 1.5 mm
    // under the top edge.
    const off = (point: PicturePoint) => point[0] * up[0] + point[1] * up[1];
    const middle: PicturePoint = [
      (laid!.from[0] + laid!.to[0]) / 2,
      (laid!.from[1] + laid!.to[1]) / 2,
    ];
    expect(off(laid!.to)).toBeGreaterThanOrEqual(mm(1.5) - 1e-12);
    expect(off(laid!.from)).toBeGreaterThan(0);
    expect(laid!.from[1]).toBeGreaterThanOrEqual(mm(1.5) - 1e-12);
    expect(off(arrowApex(laid!.from, laid!.to, laid!.bend!))).toBeGreaterThan(off(middle));
  });
});
