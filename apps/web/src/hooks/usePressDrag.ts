/**
 * A press that may become a drag: the start every hand-rolled drag of a row or
 * a card shares — `useLongPressReorder` (the phone's tool favorites) and the
 * Steps grid's `useStepsGridDrag`. It decides when a press is a drag and keeps
 * the browser out of the way; what the drag does is its caller's.
 *
 * # Activation splits on pointer type
 *
 * A finger gets a long press, because a drag with no delay is
 * indistinguishable from a scroll. A mouse gets a distance threshold, because
 * waiting 400ms to move something you are already holding feels broken. A
 * helper that knew only the touch activation would push every desktop surface
 * into working around it. A pen is a finger here ({@link armsByHolding}): on a
 * touchscreen it scrolls what it presses on, as a finger does.
 *
 * # The scroll problem, which is the actual hard part
 *
 * The rows a drag moves live inside a scrolling container, so the browser's
 * default reading of a finger's drag is "scroll". Two fixes that look right
 * and are not:
 *
 * - `touch-action: none` on the row *when the press arms* is too late. The value
 *   is consulted when the gesture starts; by 400ms the browser has already
 *   decided this is a pan.
 * - `touch-action: none` on the rows permanently works, and makes the rows a
 *   region you cannot scroll from — on the surfaces with the least room.
 *
 * What works is a non-passive `touchmove` listener installed **at arm time**
 * that calls `preventDefault()`. That is legitimate here only because the long
 * press requires stillness: {@link TOUCH_LABEL_SLOP_PX} of movement cancels the
 * timer, so when we arm, no scroll has begun and cancelling a not-yet-started
 * pan is honoured. It must go through `addEventListener` with
 * `{ passive: false }` — React routes `onTouchMove` through a passive root
 * listener that cannot cancel anything. The repo does the same for `wheel` in
 * `useViewportSurface`, `CreasePatternWebglCanvas`, `SimulatorViewport` and
 * `useWheelPassthrough`.
 *
 * # What the drag leaves behind
 *
 * The click that ends a drag is not an activation: {@link PressDrag.consumeClick}
 * says so once, for the caller's click handler to ask. And Android Chrome
 * raises a context menu on the same long press that arms a finger's drag,
 * which {@link PressDrag.onContextMenu} refuses once the drag is armed.
 */
import { useCallback, useEffect, useRef } from 'react';
import { TOUCH_LABEL_HOLD_MS, TOUCH_LABEL_SLOP_PX } from '../components/ui/useTouchLabel';

/**
 * How far a mouse travels before a click becomes a drag. `DesignTabStrip`'s
 * number, and the same reasoning: small enough to feel immediate, large enough
 * that a click with a shaky hand is still a click.
 */
export const POINTER_DRAG_THRESHOLD_PX = 4;

/**
 * Whether a press of `pointerType` becomes a drag by holding still, as a
 * finger's does, rather than by moving, as a mouse's does. A pen holds too:
 * `touch-action` governs it as it does a finger, so a pen's stroke from a row
 * or a card is the browser's scroll. Anything else (a mouse, or the empty type
 * a synthetic event carries) moves.
 */
export function armsByHolding(pointerType: string): boolean {
  return pointerType === 'touch' || pointerType === 'pen';
}

/** What a press is watched from: its `pointerdown`, React's or the DOM's. */
export interface PressStart {
  pointerType: string;
  pointerId: number;
  clientX: number;
  clientY: number;
}

export interface PressDragCallbacks<Press> {
  /**
   * The press became a drag: a mouse travelled {@link POINTER_DRAG_THRESHOLD_PX},
   * or a finger or a pen held still for the hold. A mouse's move that armed it
   * comes to {@link onMove} next.
   */
  onArm: (press: Press) => void;
  /** Each move of the pointer once the drag is armed. */
  onMove: (press: Press, event: PointerEvent) => void;
  /**
   * An armed drag ended by the pointer: let go (`pointerup`, `released`), or
   * taken away by the browser (`pointercancel`). Never for a press that did not
   * arm, nor for one {@link PressDrag.stop}ped.
   */
  onEnd: (press: Press, released: boolean, event: PointerEvent) => void;
}

export interface PressDragOptions {
  /**
   * A context menu raised while a finger's or a pen's press is still held arms
   * its drag at once and is refused: the browser's own long press came before
   * the hold's end. Off, a menu before the drag arms reaches whatever owns it.
   */
  armOnContextMenu?: boolean;
}

