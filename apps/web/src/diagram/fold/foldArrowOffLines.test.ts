import { describe, expect, it } from 'vitest';

import { ARROW_BEND, type PicturePoint } from '../annotate/annotationModel';
import { mmInPictureUnits } from '../annotate/canvasInk';
import type { KnownDiagramAnnotation } from '../document/diagramDocument';
import { laidFoldArrows, type PictureLine, type StepArrowPicture } from './foldArrowLooks';

/**
 * Plain arcs kept off the lines a step's picture draws (`foldArrowLooks.ts`,
 * round 6b): a bow that runs along an edge raised a little, no further than a
 * reverse fold's cap, or turned over, or kept (rule 10); an arc that lies along
 * a line slid off it by 1.5 mm to 3 mm, its head judged with its tail (rule 9);
 * and a tail that lies on a crease moved off it (rule 1). Every picture is built
 * here, in picture units, y down.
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
const valley = (
  from: PicturePoint,
  to: PicturePoint,
  bend = ARROW_BEND
): KnownDiagramAnnotation => ({
  id: `annotation-${(ids += 1)}`,
  kind: 'valley-arrow',
  from,
  to,
  bend,
});

/** A line the picture draws: an edge of the paper, or a crease. */
const line = (a: PicturePoint, b: PicturePoint, edge = false): PictureLine => ({ a, b, edge });

/** `picture` drawing `lines`, as the page shows them and whole. */
const drawing = (lines: readonly PictureLine[], picture = SQUARE): StepArrowPicture => ({
  ...picture,
  lines,
  drawnLines: lines.map(({ a, b }) => [a, b] as const),
});

/** The square's outline, its four edges. */
const OUTLINE = [
  line([0, 0], [1, 0], true),
  line([1, 0], [1, 1], true),
  line([1, 1], [0, 1], true),
  line([0, 1], [0, 0], true),
];

/** `marks` laid as plain arcs on `picture`. */
const laidPlain = (marks: readonly KnownDiagramAnnotation[], picture: StepArrowPicture) =>
  laidFoldArrows(
    marks,
    marks.map((_, index) => ({ index, plain: true as const })),
    picture
  );

/** `point` moved `by` the way `way` points. */
const moved = (point: PicturePoint, way: PicturePoint, by: number): PicturePoint => [
  point[0] + way[0] * by,
  point[1] + way[1] * by,
];

