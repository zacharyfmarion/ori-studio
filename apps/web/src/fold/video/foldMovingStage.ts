/**
 * Which of a moving paper's orders it is drawn in (`foldVideoPainter.ts`).
 *
 * The order at an end hides the paper under other paper without asking how near
 * the two are, so layers a hair apart neither flicker nor show their creases
 * through each other. It is right while the paper still lies much as it does at
 * that end. In between, the panels that have parted lie in planes of their own,
 * a few degrees apart or more, and the nearest is drawn on top. Where layers
 * part or meet along the way, one order after another says which do.
 */
import type { CameraUniforms } from '@treemaker/origami-simulator';
import type { FoldMovingPaper, FoldStacking } from '../engine/foldEngineMotionWire';
import {
  momentAt,
  placeFoldPaper,
  turnFoldPlanes,
  type FoldMovingMesh,
  type FoldPlaneFrame,
} from './foldMovingMesh';

/** One of a paper's orders: an end's by its name in {@link FoldMovingPaper}, or one of those on the way by its place there. */
export type FoldMovingStage = 'start' | 'goal' | number;

/** Every order a paper can be drawn in. */
export function foldStagesOf({
  start,
  moving,
  goal,
}: FoldMovingPaper): readonly (readonly [FoldMovingStage, FoldStacking])[] {
  return [
    ...(start ? [['start', start] as const] : []),
    ...moving.map((stacking, at) => [at, stacking] as const),
    ['goal', goal],
  ];
}

const DEGREE = Math.PI / 180;
/** How far a panel may lean from where it lies at an end, and the paper still be drawn in that end's order. */
const MOST_LEAN = 5 * DEGREE;
/** The least that is, however low the eye is: closer than this, planes are too near to tell apart. */
const LEAST_LEAN = DEGREE;
/** How far short of a moment a frame that falls on it may come out. */
const ROUNDING = 1e-6;

/** At each end, the planes whose panels lie in several somewhere on the way: what the eye can look into. */
export type FoldPartingPlanes = Record<'start' | 'goal', readonly FoldPlaneFrame[]>;

export function foldPartingPlanes(mesh: FoldMovingMesh): FoldPartingPlanes {
  return { start: partingAt(mesh, 'start', 0), goal: partingAt(mesh, 'goal', 1) };
}

function partingAt(
  mesh: FoldMovingMesh,
  end: 'start' | 'goal',
  progress: number
): FoldPlaneFrame[] {
  const { [end]: stacking, moving } = mesh.paper;
  if (!stacking) return [];
  const parting = new Set<number>();
  for (const { plane: then } of moving) {
    stacking.plane.forEach((plane, panel) => {
      if (then[panel] !== then[stacking.lead[plane]!]) parting.add(plane);
    });
  }
  const lead = stacking.lead.filter((_, plane) => parting.has(plane));
  const planes = Array.from(lead, (): FoldPlaneFrame => ({ normal: [0, 0, 1], origin: [0, 0, 0] }));
  placeFoldPaper(mesh, progress);
  turnFoldPlanes(mesh, lead, planes);
  return planes;
}

export function foldStageAt(
  paper: FoldMovingPaper,
  parting: FoldPartingPlanes,
  progress: number,
  camera: CameraUniforms
): FoldMovingStage {
  if (progress >= 1 || !paper.start) return 'goal';
  if (progress <= 0) return 'start';
  const at = momentAt(paper.moments, progress);
  if (leanAt(paper.start_lean, at) < mostLean(parting.start, camera)) return 'start';
  if (leanAt(paper.goal_lean, at) < mostLean(parting.goal, camera)) return 'goal';
  return Math.max(0, paper.moving.filter(({ from }) => from <= at + ROUNDING).length - 1);
}

function leanAt(leans: Float32Array, at: number): number {
  const before = Math.floor(at);
  const from = leans[before]!;
  return from + (at - before) * ((leans[before + 1] ?? from) - from);
}

/** Seen from low down, a panel that lifts soon shows what is under it. */
function mostLean(planes: readonly FoldPlaneFrame[], camera: CameraUniforms): number {
  let most = MOST_LEAN;
  for (const plane of planes) most = Math.min(most, eyeElevation(plane, camera) / 2);
  return Math.max(LEAST_LEAN, most);
}

/** The angle between a plane and the line from it to the eye. */
function eyeElevation(
  { normal, origin }: FoldPlaneFrame,
  { center, camDist, rotation }: CameraUniforms
): number {
  let height = 0;
  let distance = 0;
  for (let axis = 0; axis < 3; axis += 1) {
    const toEye = center[axis]! + camDist * rotation[6 + axis]! - origin[axis]!;
    height += normal[axis]! * toEye;
    distance += toEye * toEye;
  }
  return Math.asin(Math.min(1, Math.abs(height) / Math.sqrt(distance)));
}
