import { useEffect, useMemo, useRef, type PointerEvent } from 'react';
import type { PointerGesture } from '../../lib/pointerGesture';
import { pointerInDrawnFrame } from '../roomCamera';
import { turnSnap, type TurnRing } from './turnGimbal';
import {
  TURN_RING_GRAB_PX,
  TURN_RING_GRAB_TOUCH_PX,
  turnRingAt,
  turnRingDragMove,
  turnRingDragStart,
  type TurnRingDrag,
  type TurnRingsDrawn,
} from './turnRings';
import type { TurnRingsBinding } from './turnRingsSource';

/** The ring the rings light and the pill names: under the pointer, or in hand; where the pointer is, CSS px in the pane. */
export interface TurnRingFocus {
  ring: TurnRing;
  dragging: boolean;
  x: number;
  y: number;
}

/** The ring in focus, outside React: a move along one ring redraws the rings and moves the pill, never the pane. */
export interface TurnRingFocusStore {
  focus: () => TurnRingFocus | null;
  subscribe: (listener: () => void) => () => void;
  /** The pointer left the pane: nothing is hovered. */
  leave: () => void;
}

/**
 * The pending turn a drag reads and puts back, beside the binding's verbs:
 * the caller keeps it. Fold passes its pending store's (`foldTurnPending`).
 * Keep it stable: the gesture is built again when it changes.
 */
export interface TurnRingsTarget {
  /** Whether the ring taken is still in hand: Esc puts it back, and the rest of that drag does nothing. */
  dragging: () => boolean;
  /** The ring in hand put back where its drag began: a second finger came down. */
  cancelDrag: () => void;
}

/** The pointer's place in the frame the rings were drawn in, drawn px, and drawn px per CSS px. */
function placeIn(
  drawn: TurnRingsDrawn,
  event: PointerEvent
): { point: [number, number]; scale: number; x: number; y: number } | null {
  const box = event.currentTarget.getBoundingClientRect();
  const at = pointerInDrawnFrame({ x: event.clientX, y: event.clientY }, box, drawn.camera);
  if (!at) return null;
  return {
    point: [at.x, at.y],
    scale: drawn.camera.width / box.width,
    x: event.clientX - box.left,
    y: event.clientY - box.top,
  };
}

/**
 * The rings under the pointer (`implementation-plans/fold-3d-hold-still.md`,
 * section 5, L3–L5): a press within reach of a ring takes it in hand, and a
 * press that grabs none orbits, as it does with no tool. Fold's Rotate tool
 * lends it to the folded pane on a 3D state, and Pose's 3D view to its
 * viewport: it moved here from Fold's `useFoldRotateRings.ts` with no logic
 * change, the pending turn it wrote to now the `target` its caller passes
 * (`implementation-plans/pose-floor-rotation.md`, section 3).
 *
 * - **Reach** is decided per press by the pointer's kind: {@link TURN_RING_GRAB_PX}
 *   for a mouse or a pen, {@link TURN_RING_GRAB_TOUCH_PX} for a finger (L4).
 *   A far half the paper covers does not grab (L5), asked of the paper only
 *   when a far half would win.
 * - **A drag** sets the ring's angle to where it was taken plus the sweep, in
 *   whole degrees, or snapped to 15° with Shift as the pointer event reports
 *   it (L3). Esc during the drag puts the ring back where it began (Fold's
 *   `cancelFoldRingDrag`), so the target holds no ring, and the rest of the
 *   drag does nothing; so does a second finger, which puts it back
 *   (`target.cancelDrag`) and goes on to orbit or zoom.
 * - **Hover** lights the ring a press would take, and the pill names it; a
 *   surface with tools shows the open hand there, and the closed one on a ring
 *   in hand (`cursor`).
 *
 * Null `binding`, no rings: no gesture.
 */
