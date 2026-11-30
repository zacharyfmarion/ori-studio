/**
 * The tool's overlays on a 3D state (`implementation-plans/fold-3d-folds.md`,
 * "The 3D paper core", step 6; "Folding a 3D model"): what the flat painter
 * draws into the paper on a flat state — the located line, the moving set's
 * tint — drawn over the 3D picture instead, each point of the picked plane
 * placed where the picture draws it (`FoldPickIndexPlane.toPane`; a plane
 * seen in perspective is a projective image of itself, so straight lines and
 * convex rings stay so); and paper of other planes than the picks' dimmed a
 * little on the picture itself (the core's per-face fills, #702).
 *
 * Pure: no React, no store, no engine.
 */
import type { Point } from '../../../lib/geometry';
import type { FillGeometry, Rgba } from '../../../cp-workspace/renderer/types';
import { FOLDED_3D_FACE_ATTR_STRIDE } from '../../../engine/oristudioCpTypes';
import type { SpatialFaceFills } from '../../../paper3d/spatialFaceFills';
import type { FoldModelLine } from '../../document/foldSequenceDocument';
import type { FoldPlacedScene } from '../../engine/foldEngineWire';
import { lineAcrossPaper } from '../../tools/foldStepBuilder';
import type { FoldPaneSpreadMap } from '../foldPaneSpreadMap';
import type { FoldPickIndex } from '../foldPicking';

/** How far paper of other planes is mixed toward the pane's ground once a plane is picked: a little. */
export const FOLD_OTHER_PLANES_DIM = 0.35;

/**
 * A line located on the picked plane (in its frame, the index's scene frame)
 * across that plane's paper, where the pane draws it; null off the paper, or
 * for an index of no plane.
 */
export function foldPlacedLocatedLine(index: FoldPickIndex, sceneLine: FoldModelLine): [Point, Point] | null {
  const toPane = index.placed?.toPane;
  const across = toPane ? lineAcrossPaper(index, sceneLine) : null;
  if (!toPane || !across) return null;
  const a = toPane(across[0]);
  const b = toPane(across[1]);
  return a && b ? [a, b] : null;
}

/**
 * A tint drawn in the picked plane's frame (`foldMovingTint` on the plane's
 * index) where the pane draws it: each triangle's corners carried through
 * `toPane`. A triangle with a corner behind the eye is dropped.
 */
export function foldPlacedFill(fill: FillGeometry | null, toPane: ((point: Point) => Point | null) | null): FillGeometry | null {
  if (!fill || !toPane) return null;
  const position = new Float32Array(fill.position.length);
  const keep: number[] = [];
  for (let triangle = 0; triangle < fill.count / 3; triangle += 1) {
    const corners: Point[] = [];
    for (let k = 0; k < 3; k += 1) {
      const v = triangle * 3 + k;
      const at = toPane({ x: fill.position[v * 2]!, y: fill.position[v * 2 + 1]! });
      if (!at) break;
      corners.push(at);
    }
    if (corners.length !== 3) continue;
    corners.forEach((at, k) => {
      const v = triangle * 3 + k;
      position[v * 2] = at.x;
      position[v * 2 + 1] = at.y;
    });
    keep.push(triangle);
  }
  if (keep.length === 0) return null;
  if (keep.length * 3 === fill.count) return { ...fill, position };
  // Only the triangles kept, with their colours and depths.
  const pick = (source: Float32Array, stride: number) => {
    const out = new Float32Array(keep.length * 3 * stride);
    keep.forEach((triangle, k) => out.set(source.subarray(triangle * 3 * stride, (triangle + 1) * 3 * stride), k * 3 * stride));
    return out;
  };
  return {
    position: pick(position, 2),
    color: pick(fill.color, 4),
    count: keep.length * 3,
    ...(fill.depth ? { depth: pick(fill.depth, 1) } : {}),
  };
}

/**
 * The creases a refused fold names as holding its paper, on each pane ("Held
 * paper": "the crease that holds the paper is marked"): on the crease
 * pattern where they lie on the sheet, on the 3D picture where `map` draws
 * their ends. A crease the map cannot place is left off the picture.
 */
export function foldPlacedHeldLines(
  scene: Pick<FoldPlacedScene, 'creases'> | null,
  edges: readonly number[] | undefined,
  map: FoldPaneSpreadMap | null
): { folded: [Point, Point][]; creasePattern: [Point, Point][] } {
  const folded: [Point, Point][] = [];
  const creasePattern: [Point, Point][] = [];
  if (!scene || !edges?.length) return { folded, creasePattern };
  const held = new Set(edges);
  for (const crease of scene.creases) {
    if (!held.has(crease.id)) continue;
    creasePattern.push([{ x: crease.from.x, y: crease.from.y }, { x: crease.to.x, y: crease.to.y }]);
    const a = map?.sheet([crease.from.x, crease.from.y]) ?? null;
    const b = map?.sheet([crease.to.x, crease.to.y]) ?? null;
    if (a && b) folded.push([a, b]);
  }
  return { folded, creasePattern };
}

/** How strongly the faces a refusal names are inked over their paper on the picture: the flat painter's refused tint. */
export const FOLD_REFUSED_MIX = 0.32;

/**
 * The faces a refused fold names (by id, as the engine names them) inked in
 * `danger` on the 3D picture, as the flat painter inks them over a flat
 * state's paper (`refusedFaceInks`). Null for none.
 */
export function foldPlacedRefusedFills(scene: FoldPlacedScene | null, faces: readonly number[] | undefined, danger: Rgba | null): SpatialFaceFills | null {
  if (!scene || !faces?.length || !danger) return null;
  const named = new Set(faces);
  const drawn = scene.spatial.face_ids.flatMap((id, face) => (named.has(id) ? [face] : []));
  return drawn.length > 0 ? [{ faces: drawn, color: [danger[0], danger[1], danger[2]], mix: FOLD_REFUSED_MIX }] : null;
}

/** `#rrggbb` as 0..1 channels. */
function channels(hex: string): [number, number, number] {
  const value = /^#?([0-9a-f]{6})$/i.exec(hex.trim())?.[1] ?? '808080';
  return [0, 2, 4].map((at) => parseInt(value.slice(at, at + 2), 16) / 255) as [number, number, number];
}

/**
 * Every face of `scene` off `plane`, mixed a little toward the pane's ground
 * (`ground`, `#rrggbb`): once a pick has fixed the plane a fold happens in,
 * the paper it cannot reach steps back. Null with no plane fixed, or none
 * other.
 */
export function foldPlacedDimFills(scene: FoldPlacedScene | null, plane: number | null, ground: string | null): SpatialFaceFills | null {
  if (!scene || plane === null || ground === null) return null;
  const render = scene.spatial.render;
  const faces: number[] = [];
  for (let face = 0; face < render.face_count; face += 1) {
    if ((render.face_attr[face * FOLDED_3D_FACE_ATTR_STRIDE] ?? plane) !== plane) faces.push(face);
  }
  return faces.length > 0 ? [{ faces, color: channels(ground), mix: FOLD_OTHER_PLANES_DIM }] : null;
}
