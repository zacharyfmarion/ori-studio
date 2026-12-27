/**
 * Turn Model in Pose's live views (`implementation-plans/pose-floor-rotation.md`,
 * section 6): Fold's rings on the step's model, and the Step pane's three
 * fields, turning the model in the room by the camera's orient, which is
 * where a turn is stored (L1). The 3D view has it on the step's folded mesh
 * ({@link meshTurnModel}), and the simulator on the paper it is folding
 * (`useSimulatedPoseRoom`): each says what the rings stand round and what
 * covers them ({@link PoseTurnModel}), and the rest is one.
 *
 * - **The rings.** Fold's (`turnRingsSource`), asked with each camera before
 *   the worker is, as the floor is (`usePoseFloor`), and drawn at each frame
 *   presented, matched to its camera by its rotation. Their room is the kept
 *   camera's yaw and pitch alone (`roomRotation`), any roll folded into the
 *   orient (`withRollAbsorbed`, L4), so they stay level while the model turns
 *   inside them. They are centred where the view's orient turns the model —
 *   the camera's centre, the model's, which is the origin of the view space
 *   the rings are drawn in — and sized at {@link TURN_RING_RADIUS} times the
 *   radius the view frames the model by (L24). A turn moves only
 *   the orient, so a ring in hand, and the rings outside it, stay where they
 *   are while it is dragged.
 * - **A turn** — a ring dragged, a field committed — sets the view's camera
 *   (`setView`), keeping its yaw, pitch and zoom, its orient the turn's from
 *   the count's zero (`poseTurnOrient`, L6, L11). Nothing new commits it:
 *   it is captured as an orbit of that view is. The 3D view captures once it
 *   rests, one undo step a drag, and one for field edits within a rest of
 *   each other (L3); the simulator with everything else it shows, on leaving
 *   Pose.
 * - **The count** starts at 0 at the pose on screen, the model unmoved, as
 *   Fold's window counts from the pose it opened on (L13): when Turn Model
 *   comes on, when another step opens, and when Set Upright runs (`restart`).
 *   Reset brings the step's rest pose, where it starts again too. An orbit,
 *   the view cube's Top and the Other Side keep it.
 * - **The angles shown** are the memo's (`poseTurnRead`, L12): the pose on
 *   screen keeps its angles while the orient is still its own; an undo or a
 *   redo reads the angles a stored camera last showed, and the zero then, or
 *   starts the count at a pose the fields never showed. Nothing of the count
 *   is stored: the step keeps its camera, as it always has.
 * - **A ring in hand** goes back to where it was taken on Escape or a second
 *   finger (`cancelDrag`), with the angles, the zero and what turned the model
 *   as they were then: the camera is the one shown at the take, which the view
 *   captures as nothing, or as what was waiting then (L10).
 * - **What turned it** — the rings, the fields, or both — since the view last
 *   showed the step's stored camera, said with every camera (`turned`) for the
 *   count of the capture it lands in (L14).
 * - **The fields** read the turn and set a ring through `openPoseTurn.ts`,
 *   published while Turn Model is on; the turn is null there until a frame is
 *   on screen (L8).
 * - **A far half the paper covers** does not grab: the paper is asked on the
 *   CPU, where the view draws it ({@link PoseTurnModel.covers}, L20).
 *
 * Nothing here enters a frame or a capture: the rings are layers on the stage
 * (L2, L19).
 */
import { useEffect, useLayoutEffect, useMemo } from 'react';
import { viewRotationFor, type CameraUniforms, type Mat3 } from '@treemaker/origami-simulator';
import type { DiagramTurnModelInput } from '../../analytics';
import type { PointerGesture } from '../../lib/pointerGesture';
import { foldedFigureCameraOf, type FoldedFigureCamera } from '../../paper3d/folded3dCamera';
import type { Folded3dMesh } from '../../paper3d/folded3dMesh';
import type { SimulatorOrbitView } from '../../paper3d/orbit/simulatorOrbit';
import { paperCoverage } from '../../paper3d/paperCoverage';
import { posedMesh } from '../../paper3d/posedMesh';
import { roomRotation } from '../../paper3d/roomCamera';
import { withTurnRing, type Turn3d, type TurnRing } from '../../paper3d/turn/turnGimbal';
import { TURN_RING_RADIUS } from '../../paper3d/turn/turnRings';
import {
  turnRingsSource,
  type TurnRingsBinding,
  type TurnRingsRadius,
} from '../../paper3d/turn/turnRingsSource';
import {
  useTurnRings,
  type TurnRingFocusStore,
  type TurnRingsTarget,
} from '../../paper3d/turn/useTurnRings';
import { registerDiagramGestureCancel } from '../useDiagramShortcuts';
import { publishOpenPoseTurn, withdrawOpenPoseTurn, type OpenPoseTurn } from './openPoseTurn';
import { sameCamera } from './poseController';
import {
  poseTurnOrient,
  poseTurnRead,
  poseTurnStart,
  withPoseTurnRead,
  withTurnInput,
  type PoseTurnInput,
  type PoseTurnMemo,
  type PoseTurnStep,
} from './poseTurn';

