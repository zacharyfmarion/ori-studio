import { SIMULATOR_ORBIT_SENSITIVITY, normalizeAngle } from '../../paper3d/orbit/simulatorOrbit';

/**
 * How the start screen's 3D figure turns.
 *
 * Pure: no React, no GL, no DOM, no clock of its own. Every transition is a
 * function of the state and an elapsed time, which is what lets the whole
 * behaviour — the turn, the sway, the drag, the resume, reduced motion — be
 * tested without a canvas. `StartFigure` owns the `requestAnimationFrame` loop
 * and feeds this; it holds no rotation logic itself.
 *
 * # Turning, or swaying
 *
 * A figure with something to see on every side goes all the way round. One whose
 * back is blank sways either side of its best view instead (`startFigures.ts`
 * says which): left to go round, the Christmas card was a white rectangle for
 * more than half of every turn.
 *
 * # One axis, and pitch is not part of the state
 *
 * The figure is a turntable and nothing else: yaw is the only thing that ever
 * moves. The camera's pitch is a constant and is never touched here — not clamped
 * to a band, not eased back, not stored — because there is no path by which it
 * could change. That is deliberate. A little vertical give reads as slop rather
 * than as freedom, and it is the kind of thing that quietly drifts back once it is
 * representable.
 */

/**
 * The camera's pitch, and the only one it can be.
 *
 * Yaw rotates the model about **its own Y axis** (`webgl/camera.ts`). The figure
 * only reads as "standing still while turning" if its upright axis *is* that
 * axis — and screen-up equals model Y at exactly this pitch. So a figure's file
 * is made with the design's up on model Y; `apps/web/start-figure-tuner.html` is
 * what produces such an orientation.
 *
 * Get that wrong and the figure swings instead of turning, which is not
 * something this module can correct for: at any other alignment the up axis is
 * carried around the rotation and no camera can hold it still.
 */
export const START_FIGURE_PITCH = -Math.PI / 2;

export type StartFigureMode = 'auto' | 'dragging' | 'resuming';

export interface StartFigureOrbitState {
  yaw: number;
  mode: StartFigureMode;
  /** Milliseconds left to hold before it moves by itself again. */
  holdMs: number;
  /** The stretch of a sway it is on. Null when it has yet to set off, and in a full turn. */
  leg: StartFigureLeg | null;
}

/** One stretch of a sway: from a standstill to one end of it, where it stops again. */
interface StartFigureLeg {
  from: number;
  to: number;
  elapsedMs: number;
  durationMs: number;
}

export interface StartFigureOrbitConfig {
  /** Where it starts, and the middle of a sway, from the asset. */
  yaw: number;
  /** How far it sways either side of that, in radians. Without one it goes all the way round. */
  sway?: number;
  /** Where a drag stops, either side of `yaw`, in radians. Without one it does not. */
  turn?: number;
  /** Freeze the figure. Drag still works — see {@link advanceStartFigureOrbit}. */
  reducedMotion: boolean;
}

/**
 * One full revolution, in milliseconds.
 *
 * Slow on purpose. This is ambient motion beside text somebody is reading, and
 * anything brisk enough to look deliberate is fast enough to pull the eye off
 * the three buttons that are the point of the screen. At 24 seconds a glance
 * lands on a still figure and a second glance finds it somewhere else.
 */
export const START_FIGURE_TURN_PERIOD_MS = 24_000;

/** From one end of a sway to the other, in milliseconds. Slow for the same reason. */
export const START_FIGURE_SWAY_MS = 6_000;

/** How long a released drag rests before the figure moves by itself again. */
export const START_FIGURE_HOLD_MS = 2_500;

export function initialStartFigureOrbit(config: StartFigureOrbitConfig): StartFigureOrbitState {
  return { yaw: config.yaw, mode: 'auto', holdMs: 0, leg: null };
}

/**
 * Advance one frame.
 *
 * `dragging` is deliberately inert here: while a pointer is down the figure is
 * the user's, and moving it underneath them would fight them.
 */
