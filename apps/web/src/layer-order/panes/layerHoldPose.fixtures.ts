/**
 * A folded figure drawn the way the CP kernel draws one, worked out exactly,
 * for the Hold still pin's pose tests. Imported only by tests.
 *
 * The five-panel pleated strip of the pin's plan
 * (`implementation-plans/hold-still-face.md`, its measured evidence): five
 * 40-wide accordion panels, x from −100 to 100 and y from −160 to 160 (y
 * down), the top folded over at 45° along a zigzag through the pleats. Ten
 * faces, numbered as the kernel numbers them (its ids less one): five above
 * the zigzag, five below.
 *
 * A fold here is what the kernel's is: every face's isometry from the sheet,
 * the one held face's the identity, each other face's its neighbour's
 * composed with the reflection across the crease between them; then the
 * scene's camera, which scales and turns the paper from the front and, from
 * the back, mirrors it first.
 */
import type { OristudioCpFoldedPaperScene } from '../../engine/oristudioCpTypes';
import type { Point } from '../../lib/geometry';

/** `p ↦ [[a, b], [c, d]] p + (e, f)`. */
export interface Affine {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly e: number;
  readonly f: number;
}

const IDENTITY: Affine = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

export function applyAffine(m: Affine, { x, y }: Point): Point {
  return { x: m.a * x + m.b * y + m.e, y: m.c * x + m.d * y + m.f };
}

/** `m` after `n`: `p ↦ m(n(p))`. */
function compose(m: Affine, n: Affine): Affine {
  return {
    a: m.a * n.a + m.b * n.c,
    b: m.a * n.b + m.b * n.d,
    c: m.c * n.a + m.d * n.c,
    d: m.c * n.b + m.d * n.d,
    e: m.a * n.e + m.b * n.f + m.e,
    f: m.c * n.e + m.d * n.f + m.f,
  };
}

function invert(m: Affine): Affine {
  const det = m.a * m.d - m.b * m.c;
  const a = m.d / det;
  const b = -m.b / det;
  const c = -m.c / det;
  const d = m.a / det;
  return { a, b, c, d, e: -(a * m.e + b * m.f), f: -(c * m.e + d * m.f) };
}

/** The reflection across the line through `p` and `q`. */
function reflection(p: Point, q: Point): Affine {
  const length = Math.hypot(q.x - p.x, q.y - p.y);
  const u = (q.x - p.x) / length;
  const v = (q.y - p.y) / length;
  const linear = { a: u * u - v * v, b: 2 * u * v, c: 2 * u * v, d: v * v - u * u };
  return {
    ...linear,
    e: p.x - (linear.a * p.x + linear.b * p.y),
    f: p.y - (linear.c * p.x + linear.d * p.y),
  };
}

const pt = (x: number, y: number): Point => ({ x, y });

/**
 * The strip as an ORIPA `.cp` (1 edge, 2 mountain, 3 valley), for the CP
 * kernel to fold: 27 lines.
 */
export const PLEATED_STRIP_CP = `1 -100 -160 -100 -100
1 -100 -100 -100 160
1 100 -160 100 -60
1 100 -60 100 160
1 -100 -160 -60 -160
1 -60 -160 -20 -160
1 -20 -160 20 -160
1 20 -160 60 -160
1 60 -160 100 -160
1 -100 160 -60 160
1 -60 160 -20 160
1 -20 160 20 160
1 20 160 60 160
1 60 160 100 160
2 -100 -100 -60 -60
3 -60 -60 -20 -100
2 -20 -100 20 -60
3 20 -60 60 -100
2 60 -100 100 -60
3 -60 -160 -60 -60
3 -60 -60 -60 160
2 -20 -160 -20 -100
2 -20 -100 -20 160
3 20 -160 20 -60
3 20 -60 20 160
2 60 -160 60 -100
2 60 -100 60 160
`;