/** The model the rings stand round, as a view draws it. */
export interface PoseTurnModel {
  /** How far out they stand (L24). */
  ringRadius: TurnRingsRadius;
  /** Whether the paper is drawn at `point`, drawn px, of the frame painted with `camera`: it covers a far half there (L20). */
  covers: (camera: CameraUniforms, point: readonly [number, number]) => boolean;
}

/** The 3D view's: `mesh`, drawn at the spread `amount`, and posed for the coverage test once, the first time it is asked. */
export function meshTurnModel(mesh: Folded3dMesh, amount: number): PoseTurnModel {
  const coverage = paperCoverage();
  let posed: Folded3dMesh | null = null;
  return {
    ringRadius: TURN_RING_RADIUS * mesh.radius,
    covers: (camera, point) => coverage((posed ??= posedMesh(mesh, amount)), camera, point),
  };
}

/** What Turn Model needs of the view, as it renders. */
export interface PoseTurnConfig {
  /** The step the view shows: another starts its count at its own camera, with nothing turned (L13). */
  stepId: string;
  /** Turn Model is on for this view: on, and the step's pose can change. */
  on: boolean;
  /**
   * The step's rest pose: none on an Edit-linked step, its state's home orient
   * on a Fold step (L6). The count starts again where the step's camera comes
   * back to it, and a turn back to 0 there writes it itself (L11).
   */
  rest: Mat3 | undefined;
  /** What the view draws; null while it draws nothing, and the rings are down. Another one draws them again. */
  model: PoseTurnModel | null;
  /** The camera the step stores: once the view shows it, nothing is turned since. */
  stored: FoldedFigureCamera;
  /** Put the view's camera here, as an owner of its viewpoint does (`SimulatorViewportHandle.setView`). */
  setView: (view: SimulatorOrbitView) => void;
}

/** Turn Model's state outside React: {@link usePoseTurn}'s, and its tests'. */
export interface PoseTurnSource {
  /** The rings as the frame on screen shows them, and the verbs a ring drag turns the model by. */
  binding: TurnRingsBinding;
  /** What the ring gesture asks of a drag in hand (`useTurnRings`). */
  target: TurnRingsTarget;
  /** The view is about to ask the worker for `view`, `kept` as the step keeps it: told before `setCamera`. */
  ask: (view: SimulatorOrbitView, kept: SimulatorOrbitView) => void;
  /** A frame was presented, drawn with `camera`: told in the task that presents it. */
  painted: (camera: CameraUniforms) => void;
  /** The view is down — its stage gave way to the stored picture — so no frame is on screen. */
  hide: () => void;
  /** What turned the model into the camera the view shows, since it showed the stored one; none if nothing did. */
  turned: () => DiagramTurnModelInput | undefined;
  /** The turn the rings and their pill show; null while the rings are down. */
  turn: () => Turn3d | null;
  subscribe: (listener: () => void) => () => void;
  /** One ring set from its field. */
  setRing: (ring: TurnRing, degrees: number) => void;
  /** The ring in hand put back where it was taken, and whether one was: Escape (L10), or a second finger. */
  cancelDrag: () => boolean;
  /** The count starts again at 0 at the pose on screen, the rings level: Set Upright ran (L13). */
  restart: () => void;
  /** The view's state, told when it changes, before the view pushes a camera with it. */
  update: (config: PoseTurnConfig) => void;
  /** The view went away: nothing in hand, and nothing published. */
  dispose: () => void;
}

