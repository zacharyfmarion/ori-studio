import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import { armsByHolding, usePressDrag } from '../../../hooks/usePressDrag';
import { TOUCH_LABEL_SLOP_PX } from '../useTouchLabel';
import { startEdgeScroll } from '../../../lib/pointer/edgeScroll';
import {
  dropTargetAt,
  sameDropGap,
  type DropGap,
  type StepsDropTarget,
  type StepsGridRow,
} from '../../../lib/steps/dropTarget';

/** Where the picture a drag carries sits from the pointer: below and right, clear of the cursor. */
const PICTURE_OFFSET = { x: 12, y: 14 };

/**
 * Where the picture starts along one axis: `offset` past the pointer, or as
 * far before it where it would run out of the window that way. A drag holds
 * the pointer at the bottom edge to scroll, and the stack and its count stay
 * in sight there.
 */
function besidePointer(pointer: number, offset: number, size: number, room: number): number {
  return pointer + offset + size > room ? pointer - offset - size : pointer + offset;
}

/** A press on one of these inside a card is the control's own, never a drag. */
const CARD_CONTROLS =
  'button, a[href], input, select, textarea, [role="button"], [role="menuitem"], [contenteditable="true"]';

/** A drag of a Steps grid's cards to move them: what the surface does with one. */
export interface StepsGridDragOptions {
  /**
   * Move the entries `ids`, in the sequence's order, to just before entry
   * `beforeId` — the end for null — gathered into one block: one undo.
   */
  onDrop: (ids: readonly string[], beforeId: string | null) => void;
  /** Select an entry alone: a drag from a card that was not selected drags it by itself. */
  onPick: (id: string) => void;
  /**
   * A finger's long press on a selected card drags the selection, as a mouse's
   * press and move does any card's; a pen's too, which holds as a finger does.
   * Off, neither ever drags, and its long press is the browser's — the card's
   * menu.
   */
  touch: boolean;
  /**
   * The card's menu, at the point a finger's or a pen's long press on it let
   * go, the drag it armed never moved: the long press that opens any other
   * card's menu opens a selected card's too (D9). Absent, such a press does
   * nothing.
   */
  onMenu?: (id: string, at: { clientX: number; clientY: number }) => void;
  /** Hand Escape the drag in hand: `cancel` drops it and says whether there was one. Returns its release. */
  registerCancel?: (cancel: () => boolean) => () => void;
}

/** A drag under way. */
export interface StepsGridDragging {
  /** The entries dragged. */
  ids: ReadonlySet<string>;
  /** The card pressed: the picture the pointer carries is its. */
  pressed: string;
}

/** The grid as the drag reads it, refreshed every render. */
export interface StepsGridDragSurface {
  /** The listbox: the press lands in it, and it holds the pointer for the drag. */
  list: RefObject<HTMLElement | null>;
  /** What the rows are placed in: the grid's own coordinates start at its corner. */
  canvas: RefObject<HTMLElement | null>;
  /** The grid's rows, as its virtualizer measures them. */
  rows: {
    columns: number;
    /** How far below the top of what scrolls the grid's rows start: the virtualizer's offsets count from there. */
    margin: number;
    virtualizer: {
      getVirtualItemForOffset: (
        offset: number
      ) => { index: number; start: number; end: number } | undefined;
    };
  };
  /** Every entry's id, in order. */
  order: readonly string[];
  /** The entries selected. */
  selected: ReadonlySet<string>;
  /** After a drop: hand focus to the selection's primary card, wherever it landed. */
  onDropped: () => void;
}

interface Press {
  id: string;
  pointerId: number;
  /** Where the press went down: where a finger's drag starts, since it may not move to arm. */
  x: number;
  y: number;
  /** A finger's or a pen's press, which arms by holding still (`armsByHolding`). */
  holds: boolean;
}

interface Session {
  /** The entries dragged, in order. */
  ids: readonly string[];
  dragged: ReadonlySet<string>;
  pointer: { x: number; y: number };
  target: StepsDropTarget | null;
  /** The pointer went further than a finger's slop from where it pressed: a held press let go short of that is the card's menu. */
  strayed: boolean;
  /** Stop scrolling the grid by its edges, and following its scroll. */
  stopScroll: () => void;
  release: () => void;
}