/** The strip's faces on the sheet, by the kernel's index (its id less one). */
export const STRIP_RINGS: readonly (readonly Point[])[] = [
  [pt(-100, -160), pt(-60, -160), pt(-60, -60), pt(-100, -100)],
  [pt(-100, -100), pt(-60, -60), pt(-60, 160), pt(-100, 160)],
  [pt(60, -160), pt(100, -160), pt(100, -60), pt(60, -100)],
  [pt(60, -100), pt(100, -60), pt(100, 160), pt(60, 160)],
  [pt(-60, -160), pt(-20, -160), pt(-20, -100), pt(-60, -60)],
  [pt(-20, -160), pt(20, -160), pt(20, -60), pt(-20, -100)],
  [pt(20, -160), pt(60, -160), pt(60, -100), pt(20, -60)],
  [pt(-60, -60), pt(-20, -100), pt(-20, 160), pt(-60, 160)],
  [pt(-20, -100), pt(20, -60), pt(20, 160), pt(-20, 160)],
  [pt(20, -60), pt(60, -100), pt(60, 160), pt(20, 160)],
];

/** Each face's isometry from the sheet in a fold that holds face 0 (the kernel's face 1) still. */
function stripFromFaceZero(): Affine[] {
  const pleat = (x: number) => reflection(pt(x, -160), pt(x, 160));
  const top = [IDENTITY];
  // Across the pleats, panel after panel, above the zigzag: faces 0, 4, 5, 6, 2.
  for (const x of [-60, -20, 20, 60]) top.push(compose(top[top.length - 1]!, pleat(x)));
  const zigzag = [
    reflection(pt(-100, -100), pt(-60, -60)),
    reflection(pt(-60, -60), pt(-20, -100)),
    reflection(pt(-20, -100), pt(20, -60)),
    reflection(pt(20, -60), pt(60, -100)),
    reflection(pt(60, -100), pt(100, -60)),
  ];
  // Each panel below folds from the one above it, across its piece of the zigzag.
  const bottom = top.map((above, panel) => compose(above, zigzag[panel]!));
  const [t0, t1, t2, t3, t4] = top as [Affine, Affine, Affine, Affine, Affine];
  const [b0, b1, b2, b3, b4] = bottom as [Affine, Affine, Affine, Affine, Affine];
  return [t0, b0, t4, b4, t1, t2, t3, b1, b2, b3];
}

/** The strip folded from face `held` (an index): every face's isometry, that face's the identity. */
export function stripFold(held = 0): Affine[] {
  const fromZero = stripFromFaceZero();
  const undo = invert(fromZero[held]!);
  return fromZero.map((isometry) => compose(undo, isometry));
}

/** A scene's camera: from the front, scaled by `scale`, turned `turnDeg` clockwise and moved; from the back, mirrored across the y axis first. */
export interface StripCamera {
  readonly scale: number;
  readonly turnDeg: number;
  readonly at: Point;
}

const PLAIN_CAMERA: StripCamera = { scale: 1, turnDeg: 0, at: pt(0, 0) };

function cameraOf({ scale, turnDeg, at }: StripCamera, side: 'front' | 'back'): Affine {
  const radians = (turnDeg * Math.PI) / 180;
  const cos = Math.cos(radians) * scale;
  const sin = Math.sin(radians) * scale;
  const turned: Affine = { a: cos, b: -sin, c: sin, d: cos, e: at.x, f: at.y };
  return side === 'front' ? turned : compose(turned, { a: -1, b: 0, c: 0, d: 1, e: 0, f: 0 });
}

/** The scene a fold (`stripFold`) draws from `side`: each face's outline through its isometry and the camera. */
export function stripScene(
  fold: readonly Affine[],
  side: 'front' | 'back' = 'front',
  camera: StripCamera = PLAIN_CAMERA
): OristudioCpFoldedPaperScene {
  const view = cameraOf(camera, side);
  return {
    schema_version: 3,
    flipped: side === 'back',
    sheet: 320,
    faces: STRIP_RINGS.map((ring, face) => {
      const isometry = fold[face]!;
      const det = isometry.a * isometry.d - isometry.b * isometry.c;
      return {
        outline: ring.map((point) => applyAffine(compose(view, isometry), point)),
        points: ring.map((_, corner) => face * 4 + corner),
        front_up: det > 0 === (side === 'front'),
        edges: [],
      };
    }),
    subfaces: [],
    aux_lines: [],
    sheet_points: STRIP_RINGS.flat().map(({ x, y }) => ({ x, y })),
  };
}
