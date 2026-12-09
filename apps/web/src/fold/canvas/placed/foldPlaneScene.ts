/**
 * One plane of a 3D state as a flat scene (`implementation-plans/fold-3d-folds.md`,
 * "Folding a 3D model": "a fold happens in one plane, the plane of the paper
 * its line is picked on"). The engine runs the flat fold on a plane view of
 * the plane its op names (`on`), its lines in that plane's frame; this is the
 * client's reading of the same plane, so the flat tools' geometry — the
 * subfaces a free line is stored by, the side with less paper, the paper a
 * fold moves — runs on it unchanged, in the frame the engine reads the
 * plane's landmarks, axiom roots and analysis in.
 *
 * - The scene frame is the plane's own frame (Fold's, `FoldPlaneFrame`, as
 *   the plane's landmarks give it), so `view_transform` is the identity: a
 *   line the tools locate here is the line the engine reads there.
 * - Every face of the state keeps its index (the render model's), so a
 *   subface's stack and the lineage name faces as the render model does;
 *   faces of other planes have no outline and no transform, so nothing
 *   places a sheet point on them.
 * - The subfaces are the plane's cells, each stack top first as the eye sees
 *   the plane (the render model stacks them from its frame's up).
 * - The crease pattern is the state's (`creases`, `sheet_points`).
 *
 * Pure: no React, no store, no engine.
 */
import type { Point } from '../../../lib/geometry';
import {
  FOLDED_3D_CELL_ATTR_STRIDE,
  FOLDED_3D_FACE_ATTR_STRIDE,
} from '../../../engine/oristudioCpTypes';
import { cellRing, cellStack } from '../../../paper3d/folded3dModelReader';
import type { FoldPaperSide } from '../../document/foldSequenceDocument';
import type { FoldPlaneFrame } from '../../engine/foldEngineSpatialWire';
import type {
  FoldFaceLineage,
  FoldIsometry,
  FoldPlacedScene,
  FoldScene,
} from '../../engine/foldEngineWire';
import { kernelToModel, type FoldKernelFrame, type Vec3 } from './foldPlacedCamera';

/** One plane as the eye sees it. */
export interface FoldPlaneView {
  /** By its index among the state's planes: the render model's and the engine's alike. */
  plane: number;
  /** Fold's frame of it (the plane's landmarks'). */
  frame: FoldPlaneFrame;
  /** The eye sees it from its render frame's up: its cells' stacks read top first as they are. */
  seesUp: boolean;
  /** The side of each face that faces the eye. */
  seen: (face: number) => FoldPaperSide;
}

export const FOLD_PLANE_IDENTITY: FoldIsometry = [1, 0, 0, 0, 1, 0];

/** Two sheet points this close name one vertex. */
const SAME_VERTEX = 1e-7;

/** A model point in a plane's frame. */
export function inPlaneFrame(frame: FoldPlaneFrame, model: Vec3): Point {
  const rel: Vec3 = [
    model[0] - frame.origin[0],
    model[1] - frame.origin[1],
    model[2] - frame.origin[2],
  ];
  return {
    x: rel[0] * frame.u[0] + rel[1] * frame.u[1] + rel[2] * frame.u[2],
    y: rel[0] * frame.v[0] + rel[1] * frame.v[1] + rel[2] * frame.v[2],
  };
}

/**
 * The isometry carrying a face's sheet points onto its points in the plane:
 * exact from two corners far apart, mirrored when the third turns the other
 * way there (a face whose front faces away from the frame's up).
 */
function faceIsometry(sheet: readonly Point[], plane: readonly Point[]): FoldIsometry | null {
  if (sheet.length < 3 || plane.length !== sheet.length) return null;
  const a = 0;
  let b = 1;
  for (let k = 1; k < sheet.length; k += 1) {
    if (
      Math.hypot(sheet[k]!.x - sheet[a]!.x, sheet[k]!.y - sheet[a]!.y) >
      Math.hypot(sheet[b]!.x - sheet[a]!.x, sheet[b]!.y - sheet[a]!.y)
    )
      b = k;
  }
  const cross = (p: readonly Point[], k: number) =>
    (p[b]!.x - p[a]!.x) * (p[k]!.y - p[a]!.y) - (p[b]!.y - p[a]!.y) * (p[k]!.x - p[a]!.x);
  let c = -1;
  for (let k = 0; k < sheet.length; k += 1)
    if (k !== a && k !== b && (c < 0 || Math.abs(cross(sheet, k)) > Math.abs(cross(sheet, c))))
      c = k;
  if (c < 0 || Math.abs(cross(sheet, c)) < 1e-18) return null;
  const mirrored = Math.sign(cross(sheet, c)) !== Math.sign(cross(plane, c));
  const ds = { x: sheet[b]!.x - sheet[a]!.x, y: (mirrored ? -1 : 1) * (sheet[b]!.y - sheet[a]!.y) };
  const dp = { x: plane[b]!.x - plane[a]!.x, y: plane[b]!.y - plane[a]!.y };
  const turn = Math.atan2(dp.y, dp.x) - Math.atan2(ds.y, ds.x);
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  // Rot(turn) · diag(1, ±1).
  const m = mirrored ? [cos, sin, sin, -cos] : [cos, -sin, sin, cos];
  const s = sheet[a]!;
  const p = plane[a]!;
  return [
    m[0]!,
    m[1]!,
    p.x - (m[0]! * s.x + m[1]! * s.y),
    m[2]!,
    m[3]!,
    p.y - (m[2]! * s.x + m[3]! * s.y),
  ];
}

