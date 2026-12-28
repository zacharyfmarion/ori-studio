import type { ConnectedSpread } from '@oristudio/layer-spread';
export type { ConnectedSpread } from '@oristudio/layer-spread';
/**
 * A flat folded picture's layers spread apart, one of two ways (Phase 13 of
 * the diagram workspace, `implementation-plans/diagram-distortion.md`):
 *
 * - **By depth** (`layerSpread`): each layer beneath the nearest moved a
 *   little further in one direction on the screen, so the edges a stack
 *   hides peek out. It is Akitaya's depth shift,
 *   `D(v) = V(v) + p · z(v) / z_max · d`, which the *Affine Distortions*
 *   paper (Morisue) sets aside.
 * - **Affine** (`affineSpread`): that paper's own distortion, as DEFOX draws
 *   it — every point moved part of the way back toward where it lies on the
 *   sheet, or skewed about an axis, so flaps that are not joined part.
 *
 * Either is a choice about the picture: the fold and its layer order are what
 * the kernel said, and the painter's order that `foldedFlatPaperScene` draws
 * in is not touched.
 *
 * # A flat crease is no fold
 *
 * Both spread *display layers* (`foldedDisplayLayers.ts`), not faces: the
 * faces a precrease, or any flat crease, cuts a layer into lie in one physical
 * layer with one isometry, so they take one level, one place in the order and
 * one field, and the picture is the one the paper would give without the
 * crease. The rest of this note is the depth spread's.
 *
 * # Depth is the layer count from the viewer
 *
 * A layer's level is the longest chain of layers stacked over it as seen,
 * read from consecutive pairs of every subface's stack: a layer nothing lies
 * on is 0 and every layer is one below the one on it, so symmetric parts of a
 * model step alike. A woven component has no such chain, so there the painter's
 * order decides: a pair whose upper face is not drawn after its lower one is
 * the pair that order broke, and is left out.
 *
 * # Vertices keep creases joined
 *
 * A sheet vertex steps by the mean level of the layers round it — the layers
 * whose outline names it (`OristudioCpFoldedPaperFace.points`), each once — so
 * the two faces of a crease move its ends alike and the crease kinks between
 * their depths, while the corners a fold lays on one place part. A point
 * inside a layer, or along its edge, moves by mean value coordinates over the
 * vertex steps round the layer's outline (`displayLayerOutlines`, which leaves
 * out the points only a flat crease made): linear along each edge, so a line
 * ending on a crease stays on it. A face whose outline the kernel could not
 * name steps whole, by its own level; so does every face of a layer that
 * cannot be outlined, by its own corners.
 *
 * # In scene px, on the screen
 *
 * The direction is a diagram convention — "the peeking edges are the layers
 * beneath" — so it is taken on the screen, after the pose's turn and side,
 * and a step is a vector in scene px added to the turned point. Its length is
 * a fraction of the model: the longest side of the folded faces' bounds in
 * the kernel's units, before any turn, so rotating does not change it.
 *
 * Pure.
 */

import type {
  OristudioCpFoldedPaperScene,
  OristudioCpFoldedPaperSubface,
} from '../../engine/oristudioCpTypes';
import type { Point } from '../../lib/geometry';
import type { ScenePoint } from '../../lib/paper/paperScene';
import {
  displayLayerOutlines,
  foldedDisplayLayers,
  namedFaces,
  ringArea,
  type FoldedDisplayLayers,
  type FoldedLayerOutline,
} from './foldedDisplayLayers';

/** Where deeper layers step to, on the screen. */
export type SpreadDirection =
  'up-left' | 'up' | 'up-right' | 'right' | 'down-right' | 'down' | 'down-left' | 'left';

export const SPREAD_DIRECTIONS: readonly SpreadDirection[] = [
  'up-left',
  'up',
  'up-right',
  'right',
  'down-right',
  'down',
  'down-left',
  'left',
];

/** The two ways a picture's layers are spread: by depth, or DEFOX's affine opening. */
export type SpreadKind = 'depth' | 'affine' | 'connected';

/** The kinds, in the order every surface offers them: affine first, the default (Zach, 2026-10-05). */
export const SPREAD_KINDS: readonly SpreadKind[] = ['connected', 'affine', 'depth'];