/**
 * Drag a Steps grid's cards to move them, for a pointer
 * (`implementation-plans/diagram-batch-step-actions.md`, "Drag to reorder").
 *
 * A press on a selected card drags every selected card; on any other, that
 * card alone, which it selects as the drag starts. A press that never becomes
 * a drag is the card's click: a plain click on a card of several still
 * collapses the selection as it completes. When a press becomes a drag is
 * `usePressDrag`'s — a mouse moves a few pixels, a finger or a pen holds still
 * — and a finger or a pen only drags cards already selected (`touch`), its
 * long press elsewhere staying the browser's. A finger's or a pen's long press
 * on a selected card let go where it held, never moved, is that card's menu
 * (`onMenu`), as the long press is on any other card.
 *
 * The listbox holds the pointer for the drag, never a card: the grid mounts
 * only the rows in view and unmounts a row scrolled away, the pressed card's
 * among them. Where the cards would land is read from the grid's measurements
 * (`lib/steps/dropTarget.ts`), not from the cards on screen, and shown as a
 * line in a gap; the box the grid scrolls in scrolls by its edges
 * (`lib/pointer/edgeScroll.ts`), which moves the gap under a pointer held
 * still, as a wheel or a trackpad does. The release drops them there — over a gap that would change nothing,
 * or outside the grid, it does nothing — and Escape gives the drag up. The
 * click that ends a drag, or that its Escape leaves, is swallowed.
 *
 * Presses on a card's own controls are theirs, as are presses with a modifier,
 * which choose cards (Cmd, Shift) or open the menu (Ctrl on a Mac). A second
 * finger's press is nobody's: the drag in hand is the first finger's. Any
 * other press gives a drag in hand up, as Escape does, before it is a press of
 * its own.
 */