export function useTurnRings(
  binding: TurnRingsBinding | null,
  target: TurnRingsTarget
): {
  gesture: PointerGesture | undefined;
  focus: TurnRingFocusStore;
} {
  const focusRef = useRef<TurnRingFocus | null>(null);
  const listeners = useRef(new Set<() => void>());
  const dragRef = useRef<{ pointerId: number; ring: TurnRing; drag: TurnRingDrag } | null>(null);
  const focus = useMemo<TurnRingFocusStore>(() => {
    const store: TurnRingFocusStore = {
      focus: () => focusRef.current,
      subscribe: (listener) => {
        listeners.current.add(listener);
        return () => listeners.current.delete(listener);
      },
      leave: () => {
        if (dragRef.current || focusRef.current === null) return;
        focusRef.current = null;
        for (const listener of listeners.current) listener();
      },
    };
    return store;
  }, []);
  const setFocus = (next: TurnRingFocus | null) => {
    const was = focusRef.current;
    if (
      was === next ||
      (was &&
        next &&
        was.ring === next.ring &&
        was.dragging === next.dragging &&
        was.x === next.x &&
        was.y === next.y)
    )
      return;
    focusRef.current = next;
    for (const listener of listeners.current) listener();
  };
  // The rings went down (the tool put down, a flat state): nothing in hand, nothing lit.
  useEffect(() => {
    if (binding) return;
    dragRef.current = null;
    if (focusRef.current) {
      focusRef.current = null;
      for (const listener of listeners.current) listener();
    }
  }, [binding]);

  const gesture = useMemo<PointerGesture | undefined>(() => {
    if (!binding) return undefined;
    const claim = (event: PointerEvent) => {
      event.preventDefault();
      event.stopPropagation();
    };
    const reach = (event: PointerEvent) =>
      event.pointerType === 'touch' ? TURN_RING_GRAB_TOUCH_PX : TURN_RING_GRAB_PX;
    /** The ring a press at the event would take, and where it is. */
    const hitAt = (event: PointerEvent) => {
      const drawn = binding.drawn();
      if (!drawn) return null;
      const place = placeIn(drawn, event);
      if (!place) return null;
      const hit = turnRingAt(drawn, place.point, reach(event), place.scale, () =>
        binding.covered(drawn, place.point)
      );
      return hit ? { drawn, hit, place } : null;
    };
    return {
      down: (event) => {
        const held = dragRef.current;
        if (held) {
          // A second finger: the ring goes back, and the fingers orbit or zoom.
          if (event.pointerId !== held.pointerId) {
            dragRef.current = null;
            target.cancelDrag();
            setFocus(null);
          }
          return false;
        }
        if (event.button !== 0) return false;
        const found = hitAt(event);
        if (!found) return false;
        claim(event);
        event.currentTarget.setPointerCapture(event.pointerId);
        const { drawn, hit, place } = found;
        const start = binding.take(hit.ring);
        dragRef.current = {
          pointerId: event.pointerId,
          ring: hit.ring,
          drag: turnRingDragStart(drawn, hit, place.point, start),
        };
        setFocus({ ring: hit.ring, dragging: true, x: place.x, y: place.y });
        return true;
      },
      move: (event) => {
        const held = dragRef.current;
        if (!held || held.pointerId !== event.pointerId) {
          // Hover: what a press here would take. A finger hovers nothing.
          if (held || event.pointerType === 'touch' || event.buttons !== 0) return false;
          const found = hitAt(event);
          setFocus(
            found
              ? { ring: found.hit.ring, dragging: false, x: found.place.x, y: found.place.y }
              : null
          );
          return false;
        }
        claim(event);
        // Esc put the ring back: the rest of this drag does nothing.
        if (!target.dragging()) return true;
        const drawn = binding.drawn();
        const place = drawn ? placeIn(drawn, event) : null;
        if (!place) return true;
        const moved = turnRingDragMove(held.drag, place.point);
        dragRef.current = { ...held, drag: moved.drag };
        binding.turn(held.ring, turnSnap(held.drag.start + moved.swept, event.shiftKey));
        setFocus({ ring: held.ring, dragging: true, x: place.x, y: place.y });
        return true;
      },
      end: (event) => {
        const held = dragRef.current;
        if (!held || held.pointerId !== event.pointerId) return false;
        claim(event);
        dragRef.current = null;
        if (event.currentTarget.hasPointerCapture(event.pointerId))
          event.currentTarget.releasePointerCapture(event.pointerId);
        binding.release();
        const drawn = binding.drawn();
        const place = drawn && event.type !== 'pointercancel' ? placeIn(drawn, event) : null;
        setFocus(
          place && event.pointerType !== 'touch'
            ? { ring: held.ring, dragging: false, x: place.x, y: place.y }
            : null
        );
        return true;
      },
      cursor: () => (dragRef.current ? 'grabbing' : focusRef.current ? 'grab' : null),
    };
    // `setFocus` writes refs only: the first render's is every render's.
  }, [binding, target]);

  return { gesture, focus };
}