/** A depth spread: how far the deepest layer moves, and which way. */
export interface DepthSpreadOptions {
  kind: 'depth';
  /** The deepest layer's step as a fraction of the model's size. */
  amount: number;
  toward: SpreadDirection;
}

/** Which layer an affine spread holds still: the one on top, or the one at the bottom, as the front sees them. */
export type SpreadKeep = 'top' | 'bottom';

export const SPREAD_KEEPS: readonly SpreadKeep[] = ['top', 'bottom'];

/**
 * DEFOX's affine distortion (`affineSpread`): every point moves `amount` (τ)
 * of the way back toward where it lies on the sheet laid under the face held
 * still — at `skew` 0 — or, at `skew` 1, toward it along the axis at
 * `axisDeg` and away from it across that axis.
 */
export interface AffineSpreadOptions {
  kind: 'affine';
  /** τ: how far a point moves toward its place on the sheet, as a fraction of the way. */
  amount: number;
  keep: SpreadKeep;
  /** q, 0 to 1: how much of the opening is the skew about the axis. */
  skew: number;
  /** θ, in degrees from the sheet's +x toward its +y (the crease pattern's own frame, y down). */
  axisDeg: number;
}

/** A step's spread, of either kind. */
export type LayerSpreadOptions = DepthSpreadOptions | AffineSpreadOptions | ConnectedSpread;

/** The spread of one picture. */
export interface LayerSpread {
  /** Per face, its display layer's level: the longest chain of layers over it as seen, 0 for one nothing lies on. */
  readonly levels: Int32Array;
  /** The deepest level; 0 when nothing is stacked, and then nothing moves. */
  readonly zMax: number;
  /**
   * The step, in scene px, of a point on a face — given in the kernel's
   * coordinates, as the face's outline is — to add to where the picture
   * places it.
   */
  offset(face: number, point: Point): ScenePoint;
}

const DIAGONAL = Math.SQRT1_2;

/** The unit step toward a direction, in scene px (y grows down the screen). */
export function spreadUnit(toward: SpreadDirection): ScenePoint {
  switch (toward) {
    case 'up-left':
      return [-DIAGONAL, -DIAGONAL];
    case 'up':
      return [0, -1];
    case 'up-right':
      return [DIAGONAL, -DIAGONAL];
    case 'right':
      return [1, 0];
    case 'down-right':
      return [DIAGONAL, DIAGONAL];
    case 'down':
      return [0, 1];
    case 'down-left':
      return [-DIAGONAL, DIAGONAL];
    case 'left':
      return [-1, 0];
  }
}

/** What a spread needs of the picture besides the kernel's scene. */
export interface LayerSpreadFrame {
  /** Scene px per kernel unit. */
  scale: number;
  /** Within this of a corner or an edge a point is on it, in kernel units (`foldedSceneEpsilon`). */
  epsilon: number;
}

/**
 * The spread of a kernel scene drawn in `order` — the faces back to front, as
 * `foldedFlatPaperScene` paints them.
 */
export function layerSpread(
  kernel: OristudioCpFoldedPaperScene,
  order: readonly number[],
  { amount, toward }: Pick<DepthSpreadOptions, 'amount' | 'toward'>,
  { scale, epsilon }: LayerSpreadFrame
): LayerSpread {
  const layers = foldedDisplayLayers(kernel);
  const { levels, zMax } = layerLevels(kernel.faces.length, kernel.subfaces, order, layers);
  if (zMax === 0) return { levels, zMax, offset: () => [0, 0] };
  const [ux, uy] = spreadUnit(toward);
  const reach = (amount * foldedModelSize(kernel) * scale) / zMax;
  const step = (level: number): ScenePoint => [reach * level * ux, reach * level * uy];
  const isNamed = namedFaces(kernel);
  // A layer drawn in pieces keeps a level per face (`layerLevels`), and its faces are read as they are.
  const outlines = displayLayerOutlines(kernel, layers, epsilon).map((outline, layer) => {
    const faces = layers.layers[layer]!;
    return faces.every((face) => levels[face] === levels[faces[0]!]) ? outline : null;
  });
  const vertexLevel = meanVertexLevels(kernel, levels, layers, outlines, isNamed);
  const offset = (face: number, point: Point): ScenePoint => {
    const source = kernel.faces[face];
    if (!source) return [0, 0];
    if (!isNamed[face]) return step(levels[face]!);
    // The layer's outline when it has one: the face it would be without its flat creases.
    const { points, outline } = outlines[layers.layerOf[face]!] ?? source;
    const weights = meanValueWeights(outline, point, epsilon);
    let level = 0;
    if (weights) {
      weights.forEach((weight, corner) => {
        level += weight * vertexLevel[points[corner]!]!;
      });
    } else {
      // A ring with no inside to speak of: its corners' mean.
      for (const vertex of points) level += vertexLevel[vertex]!;
      level /= points.length;
    }
    return step(level);
  };
  return { levels, zMax, offset };
}

