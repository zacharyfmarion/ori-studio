import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  beginOrbitGesture,
  endOrbitGesture,
  recordOrbitMove,
} from '../../simulator/simulatorPerfProbe';
import {
  clampSimulatorZoom,
  clampTurntablePitch,
  nextSimulatorOrbitView,
  nextSimulatorRollView,
  nextTurntableOrbitView,
  setUprightView,
  simulatorViewLookingFrom,
  type OrbitTurntable,
  type SimulatorOrbitDrag,
  type SimulatorOrbitGesture,
  type SimulatorOrbitMode,
  type SimulatorOrbitView,
  type SimulatorViewDirection,
} from './simulatorOrbit';
import type { SimulatorViewCubeHandle, SimulatorViewCubeProps } from './viewCube/SimulatorViewCube';
import { viewCubeSnapAt, viewCubeSnapDurationMs } from './viewCube/viewCubeTween';

/**
 * An orbit camera and the input that turns it: a drag, the view cube's faces
 * and ring, reset, upright and zoom.
 *
 * The camera is not React state. A drag moves it 60 times a second, and that
 * must not be 60 renders of the surface and everything above it, so it lives in
 * a ref, {@link OrbitCamera.view} reads it, and every change is handed to
 * {@link OrbitCameraOptions.onView}, where the surface draws.
 *
 * Which presses turn it is the surface's to say ({@link OrbitInputPolicy}), not
 * this hook's. The simulator orbits on any press; Fold's pane orbits only on a
 * 3D step and pans on a ⌘-drag; a surface with tools gives the rest of its
 * presses to the tool. The camera, the drag's arithmetic, the cube's snaps and
 * the perf counters are the same for all of them.
 */

/** The parts of a press that decide what it does. A React or a DOM `PointerEvent` has them all. */
export interface OrbitPress {
  /** `PointerEvent.button`: 0 primary, 1 middle, 2 secondary. */
  button: number;
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  pointerType: string;
}

/** A pointer sample the orbit can follow. */
export interface OrbitPointerEvent extends OrbitPress {
  pointerId: number;
  clientX: number;
  clientY: number;
  /**
   * The element the surface listens on, which a press the orbit takes captures
   * the pointer to. A plain sample has none, and nothing is captured.
   */
  currentTarget?: EventTarget | null;
}

/**
 * Which of a surface's presses turn the camera. Read live, on every press.
 */
export interface OrbitInputPolicy {
  /**
   * What a press does to the camera: `'orbit'` moves the eye, `'roll'` spins
   * the picture about the line of sight, `null` leaves the press to the
   * surface (a pan, a pick, a tool, a menu). Asked once, on the press, so a
   * modifier let go halfway through does not change what the drag is.
   */
  press: (press: OrbitPress) => SimulatorOrbitMode | null;
  /**
   * How far the pointer travels, in CSS px, before the press turns the camera.
   * A release inside it was a click, and {@link OrbitPointerInput.up} says so,
   * so the surface can pick. Omitted or 0, every move turns.
   */
  slopPx?: number;
  /** Whether a double click puts the view back. Omitted, it never does. */
  resetsOnDoubleClick?: () => boolean;
}

export interface OrbitCameraOptions {
  /**
   * Where the camera opens, and where {@link OrbitCamera.reset} returns it.
   *
   * Read once, at mount. Later changes come through
   * {@link OrbitCamera.setView}, so a caller rebuilding this object every
   * render does not snap the camera back mid-gesture.
   */
  initialView: SimulatorOrbitView;
  /**
   * The camera moved: draw at it. Called on every step of a drag, a turn and a
   * zoom, outside React, after the view cube has been turned to match. Read
   * live, so a new function each render is fine.
   */
  onView: (view: SimulatorOrbitView) => void;
  /** Whether presses are taken, on the surface and on the cube: false while it loads or has failed. */
  interactive: boolean;
  /** Which presses turn the camera; see {@link OrbitInputPolicy}. */
  input: OrbitInputPolicy;
  /** Which surface this is, in the `sim-perf` orbit log. Debug-only, not localized. */
  perfSurface: string;
  /**
   * A drag began (`true`) or let go (`false`), on the surface, on the view
   * cube or on its roll ring, or one the camera does not follow
   * ({@link OrbitCamera.setOutsideHold}): whether a pointer is turning the
   * camera now, said only when that changes. A surface that captures the view
   * once it rests waits for the press to let go (Pose). A drag whose capture
   * is lost, or that the surface is unmounted under, lets go. Read live.
   */
  onGesture?: (active: boolean) => void;
  /**
   * Turn as a turntable (`OrbitTurntable`): a drag's pitch stops at these
   * bounds instead of carrying over a pole, a turn's pitch takes the direct
   * way between two views inside them, and nothing rolls — a press the
   * policy calls a roll orbits, and the cube offers no ring. Omitted, the
   * camera turns freely, as the simulator's always has. Read once, at mount.
   */
  turntable?: OrbitTurntable;
}

