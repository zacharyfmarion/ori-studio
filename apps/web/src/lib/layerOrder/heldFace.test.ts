import { describe, expect, it } from 'vitest';
import type { OristudioCpFoldedPaperScene } from '../../engine/oristudioCpTypes';
import { turnClockwise, type Point } from '../geometry';
import { faceSheetTurn, fitSheetTurn } from './heldFace';

/** A similarity: `scale`, mirrored across the x axis first when `mirrored`, turned clockwise by `turnDeg`, then moved by `by`. */
function similarity(
  turnDeg: number,
  mirrored = false,
  scale = 1,
  by: Point = { x: 0, y: 0 }
): (p: Point) => Point {
  const turn = turnClockwise(turnDeg);
  return (p) => {
    const t = turn({ x: p.x * scale, y: (mirrored ? -p.y : p.y) * scale });
    return { x: t.x + by.x, y: t.y + by.y };
  };
}

/** A lopsided quadrilateral: no symmetry a mirror could hide behind. */
const QUAD: Point[] = [
  { x: 0, y: 0 },
  { x: 4, y: 0 },
  { x: 5, y: 3 },
  { x: 1, y: 2 },
];

/** A scene of `rings` on the sheet, each drawn through its own map. */
function sceneOf(
  rings: readonly Point[][],
  maps: readonly ((p: Point) => Point)[]
): OristudioCpFoldedPaperScene {
  const sheet = rings.flat();
  let next = 0;
  return {
    schema_version: 3,
    flipped: false,
    sheet: 1,
    faces: rings.map((ring, face) => {
      const points = ring.map(() => next++);
      const outline = ring.map(maps[face]!);
      return { outline, points, front_up: true, edges: [] };
    }),
    subfaces: [],
    aux_lines: [],
    sheet_points: sheet,
  };
}

describe('fitSheetTurn', () => {
  it.each([0, 90, 37, 180, 270, 359.5])(
    'reads a turn of %s° back, scaled and moved anywhere',
    (turnDeg) => {
      const fit = fitSheetTurn(QUAD, QUAD.map(similarity(turnDeg, false, 2.5, { x: -40, y: 17 })));
      expect(fit?.mirrored).toBe(false);
      expect(fit?.turnDeg).toBeCloseTo(turnDeg, 9);
    }
  );

  it.each([0, 90, 37, 180, 270])('reads a mirror then a turn of %s°', (turnDeg) => {
    const fit = fitSheetTurn(QUAD, QUAD.map(similarity(turnDeg, true, 0.3, { x: 5, y: 5 })));
    expect(fit?.mirrored).toBe(true);
    expect(fit?.turnDeg).toBeCloseTo(turnDeg, 9);
  });

  it('a mirror across a vertical line is the x axis’s mirror turned half round', () => {
    const fit = fitSheetTurn(
      QUAD,
      QUAD.map(({ x, y }) => ({ x: 10 - x, y }))
    );
    expect(fit).toEqual({ mirrored: true, turnDeg: 180 });
  });

  it('keeps the angle in [0, 360) and rounds off the float noise', () => {
    const fit = fitSheetTurn(QUAD, QUAD.map(similarity(-1e-13)));
    expect(fit).toEqual({ mirrored: false, turnDeg: 0 });
    expect(Object.is(fit?.turnDeg, -0)).toBe(false);
  });

  it('has nothing to fit: too few points, lists that differ, or no spread', () => {
    expect(fitSheetTurn(QUAD.slice(0, 2), QUAD.slice(0, 2))).toBeNull();
    expect(fitSheetTurn(QUAD, QUAD.slice(0, 3))).toBeNull();
    const point = { x: 3, y: 3 };
    expect(fitSheetTurn([point, point, point], QUAD.slice(0, 3))).toBeNull();
    expect(fitSheetTurn(QUAD, [point, point, point, point])).toBeNull();
  });
});