/** DEFOX's affine distortion of one picture. */
export interface AffineSpread {
  /**
   * The face held still, and with it every face of its display layer; null
   * when none can be — no face is named on the sheet — and then nothing moves.
   */
  readonly anchor: number | null;
  /**
   * The move of a point on a face, in the kernel's coordinates as the face's
   * outline is: added to the point before the picture places it, so the
   * picture's turn and side turn it with the model.
   */
  offset(face: number, point: Point): Point;
}

const NO_MOVE: Point = { x: 0, y: 0 };
const HELD: AffineSpread = { anchor: null, offset: () => NO_MOVE };

/**
 * DEFOX's distortion (`distortionfolder/distortion.js`, Morisue's *Affine
 * Distortions*): `VD = (I + A)⁻¹ (Vf + A·C)` with `p = τ / (1 − τ)` and
 * `A = p((1 − q) I + q R(2θ))`, `R(φ) = [[cos φ, sin φ], [sin φ, −cos φ]]`
 * the reflection about the line at θ. `Vf` is where a point is folded, `C`
 * where it lies on the sheet laid under the face held still, both in that
 * face's frame — so `A`, given in the sheet's frame, is carried into the
 * scene's by the face's own map from the sheet: `A_s = M A M⁻¹`, `M` that
 * map's linear part, which turns and mirrors the axis with the paper.
 *
 * The paper held still is the display layer on top, or at the bottom, over
 * the most of the picture, as the front sees it: a back pass reads its stacks
 * bottom-up, so turning the model over keeps the same paper still and the
 * picture is the front's mirrored. It does not move (its `Vf` is its `C`),
 * and nor does any face of it: a precrease across it changes nothing. A sheet
 * vertex moves by the formula; a point inside a face by mean value
 * coordinates over its corners' moves, which is the formula itself there, the
 * map being affine on a face — and one map on a whole layer, whose faces
 * share an isometry. A face the kernel could not name on the sheet does not
 * move.
 */
export function affineSpread(
  kernel: OristudioCpFoldedPaperScene,
  { amount, keep, skew, axisDeg }: Omit<AffineSpreadOptions, 'kind'>,
  { epsilon }: Pick<LayerSpreadFrame, 'epsilon'>
): AffineSpread {
  const onSheet = sheetNamedFaces(kernel);
  const anchor = anchorFace(kernel, keep, onSheet, foldedDisplayLayers(kernel));
  if (anchor === null) return HELD;
  const still = kernel.faces[anchor]!;
  const toScene = fitAffine(
    still.points.map((vertex) => kernel.sheet_points[vertex]!),
    still.outline
  );
  const unmap = toScene && invert(toScene.linear);
  if (!toScene || !unmap) return HELD;

  const p = amount / (1 - amount);
  const phi = (2 * axisDeg * Math.PI) / 180;
  const [r1, r2] = [p * (1 - skew), p * skew];
  const onTheSheet: Mat2 = [
    r1 + r2 * Math.cos(phi),
    r2 * Math.sin(phi),
    r2 * Math.sin(phi),
    r1 - r2 * Math.cos(phi),
  ];
  const inTheScene = multiply(multiply(toScene.linear, onTheSheet), unmap);
  // I + A has eigenvalues 1 + p and 1 + p(1 − 2q), never 0 for τ < ½.
  const settle = invert([1 + inTheScene[0], inTheScene[1], inTheScene[2], 1 + inTheScene[3]]);
  if (!settle) return HELD;

  const moves = new Map<number, Point>();
  kernel.faces.forEach(({ points, outline }, face) => {
    if (!onSheet[face]) return;
    points.forEach((vertex, corner) => {
      if (moves.has(vertex)) return;
      const folded = outline[corner]!;
      const pull = transform(inTheScene, place(toScene, kernel.sheet_points[vertex]!));
      const settled = transform(settle, { x: folded.x + pull.x, y: folded.y + pull.y });
      moves.set(vertex, { x: settled.x - folded.x, y: settled.y - folded.y });
    });
  });

  const offset = (face: number, point: Point): Point => {
    const source = kernel.faces[face];
    if (!source || !onSheet[face]) return NO_MOVE;
    const weights = meanValueWeights(source.outline, point, epsilon);
    let [x, y] = [0, 0];
    source.points.forEach((vertex, corner) => {
      // A ring with no inside to speak of: its corners' mean.
      const weight = weights ? weights[corner]! : 1 / source.points.length;
      const move = moves.get(vertex)!;
      x += weight * move.x;
      y += weight * move.y;
    });
    return { x, y };
  };
  return { anchor, offset };
}

