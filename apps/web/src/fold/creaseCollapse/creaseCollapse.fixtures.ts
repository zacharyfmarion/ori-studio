/**
 * Folded scenes for Collapse's tests, written out in the engine's shapes
 * (`foldEngineWire`) the way `scene.rs` builds them: each face's outline is
 * its sheet ring through its map, turned round where it shows its back so it
 * runs counter-clockwise, and each side says what bounds it.
 */
import type { Point } from '../../lib/geometry';
import type {
  FoldIsometry,
  FoldLetter,
  FoldScene,
  FoldSceneCrease,
  FoldSceneCreaseMark,
} from '../engine/foldEngineWire';
import { applyIsometry } from '../canvas/foldCanvasGeometry';

export const IDENTITY: FoldIsometry = [1, 0, 0, 0, 1, 0];

/** A face: its sheet ring by point index, counter-clockwise on the sheet, and its map to the scene. */
export interface FixtureFace {
  ring: number[];
  transform?: FoldIsometry;
}

/** A crease of the face graph inside the paper, between two points. */
export interface FixtureCrease {
  a: number;
  b: number;
  kind: 'fold' | 'flat';
  letter?: FoldLetter;
}

/** A cell of the folded figure and the faces over it, top first. */
export interface FixtureCell {
  polygon: Point[];
  stack: number[];
}

const facing = (t: FoldIsometry) => t[0] * t[4] - t[1] * t[3] > 0;

/** A scene from its faces and creases; with no cells given, each face is a cell of its own. */
export function fixtureScene(
  points: Point[],
  faces: FixtureFace[],
  creases: FixtureCrease[],
  cells?: FixtureCell[],
  marks: FoldSceneCreaseMark[] = []
): FoldScene {
  const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  const inside = new Map(creases.map((crease) => [key(crease.a, crease.b), crease]));
  const sceneCreases: FoldSceneCrease[] = [];
  const named = new Set<string>();
  const name = (a: number, b: number, kind: FoldSceneCrease['kind'], letter: FoldLetter | null) => {
    if (named.has(key(a, b))) return;
    named.add(key(a, b));
    sceneCreases.push({
      id: sceneCreases.length,
      vertices: [a, b],
      from: points[a]!,
      to: points[b]!,
      kind,
      letter,
      made_at: kind === 'border' ? 0 : 1,
    });
  };
  const sceneFaces = faces.map(({ ring, transform = IDENTITY }) => {
    const ids = facing(transform) ? ring : [...ring].reverse();
    const outline = ids.map((id) => applyIsometry(transform, points[id]!));
    const edges = ids.map((id, k) => {
      const next = ids[(k + 1) % ids.length]!;
      const crease = inside.get(key(id, next));
      const kind = crease?.kind ?? 'border';
      name(id, next, kind, crease ? (crease.letter ?? 'valley') : null);
      return { from: outline[k]!, to: outline[(k + 1) % ids.length]!, kind };
    });
    return { outline, points: ids, front_up: facing(transform), edges };
  });
  return {
    schema_version: 3,
    flipped: false,
    sheet: 1,
    faces: sceneFaces,
    subfaces: (cells ?? sceneFaces.map((face, f) => ({ polygon: face.outline, stack: [f] }))).map(
      ({ polygon, stack }) => ({ polygon, faces_top_to_bottom: stack })
    ),
    aux_lines: [],
    sheet_points: points,
    fold_schema: 1,
    view: { flipped: false, rotation: 0 },
    view_transform: IDENTITY,
    face_transforms: faces.map(({ transform = IDENTITY }) => transform),
    creases: sceneCreases,
    lineage: faces.map((_, f) => ({ id: f, parent: null, born: 0 })),
    crease_marks: marks,
  } as FoldScene;
}

/** A strip of the unit square, `x0` to `x1` on the sheet, laid in the scene at `s`·x + `c`, full height. */
export interface Strip {
  x0: number;
  x1: number;
  s: 1 | -1;
  c: number;
}

/**
 * The unit square cut into vertical strips and laid flat in the scene, each
 * by its own map (`s` = 1 shows its front, −1 its back), stacked in `order`
 * (top first) wherever they overlap. Strips that meet on the sheet are joined
 * by a fold where their maps differ and a flat crease where they agree.
 */
