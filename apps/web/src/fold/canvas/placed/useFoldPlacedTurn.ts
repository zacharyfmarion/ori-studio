import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type MutableRefObject,
} from 'react';
import { multiplyMat3, type CameraUniforms, type Mat3 } from '@treemaker/origami-simulator';
import { countUprightSet } from '../../../lib/uprightFeedback';
import type { OrbitCamera } from '../../../paper3d/orbit/useOrbitCamera';
import type { FoldTurn3d } from '../../document/foldSequenceDocument';
import type { FoldRingsBinding, FoldRingsSource } from '../../tools/rotate/foldRingsSource';
import { applyFoldTurn, canApplyFoldTurn } from '../../tools/rotate/foldTurnCommit';
import { FOLD_TURN_NONE, isFoldTurnZero, type FoldRing } from '../../tools/rotate/foldTurnGimbal';
import {
  cancelFoldRingDrag,
  dropFoldTurn,
  foldTurnPending,
  foldTurnPendingOn,
  isFoldTurnOn,
  pressFoldUpright,
  releaseFoldRing,
  setFoldTurnRing,
  takeFoldRing,
  useFoldTurnPending,
  type FoldTurnPendingState,
  type FoldTurnPicture,
} from '../../tools/rotate/foldTurnPending';
import {
  foldTurnVerbs,
  registerFoldTurnVerbs,
  type FoldTurnVerbs,
} from '../../tools/rotate/foldTurnVerbs';
import { foldUprightAfter } from '../../tools/rotate/foldUpright';
import {
  clearFoldEye,
  foldEyeMemo,
  followFoldEye,
  keepFoldEye,
  setFoldOrbit,
} from './foldOrbitStore';
import {
  FOLD_FRONT_VIEW,
  foldHomeOrient,
  foldOrbitAnglesOfView,
  foldOrbitView,
  type FoldKernelFrame,
} from './foldPlacedCamera';

/** What the 3D Rotate window shows of the turn, and sets. */
export interface FoldPlacedTurnWindow {
  /** The fields' turn T: what the rings show and set. */
  turn: FoldTurn3d;
  /** Whether Apply has a turn to add (`canApplyFoldTurn`). */
  applicable: boolean;
  /** A ring is in hand: Set upright waits for the drop. */
  dragging: boolean;
  /** Set upright can read the eye: the rings are up on the picture shown, and no Apply is on its way. */
  uprightOffered: boolean;
  /** One field's angle, typed or stepped. */
  setRing: (ring: FoldRing, degrees: number) => void;
  /** Set upright (section 6), the window's button. */
  setUpright: () => void;
}

export interface FoldPlacedTurn {
  /** The pending turn on the picture shown, while Rotate is in hand; null otherwise. */
  pending: FoldTurnPendingState | null;
  /** The rings' binding while they are offered; null otherwise. Stable while they are up. */
  rings: FoldRingsBinding | null;
  /** The 3D window's view of the turn, while Rotate is in hand on a 3D state; null otherwise. */
  window: FoldPlacedTurnWindow | null;
  /**
   * The turn composed into the camera now — the picture on screen is the
   * model turned by it — which the switch reads the picture on screen
   * through, and the pane keeps up to date as it composes the next.
   */
  shownTurnRef: MutableRefObject<Mat3 | null>;
}

/** Whether the eye kept before a Set upright press is the one for the turn pending at `on`. */
const memoOf = (on: FoldTurnPicture) => {
  const memo = foldEyeMemo();
  return memo &&
    memo.sequence === on.sequence &&
    memo.node === on.cursor &&
    memo.parent === undefined
    ? memo
    : null;
};