export function useStepsGridDrag(
  drag: StepsGridDragOptions | undefined,
  surface: StepsGridDragSurface
): {
  dragging: StepsGridDragging | null;
  /** The gap the cards would drop into: where the line is drawn. */
  gap: DropGap | null;
  /** The picture's element: placed at the pointer as it mounts, and moved with it. */
  pictureRef: (element: HTMLElement | null) => void;
  /** For the listbox: absent where nothing can be dragged. */
  handlers:
    | {
        onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
        onClickCapture: (event: ReactMouseEvent<HTMLElement>) => void;
        onContextMenu: (event: ReactMouseEvent<HTMLElement>) => void;
      }
    | undefined;
} {
  const [dragging, setDragging] = useState<StepsGridDragging | null>(null);
  const [gap, setGap] = useState<DropGap | null>(null);
  // Read when the pointer moves, which is after the render that changed them.
  const live = useRef({ drag, surface });
  useEffect(() => {
    live.current = { drag, surface };
  });
  const session = useRef<Session | null>(null);
  const picture = useRef<HTMLElement | null>(null);

  const place = useCallback(() => {
    const element = picture.current;
    const current = session.current;
    if (!element || !current) return;
    const { x, y } = current.pointer;
    const left = besidePointer(x, PICTURE_OFFSET.x, element.offsetWidth, window.innerWidth);
    const top = besidePointer(y, PICTURE_OFFSET.y, element.offsetHeight, window.innerHeight);
    element.style.transform = `translate(${left}px, ${top}px)`;
  }, []);

  const pictureRef = useCallback(
    (element: HTMLElement | null) => {
      picture.current = element;
      place();
    },
    [place]
  );

  /** Where the dragged cards would land with the pointer at `point`; null outside the grid. */
  const targetAt = useCallback(
    (point: { x: number; y: number }, dragged: ReadonlySet<string>): StepsDropTarget | null => {
      const { list, canvas, rows, order } = live.current.surface;
      const listElement = list.current;
      const origin = canvas.current?.getBoundingClientRect();
      const view = listElement?.parentElement?.getBoundingClientRect();
      if (!listElement || !origin || !view) return null;
      // Over the part of the grid in view, or nowhere: a release outside it gives the drag up.
      if (point.x < view.left || point.x > view.right) return null;
      if (point.y < view.top || point.y > view.bottom) return null;
      const { columns, margin, virtualizer } = rows;
      const gapWidth = Number.parseFloat(getComputedStyle(listElement).columnGap) || 0;
      return dropTargetAt(
        { x: point.x - origin.left, y: point.y - origin.top },
        {
          columns,
          track: (origin.width - gapWidth * (columns - 1)) / columns,
          gap: gapWidth,
          rowAt: (y): StepsGridRow | undefined => {
            const row = virtualizer.getVirtualItemForOffset(y + margin);
            return row && { index: row.index, start: row.start - margin, end: row.end - margin };
          },
        },
        order,
        dragged
      );
    },
    []
  );

  const retarget = useCallback(() => {
    const current = session.current;
    if (!current) return;
    current.target = targetAt(current.pointer, current.dragged);
    const next = current.target?.gap ?? null;
    setGap((old) => (sameDropGap(old, next) ? old : next));
  }, [targetAt]);

  /** End the drag in hand, if there is one: the line, the dimmed cards and the picture go. */
  const finish = useCallback(() => {
    const current = session.current;
    if (!current) return;
    session.current = null;
    current.stopScroll();
    current.release();
    setDragging(null);
    setGap(null);
  }, []);

  const press = usePressDrag<Press>(
    {
      onArm: ({ id, pointerId, x, y }) => {
        const { drag: options, surface: grid } = live.current;
        const listElement = grid.list.current;
        const scroller = listElement?.parentElement;
        if (!options || !listElement || !scroller) return;
        const ids = grid.selected.has(id) ? grid.order.filter((e) => grid.selected.has(e)) : [id];
        if (!grid.selected.has(id)) options.onPick(id);
        try {
          // The listbox, never a card: a card can unmount under the pointer as the grid scrolls.
          listElement.setPointerCapture(pointerId);
        } catch {
          // A pointer already gone: its pointercancel ends the drag.
        }
        const current: Session = {
          ids,
          dragged: new Set(ids),
          pointer: { x, y },
          target: null,
          strayed: false,
          stopScroll: () => {},
          release: () => {},
        };
        session.current = current;
        // What a pointer held still is over changes as the grid scrolls: by its
        // edges, read again in the frame each step scrolls, and by a wheel, a
        // trackpad or a key, read again from the box's own scroll event.
        const stopEdges = startEdgeScroll(scroller, () => current.pointer.y, retarget);
        scroller.addEventListener('scroll', retarget, { passive: true });
        current.stopScroll = () => {
          stopEdges();
          scroller.removeEventListener('scroll', retarget);
        };
        const cancel = () => {
          if (session.current !== current) return false;
          // The button is still down: the click its release makes is swallowed all the same.
          press.stop();
          finish();
          return true;
        };
        current.release = options.registerCancel?.(cancel) ?? (() => {});
        setDragging({ ids: current.dragged, pressed: id });
        retarget();
      },
      onMove: (pressed, move) => {
        const current = session.current;
        if (!current) return;
        current.pointer = { x: move.clientX, y: move.clientY };
        current.strayed ||=
          Math.hypot(move.clientX - pressed.x, move.clientY - pressed.y) > TOUCH_LABEL_SLOP_PX;
        place();
        retarget();
      },
      onEnd: (pressed, released, end) => {
        const current = session.current;
        if (!current) return;
        // A long press let go where it held never dragged: it asked for the card's menu (D9).
        const held = released && pressed.holds && !current.strayed;
        const target =
          released && !held ? targetAt({ x: end.clientX, y: end.clientY }, current.dragged) : null;
        finish();
        const { drag: options, surface: grid } = live.current;
        if (held) {
          options?.onMenu?.(pressed.id, { clientX: end.clientX, clientY: end.clientY });
          return;
        }
        if (!target) return;
        // An entry that went while it was dragged (an undo, say) is not moved.
        const ids = current.ids.filter((id) => grid.order.includes(id));
        if (!options || ids.length === 0) return;
        options.onDrop(ids, target.beforeId);
        grid.onDropped();
      },
    },
    { armOnContextMenu: true }
  );

  // A grid unmounting mid-drag leaves no scroll running and no Escape behind.
  useEffect(
    () => () => {
      const current = session.current;
      session.current = null;
      current?.stopScroll();
      current?.release();
    },
    []
  );

  const { watch, stop, consumeClick, onContextMenu } = press;
  const onPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      // A second finger is no press of its own: the press or the drag in hand is the first's.
      if (!event.isPrimary) return;
      if (session.current) {
        // Any other press ends the drag in hand, as Escape does — a mouse's
        // whose release never came, a pen's beside a finger's — so no drag
        // outlives the press that made it.
        stop();
        finish();
      }
      // A click an earlier drag left to swallow, which never came — a finger's
      // drag can end without one — is not this press's.
      consumeClick();
      const { drag: options, surface: grid } = live.current;
      if (!options || event.button !== 0) return;
      // Cmd and Shift choose cards, and Ctrl on a Mac opens the menu: not drags.
      if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as Element;
      // The card is its slot's option; the gap before it is no card.
      const card = target.closest('[role="option"]');
      if (!card || !event.currentTarget.contains(card)) return;
      const control = target.closest(CARD_CONTROLS);
      if (control && card.contains(control)) return;
      const id = card.closest('[data-entry]')?.getAttribute('data-entry');
      // The extra step's slot names no entry: there is nothing to move.
      if (!id) return;
      // A finger or a pen holds to drag, and only a selected card: a stroke from any other is a scroll.
      if (armsByHolding(event.pointerType) && !(options.touch && grid.selected.has(id))) return;
      watch(event, {
        id,
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        holds: armsByHolding(event.pointerType),
      });
    },
    [consumeClick, finish, stop, watch]
  );
  const onClickCapture = useCallback(
    (event: ReactMouseEvent<HTMLElement>) => {
      if (!consumeClick()) return;
      // The click that ends a drag is not a press on the card it ends over, nor on the space between.
      event.stopPropagation();
      event.preventDefault();
    },
    [consumeClick]
  );

  return {
    dragging,
    gap,
    pictureRef,
    handlers: drag ? { onPointerDown, onClickCapture, onContextMenu } : undefined,
  };
}
