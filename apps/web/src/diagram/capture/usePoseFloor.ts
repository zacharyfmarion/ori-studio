/**
 * The floor under a step's model in Pose's 3D view
 * (`implementation-plans/pose-floor-rotation.md`, section 4): Fold's floor
 * (`paperFloorSource`), with all its rules, placed from Pose's camera. It is a
 * layer on the stage and nothing else (L2): no frame, capture or card has it.
 *
 * - **Its up** is the room's up in the model's frame, `orientᵀ·FACE_ONᵀ·ẑ`
 *   (`floorUp`), read from the camera the step keeps. With no orient (an
 *   Edit-linked step at rest) that is the held face's normal, the axis Pose's
 *   yaw spins about. A Fold step's camera carries its state's home orient
 *   (`foldStateDiagramCamera`), so its floor is the table Fold shows the state
 *   on.
 * - **The roll, folded in (L4).** The step keeps no roll: a Shift-drag or the
 *   cube's ring is kept in the orient (`withRollAbsorbed`), and the floor is
 *   placed from that kept camera. The worker draws `R = Roll·C·orient`, which
 *   is `C·orient′` for the kept `orient′`, so `R·up` is the room's `ẑ` with no
 *   roll in it: the floor stays level on screen while a roll turns the model
 *   on it, and the camera stored at rest places it where the last live frame
 *   did.
 * - **Its height** is the lowest point of the paper as drawn, `up·(p − c)`
 *   least over the mesh posed at the spread drawn (`posedMesh`). It is kept
 *   until the mesh, the spread or the orient moves: an orbit reuses it, and a
 *   roll, which moves the orient, takes a pass over the vertices each frame.
 * - **In step with the paper.** Each camera is told to the floor before the
 *   worker is asked for it, with its room, its height and the mesh and spread
 *   it draws; each frame presented tells the floor the camera and the scene
 *   it was drawn with (`askedCameras`). So the floor moves with the frame on
 *   screen, never ahead of it, and a new mesh or spread asks again for the
 *   camera already on screen. While the view is down (its stored picture
 *   shown instead) no frame is on screen, so no floor is either: the stage
 *   that comes back has a blank canvas, and the floor waits for its first
 *   frame.
 */
import { useLayoutEffect, useMemo } from 'react';
import { viewRotationFor, type CameraUniforms, type Mat3 } from '@treemaker/origami-simulator';
import type { Folded3dMesh } from '../../paper3d/folded3dMesh';
import type { SimulatorOrbitView } from '../../paper3d/orbit/simulatorOrbit';
import {
  floorHeight,
  floorUp,
  paperFloorSource,
  type PaperFloorBinding,
} from '../../paper3d/paperFloor';
import { posedMesh } from '../../paper3d/posedMesh';
import { IDENTITY, roomRotation, type Vec3 } from '../../paper3d/roomCamera';
import type { Folded3dMeshFrameSource } from '../../paper3d/useFolded3dMeshRuntime';

/** The floor in Pose's 3D view, as its view composes it. */
export interface PoseFloor {
  /** What the floor's layer (`PaperFloor`) reads: the floor as the frame on screen shows it. */
  layer: PaperFloorBinding;
  /**
   * The view is about to ask the worker for `view`: told before `setCamera`.
   * `kept` is the same picture as the step keeps it, `withRollAbsorbed(view)`,
   * which places the floor (L4).
   */
  ask: (view: SimulatorOrbitView, kept: SimulatorOrbitView) => void;
  /** A frame is presented, drawn with `camera` from `drawn`: told in the task that presents it. */
  painted: (camera: CameraUniforms, drawn: Folded3dMeshFrameSource) => void;
  /**
   * The view is down: its stage, with the canvas frames were presented into,
   * gave way to the stored picture (no mesh, or no worker to draw it). No
   * floor until a frame is painted into the next stage's canvas; the last
   * camera asked is kept, so a new mesh asks again for it.
   */
  hide: () => void;
}

/** The floor's source outside React: {@link usePoseFloor}'s, and its tests'. */
export interface PoseFloorSource extends PoseFloor {
  /**
   * The view draws `mesh`, posed at the spread `amount` (its
   * `displacementScale`), from its next frame; null when it draws nothing,
   * which hides the floor. A change asks again for the last camera asked.
   */
  draws: (mesh: Folded3dMesh | null, amount: number) => void;
}

export function poseFloorSource(): PoseFloorSource {
  const source = paperFloorSource();
  let mesh: Folded3dMesh | null = null;
  let amount = 0;
  let last: { view: SimulatorOrbitView; kept: SimulatorOrbitView } | null = null;
  /** The mesh posed at the spread drawn, built once per pose. */
  let posed: { mesh: Folded3dMesh; amount: number; posed: Folded3dMesh } | null = null;
  /** The floor's height for the paper as drawn, kept until the pose or the up moves. */
  let height: { posed: Folded3dMesh; up: Vec3; height: number | null } | null = null;

  const posedAt = (shown: Folded3dMesh, spread: number): Folded3dMesh => {
    if (posed && posed.mesh === shown && posed.amount === spread) return posed.posed;
    posed = { mesh: shown, amount: spread, posed: posedMesh(shown, spread) };
    return posed.posed;
  };
  const heightUnder = (paper: Folded3dMesh, orient: Mat3): number | null => {
    const up = floorUp(orient);
    if (height && height.posed === paper && height.up.every((value, k) => value === up[k]))
      return height.height;
    // One pass over the vertices, never one a frame while only the orbit moves.
    height = { posed: paper, up, height: floorHeight(paper, up) };
    return height.height;
  };
  const ask = (view: SimulatorOrbitView, kept: SimulatorOrbitView) => {
    last = { view, kept };
    if (!mesh) return;
    // The room the kept camera turns, with no roll: the roll is in its orient (L4).
    const room = roomRotation({ yaw: kept.yaw, pitch: kept.pitch, roll: 0 });
    const floor = heightUnder(posedAt(mesh, amount), kept.orient ?? IDENTITY);
    // Matched to its frame by the rotation the worker draws `view` with, roll and all.
    source.asked(viewRotationFor(view), room, floor, { mesh, amount });
  };
  return {
    layer: source,
    ask,
    painted: (camera, drawn) =>
      source.painted(camera, { mesh: drawn.mesh, amount: drawn.settings?.displacementScale }),
    hide: () => source.clear(),
    draws: (next, spread) => {
      if (next === mesh && spread === amount) return;
      mesh = next;
      amount = spread;
      if (!next) source.clear();
      else if (last) ask(last.view, last.kept);
    },
  };
}

/**
 * The floor for a Pose 3D view drawing `mesh` at the spread `amount`, null
 * while it draws nothing. The view asks it with each camera before the
 * worker, tells it each frame it presents, and lays its layer under its
 * canvas.
 */
export function usePoseFloor(mesh: Folded3dMesh | null, amount: number): PoseFloor {
  const source = useMemo(() => poseFloorSource(), []);
  // Before the view's own effects push a camera or settings with the new mesh or spread.
  useLayoutEffect(() => source.draws(mesh, amount), [source, mesh, amount]);
  return source;
}