/**
 * The Rotate tool on a 3D state, as the folded pane runs it
 * (`implementation-plans/fold-3d-hold-still.md`, sections 5 and 6): the turn
 * pending on the picture shown, which the pane composes into its camera; the
 * rings' binding and the window's; the verbs only the pane can run (Set
 * upright, Cancel, Apply); and what becomes of a turn whose picture or tool
 * went (L8).
 *
 * - **Dropped** — Rotate put down before Apply, another step on screen — a
 *   turn takes the eye kept before a Set upright press back with it, so the
 *   picture is as it was before the press (L10).
 * - **Applied** — Apply puts Rotate down once the step is added (L30), and
 *   the turn holds on the picture it was made on whatever tool is in hand,
 *   until the new state's own picture replaces it.
 * - **Landed** — the step Apply added is on screen with its own picture — the
 *   eye kept follows the turn to that step, for an Undo right after (Q5); the
 *   camera's hand-off is the switch's (`foldPaneSwitch`, `isFoldOrbitStill`).
 *
 * Its layout effect runs before the switch's, so the switch sees the eye put
 * back and the turn on screen as they are.
 */
export function useFoldPlacedTurn(options: {
  /** Rotate is in hand on a 3D state (the window is the 3D one). */
  rotating: boolean;
  /** Its own 3D picture is up and drawn, the camera settled into 3D: the rings and Set upright are offered. */
  offered: boolean;
  /** The picture on screen; null while none is. */
  picture: FoldTurnPicture | null;
  orbit: OrbitCamera;
  /** The home camera and the kernel frame now, the pending turn left out. */
  frame: () => { home: Mat3; kernel: FoldKernelFrame | null };
  /** A turn of the camera on its own (into 3D, a model turned over) finished where it was going. */
  settle: () => void;
  /** Whether the paper is drawn at `point` of a frame drawn with `camera`, drawn px (L5). */
  covered: (camera: CameraUniforms, point: readonly [number, number]) => boolean;
  /** The rings' frames, as the pane paints them. */
  source: FoldRingsSource;
  readOnly: boolean;
}): FoldPlacedTurn {
  const { rotating, offered, picture, orbit, settle, source } = options;
  const state = useFoldTurnPending((now) => now);
  const pending = rotating ? foldTurnPendingOn(state, picture) : null;
  const shownTurnRef = useRef<Mat3 | null>(null);
  const live = useRef(options);
  useLayoutEffect(() => {
    live.current = options;
  });

  /** The eye kept for the turn pending at `on`, put back: the picture as it was before the press. */
  const restoreEye = useCallback(
    (on: FoldTurnPicture): boolean => {
      const memo = memoOf(on);
      if (!memo) return false;
      clearFoldEye();
      const { home, kernel } = live.current.frame();
      setFoldOrbit(memo.sequence, memo.orbit);
      if (kernel) {
        orbit.setView(foldOrbitView(memo.orbit, foldHomeOrient(home, kernel)));
        shownTurnRef.current = null;
      }
      return true;
    },
    [orbit]
  );

  // --- A turn whose picture or tool went: dropped, the eye put back; or landed, the eye kept following it.
  // An applied turn outlives the tool, which Apply itself puts down (L30): only its picture going ends it.
  useLayoutEffect(() => {
    const { on, applied } = state;
    if (!on || ((rotating || applied !== null) && isFoldTurnOn(state, picture))) return;
    // Apply asked for and not yet answered: whether the turn landed or was refused is not known, so nothing
    // is put back yet. The new step's picture can come in first; the answer follows (`appliedFoldTurn`).
    if (applied && applied.step === null) return;
    const added = applied?.step ?? null;
    const landed =
      added !== null &&
      picture !== null &&
      picture.sequence === on.sequence &&
      picture.cursor === added &&
      picture.summary !== on.summary;
    if (landed) followFoldEye(on.cursor, added);
    else restoreEye(on);
    dropFoldTurn();
  }, [state, picture, rotating, restoreEye]);
  // A pane that goes takes its turn with it; the eye it kept is the sequence's orbit again.
  useEffect(
    () => () => {
      const { on, applied } = foldTurnPending().getState();
      if (!on) return;
      const memo = applied ? null : memoOf(on);
      if (memo) {
        setFoldOrbit(memo.sequence, memo.orbit);
        clearFoldEye();
      }
      dropFoldTurn();
    },
    []
  );

  // --- The verbs only the pane can run, whenever Rotate is in hand on a 3D state. Apply and Cancel need only
  // the picture shown and the orbit, so they answer before the rings are up too (the turn into 3D, a state's
  // scene loading): Enter and Esc there never reach the flat Rotate's. Set upright reads the eye the rings are
  // drawn for, so it waits for them.
  const verbs = useMemo<FoldTurnVerbs | null>(() => {
    if (!rotating) return null;
    const pictureNow = () => live.current.picture;
    return {
      setUpright: () => {
        const shown = pictureNow();
        const { home, kernel } = live.current.frame();
        const now = foldTurnPending().getState();
        if (!live.current.offered || !shown || !kernel || now.dragging) return false;
        const on = foldTurnPendingOn(now, shown);
        // Asked for: the turn is on its way to being a step, and holds as it is.
        if (on?.applied) return false;
        // From where the eye is now, a turn into 3D or of a model turned over finished first.
        settle();
        const eye = foldOrbitAnglesOfView(orbit.view());
        const upright = foldUprightAfter(eye, on?.turn ?? FOLD_TURN_NONE, on?.upright ?? null);
        keepFoldEye({
          sequence: shown.sequence,
          node: shown.cursor,
          orbit: eye,
          at: FOLD_FRONT_VIEW,
        });
        pressFoldUpright(shown, upright);
        // The same frame: the eye level in front, the turn composed, so the picture does not move.
        orbit.setView(
          foldOrbitView(FOLD_FRONT_VIEW, foldHomeOrient(multiplyMat3(upright, home), kernel))
        );
        shownTurnRef.current = upright;
        // Counted, with no toast (L29): the window's angles and the rings answer the press, and the toast
        // would cover the window's own Set upright, Cancel and Apply.
        countUprightSet();
        return true;
      },
      cancel: () => {
        if (cancelFoldRingDrag()) return true;
        const shown = pictureNow();
        const on = foldTurnPendingOn(foldTurnPending().getState(), shown);
        if (!shown || !on || on.applied || (!on.upright && isFoldTurnZero(on.turn))) return false;
        restoreEye(shown);
        dropFoldTurn();
        return true;
      },
      apply: (commitStep, putDown) =>
        !live.current.readOnly && applyFoldTurn(commitStep, pictureNow(), putDown),
    };
  }, [rotating, orbit, settle, restoreEye]);
  useEffect(() => (verbs ? registerFoldTurnVerbs(verbs) : undefined), [verbs]);

  // --- The rings: what they show is the source's; a drag sets the turn on the picture shown.
  useEffect(() => {
    if (!offered) source.clear();
  }, [offered, source]);
  const rings = useMemo<FoldRingsBinding | null>(() => {
    if (!offered) return null;
    const shownNow = () => live.current.picture;
    return {
      drawn: source.drawn,
      subscribe: source.subscribe,
      covered: (drawn, point) => live.current.covered(drawn.camera, point),
      take: (ring) => {
        const shown = shownNow();
        return shown ? takeFoldRing(shown, ring) : 0;
      },
      turn: (ring, degrees) => {
        const shown = shownNow();
        if (shown) setFoldTurnRing(shown, ring, degrees, 'rings');
      },
      release: releaseFoldRing,
    };
  }, [offered, source]);

  // --- The window: the fields' turn, and whether Apply and Set upright are offered.
  const turn = pending?.turn ?? FOLD_TURN_NONE;
  const dragging = pending?.dragging != null;
  const applicable = rotating && canApplyFoldTurn(state, picture);
  // As the registered verb refuses it (`setUpright` above): no rings up, or an Apply asked for.
  const uprightOffered = offered && !pending?.applied;
  const window = useMemo<FoldPlacedTurnWindow | null>(
    () =>
      rotating
        ? {
            turn,
            applicable,
            dragging,
            uprightOffered,
            setRing: (ring, degrees) => {
              const shown = live.current.picture;
              if (shown) setFoldTurnRing(shown, ring, degrees, 'fields');
            },
            // The verb registered while Rotate is in hand, as the key reaches it; it waits for the rings.
            setUpright: () => {
              foldTurnVerbs()?.setUpright();
            },
          }
        : null,
    [rotating, turn, applicable, dragging, uprightOffered]
  );

  return { pending, rings, window, shownTurnRef };
}