/** Per face, whether its outline is named point for point and every point it names has a place on the sheet. */
function sheetNamedFaces(kernel: OristudioCpFoldedPaperScene): boolean[] {
  const sheet = kernel.sheet_points.length;
  return namedFaces(kernel).map(
    (named, face) => named && kernel.faces[face]!.points.every((vertex) => vertex < sheet)
  );
}

/**
 * The face an affine spread holds still: of the display layers on top of
 * their stacks — or at the bottom — the one over the most area, as the front
 * sees them, a tie going to the layer with the lower least face; and of that
 * layer's faces, the one over the most, the lower index on a tie. Null when no
 * named face is on top, or at the bottom, anywhere.
 */
function anchorFace(
  kernel: OristudioCpFoldedPaperScene,
  keep: SpreadKeep,
  onSheet: readonly boolean[],
  { layerOf, layers }: FoldedDisplayLayers
): number | null {
  // A back pass reads its stacks bottom-up: its top is the front's bottom.
  const top = (keep === 'top') !== kernel.flipped;
  const area = new Float64Array(kernel.faces.length);
  for (const { polygon, faces_top_to_bottom: stack } of kernel.subfaces) {
    const face = top ? stack[0] : stack[stack.length - 1];
    if (face === undefined || face >= area.length || !onSheet[face]) continue;
    area[face] += Math.abs(ringArea(polygon));
  }
  const layerArea = new Float64Array(layers.length);
  area.forEach((covered, face) => {
    layerArea[layerOf[face]!] += covered;
  });
  // Symmetric layers cover the same area to the last few bits: the lower index, every time.
  const most = (covered: ArrayLike<number>, among: Iterable<number>): number | null => {
    let best: number | null = null;
    for (const at of among) {
      if (covered[at]! > 0 && (best === null || covered[at]! > covered[best]! * (1 + 1e-9)))
        best = at;
    }
    return best;
  };
  const layer = most(layerArea, layers.keys());
  return layer === null ? null : most(area, layers[layer]!);
}

/** A 2 × 2 matrix, row by row. */
type Mat2 = [number, number, number, number];

interface Affine {
  linear: Mat2;
  offset: Point;
}

function multiply([a, b, c, d]: Mat2, [e, f, g, h]: Mat2): Mat2 {
  return [a * e + b * g, a * f + b * h, c * e + d * g, c * f + d * h];
}

function invert([a, b, c, d]: Mat2): Mat2 | null {
  const det = a * d - b * c;
  const size = Math.max(Math.abs(a), Math.abs(b), Math.abs(c), Math.abs(d));
  if (!Number.isFinite(det) || Math.abs(det) <= 1e-12 * size * size) return null;
  return [d / det, -b / det, -c / det, a / det];
}

function transform([a, b, c, d]: Mat2, { x, y }: Point): Point {
  return { x: a * x + b * y, y: c * x + d * y };
}

function place({ linear, offset }: Affine, point: Point): Point {
  const { x, y } = transform(linear, point);
  return { x: x + offset.x, y: y + offset.y };
}

/**
 * The affine map taking `from` onto `to`, fitted by least squares over every
 * pair; null for fewer than three points or ones with no area.
 */