describe('faceSheetTurn', () => {
  it('fits each face from its own points on the sheet', () => {
    const scene = sceneOf(
      [QUAD, QUAD.map(({ x, y }) => ({ x: x + 10, y }))],
      [similarity(30), similarity(120, true)]
    );
    expect(faceSheetTurn(scene, 0)?.turnDeg).toBeCloseTo(30, 9);
    expect(faceSheetTurn(scene, 1)).toMatchObject({ mirrored: true });
    expect(faceSheetTurn(scene, 1)?.turnDeg).toBeCloseTo(120, 9);
  });

  it('names no turn for a face the scene names no ring for', () => {
    const scene = sceneOf([QUAD], [similarity(0)]);
    expect(faceSheetTurn(scene, 1)).toBeNull();
    const face = scene.faces[0]!;
    // The kernel could not name the ring: no points.
    expect(faceSheetTurn({ ...scene, faces: [{ ...face, points: [] }] }, 0)).toBeNull();
    // An outline the points do not match corner for corner.
    expect(
      faceSheetTurn({ ...scene, faces: [{ ...face, outline: face.outline.slice(1) }] }, 0)
    ).toBeNull();
    // A point that is not on the sheet, or an older schema's scene with no sheet points.
    expect(faceSheetTurn({ ...scene, faces: [{ ...face, points: [0, 1, 2, 9] }] }, 0)).toBeNull();
    expect(faceSheetTurn({ ...scene, sheet_points: [] }, 0)).toBeNull();
  });

  /**
   * The five-panel pleated strip (`implementation-plans/hold-still-face.md`,
   * the evidence its plan measured on this build's kernel): each face's ring
   * on the sheet, and its fold's map from face 1's frame (the kernel's ids,
   * from 1), as `det` and angle. A scene that lays each face so reads each
   * map back.
   */
  const STRIP: readonly { id: number; ring: Point[]; det: 1 | -1; angle: number }[] = [
    { id: 1, ring: [p(-100, -160), p(-60, -160), p(-60, -60), p(-100, -100)], det: 1, angle: 0 },
    { id: 2, ring: [p(-100, -100), p(-60, -60), p(-60, 160), p(-100, 160)], det: -1, angle: 90 },
    { id: 3, ring: [p(60, -160), p(100, -160), p(100, -60), p(60, -100)], det: 1, angle: 0 },
    { id: 4, ring: [p(60, -100), p(100, -60), p(100, 160), p(60, 160)], det: -1, angle: 90 },
    { id: 5, ring: [p(-60, -160), p(-20, -160), p(-20, -100), p(-60, -60)], det: -1, angle: 180 },
    { id: 6, ring: [p(-20, -160), p(20, -160), p(20, -60), p(-20, -100)], det: 1, angle: 0 },
    { id: 7, ring: [p(20, -160), p(60, -160), p(60, -100), p(20, -60)], det: -1, angle: 180 },
    { id: 8, ring: [p(-60, -60), p(-20, -100), p(-20, 160), p(-60, 160)], det: 1, angle: -90 },
    { id: 9, ring: [p(-20, -100), p(20, -60), p(20, 160), p(-20, 160)], det: -1, angle: 90 },
    { id: 10, ring: [p(20, -60), p(60, -100), p(60, 160), p(20, 160)], det: 1, angle: -90 },
  ];

  it('reads the pleated strip’s measured maps back, face for face', () => {
    const scene = sceneOf(
      STRIP.map(({ ring }) => ring),
      STRIP.map(({ det, angle, id }) =>
        similarity(angle, det === -1, 1, { x: id * 13, y: -id * 7 })
      )
    );
    const read = STRIP.map((_, face) => faceSheetTurn(scene, face));
    expect(read.map((fit) => (fit?.mirrored ? -1 : 1))).toEqual(STRIP.map(({ det }) => det));
    expect(read.map((fit) => fit?.turnDeg)).toEqual(STRIP.map(({ angle }) => (angle + 360) % 360));
  });
});

function p(x: number, y: number): Point {
  return { x, y };
}