const sameTurn = (a: Turn3d, b: Turn3d) =>
  a.frontBack === b.frontBack && a.leftRight === b.leftRight && a.spin === b.spin;

export function poseTurnSource(): PoseTurnSource {
  const rings = turnRingsSource();
  const listeners = new Set<() => void>();
  let config: PoseTurnConfig | null = null;
  /** The last camera asked, as the worker draws it and as the step keeps it. */
  let last: { view: SimulatorOrbitView; kept: SimulatorOrbitView } | null = null;
  /** The camera of the frame on screen: none while the view is down. */
  let onScreen: CameraUniforms | null = null;
  /** The memo (L12): what the fields read at each pose, and the zero then, the pose on screen first. */
  let memo: readonly PoseTurnMemo[] = [];
  /** The count starts again at the next pose read: Turn Model came on, or Set Upright ran (L13). */
  let fresh = false;
  /** What turned the model since the view showed the stored camera (L14). */
  let input: DiagramTurnModelInput | undefined;
  /** The ring in hand, and what goes back if its drag is dropped. */
  let drag: {
    ring: TurnRing;
    view: SimulatorOrbitView;
    memo: readonly PoseTurnMemo[];
    input: DiagramTurnModelInput | undefined;
  } | null = null;
  /** The turn the rings show: null while they are down. */
  let shown: Turn3d | null = null;
  /** What the Step pane was last handed, and for which step. */
  let published: OpenPoseTurn | null = null;
  let publishedFor: string | null = null;

  const up = (): boolean => config !== null && config.on && config.model !== null;

  const setRing = (ring: TurnRing, degrees: number) => turnTo(ring, degrees, 'fields');

  /** The Step pane's fields: the turn once a frame is on screen (L8), while Turn Model is on. */
  const publish = () => {
    if (!config?.on) {
      if (published) withdrawOpenPoseTurn(published);
      published = null;
      publishedFor = null;
      return;
    }
    const turn = up() && onScreen ? shown : null;
    if (published?.turn === turn && publishedFor === config.stepId) return;
    published = { turn, setRing };
    publishedFor = config.stepId;
    publishOpenPoseTurn(config.stepId, published);
  };

  const show = (next: Turn3d | null) => {
    const changed = next === null || shown === null ? next !== shown : !sameTurn(next, shown);
    if (changed) shown = next;
    publish();
    if (changed) for (const listener of listeners) listener();
  };

  /** Whether the step stores `kept`, a camera asked for, as it would keep it. */
  const isStored = (kept: SimulatorOrbitView): boolean =>
    config !== null && sameCamera(foldedFigureCameraOf(kept), config.stored);

  const ask = (view: SimulatorOrbitView, kept: SimulatorOrbitView) => {
    last = { view, kept };
    const atStored = isStored(kept);
    // Back at the stored camera: nothing is turned since (L14).
    if (atStored) input = undefined;
    const model = config?.model;
    if (!up() || !config || !model) return show(null);
    // What the fields read here (L12, L13): the count starting again, or the memo's reading.
    const step: PoseTurnStep = { rest: config.rest, stored: config.stored.orient, atStored };
    const read = fresh ? poseTurnStart(kept.orient, step) : poseTurnRead(memo, kept.orient, step);
    fresh = false;
    memo = withPoseTurnRead(memo, read);
    // The room the kept camera turns, no roll in it (L4); matched to its frame by the rotation drawn, roll and all.
    const room = roomRotation({ yaw: kept.yaw, pitch: kept.pitch, roll: 0 });
    rings.asked(viewRotationFor(view), room, read.turn, model.ringRadius);
    show(read.turn);
  };

  /** Ask again for the last camera asked, and draw the rings at the frame on screen: they come up at once. */
  const askAgain = () => {
    if (last) ask(last.view, last.kept);
    else show(null);
    if (up() && onScreen) rings.painted(onScreen);
  };

  /** One ring set, by a drag or a field: the view turns the model, keeping its yaw, pitch and zoom. */
  const turnTo = (ring: TurnRing, degrees: number, by: PoseTurnInput) => {
    const counted = memo[0];
    if (!up() || !config || !last || !shown || !counted) return;
    const next = withTurnRing(shown, ring, degrees);
    if (next[ring] === shown[ring]) return;
    // From the count's zero, and read before the view hears the camera: it reads them as it reports it.
    const orient = poseTurnOrient(next, counted.zero);
    memo = withPoseTurnRead(memo, { orient, turn: next, zero: counted.zero, stored: false });
    input = withTurnInput(input, by);
    const { yaw, pitch, zoom } = last.kept;
    config.setView(orient ? { yaw, pitch, zoom, orient } : { yaw, pitch, zoom });
  };

  const cancelDrag = (): boolean => {
    const held = drag;
    if (!held) return false;
    drag = null;
    memo = held.memo;
    input = held.input;
    config?.setView(held.view);
    return true;
  };

  const binding: TurnRingsBinding = {
    drawn: rings.drawn,
    subscribe: rings.subscribe,
    covered: (drawn, point) => config?.model?.covers(drawn.camera, point) ?? false,
    take: (ring) => {
      drag = last ? { ring, view: last.view, memo, input } : null;
      return shown?.[ring] ?? 0;
    },
    turn: (ring, degrees) => {
      if (drag?.ring === ring) turnTo(ring, degrees, 'rings');
    },
    release: () => {
      drag = null;
    },
  };

  return {
    binding,
    target: {
      dragging: () => drag !== null,
      cancelDrag: () => {
        cancelDrag();
      },
    },
    ask,
    painted: (camera) => {
      onScreen = camera;
      if (up()) rings.painted(camera);
      publish();
    },
    hide: () => {
      onScreen = null;
      drag = null;
      rings.clear();
      publish();
    },
    turned: () => input,
    turn: () => shown,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setRing,
    cancelDrag,
    restart: () => {
      if (!up()) return;
      fresh = true;
      askAgain();
    },
    update: (next) => {
      const was = config;
      const wasUp = up();
      config = next;
      if (was && was.stepId !== next.stepId) {
        // Another step: nothing read on it, so its count starts at its camera; nothing turned, nothing in hand.
        memo = [];
        fresh = false;
        input = undefined;
        drag = null;
      } else if (was && !was.on && next.on) {
        // Turn Model came on: the count starts at the pose on screen (L13).
        fresh = true;
      }
      if (!up()) {
        drag = null;
        rings.clear();
        show(null);
        return;
      }
      if (
        !wasUp ||
        was!.model !== next.model ||
        was!.rest !== next.rest ||
        was!.stepId !== next.stepId ||
        // The camera on screen was stored: read again as the step's own, since a view need not push it again.
        (was!.stored !== next.stored && last !== null && isStored(last.kept))
      ) {
        askAgain();
        return;
      }
      publish();
    },
    dispose: () => {
      drag = null;
      rings.clear();
      if (published) withdrawOpenPoseTurn(published);
      published = null;
      publishedFor = null;
      config = null;
      shown = null;
    },
  };
}

