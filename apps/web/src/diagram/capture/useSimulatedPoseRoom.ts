/**
 * The room round a Simulated step's live model in Pose, as Turn Model shows
 * it: the floor under the model and the rings on it
 * (`implementation-plans/diagram-simulated-copy-view-and-turn-model.md`,
 * part B). They are the 3D view's own (`paperFloorSource`, `usePoseTurn`), as
 * a simulated step's camera is a 3D step's: the same axes, its turn in the
 * orient. What differs is where the paper is known. A 3D step's is a mesh the
 * view holds; a simulated one's is the solver's, in its worker, on the GPU. So
 * both go by what the worker says of each frame: the camera it was drawn with,
 * and, a few times a second, the paper as its framing measured it.
 *
 * - **The floor's height** is the paper's lowest point, in the last paper
 *   measured. While the model folds, each measure moves it a step, so the
 *   floor eases there, at the pace the camera eases to each new framing
 *   (`framingFollow`): it glides under the model. A turn is not eased. It
 *   moves no paper, so the height in the new pose is known at once, and the
 *   floor comes with the frame that shows it. With a pull in the hand nothing
 *   is measured: the floor waits, and eases on once the paper is let go.
 * - **In step with the paper,** as in the 3D view (`usePoseFloor`): each camera
 *   is told here before the worker is asked for it, and each frame presented
 *   places the floor at the camera it was drawn with, in the room asked with
 *   that camera (`askedCameras`). A camera's centre follows the model as it
 *   folds, so the floor is placed at every frame, not only as the view turns.
 * - **The rings** stand round the framing's centre, which the camera turns
 *   about, as far out as the frame is wide (`turnRingRadiusIn`): on screen
 *   they stay where they are while the model folds inside them. A far half the
 *   paper covers does not grab, asked of the last paper measured.
 *
 * Layers on the stage, both: no frame, capture or card has them. They are kept
 * up with the paper while Turn Model is off too: a model at rest sends no more
 * frames, so what they show when it comes on is already known.
 */
import { useCallback, useLayoutEffect, useMemo, type RefObject } from 'react';
import {
  frontmostFaceAt,
  viewRotationFor,
  type CameraUniforms,
  type Mat3,
  type PickTopology,
} from '@treemaker/origami-simulator';
import { askedCameras } from '../../paper3d/askedCameras';
import type { FoldedFigureCamera } from '../../paper3d/folded3dCamera';
import { FOLDED_3D_CAMERA_DISTANCE_FACTOR } from '../../paper3d/folded3dFrame';
import { withRollAbsorbed, type SimulatorOrbitView } from '../../paper3d/orbit/simulatorOrbit';
import {
  floorHeight,
  floorUp,
  paperFloorSource,
  type PaperFloorBinding,
} from '../../paper3d/paperFloor';
import { dot, IDENTITY, roomRotation, type Vec3 } from '../../paper3d/roomCamera';
import { turnRingRadiusIn } from '../../paper3d/turn/turnRings';
import { FRAMING_ARRIVED, FRAMING_EASE_MS } from '../../simulator/framingFollow';
import type { SimulatorViewportHandle } from '../../simulator/SimulatorViewport';
import type { SimulatorFrameView } from '../../simulator/useSimulatorRuntime';
import { usePoseTurn, type PoseTurn, type PoseTurnModel } from './usePoseTurn';

/** What the worker says of a frame that places what stands in the room with it. */
export type SimulatedRoomFrame = Pick<SimulatorFrameView, 'camera' | 'measured'>;

/** The time, and a call at the next frame of the screen: the browser's, or a test's. */
export interface FloorClock {
  now: () => number;
  next: (run: () => void) => number;
  cancel: (id: number) => void;
}

const SCREEN: FloorClock = {
  now: () => performance.now(),
  next: (run) => window.requestAnimationFrame(run),
  cancel: (id) => window.cancelAnimationFrame(id),
};

/** The room a camera asked for shows, and its up in the paper's own axes. */
interface AskedRoom {
  room: Mat3;
  up: Vec3;
}

const ORIGIN: [number, number, number] = [0, 0, 0];

/** The floor under a simulated model, outside React: {@link useSimulatedPoseRoom}'s, and its tests'. */
export interface SimulatedFloorSource {
  /** What the floor's layer (`PaperFloor`) reads: the floor as the frame on screen shows it. */
  layer: PaperFloorBinding;
  /** The view is about to ask the worker for `view`, `kept` as the step keeps it: told before `setCamera`. */
  ask: (view: SimulatorOrbitView, kept: SimulatorOrbitView) => void;
  /** A frame is presented: told in the task that presents it. */
  painted: (frame: SimulatedRoomFrame) => void;
  /** The paper as last measured, xyz per vertex; null before the first measure. */
  paper: () => Float32Array | null;
  /** The view is down, its canvas with it: no floor until a frame is painted into the next one. */
  hide: () => void;
}