function fitAffine(from: readonly Point[], to: readonly Point[]): Affine | null {
  const n = from.length;
  if (n < 3 || to.length !== n) return null;
  const mean = (points: readonly Point[]): Point => ({
    x: points.reduce((sum, { x }) => sum + x, 0) / n,
    y: points.reduce((sum, { y }) => sum + y, 0) / n,
  });
  const [f, t] = [mean(from), mean(to)];
  // M = Σ (tᵢ − t̄)(fᵢ − f̄)ᵀ · (Σ (fᵢ − f̄)(fᵢ − f̄)ᵀ)⁻¹
  const spread: Mat2 = [0, 0, 0, 0];
  const cross: Mat2 = [0, 0, 0, 0];
  for (let i = 0; i < n; i += 1) {
    const [fx, fy] = [from[i]!.x - f.x, from[i]!.y - f.y];
    const [tx, ty] = [to[i]!.x - t.x, to[i]!.y - t.y];
    spread[0] += fx * fx;
    spread[1] += fx * fy;
    spread[3] += fy * fy;
    cross[0] += tx * fx;
    cross[1] += tx * fy;
    cross[2] += ty * fx;
    cross[3] += ty * fy;
  }
  spread[2] = spread[1];
  const unspread = invert(spread);
  if (!unspread) return null;
  const linear = multiply(cross, unspread);
  const moved = transform(linear, f);
  return { linear, offset: { x: t.x - moved.x, y: t.y - moved.y } };
}

/**
 * Per face, its display layer's level — the longest chain of layers stacked
 * over it as seen — and the deepest of those. A pair whose upper face is not
 * later in `order` than its lower one is the pair a woven component's order
 * broke, and is left out — which leaves every pair pointing forward in
 * `order`, so one pass from the front settles each layer after everything
 * over it.
 *
 * A layer counts as one only where `order` draws it in one run, as
 * `foldedPaintOrder` does every layer outside a woven component: there no pair
 * can run from one of its faces back to another. A layer drawn in pieces —
 * one a woven component threads — keeps a level per face. Without `layers`
 * every face is a layer of its own. Exported for the tests and the Diagram's
 * captures.
 */
export function layerLevels(
  faceCount: number,
  subfaces: readonly OristudioCpFoldedPaperSubface[],
  order: readonly number[],
  layers?: FoldedDisplayLayers
): { levels: Int32Array; zMax: number } {
  const position = new Int32Array(faceCount).fill(-1);
  order.forEach((face, at) => {
    if (face >= 0 && face < faceCount) position[face] = at;
  });
  // Each face's node: its layer's least face, when the layer is drawn in one run; else the face itself.
  const node = Int32Array.from({ length: faceCount }, (_, face) => face);
  for (const faces of layers?.layers ?? []) {
    if (faces.length < 2) continue;
    const at = faces.map((face) => (face < faceCount ? position[face]! : -1));
    if (at.some((p) => p < 0) || Math.max(...at) - Math.min(...at) + 1 !== faces.length) continue;
    for (const face of faces) node[face] = faces[0]!;
  }
  const over: number[][] = Array.from({ length: faceCount }, () => []);
  for (const { faces_top_to_bottom: stack } of subfaces) {
    for (let i = 0; i + 1 < stack.length; i += 1) {
      const upper = stack[i]!;
      const lower = stack[i + 1]!;
      if (upper >= faceCount || lower >= faceCount) continue;
      if (position[lower]! < 0 || position[upper]! <= position[lower]!) continue;
      if (node[upper] === node[lower]) continue;
      over[node[lower]!]!.push(node[upper]!);
    }
  }
  const nodeLevel = new Int32Array(faceCount).fill(-1);
  let zMax = 0;
  // A node's faces are one run of `order`, so everything over it is settled by the first of them met from the front.
  for (let at = order.length - 1; at >= 0; at -= 1) {
    const face = order[at]!;
    if (face < 0 || face >= faceCount || nodeLevel[node[face]!]! >= 0) continue;
    let level = 0;
    for (const upper of over[node[face]!]!) level = Math.max(level, nodeLevel[upper]! + 1);
    nodeLevel[node[face]!] = level;
    zMax = Math.max(zMax, level);
  }
  const levels = Int32Array.from(node, (of) => Math.max(nodeLevel[of]!, 0));
  return { levels, zMax };
}

/**
 * Per wireframe point, the mean level of the display layers round it, each
 * once: those whose outline (`displayLayerOutlines`) names it — or, for a
 * layer that has none, any of whose named faces does. A point only a flat
 * crease made is on no outline; it takes the mean of the layers whose faces
 * name it, for the faces read as they are. 0 for a point nothing names.
 */