export function stripScene(strips: Strip[], order: number[], letter: FoldLetter = 'valley') {
  const xs = [...new Set(strips.flatMap(({ x0, x1 }) => [x0, x1]))].sort((p, q) => p - q);
  const points = xs.flatMap((x) => [
    { x, y: 0 },
    { x, y: 1 },
  ]);
  const bottom = (x: number) => 2 * xs.indexOf(x);
  const top = (x: number) => 2 * xs.indexOf(x) + 1;
  const transformOf = ({ s, c }: Strip): FoldIsometry => [s, 0, c, 0, 1, 0];
  const faces = strips.map((strip) => ({
    ring: [bottom(strip.x0), bottom(strip.x1), top(strip.x1), top(strip.x0)],
    transform: transformOf(strip),
  }));
  const creases: FixtureCrease[] = [];
  strips.forEach((left) => {
    const right = strips.find((other) => other.x0 === left.x1);
    if (!right) return;
    const same = left.s === right.s && left.c === right.c;
    creases.push({ a: bottom(left.x1), b: top(left.x1), kind: same ? 'flat' : 'fold', letter });
  });
  const placed = strips.map(({ x0, x1, s, c }) => [
    Math.min(s * x0 + c, s * x1 + c),
    Math.max(s * x0 + c, s * x1 + c),
  ]);
  const us = [...new Set(placed.flat())].sort((p, q) => p - q);
  const cells: FixtureCell[] = [];
  for (let k = 1; k < us.length; k += 1) {
    const u0 = us[k - 1]!;
    const u1 = us[k]!;
    const middle = (u0 + u1) / 2;
    const stack = order.filter((f) => placed[f]![0]! < middle && placed[f]![1]! > middle);
    if (stack.length === 0) continue;
    cells.push({
      polygon: [
        { x: u0, y: 0 },
        { x: u1, y: 0 },
        { x: u1, y: 1 },
        { x: u0, y: 1 },
      ],
      stack,
    });
  }
  return fixtureScene(points, faces, creases, cells);
}

/** The unit square folded in half like a book: the left half where it lies, the right half over it, its back up. */
export function bookScene(): FoldScene {
  return stripScene(
    [
      { x0: 0, x1: 0.5, s: 1, c: 0 },
      { x0: 0.5, x1: 1, s: -1, c: 1 },
    ],
    [1, 0]
  );
}

/**
 * A pleat, three layers that alternate which side they show: the bottom
 * layer 0–0.4 where it lies, the middle 0.4–0.6 folded back over it (its back
 * up, on 0.2–0.4), the top 0.6–1 folded forward again (its front up, on
 * 0.2–0.6, past the bottom layer's edge).
 */
export function pleatScene(): FoldScene {
  return stripScene(
    [
      { x0: 0, x1: 0.4, s: 1, c: 0 },
      { x0: 0.4, x1: 0.6, s: -1, c: 0.8 },
      { x0: 0.6, x1: 1, s: 1, c: -0.4 },
    ],
    [2, 1, 0]
  );
}

/**
 * A roll fold: thirds of the square on 0–1/3, the first where it lies on
 * top, the second folded under it (its back up, at the bottom), the third
 * folded back up between them (its front up): the top two layers face the
 * same way.
 */
export function rollScene(): FoldScene {
  return stripScene(
    [
      { x0: 0, x1: 1 / 3, s: 1, c: 0 },
      { x0: 1 / 3, x1: 2 / 3, s: -1, c: 2 / 3 },
      { x0: 2 / 3, x1: 1, s: 1, c: -2 / 3 },
    ],
    [0, 2, 1]
  );
}

/** The flat unit square, uncreased: the sheet a sequence starts from. */
export function flatSquare(): FoldScene {
  return stripScene([{ x0: 0, x1: 1, s: 1, c: 0 }], [0]);
}

/** The flat unit square with a precrease along x = 0.5: two faces, one layer. */
export function precreasedSquare(): FoldScene {
  return stripScene(
    [
      { x0: 0, x1: 0.5, s: 1, c: 0 },
      { x0: 0.5, x1: 1, s: 1, c: 0 },
    ],
    [0, 1]
  );
}