export function advanceStartFigureOrbit(
  state: StartFigureOrbitState,
  elapsedMs: number,
  config: StartFigureOrbitConfig
): StartFigureOrbitState {
  if (state.mode === 'dragging') return state;

  // Reduced motion stops the *ambient* movement, which is the thing nobody
  // asked for. A drag is a request, so a released one still hands the figure
  // back rather than leaving it stuck in `resuming` forever.
  if (config.reducedMotion && state.mode === 'auto') return state;

  if (state.mode === 'resuming') {
    const holdMs = Math.max(0, state.holdMs - elapsedMs);
    // The hold is the whole of the resume for a full turn. Nothing eases
    // anywhere: the yaw the user left is a legitimate view of a turntable, so
    // there is nothing to return to, and travelling back to some canonical angle
    // would undo their drag in front of them. A sway does go back, from wherever
    // it was left, because its other angles are the ones it exists to avoid.
    return holdMs > 0 ? { ...state, holdMs } : { ...state, mode: 'auto', holdMs: 0 };
  }

  if (config.sway) return advanceSway(state, elapsedMs, config.yaw, config.sway);

  return {
    ...state,
    yaw: normalizeAngle(state.yaw + (elapsedMs / START_FIGURE_TURN_PERIOD_MS) * Math.PI * 2),
    holdMs: 0,
  };
}

/**
 * Advance a sway by one frame.
 *
 * Every stretch of it starts and ends at a standstill, so one that begins where a
 * drag was let go joins the sway without a jolt, however far away that was.
 */
function advanceSway(
  state: StartFigureOrbitState,
  elapsedMs: number,
  rest: number,
  sway: number
): StartFigureOrbitState {
  const leg = state.leg ?? firstLeg(state.yaw, rest, sway);
  const at = leg.elapsedMs + elapsedMs;
  if (at < leg.durationMs) {
    const eased = (1 - Math.cos((at / leg.durationMs) * Math.PI)) / 2;
    return {
      ...state,
      yaw: normalizeAngle(leg.from + (leg.to - leg.from) * eased),
      leg: { ...leg, elapsedMs: at },
    };
  }
  return {
    ...state,
    yaw: normalizeAngle(leg.to),
    leg: {
      from: leg.to,
      to: 2 * rest - leg.to,
      elapsedMs: 0,
      durationMs: START_FIGURE_SWAY_MS,
    },
  };
}

/**
 * The way into a sway from `yaw`: to the end of it on the same side. From the middle
 * that could be either, and this way a figure turns its front to the reader first.
 */
function firstLeg(yaw: number, rest: number, sway: number): StartFigureLeg {
  const offset = normalizeAngle(yaw - rest);
  const from = rest + offset;
  const to = rest + (offset > 0 ? sway : -sway);
  // Less far takes less long, at the same gentle start and stop. A long way back
  // takes no longer than a sway: it has the blank side to get past.
  const share = Math.min(1, Math.sqrt(Math.abs(to - from) / (2 * sway)));
  return { from, to, elapsedMs: 0, durationMs: START_FIGURE_SWAY_MS * share };
}

export function beginStartFigureDrag(state: StartFigureOrbitState): StartFigureOrbitState {
  return { ...state, mode: 'dragging', leg: null };
}

/**
 * Apply one pointer movement, in CSS pixels.
 *
 * Horizontal only — there is no vertical parameter to pass, so there is nothing
 * to accidentally wire up. The sensitivity is the simulator's own, imported
 * rather than re-declared, so a drag here has the weight of a drag on an inline
 * simulation. A second constant held equal by intent is how "it behaves like the
 * simulator" quietly stops being true.
 *
 * It stops where the figure's file runs out of paper. The limit is on where the drag
 * would have got to, before the angle wraps: a flick far past it stops there too, and
 * does not come round on the other side.
 */
export function dragStartFigureOrbit(
  state: StartFigureOrbitState,
  deltaX: number,
  { yaw, turn = Infinity }: StartFigureOrbitConfig
): StartFigureOrbitState {
  const offset = normalizeAngle(state.yaw - yaw) - deltaX * SIMULATOR_ORBIT_SENSITIVITY;
  return {
    ...state,
    mode: 'dragging',
    yaw: normalizeAngle(yaw + Math.max(-turn, Math.min(turn, offset))),
  };
}

export function endStartFigureDrag(state: StartFigureOrbitState): StartFigureOrbitState {
  return { ...state, mode: 'resuming', holdMs: START_FIGURE_HOLD_MS };
}
