/**
 * What the layers of a flat state can be opened with (`RecordedLayers`): the
 * app's own spreads of it, worked out once as a diagram is recorded, for each
 * vertex of the paper that a player opens (`diagram/player/layerWays.ts`).
 *
 * Pure but for the solver it is handed.
 */
import { barycentric, type Point as Pair, type Triangle } from '@oristudio/layer-spread';
import {
  fitAffine,
  multiply,
  type Affine,
  type Mat2,
} from '../../cp-workspace/folded/affineOpening';
import { foldedPaintOrder, foldedSceneEpsilon } from '../../cp-workspace/folded/foldedFlatScene';
import {
  affineSpread,
  layerSpread,
  SPREAD_KEEPS,
  type LayerSpread,
  type SpreadKeep,
} from '../../cp-workspace/folded/foldedLayerSpread';
import type { OristudioCpFoldedPaperScene } from '../../engine/oristudioCpTypes';
import type { FoldMovingPaper } from '../../fold/engine/foldEngineMotionWire';
import type { FoldScene } from '../../fold/engine/foldEngineWire';
import type { PreparedConnectedSpread } from '../../layer-spread/connectedScene';
import type { Point } from '../../lib/geometry';
import { triangulateSpreadFace } from '../../paper3d/triangulateSpreadFace';
import { foldScenePattern } from '../fold/foldStepPicture';
import { cornersOf, panelAt, sheetPlaceOf } from '../player/layerWays';
import type { RecordedLayers, RecordedLift } from '../player/recordedDiagram';

/** Solves how high Default lifts each layer of a fold. Rejects for a fold that it cannot open. */
export type SolveSpread = (fold: OristudioCpFoldedPaperScene) => Promise<PreparedConnectedSpread>;

/** The video's paper as it lies in a flat state, at the first or the last of its moments. */
export interface LyingPaper {
  scene: FoldScene;
  paper: FoldMovingPaper;
  atEnd: boolean;
}

/** The model as Fold shows it, in the units the app spreads pictures in, and what opens it. */
export interface StateSpreads {
  scene: FoldScene;
  front: OristudioCpFoldedPaperScene;
  triangles: readonly FaceTriangle[];
  solved: PreparedConnectedSpread | null;
  /** From the model's own front, and from its back. */
  deep: readonly [DeepSide, DeepSide];
  /** The face that Affine holds still. */
  holds: Readonly<Record<SpreadKeep, number | null>>;
}

interface DeepSide {
  seen: OristudioCpFoldedPaperScene;
  offset: LayerSpread['offset'];
}

interface FaceTriangle {
  face: number;
  /** By their names in the state (`sheet_points`). */
  corners: Triangle;
}

/** Where a vertex is: how much of each corner of a face's triangle makes it up. */
interface OnFace extends FaceTriangle {
  weights: readonly [number, number, number];
}

/** So little outside a triangle, as a share of it, is on it: places are single floats. */
const TOUCH = 1e-7;
/** And so much is not on that state's sheet. */
const OFF = 0.01;

export async function spreadsOfState(scene: FoldScene, solve: SolveSpread): Promise<StateSpreads> {
  const front = foldScenePattern(scene, 'front');
  const back = foldScenePattern(scene, 'back');
  const epsilon = foldedSceneEpsilon(front);
  const deep = (seen: OristudioCpFoldedPaperScene): DeepSide => {
    const whole = { amount: 1, toward: 'right' } as const;
    return { seen, ...layerSpread(seen, foldedPaintOrder(seen), whole, { scale: 1, epsilon }) };
  };
  const held = (keep: SpreadKeep) =>
    affineSpread(front, { amount: 0.1, keep, skew: 0, axisDeg: 0 }, { epsilon }).anchor;
  const named = scene.sheet_points.map(({ x, y }): Pair => [x, y]);
  return {
    scene,
    front,
    triangles: scene.faces.flatMap(({ points }, face) =>
      triangulateSpreadFace(points, named).map((corners) => ({ face, corners }))
    ),
    // One that the app cannot open this way either opens in the two others.
    solved: await solve(front).catch(() => null),
    deep: front.flipped ? [deep(back), deep(front)] : [deep(front), deep(back)],
    holds: Object.fromEntries(SPREAD_KEEPS.map((keep) => [keep, held(keep)])) as Record<
      SpreadKeep,
      number | null
    >,
  };
}

/** Null for paper that is not that state's. */
export function layersOfPaper(
  spreads: StateSpreads,
  { paper, atEnd }: Pick<LyingPaper, 'paper' | 'atEnd'>
): RecordedLayers | null {
  const { front, solved, deep, holds, scene } = spreads;
  const count = paper.sheet.length / 2;
  const vertices = Array.from({ length: count }, (_, v) => onFaceOf(spreads, sheetPoint(paper, v)));
  if (!vertices.every((one) => one !== null)) return null;
  const first = atEnd ? paper.places.length - 3 * count : 0;
  const lies = fitAffine(
    vertices.map((vertex) => foldedAt(front, vertex)),
    vertices.map((_, v) => ({
      x: paper.places[first + 3 * v]!,
      y: paper.places[first + 3 * v + 1]!,
    }))
  );
  if (!lies) return null;
  const perUnit = front.sheet / scene.sheet;
  // The picture's y goes down, the paper's up: seen from the same side, one is the other mirrored.
  const isSeenFromAbove = determinant(lies.linear) < 0;
  return {
    up: isSeenFromAbove !== front.flipped ? 1 : -1,
    lift: solved && liftOf(solved, vertices, lies),
    holds: {
      top: holds.top === null ? null : panelOn(spreads, paper, holds.top),
      bottom: holds.bottom === null ? null : panelOn(spreads, paper, holds.bottom),
    },
    deep: bothSides((side) => {
      const { seen, offset } = deep[side];
      return vertices.map((vertex) => offset(vertex.face, foldedAt(seen, vertex))[0] / perUnit);
    }),
  };
}