/** Turn Model on a live view of Pose's, as the view composes it. */
export interface PoseTurn {
  /** The rings are up: Turn Model is on and there is a model to turn. */
  up: boolean;
  source: PoseTurnSource;
  /** The ring under the pointer or in hand, which the rings light and the pill names. */
  focus: TurnRingFocusStore;
  /** Lent to the viewport while the rings are up: a press near a ring takes it, any other orbits. */
  gesture: PointerGesture | undefined;
}

/**
 * Turn Model for a live view of Pose's showing `stepId` (see the module's
 * doc). The view asks it with each camera before the worker, tells it each
 * frame it presents and when its stage gives way, says what turned the model
 * with each camera it reports or saves, lays the rings' far halves under its
 * canvas and lends the viewport the near halves and the gesture.
 */
export function usePoseTurn(config: PoseTurnConfig): PoseTurn {
  const source = useMemo(() => poseTurnSource(), []);
  const { stepId, on, rest, model, stored, setView } = config;
  // Before the view's own effects push a camera with what changed.
  useLayoutEffect(
    () => source.update({ stepId, on, rest, model, stored, setView }),
    [source, stepId, on, rest, model, stored, setView]
  );
  useLayoutEffect(() => () => source.dispose(), [source]);
  // Escape puts a ring in hand back (L10): one view registers at a time, and this one only while Turn Model is on.
  useEffect(() => (on ? registerDiagramGestureCancel(source.cancelDrag) : undefined), [source, on]);
  const up = on && model !== null;
  const { gesture, focus } = useTurnRings(up ? source.binding : null, source.target);
  return { up, source, focus, gesture };
}