export function simulatedFloorSource(clock: FloorClock = SCREEN): SimulatedFloorSource {
  const source = paperFloorSource();
  const asks = askedCameras<AskedRoom>();
  /**
   * The last paper measured. Kept through a reload: the next model's first
   * frame brings its own, and may come before anything here hears of the load.
   */
  let paper: Float32Array | null = null;
  /** The frame on screen: the camera it was drawn with, and the room asked with that camera. */
  let shown: (AskedRoom & { camera: CameraUniforms }) | null = null;
  /** How far the floor still is from the paper's lowest point, as it eases there, and when that was. */
  let behind = 0;
  let easedAt = 0;
  let ticking: number | null = null;
  /** The lowest point of a paper along an up: one pass over its vertices each, kept while neither moves. */
  let lowest: { paper: Float32Array; up: Vec3; at: number | null } | null = null;

  const lowestOf = (positions: Float32Array, up: Vec3): number | null => {
    if (lowest && lowest.paper === positions && lowest.up.every((value, k) => value === up[k]))
      return lowest.at;
    lowest = { paper: positions, up, at: floorHeight({ positions, center: ORIGIN }, up) };
    return lowest.at;
  };

  const place = () => {
    if (!shown || !paper) return;
    const { camera, room, up } = shown;
    const at = lowestOf(paper, up);
    // The floor's height is about the camera's centre, which follows the model.
    source.placed(camera, room, at === null ? null : at + behind - dot(up, camera.center));
  };

  const ease = () => {
    const now = clock.now();
    behind *= Math.exp(-Math.max(0, now - easedAt) / FRAMING_EASE_MS);
    easedAt = now;
    const radius = shown ? shown.camera.camDist / FOLDED_3D_CAMERA_DISTANCE_FACTOR : 0;
    if (Math.abs(behind) <= FRAMING_ARRIVED * radius) behind = 0;
  };

  /** Carry an ease on: the worker's frames stop once the model rests, which can be before the floor does. */
  const carryOn = () => {
    if (ticking !== null || behind === 0) return;
    ticking = clock.next(() => {
      ticking = null;
      ease();
      place();
      carryOn();
    });
  };

  return {
    layer: source,
    ask: (view, kept) =>
      // Matched to its frame by the rotation the worker draws `view` with, roll and all; the room has no roll,
      // which is in the kept orient (`withRollAbsorbed`).
      asks.ask(viewRotationFor(view), {
        room: roomRotation({ yaw: kept.yaw, pitch: kept.pitch, roll: 0 }),
        up: floorUp(kept.orient ?? IDENTITY),
      }),
    painted: ({ camera, measured }) => {
      ease();
      const asked = camera ? asks.painted(camera.rotation) : undefined;
      if (camera && asked) {
        const { room, up } = asked;
        // The first frame on screen: the floor is there at once, with nothing to ease from.
        if (!shown) behind = 0;
        else if (measured && paper)
          behind += (lowestOf(paper, up) ?? 0) - (lowestOf(measured, up) ?? 0);
        shown = { camera, room, up };
      }
      if (measured) paper = measured;
      place();
      carryOn();
    },
    paper: () => paper,
    hide: () => {
      if (ticking !== null) clock.cancel(ticking);
      ticking = null;
      shown = null;
      behind = 0;
      source.clear();
    },
  };
}

/** The floor and the rings on a Simulated step's live view, as its hook feeds them and its view lays them. */
export interface SimulatedPoseRoom {
  /** What the floor's layer (`PaperFloor`) reads. */
  floor: PaperFloorBinding;
  /** Turn Model on this view, as the 3D view has it. */
  turn: PoseTurn;
  /** The view is about to ask the worker for `view`: told before `setCamera`. */
  ask: (view: SimulatorOrbitView) => void;
  /** A frame is presented: told in the task that presents it. */
  painted: (frame: SimulatedRoomFrame) => void;
}

export function useSimulatedPoseRoom({
  stepId,
  turnModel,
  live,
  triangles,
  stored,
  viewportRef,
}: {
  /** The step the view shows: what Turn Model set and turned is that step's. */
  stepId: string;
  /** Turn Model is on, and the step's pose can change. */
  turnModel: boolean;
  /** The view's stage is up. Down, its canvas is gone, and the floor and the rings with it. */
  live: boolean;
  /** The model's triangles, which the last paper measured puts in place; null until it is up, and the rings wait for it. */
  triangles: (PickTopology & { readonly vertexCount: number }) | null;
  /** The camera the step stores: once the view shows it, nothing is turned since. */
  stored: FoldedFigureCamera;
  /** Pose's viewport, whose camera a turn moves. */
  viewportRef: RefObject<SimulatorViewportHandle | null>;
}): SimulatedPoseRoom {
  const floor = useMemo(() => simulatedFloorSource(), []);
  const model = useMemo(
    (): PoseTurnModel | null =>
      triangles && {
        ringRadius: turnRingRadiusIn,
        covers: (camera, [x, y]) => {
          const paper = floor.paper();
          // The last model's, until this one's first frame brings its own.
          if (!paper || paper.length !== triangles.vertexCount * 3) return false;
          return (
            frontmostFaceAt(paper, triangles, camera, { x, y }, { perspective: true }) !== null
          );
        },
      },
    [triangles, floor]
  );
  const setView = useCallback(
    (view: SimulatorOrbitView) => viewportRef.current?.setView(view),
    [viewportRef]
  );
  // No rest pose of its own to count from: a simulated step opens on no turn at all, as an Edit-linked 3D step does.
  const turn = usePoseTurn({ stepId, on: turnModel, rest: undefined, model, stored, setView });
  const turnSource = turn.source;

  useLayoutEffect(() => {
    if (live) return;
    floor.hide();
    turnSource.hide();
  }, [live, floor, turnSource]);
  // An ease on its way when the view goes: nothing is left to place.
  useLayoutEffect(() => () => floor.hide(), [floor]);

  const ask = useCallback(
    (view: SimulatorOrbitView) => {
      // As the step keeps it: a Shift-drag's roll in the orient, so the floor and the rings stay level.
      const kept = withRollAbsorbed(view);
      floor.ask(view, kept);
      turnSource.ask(view, kept);
    },
    [floor, turnSource]
  );
  const painted = useCallback(
    (frame: SimulatedRoomFrame) => {
      floor.painted(frame);
      if (frame.camera) turnSource.painted(frame.camera);
    },
    [floor, turnSource]
  );

  return { floor: floor.layer, turn, ask, painted };
}
