import { useEffect, useMemo, useRef, type PointerEvent } from 'react';
import { foldPointerInDrawnFrame } from './foldPlacedCamera';
import type { FoldRingsBinding } from '../../tools/rotate/foldRingsSource';
import {
  FOLD_RING_GRAB_PX,
  FOLD_RING_GRAB_TOUCH_PX,
  foldRingAt,
  foldRingDragMove,
  foldRingDragStart,
  type FoldRingDrag,
  type FoldRingsDrawn,
} from '../../tools/rotate/foldRotateRings';
import { foldTurnSnap, type FoldRing } from '../../tools/rotate/foldTurnGimbal';
import { cancelFoldRingDrag, foldTurnPending } from '../../tools/rotate/foldTurnPending';

/** A pointer gesture the folded pane takes before its own picks and orbit (`PaperPane`'s `gesture`). */
export interface FoldPaneGesture {
  down: (event: PointerEvent) => boolean;
  move: (event: PointerEvent) => boolean;
  end: (event: PointerEvent) => boolean;
}

/** The ring the rings light and the pill names: under the pointer, or in hand; where the pointer is, CSS px in the pane. */
export interface FoldRingFocus {
  ring: FoldRing;
  dragging: boolean;
  x: number;
  y: number;
}

/** The ring in focus, outside React: a move along one ring redraws the rings and moves the pill, never the pane. */
export interface FoldRingFocusStore {
  focus: () => FoldRingFocus | null;
  subscribe: (listener: () => void) => () => void;
  /** The pointer left the pane: nothing is hovered. */
  leave: () => void;
}

/** The pointer's place in the frame the rings were drawn in, drawn px, and drawn px per CSS px. */
function placeIn(
  drawn: FoldRingsDrawn,
  event: PointerEvent
): { point: [number, number]; scale: number; x: number; y: number } | null {
  const box = event.currentTarget.getBoundingClientRect();
  const at = foldPointerInDrawnFrame({ x: event.clientX, y: event.clientY }, box, drawn.camera);
  if (!at) return null;
  return {
    point: [at.x, at.y],
    scale: drawn.camera.width / box.width,
    x: event.clientX - box.left,
    y: event.clientY - box.top,
  };
}

/**
 * The Rotate tool's rings under the pointer on a 3D state
 * (`implementation-plans/fold-3d-hold-still.md`, section 5, L3–L5): a press
 * within reach of a ring takes it in hand, and a press that grabs none
 * orbits, as it does with no tool.
 *
 * - **Reach** is decided per press by the pointer's kind: {@link FOLD_RING_GRAB_PX}
 *   for a mouse or a pen, {@link FOLD_RING_GRAB_TOUCH_PX} for a finger (L4).
 *   A far half the paper covers does not grab (L5), asked of the paper only
 *   when a far half would win.
 * - **A drag** sets the ring's angle to where it was taken plus the sweep, in
 *   whole degrees, or snapped to 15° with Shift as the pointer event reports
 *   it (L3). Esc during the drag puts the ring back where it began
 *   (`cancelFoldRingDrag`), and the rest of the drag does nothing; so does a
 *   second finger, which goes on to orbit or zoom.
 * - **Hover** lights the ring a press would take, and the pill names it.
 *
 * Null `binding`, no rings: no gesture.
 */
export function useFoldRotateRings(binding: FoldRingsBinding | null): {
  gesture: FoldPaneGesture | undefined;
  focus: FoldRingFocusStore;
} {
  const focusRef = useRef<FoldRingFocus | null>(null);
  const listeners = useRef(new Set<() => void>());
  const dragRef = useRef<{ pointerId: number; ring: FoldRing; drag: FoldRingDrag } | null>(null);
  const focus = useMemo<FoldRingFocusStore>(() => {
    const store: FoldRingFocusStore = {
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
  const setFocus = (next: FoldRingFocus | null) => {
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

  const gesture = useMemo<FoldPaneGesture | undefined>(() => {
    if (!binding) return undefined;
    const claim = (event: PointerEvent) => {
      event.preventDefault();
      event.stopPropagation();
    };
    const reach = (event: PointerEvent) =>
      event.pointerType === 'touch' ? FOLD_RING_GRAB_TOUCH_PX : FOLD_RING_GRAB_PX;
    /** The ring a press at the event would take, and where it is. */
    const hitAt = (event: PointerEvent) => {
      const drawn = binding.drawn();
      if (!drawn) return null;
      const place = placeIn(drawn, event);
      if (!place) return null;
      const hit = foldRingAt(drawn, place.point, reach(event) * place.scale, () =>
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
            cancelFoldRingDrag();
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
          drag: foldRingDragStart(drawn, hit, place.point, start),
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
        if (foldTurnPending().getState().dragging === null) return true;
        const drawn = binding.drawn();
        const place = drawn ? placeIn(drawn, event) : null;
        if (!place) return true;
        const moved = foldRingDragMove(held.drag, place.point);
        dragRef.current = { ...held, drag: moved.drag };
        binding.turn(held.ring, foldTurnSnap(held.drag.start + moved.swept, event.shiftKey));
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
    };
    // `setFocus` writes refs only: the first render's is every render's.
  }, [binding]);

  return { gesture, focus };
}
