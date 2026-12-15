import { useEffect, useMemo } from 'react';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { reportError } from '../../monitoring';
import { foldSession } from '../../store/workspaceStore/foldSession';
import type { FoldEngineStateHandle } from '../engine/foldEnginePort';
import {
  flatSceneOf,
  isPlacedFoldScene,
  type FoldPlacedScene,
  type FoldScene,
  type FoldStateScene,
} from '../engine/foldEngineWire';
import type { FoldSession } from '../session/foldSession';
import { FOLD_SCENE_QUERY } from '../session/foldStateQueries';
import { foldCardEye, foldPlacedSides, type FoldPlacedSides } from './foldSeenSides';
import { foldStateFrame, type FoldStateFrame } from './foldStateFrame';

/**
 * Each landed state's frame (`foldStateFrame`), built once per state from its
 * scene and kept for every surface: the strip and the Step pane read the
 * same states, and a state never changes under its handle. The
 * scene is the one the canvas asks for (`FOLD_SCENE_QUERY` through
 * `FoldSession.query`), so the engine is asked it once, and a state whose
 * scene is already in — a committed preview's — has its frame at once.
 *
 * Kept by handle, newest last, up to {@link MAX_FRAMES}: a long sequence's
 * path and its neighbours, with room. A handle from a newer engine lets every
 * older one go, since a worker that went away took its states with it.
 */
const MAX_FRAMES = 192;

/**
 * A 3D state's sides at each eye its card can be drawn from (`foldCardEye`):
 * its default view's, and the turn view's, where a state a 3D turn landed is
 * seen (`implementation-plans/fold-3d-hold-still.md`, L28). A handle names a
 * state, not the step that landed it, so both are kept and the step picks.
 */
interface FoldPlacedSidesByEye {
  readonly atDefault: FoldPlacedSides;
  readonly atTurnView: FoldPlacedSides;
}

/**
 * The flat states' frames, and in their place the 3D states' sides as their
 * cards show them (`foldPlacedSides`), which a 3D step's words read its letter
 * by (`foldSentenceStep`).
 */
const frames = createStore<{
  byHandle: ReadonlyMap<string, FoldStateFrame>;
  placed: ReadonlyMap<string, FoldPlacedSidesByEye>;
}>(() => ({
  byHandle: new Map(),
  placed: new Map(),
}));

/** Asked and not yet answered, so a state is asked once however many surfaces want it. */
const asking = new Set<string>();

const handleKey = (state: FoldEngineStateHandle) => `${state.generation}:${state.id}`;

/** Frames built from a scene the session already had, by the scene: built once, kept until it goes. */
const builtFrom = new WeakMap<FoldScene, FoldStateFrame>();
/** The same for a 3D state's sides; null where its picture has none to read. */
const sidesFrom = new WeakMap<FoldPlacedScene, FoldPlacedSidesByEye | null>();

/** A 3D state's faces as each eye its card can be drawn from shows them; null for a flat state. */
function sidesOf(scene: FoldStateScene): FoldPlacedSidesByEye | null {
  if (!isPlacedFoldScene(scene)) return null;
  let sides = sidesFrom.get(scene);
  if (sides === undefined) {
    const atDefault = foldPlacedSides(scene, foldCardEye(false));
    const atTurnView = foldPlacedSides(scene, foldCardEye(true));
    sides = atDefault && atTurnView ? { atDefault, atTurnView } : null;
    sidesFrom.set(scene, sides);
  }
  return sides;
}

/** The sides a state's card shows: the turn view's for a state a 3D turn landed (`foldStepLandsAtTurnView`). */
const seenBy = (sides: FoldPlacedSidesByEye | null, atTurnView: boolean | undefined) =>
  sides ? (atTurnView ? sides.atTurnView : sides.atDefault) : null;

/** No state seen at the turn view: one array for every caller that says none, so a memo keeps. */
const NONE_AT_TURN_VIEW: readonly boolean[] = [];

/**
 * A flat state's frame. A 3D state has none: a frame reads its paper on the
 * table, which a 3D state's is not, so nothing on a card or in a sentence
 * reads one off it (`implementation-plans/fold-3d-folds.md`, "Crease-pattern
 * pane, strip, sentences").
 */
function frameOf(scene: FoldStateScene): FoldStateFrame | null {
  const flat = flatSceneOf(scene);
  if (!flat) return null;
  let frame = builtFrom.get(flat);
  if (!frame) {
    frame = foldStateFrame(flat);
    builtFrom.set(flat, frame);
  }
  return frame;
}

