/**
 * The posed preview re-posed by the client while the Fold angle row is
 * dragged (`implementation-plans/fold-3d-folds.md`, "Setting the angle",
 * Live preview; "The 3D paper core", step 7): the last answer's 3D scene with
 * its moving paper turned on about the fold's own axis, by how far the row
 * has moved since that answer. Nothing is asked of the engine until the row
 * is let go; Enter commits the engine's state, never this one.
 *
 * Paper turns plane by plane: every plane whose faces all moved turns whole —
 * its frame, its cells, its faces' rings and normals, its creases — so the
 * cells' stacks, which live in the plane's own frame, still hold. Where a
 * plane holds paper that moved and paper that stayed (the fold landed face on
 * against paper), no re-pose is made and the last answer stays on screen.
 *
 * Pure: no React, no worker.
 */
import { multiplyMat3, transposeMat3, type Mat3 } from '@treemaker/origami-simulator';
import {
  FOLDED_3D_CELL_ATTR_STRIDE,
  FOLDED_3D_EDGE_ATTR_STRIDE,
  FOLDED_3D_FACE_ATTR_STRIDE,
  FOLDED_3D_PLANE_FRAME_STRIDE,
  type OristudioCpFolded3dRenderModel,
} from '../../../engine/oristudioCpTypes';
import type { FoldSpatialFoldReport } from '../../engine/foldEngineSpatialWire';
import type { FoldPlacedScene } from '../../engine/foldEngineWire';
import { applyMat3, foldKernelFrame, normalize, type Vec3 } from './foldPlacedCamera';

/** One unit of a stored fold angle, in degrees (`lib/foldAngle`). */
const UNIT = 1e-7;

/** What the row moved since the last answer: what that answer folded, and the angle it was asked at and the one dragged to. */
export interface FoldReposeAsk {
  /** A fold along a line turns by the row's angle; along a crease the row's angle is the one the crease is set to. */
  along: 'line' | 'crease';
  /** The op's letter as it stores it (front-relative): which sign the crease's angle takes. */
  kind: 'valley' | 'mountain';
  /** The angle the answer was folded at, and the letter it stored then. */
  answered: { angle: number; kind: 'valley' | 'mountain' };
  /** The angle the row is dragged to. */
  dragged: number;
}

/**
 * How far past the answer the moving paper turns about the report's axis, in
 * degrees, right-handed: along a line the turn grows with the row; along a
 * crease the crease's signed angle goes from the answer's to the dragged one,
 * in the direction the answer turned its hinges. Null where the answer
 * turned nothing.
 */
export function foldReposeTurn(report: FoldSpatialFoldReport, ask: FoldReposeAsk): number | null {
  const hinge = report.hinges.find((each) => each.to !== each.from);
  if (!hinge) return null;
  if (ask.along === 'line') return ask.dragged - ask.answered.angle;
  const direction = Math.sign(hinge.to - hinge.from);
  const signed = (kind: 'valley' | 'mountain', angle: number) =>
    kind === 'valley' ? angle : -angle;
  return (
    direction * (signed(ask.kind, ask.dragged) - signed(ask.answered.kind, ask.answered.angle))
  );
}