function meanVertexLevels(
  kernel: OristudioCpFoldedPaperScene,
  levels: Int32Array,
  { layers }: FoldedDisplayLayers,
  outlines: readonly (FoldedLayerOutline | null)[],
  isNamed: readonly boolean[]
): Float64Array {
  let count = 0;
  kernel.faces.forEach(({ points }, face) => {
    if (isNamed[face]) for (const vertex of points) count = Math.max(count, vertex + 1);
  });
  const sum = new Float64Array(count);
  const seen = new Int32Array(count);
  const rawSum = new Float64Array(count);
  const rawSeen = new Int32Array(count);
  layers.forEach((faces, layer) => {
    // A layer drawn in pieces keeps a level per face (`layerLevels`): each of its faces counts for itself.
    const whole = faces.every((face) => levels[face] === levels[faces[0]!]);
    for (const unit of whole ? [faces] : faces.map((face) => [face])) {
      const level = levels[unit[0]!]!;
      const named = new Set(
        unit.flatMap((face) => (isNamed[face] ? kernel.faces[face]!.points : []))
      );
      for (const vertex of named) {
        rawSum[vertex] += level;
        rawSeen[vertex] += 1;
      }
      const outline = whole ? outlines[layer] : null;
      for (const vertex of outline ? new Set(outline.points) : named) {
        sum[vertex] += level;
        seen[vertex] += 1;
      }
    }
  });
  return sum.map((total, vertex) => {
    if (seen[vertex]! > 0) return total / seen[vertex]!;
    return rawSeen[vertex]! > 0 ? rawSum[vertex]! / rawSeen[vertex]! : 0;
  });
}

/**
 * The model's size, for the amount: the longest side of the folded faces'
 * bounds in the kernel's units — the picture before the pose turns it. Zero
 * for a scene with no outline.
 */
export function foldedModelSize(kernel: Pick<OristudioCpFoldedPaperScene, 'faces'>): number {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const { outline } of kernel.faces) {
    for (const { x, y } of outline) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  return minX === Infinity ? 0 : Math.max(maxX - minX, maxY - minY);
}

/**
 * Mean value coordinates of `point` over `ring` (Floater 2003; Hormann and
 * Floater 2006 for any simple polygon, convex or not): weights that sum to 1
 * and reproduce linear functions. Within `epsilon` of a corner the weight is
 * all that corner's — the nearest one's — and within `epsilon` of an edge it
 * is shared linearly between the edge's ends, where the formula itself is
 * 0/0. Null for a ring whose weights do not add up to anything: no points, or
 * a ring with no area seen from the point. Exported for the tests.
 */
export function meanValueWeights(
  ring: readonly Point[],
  point: Point,
  epsilon: number
): number[] | null {
  const n = ring.length;
  if (n === 0) return null;
  const weights = new Array<number>(n).fill(0);
  const sx = ring.map((corner) => corner.x - point.x);
  const sy = ring.map((corner) => corner.y - point.y);
  const r = sx.map((x, i) => Math.hypot(x, sy[i]!));

  let nearest = -1;
  for (let i = 0; i < n; i += 1) {
    if (r[i]! <= epsilon && (nearest < 0 || r[i]! < r[nearest]!)) nearest = i;
  }
  if (nearest >= 0) {
    weights[nearest] = 1;
    return weights;
  }

  // tan(αᵢ / 2) of the angle the edge i → i + 1 spans from the point, signed.
  const tanHalf = new Array<number>(n);
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    const cross = sx[i]! * sy[j]! - sy[i]! * sx[j]!;
    const dot = sx[i]! * sx[j]! + sy[i]! * sy[j]!;
    const length = Math.hypot(sx[j]! - sx[i]!, sy[j]! - sy[i]!);
    if (dot < 0 && Math.abs(cross) <= epsilon * length) {
      // On the edge: its ends share the weight by distance.
      weights[i] = r[j]! / (r[i]! + r[j]!);
      weights[j] = r[i]! / (r[i]! + r[j]!);
      return weights;
    }
    tanHalf[i] = cross / (r[i]! * r[j]! + dot);
  }
  let total = 0;
  for (let i = 0; i < n; i += 1) {
    const weight = (tanHalf[(i + n - 1) % n]! + tanHalf[i]!) / r[i]!;
    weights[i] = weight;
    total += weight;
  }
  if (!Number.isFinite(total) || Math.abs(total) < Number.EPSILON) return null;
  return weights.map((weight) => weight / total);
}