/** `scene`'s plane `view.plane` as a flat scene in that plane's frame (see the module notes). */
export function foldPlaneScene(
  scene: FoldPlacedScene,
  kernel: FoldKernelFrame,
  view: FoldPlaneView
): FoldScene {
  const render = scene.spatial.render;
  const material = render.material;
  const { frame, plane } = view;
  // The state's vertices, by Fold's ids, and the material's beside them where they are no vertex of it.
  const sheetPoints: Point[] = scene.sheet_points.map((p) => ({ x: p.x, y: p.y }));
  const vertexOf = (at: Point): number => {
    const found = sheetPoints.findIndex(
      (p) => Math.abs(p.x - at.x) <= SAME_VERTEX && Math.abs(p.y - at.y) <= SAME_VERTEX
    );
    if (found >= 0) return found;
    sheetPoints.push(at);
    return sheetPoints.length - 1;
  };
  const sheetOf = (v: number): Point => {
    const m = kernelToModel(kernel, [
      material?.sheet[v]?.[0] ?? 0,
      material?.sheet[v]?.[1] ?? 0,
      0,
    ]);
    return { x: m[0], y: m[1] };
  };
  const planeOf = (v: number): Point =>
    inPlaneFrame(
      frame,
      kernelToModel(kernel, (material?.positions[v] ?? [0, 0, 0]) as unknown as Vec3)
    );

  const lineage = new Map(scene.lineage.map((each) => [each.id, each]));
  const faces: FoldScene['faces'] = [];
  const transforms: FoldIsometry[] = [];
  const faceLineage: FoldFaceLineage[] = [];
  for (let face = 0; face < render.face_count; face += 1) {
    const id = scene.spatial.face_ids[face] ?? -1;
    faceLineage.push(lineage.get(id) ?? { id, parent: null, born: 0 });
    const ring = material?.faces[face] ?? [];
    if ((render.face_attr[face * FOLDED_3D_FACE_ATTR_STRIDE] ?? -1) !== plane || ring.length < 3) {
      faces.push({ outline: [], points: [], front_up: true, edges: [] });
      continue;
    }
    const sheet = ring.map(sheetOf);
    const outline = ring.map(planeOf);
    const transform = faceIsometry(sheet, outline);
    if (transform) transforms[face] = transform;
    faces.push({
      outline,
      points: sheet.map(vertexOf),
      front_up: view.seen(face) === 'front',
      edges: [],
    });
  }

  const subfaces: FoldScene['subfaces'] = [];
  for (let cell = 0; cell < render.cell_count; cell += 1) {
    if ((render.cell_attr[cell * FOLDED_3D_CELL_ATTR_STRIDE] ?? -1) !== plane) continue;
    const stack = cellStack(render, cell);
    subfaces.push({
      polygon: cellRing(render, cell).map((p) => inPlaneFrame(frame, kernelToModel(kernel, p))),
      faces_top_to_bottom: view.seesUp ? stack : stack.slice().reverse(),
    });
  }

  return {
    schema_version: scene.schema_version,
    fold_schema: scene.fold_schema,
    flipped: false,
    sheet: scene.sheet,
    faces,
    subfaces,
    aux_lines: [],
    sheet_points: sheetPoints,
    view: scene.view,
    view_transform: FOLD_PLANE_IDENTITY,
    face_transforms: transforms,
    creases: scene.creases,
    lineage: faceLineage,
    // A 3D state's marks have no flat pieces: which side is seen depends on the camera.
    ...(scene.crease_marks
      ? { crease_marks: scene.crease_marks.map((mark) => ({ ...mark, pieces: [] })) }
      : {}),
  };
}