/** The panel of a paper that is part of a state's face, or has it as a part. */
export function panelOn(
  { triangles, scene }: Pick<StateSpreads, 'triangles' | 'scene'>,
  paper: FoldMovingPaper,
  face: number
): number | null {
  for (const { face: of, corners } of triangles) {
    if (of !== face) continue;
    const places = corners.map((name) => scene.sheet_points[name]!);
    const middle = [mean(places.map(({ x }) => x)), mean(places.map(({ y }) => y))] as const;
    const panel = panelAt(paper, sheetPlaceOf(paper, middle));
    if (panel !== null) return panel;
  }
  return null;
}

/** The panels that show somewhere with the layers closed, to somebody who sees the front of the model, or its back. */
export function panelsShowing(
  spreads: StateSpreads,
  paper: FoldMovingPaper,
  seesFront: boolean
): Set<number> {
  const { subfaces, flipped } = spreads.front;
  const onTop = new Set(
    subfaces.map(({ faces_top_to_bottom: stack }) => stack.at(seesFront !== flipped ? 0 : -1))
  );
  const panels = Array.from({ length: paper.ring_start.length - 1 }, (_, panel) => panel);
  return new Set(
    panels.filter((panel) => {
      const on = onFaceOf(spreads, placeInside(paper, panel));
      return on !== null && onTop.has(on.face);
    })
  );
}

/** The middle of the largest triangle of a panel. */
function placeInside(paper: FoldMovingPaper, panel: number): Pair {
  const places = cornersOf(paper, panel).map((v) => sheetPoint(paper, v));
  const ids = places.map((_, k) => k);
  const [first, ...others] = triangulateSpreadFace(ids, places).map((corners) =>
    corners.map((k) => places[k]!)
  );
  const largest = others.reduce((a, b) => (areaOf(b) > areaOf(a) ? b : a), first!);
  return [mean(largest.map(([x]) => x)), mean(largest.map(([, y]) => y))];
}

const areaOf = ([[ax, ay], [bx, by], [cx, cy]]: readonly Pair[]) =>
  Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));

/** The solver's answer, in its own units and turned its own way, taken to the paper. */
function liftOf(
  { source, solution }: PreparedConnectedSpread,
  vertices: readonly OnFace[],
  lies: Affine
): RecordedLift {
  const { input, frame } = source;
  const index = new Map(source.vertices.map((name, at) => [name, at]));
  const mix = ({ corners, weights }: OnFace, of: (at: number) => number) =>
    corners.reduce((sum, name, k) => sum + weights[k]! * of(index.get(name)!), 0);
  const onPaper = multiply(lies.linear, [frame.ex[0], frame.ey[0], frame.ex[1], frame.ey[1]]);
  const unit = Math.sqrt(Math.abs(determinant(onPaper)));
  const heights = vertices.map((vertex) => unit * mix(vertex, (at) => solution.heights[at]!));
  return {
    heights: Float32Array.from(heights),
    above: bothSides((side) => {
      const [p, q, r] = solution.references[side].plane;
      return vertices.map((vertex, v) => {
        const still = mix(vertex, (at) => p * input.xy[at]![0] + q * input.xy[at]![1] + r);
        return heights[v]! - unit * still;
      });
    }),
    shifts: bothSides((side) => {
      const shifts = solution.shifts?.[side];
      if (!shifts?.length) return vertices.flatMap(() => [0, 0]);
      const [a, b, c, d] = onPaper;
      return vertices.flatMap((vertex) => {
        const [x, y] = [0, 1].map((axis) => mix(vertex, (at) => shifts[2 * at + axis]!));
        return [a * x! + b * y!, c * x! + d * y!];
      });
    }),
  };
}

const bothSides = (of: (side: 0 | 1) => readonly number[]): [Float32Array, Float32Array] => [
  Float32Array.from(of(0)),
  Float32Array.from(of(1)),
];

/** The triangle of the state that a point of the sheet is on, or is nearest to being on. */
function onFaceOf({ triangles, scene }: StateSpreads, at: Pair): OnFace | null {
  let best: OnFace | null = null;
  let least = -OFF;
  for (const triangle of triangles) {
    const [a, b, c] = triangle.corners.map((name) => {
      const { x, y } = scene.sheet_points[name]!;
      return [x, y] as const;
    });
    const weights = barycentric(a!, b!, c!, at);
    if (!weights) continue;
    const inside = Math.min(...weights);
    if (inside > least) [best, least] = [{ ...triangle, weights }, inside];
    if (inside > -TOUCH) break;
  }
  return best;
}

/** Where a picture of the state has it. */
function foldedAt(
  { faces }: OristudioCpFoldedPaperScene,
  { face, corners, weights }: OnFace
): Point {
  const { points, outline } = faces[face]!;
  return corners.reduce<Point>(
    ({ x, y }, name, k) => {
      const corner = outline[points.indexOf(name)]!;
      return { x: x + weights[k]! * corner.x, y: y + weights[k]! * corner.y };
    },
    { x: 0, y: 0 }
  );
}

const sheetPoint = ({ sheet }: FoldMovingPaper, v: number): Pair => [
  sheet[2 * v]!,
  sheet[2 * v + 1]!,
];
const determinant = ([a, b, c, d]: Mat2) => a * d - b * c;
const mean = (values: readonly number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;
