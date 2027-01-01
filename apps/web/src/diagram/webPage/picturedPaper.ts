/**
 * The paper as a step's picture shows it, its layers as the step's author has
 * them: where each part of it is in the plane of the picture, and what lies over
 * what.
 *
 * Pure.
 */
import type { LayerSpreadOptions } from '../../cp-workspace/folded/foldedLayerSpread';
import type { FoldStacking } from '../../fold/engine/foldEngineMotionWire';
import type { FoldVideoPose } from '../../fold/video/foldVideo';
import { FOLDED_3D_CAMERA_DISTANCE_FACTOR } from '../../paper3d/folded3dFrame';
import { applyMat3 } from '../../paper3d/roomCamera';
import {
  apartOf,
  cornersOf,
  layerMoves,
  restingAt,
  wayOf,
  type HeldBy,
  type RestingPaper,
} from '../player/layerWays';
import type { PlanePoint, RecordedLayers } from '../player/recordedDiagram';
import type { LyingPaper } from './recordLayers';

export interface PicturedPaper extends LyingPaper {
  layers: RecordedLayers;
  pose: FoldVideoPose;
  /** How its author has its layers, and keeps on top or at the bottom what is there in the picture; null where they are as they are folded. */
  own: LayerSpreadOptions | null;
}

/** A panel of the paper, as it is in the picture. */
export interface PaperPiece {
  panel: number;
  ring: readonly PlanePoint[];
}

export const restingIn = ({ paper, atEnd, layers, pose }: PicturedPaper): RestingPaper => ({
  paper,
  atEnd,
  layers,
  rotation: pose.rotation,
});

/** Where each of the paper's vertices is in the plane of the picture; `heldBy` says which panel Affine holds still. */
export function verticesInPicture(pictured: PicturedPaper, heldBy: HeldBy): PlanePoint[] {
  const { paper, atEnd, layers, pose, own } = pictured;
  const rest = restingIn(pictured);
  const { places } = restingAt(paper, atEnd);
  if (own) {
    const way = wayOf(own, rest, heldBy);
    const held = own.kind === 'affine' ? heldBy(own.keep) : null;
    layerMoves(rest, way, apartOf(own), held).forEach((move, k) => {
      places[k]! += move;
    });
  }
  const { rotation, origin, radius } = pose;
  // Only a picture in perspective shows how high its layers are.
  const thick = own && radius !== null ? own.amount : 0;
  const eye = radius === null ? Infinity : radius * FOLDED_3D_CAMERA_DISTANCE_FACTOR;
  return Array.from({ length: places.length / 3 }, (_, v): PlanePoint => {
    const lifted = layers.up * thick * (layers.lift?.heights[v] ?? 0);
    const [x, y, z] = applyMat3(rotation, [
      places[3 * v]! - origin[0],
      places[3 * v + 1]! - origin[1],
      places[3 * v + 2]! + lifted - origin[2],
    ]);
    const nearer = 1 / (1 - z / eye);
    return [x * nearer, y * nearer];
  });
}

/** Every panel in the picture, from the one in front to the one at the back. */
export function piecesInPicture(pictured: PicturedPaper, heldBy: HeldBy): PaperPiece[] {
  const { paper, atEnd } = pictured;
  const vertices = verticesInPicture(pictured, heldBy);
  const stacking = atEnd ? paper.goal : (paper.start ?? paper.goal);
  const ringOf = (panel: number) => cornersOf(paper, panel).map((v) => vertices[v]!);
  return frontToBack(stacking, (panel) => isCounterClockwise(ringOf(panel))).map((panel) => ({
    panel,
    ring: ringOf(panel),
  }));
}

/** The panels as somebody sees them who sees the front of those that `showsFront`, the nearest first. */
function frontToBack(
  { layer, lead, orders, plane }: FoldStacking,
  showsFront: (panel: number) => boolean
): number[] {
  const count = Math.max(-1, ...layer) + 1;
  const behind = Array.from({ length: count }, () => new Set<number>());
  const over = new Array<number>(count).fill(0);
  for (let k = 0; k < orders.length; k += 2) {
    const pair = [orders[k]!, orders[k + 1]!];
    // Read from the front of its plane's lead.
    const isSeenSo = showsFront(lead[plane[pair[0]!]!]!);
    const [far, near] = (isSeenSo ? pair : pair.reverse()).map((panel) => layer[panel]!);
    if (behind[near!]!.has(far!)) continue;
    behind[near!]!.add(far!);
    over[far!]! += 1;
  }
  const left = new Set(over.keys());
  const sorted: number[] = [];
  while (left.size > 0) {
    // Layers that are woven have none with nothing over it: then the one with the least.
    const next = [...left].reduce((a, b) => (over[b]! < over[a]! ? b : a));
    left.delete(next);
    sorted.push(next);
    behind[next]!.forEach((far) => (over[far]! -= 1));
  }
  const panels = Array.from(layer.keys());
  return sorted.flatMap((one) => panels.filter((panel) => layer[panel] === one));
}

/** Corners are, round a panel that shows its front. */
function isCounterClockwise(ring: readonly PlanePoint[]): boolean {
  const twice = ring.reduce((sum, [x, y], k) => {
    const [u, v] = ring.at(k - 1)!;
    return sum + u * y - x * v;
  }, 0);
  return twice > 0;
}