/**
 * How a press the orbit followed ended. `'click'`: it never left the slop, so
 * nothing turned, and the press is the surface's to treat as a click.
 */
export type OrbitRelease = 'turned' | 'click';

/**
 * The surface's pointer input, as far as the orbit is concerned.
 *
 * The surface owns its element (its cursor, a tool's own gestures) and calls
 * these from its handlers; each says whether the orbit took the event, and when
 * it did the surface does nothing more with it. A press the orbit takes is the
 * orbit's to the end: it captures the pointer to the event's element, and lets
 * it go on release or cancel. They work on React's pointer events and on the
 * DOM's.
 */
export interface OrbitPointerInput {
  /**
   * A press. True when the policy gives it to the orbit, which captures the
   * pointer and follows it from now on. A new press the orbit takes replaces
   * the one it was following, as one canvas follows one press.
   */
  down: (event: OrbitPointerEvent) => boolean;
  /** True when this is the pointer the orbit follows. */
  move: (event: OrbitPointerEvent) => boolean;
  /** A release or a cancel of the followed pointer; null for any other. */
  up: (event: OrbitPointerEvent) => OrbitRelease | null;
  /** Drop the drag in flight and let its pointer go. True when there was one. */
  cancel: () => boolean;
  /** Whether a drag is following a pointer now: what the cursor shows. */
  active: () => boolean;
  /** A double click: back to the opening view when the policy says so. True when it did. */
  doubleClick: () => boolean;
}

/**
 * What `<SimulatorViewCube>` needs from the camera; spread it on, and add a
 * placement. A turntable's has no `onRoll`, so its cube has no ring.
 */
export type OrbitViewCubeBinding = Required<
  Pick<SimulatorViewCubeProps, 'ref' | 'interactive' | 'onSnap' | 'orbit'>
> &
  Pick<SimulatorViewCubeProps, 'onRoll' | 'onRollGesture'>;

export interface OrbitCamera {
  /** The camera now. Read it to draw; it is not React state. */
  view: () => SimulatorOrbitView;
  /** Put the camera here at once, for a viewpoint owned elsewhere (a document, a store). */
  setView: (view: SimulatorOrbitView) => void;
  /**
   * Turn to `view` over about a quarter second, or at once under reduced
   * motion. The animation is the camera's, not the cube's: every frame moves
   * the camera, so the model, the cube and any readout follow one motion. A
   * drag, a zoom or any other move during it takes over from where it is.
   */
  turnTo: (view: SimulatorOrbitView) => void;
  /**
   * Turn to look at the model from `direction`, stood back up. What a cube face
   * does, and a Top view.
   *
   * The roll goes with it. A named viewpoint should be one view rather than a
   * family of them, and a Top that came back at whatever angle the last roll
   * left would give the cube no way home: the ring can only be reached square
   * on to a face, so a view rolled from a corner would otherwise be stuck. On a
   * turntable the pitch is held in its bounds.
   */
  lookFrom: (direction: SimulatorViewDirection) => void;
  /**
   * Back to the opening view: angles **and** orientation. A surface whose
   * upright is session-only has no other way out of one, so reset has to mean
   * all of it, or a model can get stuck on a pole picked by accident.
   */
  reset: () => void;
  /**
   * Take the direction now pointing up on screen as the model's up, so yaw
   * spins about it rather than about the paper's normal. The picture does not
   * move; see `setUprightView`.
   */
  setUpright: () => void;
  /** Multiply the zoom, clamped to the range the wheel uses. */
  zoomBy: (factor: number) => void;
  /**
   * A drag the camera does not follow took hold (`true`) or let go (`false`):
   * a gesture the surface's host lends it (`SimulatorViewport`'s `gesture`,
   * Pose's rings), which turns the camera through {@link setView}. It is held
   * beside the orbit's drag and the cube ring's, and
   * {@link OrbitCameraOptions.onGesture} says a drag is held while any of the
   * three is. The surface goes away under it: it lets go then, as they do.
   */
  setOutsideHold: (held: boolean) => void;
  /**
   * The drag as three verbs, for a surface that tracks its pointers itself.
   * {@link pointer} and the cube both drive these.
   */
  gesture: SimulatorOrbitGesture;
  pointer: OrbitPointerInput;
  cube: OrbitViewCubeBinding;
}