/** `held` with `value` kept for `state`, newest last: older engines' handles let go, and the oldest past the cap. */
function kept<T>(
  held: ReadonlyMap<string, T>,
  state: FoldEngineStateHandle,
  value: T
): Map<string, T> {
  const next = new Map<string, T>();
  for (const [key, each] of held) {
    if (Number(key.split(':')[0]) >= state.generation) next.set(key, each);
  }
  next.set(handleKey(state), value);
  for (const oldest of next.keys()) {
    if (next.size <= MAX_FRAMES) break;
    next.delete(oldest);
  }
  return next;
}

/** Keep what a state's scene gives: a flat state's frame, or a 3D state's sides. */
function keep(state: FoldEngineStateHandle, scene: FoldStateScene): void {
  const frame = frameOf(scene);
  if (frame) {
    frames.setState({ byHandle: kept(frames.getState().byHandle, state, frame) });
    return;
  }
  const sides = sidesOf(scene);
  if (sides) frames.setState({ placed: kept(frames.getState().placed, state, sides) });
}

/** Ask the engine for a state's frame, unless it is held or on its way. */
export function requestFoldStateFrame(session: FoldSession, state: FoldEngineStateHandle): void {
  const key = handleKey(state);
  const { byHandle, placed } = frames.getState();
  if (byHandle.has(key) || placed.has(key) || asking.has(key)) return;
  asking.add(key);
  session.query(state, FOLD_SCENE_QUERY).then(
    (answer) => {
      asking.delete(key);
      // A state that went with its engine is asked again under its next handle.
      if (answer.status === 'answered') keep(state, answer.value);
    },
    (error: unknown) => {
      asking.delete(key);
      // Not the user's to act on: the card shows no picture, and the next state asks again.
      reportError(error, { surface: 'fold:state-frame' });
    }
  );
}

/** The frame of a state, if held. */
export function heldFoldStateFrame(state: FoldEngineStateHandle | null): FoldStateFrame | null {
  return state ? (frames.getState().byHandle.get(handleKey(state)) ?? null) : null;
}

/** Forget every frame: for tests. */
export function clearFoldStateFrames(): void {
  asking.clear();
  frames.setState({ byHandle: new Map(), placed: new Map() });
}

/**
 * The frames of these states, in order: null for a state not held yet — it is
 * asked for — and for no state. Re-renders when one of them lands.
 */
export function useFoldStateFrames(
  states: readonly (FoldEngineStateHandle | null)[]
): (FoldStateFrame | null)[] {
  const session = foldSession();
  const byHandle = useStore(frames, (snapshot) => snapshot.byHandle);
  useEffect(() => {
    for (const state of states) if (state) requestFoldStateFrame(session, state);
  }, [session, states]);
  return useMemo(
    () =>
      states.map((state) => {
        if (!state) return null;
        const held = byHandle.get(handleKey(state));
        if (held) return held;
        // A scene the session already has, from another surface: its frame now, not a turn later.
        const scene = session.peek(state, FOLD_SCENE_QUERY);
        return scene ? frameOf(scene.value) : null;
      }),
    [session, byHandle, states]
  );
}

/**
 * The sides of these states as their cards show them, in order: a 3D state's
 * (`foldPlacedSides`) at its default view, or at the turn view where
 * `atTurnView` says a 3D turn landed it (`foldStepLandsAtTurnView`, L28); null
 * for a flat state, one not held yet — it is asked for, as its frame would
 * be — and for no state.
 */
export function useFoldPlacedSides(
  states: readonly (FoldEngineStateHandle | null)[],
  atTurnView: readonly boolean[] = NONE_AT_TURN_VIEW
): (FoldPlacedSides | null)[] {
  const session = foldSession();
  const placed = useStore(frames, (snapshot) => snapshot.placed);
  useEffect(() => {
    for (const state of states) if (state) requestFoldStateFrame(session, state);
  }, [session, states]);
  return useMemo(
    () =>
      states.map((state, index) => {
        if (!state) return null;
        const held = placed.get(handleKey(state));
        if (held) return seenBy(held, atTurnView[index]);
        const scene = session.peek(state, FOLD_SCENE_QUERY);
        return scene ? seenBy(sidesOf(scene.value), atTurnView[index]) : null;
      }),
    [session, placed, states, atTurnView]
  );
}