const distance = (a: PicturePoint, b: PicturePoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** How far a point lies from the line through `a` the way `way` points (a unit vector). */
const offLine = (point: PicturePoint, a: PicturePoint, way: PicturePoint) =>
  Math.abs((point[0] - a[0]) * way[1] - (point[1] - a[1]) * way[0]);

describe('a plain arc that runs along an edge (rule 10)', () => {
  // Running right, 40 mm long, sagging 0.134 of that: its middle is this low.
  const apex = 0.4 + ARROW_BEND * 0.8;

  it('has its bow raised, on its side, to the least that runs along no edge: a little, clear of a layer’s edge', () => {
    // A layer's edge 5 mm long, lying on other paper inside the paper's outline, 0.5 mm inside the arc's bow: the
    // arc's middle runs along it, and raised it runs on away from it, crossing nothing.
    const layer = line([0.45, apex - mm(0.5)], [0.55, apex - mm(0.5)], true);
    const arc = valley([0.1, 0.4], [0.9, 0.4]);
    // Its right as it runs, down the page: a negative bend. Without the layer, 0.134.
    expect(laidPlain([arc], drawing(OUTLINE))[0]!.bend).toBeCloseTo(-ARROW_BEND, 12);
    // Raised by 0.01 at a time from 0.144: at 0.154 its middle is 1.3 mm from the edge.
    const [laid] = laidPlain([arc], drawing([...OUTLINE, layer]));
    expect(laid!.bend).toBeCloseTo(-(ARROW_BEND + 0.02), 12);
  });

  it('is never raised over a layer’s edge it would cross, as no more than the outline counts (round 7)', () => {
    // A layer's edge 0.5 mm under the arc's middle: every raise that clears it carries the arc across it and back, two
    // crossings its own bow does not make, though inside the paper's outline. It bows the other way instead.
    const layer = line([0.2, apex + mm(0.5)], [0.8, apex + mm(0.5)], true);
    const arc = valley([0.1, 0.4], [0.9, 0.4]);
    const [laid] = laidPlain([arc], drawing([...OUTLINE, layer]));
    expect(laid!.bend).toBeCloseTo(ARROW_BEND, 12);
  });

  /** Paper between `top` and `bottom`, the square's width, its two long edges drawn. */
  const band = (top: number, bottom: number) =>
    drawing([line([0, top], [1, top], true), line([0, bottom], [1, bottom], true)], {
      ...SQUARE,
      onPaper: ([u, v]) => u >= 0 && u <= 1 && v >= top && v <= bottom,
    });
  // Running right, sagging down the page as a sideways arrow does: its middle 0.15 mm inside the band's bottom edge.
  const sag = ARROW_BEND * 0.8 + mm(0.15);
  const arc = valley([0.1, 0.8 - sag], [0.9, 0.8 - sag]);

  it('bows the other way, as much, where every raise up to 0.25 would cross the paper’s outline', () => {
    // The band's top edge 7.5 mm above the arc: bowed up, its middle runs about 2 mm under it. Rule 2 finds as much of
    // it over the paper either way, and lays it sagging; not drawn, the edge leaves it there.
    const paper = band(arc.from[1] - mm(7.5), 0.8);
    expect(laidPlain([arc], drawing([], paper))[0]!.bend).toBeCloseTo(-ARROW_BEND, 12);
    expect(laidPlain([arc], paper)[0]!.bend).toBeCloseTo(ARROW_BEND, 12);
  });

  it('keeps its bow where neither a raise nor the other side clears the edges: overlap is fine', () => {
    // The band's top edge as near its other side: bowed up, its middle runs 0.15 mm under that edge.
    const paper = band(0.8 - 2 * sag, 0.8);
    expect(laidPlain([arc], drawing([], paper))[0]!.bend).toBeCloseTo(-ARROW_BEND, 12);
    expect(laidPlain([arc], paper)[0]!.bend).toBeCloseTo(-ARROW_BEND, 12);
  });

  it('raises a mirrored pair together, by the larger raise of the two', () => {
    // Two arcs running in from the sides to near the middle, mirror images; a layer's edge 5 mm long inside the left
    // one's bow only, 0.4 mm from its middle.
    const low = 0.4 + ARROW_BEND * 0.35;
    const layer = line([0.25, low - mm(0.4)], [0.3, low - mm(0.4)], true);
    const left = valley([0.1, 0.4], [0.45, 0.4]);
    const right = valley([0.9, 0.4], [0.55, 0.4]);
    // Alone, the right one keeps 0.134; the left one is raised to 0.174.
    expect(laidPlain([right], drawing([...OUTLINE, layer]))[0]!.bend).toBeCloseTo(ARROW_BEND, 12);
    const [lone] = laidPlain([left], drawing([...OUTLINE, layer]));
    expect(lone!.bend).toBeCloseTo(-(ARROW_BEND + 0.04), 12);
    const [a, b] = laidPlain([left, right], drawing([...OUTLINE, layer]));
    expect(a!.bend).toBeCloseTo(lone!.bend!, 12);
    expect(b!.bend).toBeCloseTo(-lone!.bend!, 12);
  });
});

describe('a plain arc moved off a line it lies along (rule 9)', () => {
  // A crease across the middle of the square, and an arc along it, sagging down the page.
  const CREASE = line([0, 0.5], [1, 0.5]);
  const along = valley([0.2, 0.5], [0.8, 0.5]);
  /** A crease across the square, `off` down the page from the middle one. */
  const across = (off: number) => line([0, 0.5 + off], [1, 0.5 + off]);

  it('moves on to 2 mm where 1.5 mm would bring its head within 1.5 mm of another line, either way', () => {
    // A crease at 45° crossing the middle one 0.4 mm past the arc's head: moved 1.5 mm down, the head is 1.34 mm from
    // it, moved 1.5 mm up, 0.78 mm; moved 2 mm down, 1.7 mm. Its tail is far from it all along.
    const meet: PicturePoint = [0.8 + mm(0.4), 0.5];
    const slant = line(moved(meet, [-1, -1], 0.1), moved(meet, [1, 1], 0.1));
    const [laid] = laidPlain([along], drawing([CREASE, slant]));
    expect(laid!.from[0]).toBeCloseTo(0.2, 12);
    expect(laid!.from[1]).toBeCloseTo(0.5 + mm(2), 12);
  });

  it('takes, where no move is clean, the one whose ends lie farthest from other lines, 0.5 mm or more', () => {
    // Creases 2 mm below and 2.5 mm above: no move leaves its ends 1.5 mm clear. Moved 1.5 mm up they are 1 mm from
    // the one above, as far as any move leaves them; moved 3 mm down too, but up comes first. It bows up then.
    const [laid] = laidPlain([along], drawing([CREASE, across(mm(2)), across(-mm(2.5))]));
    expect(laid!.from[0]).toBeCloseTo(0.2, 12);
    expect(laid!.from[1]).toBeCloseTo(0.5 - mm(1.5), 12);
    expect(laid!.bend).toBeGreaterThan(0);
  });
});

describe('a tail moved off a crease it lies near (rule 1)', () => {
  /** A corner of paper at `apex`, `degrees` wide, its middle `middle` degrees round from right (y down). */
  const corner = (apex: PicturePoint, middle: number, degrees: number, reach = 0.3) =>
    [middle - degrees / 2, middle + degrees / 2].map((each): PicturePoint => {
      const radians = (each * Math.PI) / 180;
      return moved(apex, [Math.cos(radians), Math.sin(radians)], reach);
    });

  it('goes on along its way in to the nearest spot 1.5 mm clear', () => {
    // A 60° corner pointing left, its arrow 20 mm along its middle; set in 3 mm, the tail is 1.5 mm clear of the
    // corner's edges, and 1 mm past a crease square to the arrow, 2 mm in.
    const C: PicturePoint = [0.2, 0.5];
    const [b, c] = corner(C, 0, 60);
    const edges = [line(C, b!, true), line(C, c!, true)];
    const square = line([0.2 + mm(2), 0.4], [0.2 + mm(2), 0.6]);
    const [laid] = laidFoldArrows(
      [valley(C, [0.2 + mm(20), 0.5])],
      [{ index: 0, plain: true, tail: { on: 'corner', flap: [[C, b!, c!]] } }],
      drawing([...edges, square])
    );
    expect(laid!.from[0]).toBeCloseTo(0.2 + mm(3.5), 9);
    expect(laid!.from[1]).toBeCloseTo(0.5, 12);
  });

  // An arrow down the page from inside a face, bowing to the page's right, its tail on a crease 30° off its way.
  const TAIL: PicturePoint = [0.3, 0.3];
  const SLANT: PicturePoint = [-Math.sin(Math.PI / 6), Math.cos(Math.PI / 6)];
  /** The slanted crease `by` toward the page's right of the tail, square to it. */
  const slanted = (by: number) => {
    const at = moved(TAIL, [SLANT[1], -SLANT[0]], by);
    return line(moved(at, SLANT, -0.1), moved(at, SLANT, 0.1));
  };
  const lay = (lines: readonly PictureLine[]) =>
    laidPlain([valley(TAIL, [0.3, 0.7])], drawing(lines))[0]!;

  it('goes sideways, toward the side the arc bows to first, to the nearest spot 1.5 mm clear', () => {
    const laid = lay([slanted(0)]);
    // 1.5 mm off a crease 30° off square to the move: 1.73 mm, in 0.1 mm steps.
    expect(laid.from[0]).toBeCloseTo(0.3 + mm(1.8), 9);
    expect(laid.from[1]).toBeCloseTo(0.3, 12);
    expect(offLine(laid.from, TAIL, SLANT)).toBeGreaterThanOrEqual(mm(1.5));
  });

  it('goes the other way where only that side is 1.5 mm clear within 3 mm', () => {
    const laid = lay([slanted(0), slanted(mm(2))]);
    expect(laid.from[0]).toBeCloseTo(0.3 - mm(1.8), 9);
    expect(laid.from[1]).toBeCloseTo(0.3, 12);
  });

  it('takes the nearest spot 0.75 mm clear where none within 3 mm is 1.5 mm clear', () => {
    const laid = lay([slanted(0), slanted(mm(2)), slanted(-mm(2))]);
    expect(laid.from[0]).toBeCloseTo(0.3 + mm(0.9), 9);
    expect(offLine(laid.from, TAIL, SLANT)).toBeGreaterThanOrEqual(mm(0.75));
  });

  it('stays where nothing within 3 mm is 0.75 mm clear', () => {
    const laid = lay([slanted(0), slanted(mm(1)), slanted(-mm(1))]);
    expect(distance(laid.from, TAIL)).toBe(0);
  });
});