/**
 * A press the orbit is following: where it went down, whether it has left the
 * slop, and the element its pointer is captured to.
 */
interface FollowedPress {
  pointerId: number;
  x: number;
  y: number;
  turned: boolean;
  captor: Element | null;
}

/** Let the followed pointer go, if its element still holds it. */
function releaseFollowed(follow: FollowedPress): void {
  if (follow.captor?.hasPointerCapture?.(follow.pointerId)) {
    follow.captor.releasePointerCapture(follow.pointerId);
  }
}

export function useOrbitCamera(options: OrbitCameraOptions): OrbitCamera {
  const { interactive } = options;
  // Every verb below runs outside render, and must see the latest options
  // rather than the ones it was created with.
  const optionsRef = useRef(options);
  useLayoutEffect(() => {
    optionsRef.current = options;
  });
  // Read once: whether the cube has a ring is the camera's kind, not a setting that changes under a drag.
  const [turntable] = useState<OrbitTurntable | null>(() => options.turntable ?? null);
  const snapOptions = useMemo(() => ({ turntable: turntable !== null }), [turntable]);
  // Captured once. `reset` reads it too, so "reset" means the view this surface
  // was given rather than a view nobody chose.
  const openingViewRef = useRef<SimulatorOrbitView>({ ...options.initialView });
  const viewRef = useRef<SimulatorOrbitView>({ ...options.initialView });
  const cubeRef = useRef<SimulatorViewCubeHandle | null>(null);
  // The rAF of a turn in flight, or null. See `apply`.
  const turnRef = useRef<number | null>(null);
  // The angles a drag turns from, fixed when it begins, and what it is doing:
  // fixed then too, so letting the modifier go halfway through does not turn a
  // roll into an orbit under the user's hand.
  const originRef = useRef<SimulatorOrbitDrag | null>(null);
  const modeRef = useRef<SimulatorOrbitMode>('orbit');
  const followRef = useRef<FollowedPress | null>(null);
  // Whether the cube's roll ring is being dragged, whether a drag the camera does not follow holds it
  // (`setOutsideHold`), and whether `onGesture` last said a drag is held.
  const rollingRef = useRef(false);
  const outsideRef = useRef(false);
  const heldRef = useRef(false);

  /**
   * Say whether a drag is held — the orbit's, the ring's or one from outside — when that changed
   * (`onGesture`). The one place the three are joined, so whoever waits on them hears one answer.
   */
  const sayHeld = useCallback(() => {
    const held = originRef.current !== null || rollingRef.current || outsideRef.current;
    if (held === heldRef.current) return;
    heldRef.current = held;
    optionsRef.current.onGesture?.(held);
  }, []);

  const view = useCallback(() => viewRef.current, []);

  const publish = useCallback(() => {
    // Before the surface draws, and by a style write rather than a layout read:
    // the surface's own measure is the one forced layout an orbit frame is
    // allowed.
    cubeRef.current?.setView(viewRef.current);
    optionsRef.current.onView(viewRef.current);
  }, []);

  const cancelTurn = useCallback(() => {
    if (turnRef.current === null) return;
    cancelAnimationFrame(turnRef.current);
    turnRef.current = null;
  }, []);

  /**
   * Move the camera and draw at it.
   *
   * Every move goes through here, because every move also has to stop a turn in
   * flight: a drag, a wheel, a reset or a zoom during the animation would
   * otherwise be overwritten by its next frame and read as a dead control. The
   * turn's own frames are the one caller that does not.
   */
  const apply = useCallback(
    (next: SimulatorOrbitView) => {
      cancelTurn();
      viewRef.current = next;
      publish();
    },
    [cancelTurn, publish]
  );

  const setView = useCallback((next: SimulatorOrbitView) => apply({ ...next }), [apply]);

  const turnTo = useCallback(
    (target: SimulatorOrbitView) => {
      const from = viewRef.current;
      const to = turntable
        ? { ...target, pitch: clampTurntablePitch(target.pitch, turntable) }
        : { ...target };
      const reducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      apply(reducedMotion ? to : viewCubeSnapAt(from, to, 0, snapOptions));
      if (reducedMotion) return;

      const duration = viewCubeSnapDurationMs(from, to);
      const started = performance.now();
      const step = (now: number) => {
        const progress = (now - started) / duration;
        viewRef.current = viewCubeSnapAt(from, to, progress, snapOptions);
        publish();
        turnRef.current = progress >= 1 ? null : requestAnimationFrame(step);
      };
      turnRef.current = requestAnimationFrame(step);
    },
    [apply, publish, turntable, snapOptions]
  );

  const lookFrom = useCallback(
    (direction: SimulatorViewDirection) => {
      turnTo({ ...simulatorViewLookingFrom(viewRef.current, direction), roll: 0 });
    },
    [turnTo]
  );

  /**
   * Spin the picture about the line of sight, to an absolute angle: the cube's
   * ring.
   *
   * The eye does not move — see the package's `viewRotationFor` for why that is
   * exact — so this is the one control that changes which way up the model is
   * drawn without changing what you are looking at. Applied rather than turned:
   * it is driven by a drag, and a drag has to answer the hand at once.
   */
  const setRoll = useCallback(
    (roll: number) => {
      apply({ ...viewRef.current, roll });
    },
    [apply]
  );

  const reset = useCallback(() => {
    apply({ ...openingViewRef.current });
  }, [apply]);

  const setUpright = useCallback(() => {
    apply(setUprightView(viewRef.current));
  }, [apply]);

  const zoomBy = useCallback(
    (factor: number) => {
      apply({ ...viewRef.current, zoom: clampSimulatorZoom(viewRef.current.zoom * factor) });
    },
    [apply]
  );

  // A turn outliving its surface would call into a torn-down one.
  useEffect(() => cancelTurn, [cancelTurn]);

  /**
   * The drag itself, as three verbs rather than pointer handlers.
   *
   * The surface and the view cube both turn the model by dragging, and they are
   * not the same gesture in DOM terms: the surface owns its element outright,
   * while the cube has to tell a drag from a press and keep its capture on
   * whichever face was grabbed. What they share is all of this: the origin, the
   * sensitivity, the perf counters and where the result goes.
   */
  const gesture = useMemo<SimulatorOrbitGesture>(
    () => ({
      begin: (point, mode = 'orbit') => {
        // Before the angles below are read, not after: a drag that began
        // mid-turn must start from where the model is now and own it from there.
        cancelTurn();
        // A drag is the unit the orbit readout reports on; see
        // `beginOrbitGesture`.
        beginOrbitGesture(optionsRef.current.perfSurface);
        // A turntable never rolls: a press called a roll turns it as any other does.
        modeRef.current = turntable ? 'orbit' : mode;
        originRef.current = {
          x: point.x,
          y: point.y,
          yaw: viewRef.current.yaw,
          pitch: viewRef.current.pitch,
          roll: viewRef.current.roll ?? 0,
        };
        sayHeld();
      },
      move: (point) => {
        const origin = originRef.current;
        if (!origin) return;
        // Counted before the push, so the log compares pointer input against
        // messages sent rather than against itself. They are equal today —
        // nothing coalesces — which is the baseline any fix has to move.
        recordOrbitMove();
        apply(
          modeRef.current === 'roll'
            ? nextSimulatorRollView(viewRef.current, origin, point)
            : turntable
              ? nextTurntableOrbitView(viewRef.current, origin, point, turntable)
              : nextSimulatorOrbitView(viewRef.current, origin, point)
        );
      },
      end: () => {
        if (!originRef.current) return;
        originRef.current = null;
        // The line lands once the backlog drains, which is the measurement: how
        // long the fold keeps moving after the pointer stopped.
        endOrbitGesture();
        sayHeld();
      },
    }),
    [apply, cancelTurn, turntable, sayHeld]
  );

  /** The cube's roll ring was taken hold of (`true`) or let go (`false`): a drag, as `onGesture` says. */
  const rollGesture = useCallback(
    (active: boolean) => {
      rollingRef.current = active;
      sayHeld();
    },
    [sayHeld]
  );

  const setOutsideHold = useCallback(
    (held: boolean) => {
      outsideRef.current = held;
      sayHeld();
    },
    [sayHeld]
  );

  // A drag the surface goes away under never hears its release: say it let go,
  // or whoever waits for it (`onGesture`) would wait for ever.
  const abandonGesture = useCallback(() => {
    originRef.current = null;
    rollingRef.current = false;
    outsideRef.current = false;
    sayHeld();
  }, [sayHeld]);
  useEffect(() => abandonGesture, [abandonGesture]);

  const pointer = useMemo<OrbitPointerInput>(
    () => ({
      down: (event) => {
        const { interactive: live, input } = optionsRef.current;
        if (!live) return false;
        const mode = input.press(event);
        if (!mode) return false;
        const target = event.currentTarget;
        const captor = typeof Element !== 'undefined' && target instanceof Element ? target : null;
        // Captured before anything starts: a pointer that is already gone
        // throws here, and leaves no drag behind.
        captor?.setPointerCapture(event.pointerId);
        followRef.current = {
          pointerId: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          turned: (input.slopPx ?? 0) <= 0,
          captor,
        };
        // Begun on the press, not past the slop: this is what stops a turn
        // still in flight, and it fixes the angles the drag turns from before
        // anything can move them.
        gesture.begin({ x: event.clientX, y: event.clientY }, mode);
        return true;
      },
      move: (event) => {
        const follow = followRef.current;
        if (follow?.pointerId !== event.pointerId) return false;
        if (!follow.turned) {
          const slop = optionsRef.current.input.slopPx ?? 0;
          if (Math.hypot(event.clientX - follow.x, event.clientY - follow.y) < slop) return true;
          follow.turned = true;
        }
        gesture.move({ x: event.clientX, y: event.clientY });
        return true;
      },
      up: (event) => {
        const follow = followRef.current;
        if (follow?.pointerId !== event.pointerId) return null;
        followRef.current = null;
        releaseFollowed(follow);
        gesture.end();
        return follow.turned ? 'turned' : 'click';
      },
      cancel: () => {
        const follow = followRef.current;
        if (!follow) return false;
        followRef.current = null;
        releaseFollowed(follow);
        gesture.end();
        return true;
      },
      active: () => followRef.current !== null,
      doubleClick: () => {
        if (!optionsRef.current.input.resetsOnDoubleClick?.()) return false;
        reset();
        return true;
      },
    }),
    [gesture, reset]
  );

  /**
   * Point the cube at the live camera as its handle is attached.
   *
   * A callback ref rather than an opening view of the cube's own, so the cube
   * has nothing to disagree with the camera about: it can be switched on at any
   * moment and comes up showing where the model is. Stable, so it fires on
   * mount and unmount rather than on every render.
   */
  const attachCube = useCallback((handle: SimulatorViewCubeHandle | null) => {
    cubeRef.current = handle;
    handle?.setView(viewRef.current);
  }, []);

  const cube = useMemo<OrbitViewCubeBinding>(
    () =>
      turntable
        ? { ref: attachCube, interactive, onSnap: lookFrom, orbit: gesture }
        : {
            ref: attachCube,
            interactive,
            onSnap: lookFrom,
            onRoll: setRoll,
            onRollGesture: rollGesture,
            orbit: gesture,
          },
    [attachCube, interactive, lookFrom, setRoll, rollGesture, gesture, turntable]
  );

  return useMemo(
    () => ({
      view,
      setView,
      turnTo,
      lookFrom,
      reset,
      setUpright,
      zoomBy,
      setOutsideHold,
      gesture,
      pointer,
      cube,
    }),
    [
      view,
      setView,
      turnTo,
      lookFrom,
      reset,
      setUpright,
      zoomBy,
      setOutsideHold,
      gesture,
      pointer,
      cube,
    ]
  );
}