export interface PressDrag<Press> {
  /**
   * Watch a press from its `pointerdown`: the primary button's, or a finger's.
   * A press already watched is stopped first, without
   * {@link PressDragCallbacks.onEnd}: a caller that keeps a drag's own state
   * ends it before it watches another press.
   */
  watch: (start: PressStart, press: Press) => void;
  /**
   * Stop watching, without {@link PressDragCallbacks.onEnd}: whether a drag
   * was armed. Its click is still swallowed, since the button is still down.
   */
  stop: () => boolean;
  /** Whether the press watched has become a drag. */
  armed: () => boolean;
  /**
   * Spread on whatever the press lands on: refuses the context menu of an
   * armed drag — Android's long press — so a right-click still reaches
   * whatever owns it.
   */
  onContextMenu: (event: { preventDefault: () => void }) => void;
  /**
   * True for the click that ends a drag, false otherwise. Callers must ask
   * before running the row's own action. Without it, holding a row to move it
   * also activates it on release — the trap `useTouchLabel` documents, where
   * holding Delete to find out what Delete does deletes.
   */
  consumeClick: () => boolean;
}

interface Gesture<Press> {
  press: Press;
  /** It arms by holding still: a finger's press, or a pen's ({@link armsByHolding}). */
  holds: boolean;
  armed: boolean;
  arm: () => void;
  teardown: () => void;
}

export function usePressDrag<Press>(
  callbacks: PressDragCallbacks<Press>,
  { armOnContextMenu = false }: PressDragOptions = {}
): PressDrag<Press> {
  // Read at event time: the window listeners are installed inside `pointerdown`
  // and would otherwise hold the callbacks of that one render for the whole
  // gesture, while a drag re-renders its surface as it goes. Synced in an
  // effect rather than during render: the listeners only read them after paint.
  const callbacksRef = useRef(callbacks);
  useEffect(() => {
    callbacksRef.current = callbacks;
  });
  const gestureRef = useRef<Gesture<Press> | null>(null);
  /** A drag happened, so the click closing it is not an activation. */
  const suppressRef = useRef(false);

  const stop = useCallback(() => {
    const gesture = gestureRef.current;
    if (!gesture) return false;
    gestureRef.current = null;
    gesture.teardown();
    return gesture.armed;
  }, []);

  // A surface unmounting mid-drag must not leave window listeners behind.
  useEffect(
    () => () => {
      stop();
    },
    [stop]
  );

  const watch = useCallback(
    (start: PressStart, press: Press) => {
      stop();
      // A fresh gesture inherits nothing. A drag that ended in `pointercancel`
      // never produced the click it armed, and a flag left set would eat the
      // next real tap on the same row.
      suppressRef.current = false;

      const holds = armsByHolding(start.pointerType);
      const origin = { x: start.clientX, y: start.clientY };
      let timer: number | null = null;

      /** Cancel the browser's own scroll for the rest of an armed drag. */
      const preventScroll = (touchEvent: TouchEvent) => {
        if (touchEvent.cancelable) touchEvent.preventDefault();
      };

      const gesture: Gesture<Press> = {
        press,
        holds,
        armed: false,
        arm: () => {
          if (gestureRef.current !== gesture || gesture.armed) return;
          if (timer !== null) {
            window.clearTimeout(timer);
            timer = null;
          }
          gesture.armed = true;
          suppressRef.current = true;
          if (holds) window.addEventListener('touchmove', preventScroll, { passive: false });
          callbacksRef.current.onArm(press);
        },
        teardown: () => {
          if (timer !== null) window.clearTimeout(timer);
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onUp);
          window.removeEventListener('touchmove', preventScroll);
        },
      };

      function onMove(move: PointerEvent) {
        if (gestureRef.current !== gesture || move.pointerId !== start.pointerId) return;
        if (!gesture.armed) {
          const travelled = Math.hypot(move.clientX - origin.x, move.clientY - origin.y);
          // Before arming the two pointer types are opposites: a finger must
          // hold *still* to arm and moving cancels it, while a mouse arms by
          // moving and holding still does nothing.
          if (holds) {
            if (travelled > TOUCH_LABEL_SLOP_PX) stop();
            return;
          }
          if (travelled < POINTER_DRAG_THRESHOLD_PX) return;
          gesture.arm();
          if (gestureRef.current !== gesture) return;
        }
        callbacksRef.current.onMove(press, move);
      }

      function onUp(up: PointerEvent) {
        if (gestureRef.current !== gesture || up.pointerId !== start.pointerId) return;
        const dragged = gesture.armed;
        stop();
        if (dragged) callbacksRef.current.onEnd(press, up.type === 'pointerup', up);
      }

      gestureRef.current = gesture;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
      if (holds) {
        timer = window.setTimeout(() => {
          timer = null;
          gesture.arm();
        }, TOUCH_LABEL_HOLD_MS);
      }
    },
    [stop]
  );

  const armed = useCallback(() => gestureRef.current?.armed === true, []);

  const onContextMenu = useCallback(
    (event: { preventDefault: () => void }) => {
      const gesture = gestureRef.current;
      if (armOnContextMenu && gesture?.holds && !gesture.armed) gesture.arm();
      if (suppressRef.current) event.preventDefault();
    },
    [armOnContextMenu]
  );

  const consumeClick = useCallback(() => {
    if (!suppressRef.current) return false;
    suppressRef.current = false;
    return true;
  }, []);

  return { watch, stop, armed, onContextMenu, consumeClick };
}