/** The rotation by `degrees` about the unit `axis`, right-handed (Rodrigues). */
function rotation(axis: Vec3, degrees: number): Mat3 {
  const t = (degrees * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const [x, y, z] = axis;
  const k = 1 - c;
  return [
    c + x * x * k,
    x * y * k - z * s,
    x * z * k + y * s,
    y * x * k + z * s,
    c + y * y * k,
    y * z * k - x * s,
    z * x * k - y * s,
    z * y * k + x * s,
    c + z * z * k,
  ];
}

/**
 * The answer's scene with its moving paper turned on by `turn` degrees about
 * the report's axis (`foldReposeTurn`); null where a plane holds both moving
 * and staying paper, or nothing moved. The scene's other fields are kept.
 */
export function foldReposedScene(
  scene: FoldPlacedScene,
  report: FoldSpatialFoldReport,
  turn: number
): FoldPlacedScene | null {
  if (Math.abs(turn) < UNIT) return scene;
  const { render, face_ids: faceIds } = scene.spatial;
  const moved = new Set(report.fold.moving_faces);
  const moving = faceIds.map((id) => moved.has(id));
  if (!moving.some(Boolean)) return null;
  // Planes turn whole: each plane's faces all moved, or none did.
  const planeMoves = new Map<number, boolean>();
  for (let face = 0; face < render.face_count; face += 1) {
    const plane = render.face_attr[face * FOLDED_3D_FACE_ATTR_STRIDE] ?? -1;
    const was = planeMoves.get(plane);
    const now = moving[face] === true;
    if (was !== undefined && was !== now) return null;
    planeMoves.set(plane, now);
  }
  // The turn in the kernel frame: conjugated by its orthogonal part, so a
  // reflection in it (y down) turns the paper the same way round.
  const kernel = foldKernelFrame(scene.spatial);
  const axis = normalize(report.axis);
  if (!axis) return null;
  const linear = multiplyMat3(
    kernel.linear,
    multiplyMat3(rotation(axis, turn), transposeMat3(kernel.linear))
  );
  const pivotLinear = applyMat3(kernel.linear, report.pivot);
  const pivot: Vec3 = [
    kernel.scale * pivotLinear[0] + kernel.offset[0],
    kernel.scale * pivotLinear[1] + kernel.offset[1],
    kernel.scale * pivotLinear[2] + kernel.offset[2],
  ];
  const turnPoint = (array: number[], at: number) => {
    const p: Vec3 = [
      (array[at] ?? 0) - pivot[0],
      (array[at + 1] ?? 0) - pivot[1],
      (array[at + 2] ?? 0) - pivot[2],
    ];
    const q = applyMat3(linear, p);
    array[at] = q[0] + pivot[0];
    array[at + 1] = q[1] + pivot[1];
    array[at + 2] = q[2] + pivot[2];
  };
  const turnDirection = (array: number[], at: number) => {
    const q = applyMat3(linear, [array[at] ?? 0, array[at + 1] ?? 0, array[at + 2] ?? 0]);
    array[at] = q[0];
    array[at + 1] = q[1];
    array[at + 2] = q[2];
  };

  const next: OristudioCpFolded3dRenderModel = {
    ...render,
    ring_points: [...render.ring_points],
    face_normals: [...render.face_normals],
    plane_frames: [...render.plane_frames],
    cell_points: [...render.cell_points],
    edge_points: [...render.edge_points],
    edge_fold_degrees: [...render.edge_fold_degrees],
  };
  for (let face = 0; face < render.face_count; face += 1) {
    if (!moving[face]) continue;
    const base = face * FOLDED_3D_FACE_ATTR_STRIDE;
    const start = render.face_attr[base + 1] ?? 0;
    const length = render.face_attr[base + 2] ?? 0;
    for (let k = 0; k < length; k += 1) turnPoint(next.ring_points, (start + k) * 3);
    turnDirection(next.face_normals, face * 3);
  }
  for (const [plane, turns] of planeMoves) {
    if (!turns || plane < 0) continue;
    const base = plane * FOLDED_3D_PLANE_FRAME_STRIDE;
    turnDirection(next.plane_frames, base);
    turnPoint(next.plane_frames, base + 3);
    turnDirection(next.plane_frames, base + 6);
    turnDirection(next.plane_frames, base + 9);
  }
  for (let cell = 0; cell < render.cell_count; cell += 1) {
    const base = cell * FOLDED_3D_CELL_ATTR_STRIDE;
    if (planeMoves.get(render.cell_attr[base] ?? -1) !== true) continue;
    const start = render.cell_attr[base + 1] ?? 0;
    const length = render.cell_attr[base + 2] ?? 0;
    for (let k = 0; k < length; k += 1) turnPoint(next.cell_points, (start + k) * 3);
  }
  // A crease between two moving faces turns with them; a hinge, on the axis, stays and opens by the turn.
  const hinges = new Map(
    report.hinges.map((hinge) => [hinge.edge, Math.sign(hinge.to - hinge.from)])
  );
  for (let edge = 0; edge < render.edge_count; edge += 1) {
    const base = edge * FOLDED_3D_EDGE_ATTR_STRIDE;
    const a = render.edge_attr[base] ?? -1;
    const b = render.edge_attr[base + 1] ?? -1;
    const movesA = a >= 0 && moving[a] === true;
    const movesB = b >= 0 && moving[b] === true;
    if ((movesA || a < 0) && (movesB || b < 0) && (movesA || movesB)) {
      turnPoint(next.edge_points, edge * 6);
      turnPoint(next.edge_points, edge * 6 + 3);
    } else if (movesA !== movesB) {
      const sign = hinges.get(scene.spatial.edge_ids[edge] ?? -1);
      if (sign) next.edge_fold_degrees[edge] = (render.edge_fold_degrees[edge] ?? 0) + sign * turn;
    }
  }
  const material = render.material;
  if (material) {
    // A material vertex any staying face uses lies on the hinge: it stays.
    const stays = new Set<number>();
    const moves = new Set<number>();
    material.faces.forEach((ring, face) => {
      const into = moving[face] ? moves : stays;
      ring.forEach((vertex) => into.add(vertex));
    });
    const positions = material.positions.map((point, vertex) => {
      if (stays.has(vertex) || !moves.has(vertex)) return point;
      const flat = [...point];
      turnPoint(flat, 0);
      return [flat[0] ?? 0, flat[1] ?? 0, flat[2] ?? 0] as [number, number, number];
    });
    next.material = { ...material, positions };
  }
  // A crease mark's pieces lie on their faces: those on moving paper turn with it.
  const aux = scene.spatial.aux_lines;
  const auxPoints = [...aux.points];
  aux.faces.forEach((face, piece) => {
    if (!moving[face]) return;
    turnPoint(auxPoints, piece * 6);
    turnPoint(auxPoints, piece * 6 + 3);
  });
  return {
    ...scene,
    spatial: { ...scene.spatial, render: next, aux_lines: { ...aux, points: auxPoints } },
  };
}
