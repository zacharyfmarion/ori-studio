import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POINTER_DRAG_THRESHOLD_PX } from '../../../hooks/usePressDrag';
import { gatherBefore } from '../../../lib/steps/gatherOrder';
import type { StepPress } from '../../../lib/steps/stepSelection';
import type { TurnKind } from '../../../lib/steps/turn';
import { TOUCH_LABEL_HOLD_MS } from '../useTouchLabel';
import { StepCard, StepCardBadge, StepCardVerb } from './StepCard';
import { StepsGrid } from './StepsGrid';
import { TurnCard } from './TurnCard';

/**
 * Cards dragged in a Steps grid to move them (`useStepsGridDrag`), driven with
 * pointer events over a laid-out grid: jsdom has no layout, so the grid's
 * columns, its rows and its box are stubbed — four columns of 200px with 16px
 * between, rows 100px apart, the whole grid in view.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Step = { id: string; text: string };
type Turn = TurnKind & { id: string };
type Entry = Step | Turn;
const isTurn = (entry: Entry): entry is Turn => 'kind' in entry;

const COLUMNS = 4;
const TRACK = 200;
const GAP = 16;
const ROW = 100;
const WIDTH = COLUMNS * TRACK + (COLUMNS - 1) * GAP;
const HEIGHT = 1000;
/** The picture a drag carries, as laid out. */
const PICTURE = { width: 132, height: 160 };

const step = (id: string): Step => ({ id, text: `Fold ${id}.` });
// s1 t1 s2 s3 | s4 s5 s6 s7 | s8 s9 and the extra step.
const EXTRA = step('extra');
const ENTRIES: Entry[] = [
  step('s1'),
  { id: 't1', kind: 'turn-over', axis: 'vertical' },
  step('s2'),
  step('s3'),
  step('s4'),
  step('s5'),
  step('s6'),
  step('s7'),
  step('s8'),
  step('s9'),
];

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let capture: ReturnType<typeof vi.fn>;
let drops: Array<[readonly string[], string | null]>;
let picks: string[];
let menus: Array<[string, { clientX: number; clientY: number }]>;
let presses: string[];
let clears: number;
let verbPresses: number;
let cancel: (() => boolean) | null;

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
    this: HTMLElement
  ) {
    if (this.hasAttribute('data-index')) return ROW;
    return this.hasAttribute('data-drag-picture') ? PICTURE.height : HEIGHT;
  });
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
    this: HTMLElement
  ) {
    return this.hasAttribute('data-drag-picture') ? PICTURE.width : 0;
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  // Four columns, as a wide pane lays them out (jsdom has no grid layout).
  const computed = getComputedStyle;
  vi.stubGlobal('getComputedStyle', (element: Element, pseudo?: string | null) =>
    element.getAttribute('role') === 'listbox'
      ? ({
          gridTemplateColumns: Array(COLUMNS).fill(`${TRACK}px`).join(' '),
          paddingTop: '0px',
          columnGap: `${GAP}px`,
        } as CSSStyleDeclaration)
      : computed.call(window, element, pseudo)
  );
  // The grid and the box it scrolls in, both in view from the page's corner.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    right: WIDTH,
    bottom: HEIGHT,
    width: WIDTH,
    height: HEIGHT,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect);
  capture = vi.fn();
  Object.defineProperty(Element.prototype, 'setPointerCapture', {
    configurable: true,
    writable: true,
    value: capture,
  });
  drops = [];
  picks = [];
  menus = [];
  presses = [];
  clears = 0;
  verbPresses = 0;
  cancel = null;
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function render({
  entries = ENTRIES,
  selected = [],
  primary = selected.at(-1) ?? null,
  touch = true,
  drag = true,
}: {
  entries?: readonly Entry[];
  selected?: readonly string[];
  primary?: string | null;
  touch?: boolean;
  drag?: boolean;
} = {}) {
  if (!host) {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  }
  const onPress = (id: string, _press: StepPress) => void presses.push(id);
  act(() =>
    root?.render(
      <StepsGrid<Step, Turn>
        entries={entries}
        isTurn={isTurn}
        label="Sequence"
        selectedId={primary}
        selectedIds={selected}
        onClear={() => void (clears += 1)}
        extra={EXTRA}
        drag={
          drag
            ? {
                onDrop: (ids, beforeId) => void drops.push([ids, beforeId]),
                onPick: (id) => void picks.push(id),
                onMenu: (id, at) => void menus.push([id, at]),
                touch,
                registerCancel: (next) => {
                  cancel = next;
                  return () => {
                    if (cancel === next) cancel = null;
                  };
                },
                picture: (slot) => ({
                  title: slot.kind === 'turn' ? 'Turn over' : `Fold ${slot.number}`,
                  paper: false,
                  well: null,
                }),
              }
            : undefined
        }
        renderCard={(slot, card) =>
          slot.kind === 'turn' ? (
            <TurnCard
              {...card}
              turn={slot.entry}
              between={slot.between}
              onPress={onPress}
              onDelete={() => {}}
            />
          ) : (
            <StepCard
              {...card}
              id={slot.entry.id}
              label={`Fold ${slot.number}`}
              title={`Fold ${slot.number}`}
              kind={<StepCardBadge>Fold</StepCardBadge>}
              paper={false}
              instruction={slot.entry.text}
              verbs={
                <StepCardVerb label="Annotate" onPress={() => void (verbPresses += 1)}>
                  A
                </StepCardVerb>
              }
              onPress={onPress}
            >
              {null}
            </StepCard>
          )
        }
      />
    )
  );
}

const listbox = () => host!.querySelector<HTMLElement>('[role="listbox"]')!;
const card = (id: string) =>
  host!.querySelector<HTMLElement>(`[role="option"][data-step-id="${id}"]`)!;
const picture = () => document.querySelector<HTMLElement>('[data-drag-picture]');
const dragged = () =>
  [...host!.querySelectorAll<HTMLElement>('[role="option"][data-dragged]')].map(
    (option) => option.dataset.stepId
  );
/** Where the line is: the entry whose slot holds it, and its side. */
const line = () => {
  const found = host!.querySelector<HTMLElement>('[data-drop-line]');
  return (
    found && {
      id: found.closest<HTMLElement>('[data-entry]')?.dataset.entry,
      side: found.dataset.dropLine,
    }
  );
};
/** The box the grid scrolls in: the listbox's parent, as the Diagram's panel body is. */
const scroller = () => listbox().parentElement!;

/** No drag is left: nothing dimmed, no line, no picture, no Escape, and no edge scroll (fake timers). */
function expectNothingLeft() {
  expect(listbox().hasAttribute('data-dragging')).toBe(false);
  expect(dragged()).toEqual([]);
  expect(line()).toBeNull();
  expect(picture()).toBeNull();
  expect(cancel).toBeNull();
  const stopped = scroller().scrollTop;
  act(() => vi.advanceTimersByTime(1000));
  expect(scroller().scrollTop).toBe(stopped);
}

/** A point over a card's left or right half, by its row and column. */
function over(row: number, column: number, half: 'left' | 'right' = 'left') {
  return {
    x: column * (TRACK + GAP) + (half === 'left' ? TRACK / 4 : (3 * TRACK) / 4),
    y: row * ROW + 40,
  };
}

/** A pointer event at a point: the one mouse's, unless `init` says otherwise (jsdom's default is not primary). */
function pointer(
  target: EventTarget,
  type: string,
  { x, y }: { x: number; y: number },
  init: PointerEventInit = {}
) {
  act(() => {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        clientX: x,
        clientY: y,
        ...init,
      })
    );
  });
}

/** Press a card at a point and move far enough for a mouse's drag. */
function startDrag(id: string, from: { x: number; y: number }, init: PointerEventInit = {}) {
  pointer(card(id), 'pointerdown', from, init);
  pointer(window, 'pointermove', { x: from.x + 20, y: from.y }, init);
}

function click(target: EventTarget) {
  act(() => {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
}

describe('StepsGrid drag: when a press becomes a drag', () => {
  it('waits for a mouse to travel the threshold, and a press that never does is the card’s click', () => {
    render();
    const from = over(0, 2);
    pointer(card('s2'), 'pointerdown', from);
    pointer(window, 'pointermove', { x: from.x + POINTER_DRAG_THRESHOLD_PX - 1, y: from.y });
    expect(listbox().hasAttribute('data-dragging')).toBe(false);
    expect(picture()).toBeNull();
    pointer(window, 'pointerup', from);
    click(card('s2'));
    expect(presses).toEqual(['s2']);

    pointer(card('s2'), 'pointerdown', from);
    pointer(window, 'pointermove', { x: from.x + POINTER_DRAG_THRESHOLD_PX, y: from.y });
    expect(listbox().hasAttribute('data-dragging')).toBe(true);
    // The listbox holds the pointer, never a card.
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture.mock.contexts[0]).toBe(listbox());
  });

  it('opens no menu for a mouse’s drag let go where it started', () => {
    render({ selected: ['s4'] });
    startDrag('s4', over(1, 0));
    pointer(window, 'pointermove', over(1, 0));
    pointer(window, 'pointerup', over(1, 0));
    expect(menus).toEqual([]);
    expect(drops).toEqual([]);
  });

  it('ignores a press on a card’s own controls, a press with a modifier, and a press between the cards', () => {
    render();
    const verb = card('s2').querySelector('button')!;
    pointer(verb, 'pointerdown', over(0, 2));
    pointer(window, 'pointermove', over(1, 2));
    pointer(window, 'pointerup', over(1, 2));
    expect(drops).toEqual([]);
    expect(listbox().hasAttribute('data-dragging')).toBe(false);

    for (const modifier of ['shiftKey', 'metaKey', 'ctrlKey', 'altKey'] as const) {
      startDrag('s4', over(1, 0), { [modifier]: true });
      expect(listbox().hasAttribute('data-dragging')).toBe(false);
      pointer(window, 'pointerup', over(1, 1), { [modifier]: true });
    }

    pointer(listbox(), 'pointerdown', over(2, 3));
    pointer(window, 'pointermove', over(0, 0));
    expect(listbox().hasAttribute('data-dragging')).toBe(false);
    pointer(window, 'pointerup', over(0, 0));
    expect(drops).toEqual([]);
  });

  it('drags nothing from the extra step’s card, which is not in the sequence', () => {
    render({ selected: ['extra'] });
    startDrag('extra', over(2, 2));
    pointer(window, 'pointermove', over(0, 0));
    expect(listbox().hasAttribute('data-dragging')).toBe(false);
    expect(line()).toBeNull();
    pointer(window, 'pointerup', over(0, 0));
    expect(drops).toEqual([]);
    expect(picks).toEqual([]);
  });

  it('offers nothing to drag where the surface gives no drag', () => {
    render({ drag: false });
    startDrag('s4', over(1, 0));
    expect(listbox().hasAttribute('data-dragging')).toBe(false);
    expect(capture).not.toHaveBeenCalled();
  });
});

describe('StepsGrid drag: what is dragged, and where it lands', () => {
  it('drags every selected card from a press on one of them, a stack under the pointer with their count', () => {
    render({ selected: ['t1', 's3', 's5'], primary: 's3' });
    startDrag('s3', over(0, 3));
    expect(dragged()).toEqual(['t1', 's3', 's5']);
    // Selected already: nothing is picked.
    expect(picks).toEqual([]);
    expect(picture()?.dataset.stack).toBe('2');
    expect(picture()?.querySelector('[data-drag-count]')?.textContent).toBe('3');
    // The card pressed, drawn from its entry: s3 is the second step.
    expect(picture()?.textContent).toContain('Fold 3');

    pointer(window, 'pointermove', over(2, 0, 'left'));
    expect(line()).toEqual({ id: 's8', side: 'before' });
    pointer(window, 'pointerup', over(2, 0, 'left'));
    expect(drops).toEqual([[['t1', 's3', 's5'], 's8']]);
    // The drag is over: nothing dimmed, no line, no picture.
    expect(dragged()).toEqual([]);
    expect(line()).toBeNull();
    expect(picture()).toBeNull();
    expect(listbox().hasAttribute('data-dragging')).toBe(false);
  });

  it('drags a card that is not selected by itself, selecting it as the drag starts', () => {
    render({ selected: ['s1'] });
    pointer(card('s4'), 'pointerdown', over(1, 0));
    expect(picks).toEqual([]);
    pointer(window, 'pointermove', over(1, 1));
    expect(picks).toEqual(['s4']);
    expect(dragged()).toEqual(['s4']);
    // One card: no stack, no count.
    expect(picture()?.dataset.stack).toBeUndefined();
    expect(picture()?.querySelector('[data-drag-count]')).toBeNull();
    pointer(window, 'pointerup', over(0, 1, 'left'));
    expect(drops).toEqual([[['s4'], 't1']]);
  });

  it('keeps the grid where it is when a drag picks a card in a row the view cuts off', () => {
    // Sixty steps: fifteen rows, more than the box shows.
    const entries = Array.from({ length: 60 }, (_, index) => step(`m${index}`));
    // A box that goes where it is sent, as a browser's does: jsdom's has no scrollTo.
    const scrollTo = vi.fn(function (this: Element, options: ScrollToOptions) {
      if (options.top !== undefined) this.scrollTop = options.top;
    });
    Object.defineProperty(Element.prototype, 'scrollTo', {
      configurable: true,
      writable: true,
      value: scrollTo,
    });
    try {
      render({ entries, selected: ['m0'] });
      // Fifteen rows of 100px in a box 1000px tall, which scrolls 500px at most.
      Object.defineProperties(scroller(), {
        scrollHeight: { configurable: true, value: 15 * ROW },
        clientHeight: { configurable: true, value: HEIGHT },
      });
      // Scrolled so that the bottom of the view cuts row 11 in two.
      act(() => {
        scroller().scrollTop = 150;
        scroller().dispatchEvent(new Event('scroll'));
      });
      expect(scroller().scrollTop).toBe(150);
      // m44 starts that row: pressed in the half in view and dragged, it is picked.
      const at = { x: TRACK / 4, y: 11 * ROW - 150 + 20 };
      pointer(card('m44'), 'pointerdown', at);
      pointer(window, 'pointermove', { x: at.x + 20, y: at.y });
      expect(picks).toEqual(['m44']);
      // The surface selects it as the drag starts: the grid stays put under the pointer.
      render({ entries, selected: ['m44'] });
      expect(dragged()).toEqual(['m44']);
      expect(scroller().scrollTop).toBe(150);
      pointer(window, 'pointerup', { x: WIDTH + 30, y: 50 });
    } finally {
      delete (Element.prototype as { scrollTo?: unknown }).scrollTo;
    }
  });

  it('carries the picture below and right of the pointer, and turns it back where it would leave the window', () => {
    render({ selected: ['s4', 's5'] });
    startDrag('s4', over(1, 0));
    /** Where the picture's corner is with the pointer at `point`. */
    const placed = (point: { x: number; y: number }) => {
      pointer(window, 'pointermove', point);
      const [, x, y] = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(picture()!.style.transform)!;
      return { x: Number(x), y: Number(y) };
    };
    const middle = placed({ x: 100, y: 100 });
    expect(middle.x).toBeGreaterThan(100);
    expect(middle.y).toBeGreaterThan(100);
    // At the bottom, where a drag holds the pointer to scroll: above it, in the window.
    const bottom = window.innerHeight - 10;
    const low = placed({ x: 100, y: bottom });
    expect(low.x).toBe(middle.x);
    expect(low.y + PICTURE.height).toBeLessThan(bottom);
    expect(low.y).toBeGreaterThanOrEqual(0);
    const right = window.innerWidth - 10;
    const far = placed({ x: right, y: 100 });
    expect(far.x + PICTURE.width).toBeLessThan(right);
    expect(far.y).toBe(middle.y);
    pointer(window, 'pointerup', over(0, 0));
    expect(drops).toEqual([[['s4', 's5'], 's1']]);
  });

  it('shows the gap at the end of a row after its last card, and after the last card at the end', () => {
    render();
    startDrag('s1', over(0, 0));
    pointer(window, 'pointermove', over(1, 3, 'right'));
    expect(line()).toEqual({ id: 's7', side: 'after' });
    // Past the last card, over the extra step's.
    pointer(window, 'pointermove', over(2, 2, 'left'));
    expect(line()).toEqual({ id: 's9', side: 'after' });
    pointer(window, 'pointerup', over(2, 2, 'left'));
    expect(drops).toEqual([[['s1'], null]]);
  });

  it('shows no gap, and drops nothing, where the cards would land where they are', () => {
    render();
    startDrag('s5', over(1, 1));
    pointer(window, 'pointermove', over(1, 1, 'right'));
    expect(line()).toBeNull();
    pointer(window, 'pointermove', over(1, 2, 'left'));
    expect(line()).toBeNull();
    pointer(window, 'pointerup', over(1, 2, 'left'));
    expect(drops).toEqual([]);
    expect(listbox().hasAttribute('data-dragging')).toBe(false);
  });

  it('gives the drag up on a release outside the grid', () => {
    render();
    startDrag('s5', over(1, 1));
    pointer(window, 'pointermove', over(0, 0));
    expect(line()).toEqual({ id: 's1', side: 'before' });
    pointer(window, 'pointermove', { x: WIDTH + 30, y: 50 });
    expect(line()).toBeNull();
    pointer(window, 'pointerup', { x: WIDTH + 30, y: 50 });
    expect(drops).toEqual([]);
    expect(listbox().hasAttribute('data-dragging')).toBe(false);
  });

  it('gives the drag up when the browser takes the pointer', () => {
    render();
    startDrag('s5', over(1, 1));
    pointer(window, 'pointermove', over(0, 0));
    pointer(window, 'pointercancel', over(0, 0));
    expect(drops).toEqual([]);
    expect(listbox().hasAttribute('data-dragging')).toBe(false);
  });

  it('carries on when a dragged card unmounts mid-drag, and moves what is left of the drag', () => {
    render({ selected: ['s2', 's5'], primary: 's2' });
    startDrag('s2', over(0, 2));
    expect(dragged()).toEqual(['s2', 's5']);
    // s5 goes — an undo, say — and its card with it, while the listbox holds the pointer.
    render({
      entries: ENTRIES.filter((entry) => entry.id !== 's5'),
      selected: ['s2'],
      primary: 's2',
    });
    expect(host!.querySelector('[data-step-id="s5"]')).toBeNull();
    pointer(window, 'pointermove', over(2, 0, 'left'));
    expect(line()).toEqual({ id: 's9', side: 'before' });
    pointer(window, 'pointerup', over(2, 0, 'left'));
    expect(drops).toEqual([[['s2'], 's9']]);
  });

  it('hands focus to the primary card after the drop, though its row was mounted anew', () => {
    render({ selected: ['s1', 's2'], primary: 's2' });
    act(() => card('s2').focus());
    startDrag('s2', over(0, 2));
    pointer(window, 'pointerup', over(2, 1, 'right'));
    expect(drops).toEqual([[['s1', 's2'], null]]);
    // The surface moves them, and the grid draws its new order.
    const moved = gatherBefore(ENTRIES, (entry) => entry.id, new Set(['s1', 's2']), null)!;
    render({ entries: moved, selected: ['s1', 's2'], primary: 's2' });
    expect(document.activeElement).toBe(card('s2'));
  });
});

describe('StepsGrid drag: the grid scrolling under the pointer', () => {
  // Sixty steps: fifteen rows, more than the box shows.
  const MANY = Array.from({ length: 60 }, (_, index) => step(`m${index}`));

  beforeEach(() => {
    // What the rows are placed in moves up as the box scrolls down; the box stays in view.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element
    ) {
      const canvas = this.parentElement?.getAttribute('role') === 'listbox';
      const top = canvas ? -(this.parentElement!.parentElement?.scrollTop ?? 0) : 0;
      return {
        left: 0,
        top,
        right: WIDTH,
        bottom: top + HEIGHT,
        width: WIDTH,
        height: HEIGHT,
        x: 0,
        y: top,
        toJSON: () => ({}),
      } as DOMRect;
    });
  });

  it('moves the line as the grid scrolls by its edge under a pointer held still, and drops there', () => {
    vi.useFakeTimers();
    render({ entries: MANY });
    startDrag('m5', over(1, 1));
    // Held in the bottom edge's band, over the second column's left half: row 9's.
    const held = { x: over(0, 1).x, y: HEIGHT - 5 };
    pointer(window, 'pointermove', held);
    expect(line()).toEqual({ id: 'm37', side: 'before' });

    act(() => vi.advanceTimersByTime(250));
    // The pointer has not moved, but the grid has under it: a later row's gap.
    const row = Math.floor((held.y + scroller().scrollTop) / ROW);
    expect(row).toBeGreaterThan(9);
    const under = `m${row * COLUMNS + 1}`;
    expect(line()).toEqual({ id: under, side: 'before' });
    pointer(window, 'pointerup', held);
    expect(drops).toEqual([[['m5'], under]]);
  });

  it('moves the line when something else scrolls the grid mid-drag: a wheel, a trackpad', () => {
    render({ entries: MANY });
    startDrag('m5', over(1, 1));
    pointer(window, 'pointermove', over(2, 2));
    expect(line()).toEqual({ id: 'm10', side: 'before' });

    act(() => {
      scroller().scrollTop = 2 * ROW;
      scroller().dispatchEvent(new Event('scroll'));
    });
    // The same point, over the card two rows on.
    expect(line()).toEqual({ id: 'm18', side: 'before' });
    pointer(window, 'pointerup', over(2, 2));
    expect(drops).toEqual([[['m5'], 'm18']]);
  });
});

describe('StepsGrid drag: Escape and the click it ends with', () => {
  it('swallows the click that ends a drag — on a card, or on the space between — and only that one', () => {
    render({ selected: ['s3'] });
    startDrag('s3', over(0, 3));
    pointer(window, 'pointerup', over(1, 1, 'right'));
    expect(drops).toHaveLength(1);
    // The browser sends the click to the listbox, which held the pointer.
    click(listbox());
    expect(clears).toBe(0);
    click(card('s3'));
    expect(presses).toEqual(['s3']);
  });

  it('swallows the click on the card a drag ends over', () => {
    render({ selected: ['s3'] });
    startDrag('s3', over(0, 3));
    pointer(window, 'pointerup', over(1, 1, 'right'));
    click(card('s6'));
    expect(presses).toEqual([]);
  });

  it('gives the drag up on Escape, keeps its click from landing, and lets the next press be a press', () => {
    render({ selected: ['s3'] });
    startDrag('s3', over(0, 3));
    expect(cancel).not.toBeNull();
    let cancelled = false;
    act(() => {
      cancelled = cancel!();
    });
    expect(cancelled).toBe(true);
    expect(listbox().hasAttribute('data-dragging')).toBe(false);
    expect(picture()).toBeNull();
    // Its Escape is released with it: a second Escape is not the grid's.
    expect(cancel).toBeNull();

    pointer(window, 'pointermove', over(2, 0));
    pointer(window, 'pointerup', over(2, 0));
    click(card('s8'));
    expect(drops).toEqual([]);
    expect(presses).toEqual([]);

    pointer(card('s8'), 'pointerdown', over(2, 0));
    pointer(window, 'pointerup', over(2, 0));
    click(card('s8'));
    expect(presses).toEqual(['s8']);
  });

  it('releases its Escape when the drag ends', () => {
    render();
    startDrag('s4', over(1, 0));
    expect(cancel).not.toBeNull();
    pointer(window, 'pointerup', over(0, 0));
    expect(cancel).toBeNull();
  });
});

describe('StepsGrid drag: a finger', () => {
  function touchDown(id: string, at: { x: number; y: number }) {
    pointer(card(id), 'pointerdown', at, { pointerType: 'touch' });
  }

  it('drags the selected cards after a long press on one of them', () => {
    vi.useFakeTimers();
    render({ selected: ['s4', 's5'] });
    touchDown('s5', over(1, 1));
    expect(listbox().hasAttribute('data-dragging')).toBe(false);
    act(() => vi.advanceTimersByTime(TOUCH_LABEL_HOLD_MS));
    expect(dragged()).toEqual(['s4', 's5']);
    pointer(window, 'pointermove', over(0, 0), { pointerType: 'touch' });
    pointer(window, 'pointerup', over(0, 0), { pointerType: 'touch' });
    expect(drops).toEqual([[['s4', 's5'], 's1']]);
    expect(menus).toEqual([]);
  });

  it.each(['touch', 'pen'])(
    'opens the card’s menu when a %s’s long press on it lets go where it held, and drops nothing',
    (pointerType) => {
      vi.useFakeTimers();
      // A split selection: a drop where the finger is would gather it.
      render({ selected: ['s2', 's5'] });
      const at = over(1, 1);
      pointer(card('s5'), 'pointerdown', at, { pointerType });
      act(() => vi.advanceTimersByTime(TOUCH_LABEL_HOLD_MS));
      expect(dragged()).toEqual(['s2', 's5']);
      // A finger is never quite still: within its slop it still held.
      const lift = { x: at.x + 6, y: at.y + 3 };
      pointer(window, 'pointermove', lift, { pointerType });
      pointer(window, 'pointerup', lift, { pointerType });
      expect(menus).toEqual([['s5', { clientX: lift.x, clientY: lift.y }]]);
      expect(drops).toEqual([]);
      expectNothingLeft();
    }
  );

  it('opens its menu too when the browser’s long press came first and the finger lets go where it held', () => {
    vi.useFakeTimers();
    render({ selected: ['s4'] });
    touchDown('s4', over(1, 0));
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    act(() => void card('s4').dispatchEvent(menu));
    expect(menu.defaultPrevented).toBe(true);
    pointer(window, 'pointerup', over(1, 0), { pointerType: 'touch' });
    expect(menus).toEqual([['s4', { clientX: over(1, 0).x, clientY: over(1, 0).y }]]);
  });

  it('opens no menu for a long press that strayed and came back: it was a drag', () => {
    vi.useFakeTimers();
    render({ selected: ['s4', 's5'] });
    touchDown('s5', over(1, 1));
    act(() => vi.advanceTimersByTime(TOUCH_LABEL_HOLD_MS));
    pointer(window, 'pointermove', over(0, 0), { pointerType: 'touch' });
    pointer(window, 'pointermove', over(1, 1), { pointerType: 'touch' });
    pointer(window, 'pointerup', over(1, 1), { pointerType: 'touch' });
    expect(menus).toEqual([]);
    // Back where the cards are: a drop that changes nothing.
    expect(drops).toEqual([]);
  });

  it('leaves a long press on a card that is not selected to the browser: its menu', () => {
    vi.useFakeTimers();
    render({ selected: ['s4'] });
    touchDown('s6', over(1, 2));
    act(() => vi.advanceTimersByTime(TOUCH_LABEL_HOLD_MS));
    expect(listbox().hasAttribute('data-dragging')).toBe(false);
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    act(() => void card('s6').dispatchEvent(menu));
    expect(menu.defaultPrevented).toBe(false);
  });

  it('never drags where the surface keeps a finger off its cards', () => {
    vi.useFakeTimers();
    render({ selected: ['s4'], touch: false });
    touchDown('s4', over(1, 0));
    act(() => vi.advanceTimersByTime(TOUCH_LABEL_HOLD_MS));
    expect(listbox().hasAttribute('data-dragging')).toBe(false);
  });

  it('starts the drag, and refuses the menu, when the browser’s long press comes before the hold ends', () => {
    vi.useFakeTimers();
    render({ selected: ['s4'] });
    touchDown('s4', over(1, 0));
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    act(() => void card('s4').dispatchEvent(menu));
    expect(menu.defaultPrevented).toBe(true);
    expect(dragged()).toEqual(['s4']);
  });

  it('refuses the menu a long press raises once the drag is under way', () => {
    vi.useFakeTimers();
    render({ selected: ['s4'] });
    touchDown('s4', over(1, 0));
    act(() => vi.advanceTimersByTime(TOUCH_LABEL_HOLD_MS));
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    act(() => void card('s4').dispatchEvent(menu));
    expect(menu.defaultPrevented).toBe(true);
  });

  it('forgets a drag’s click that never came, so the next right-click opens its menu', () => {
    vi.useFakeTimers();
    render({ selected: ['s4'] });
    touchDown('s4', over(1, 0));
    act(() => vi.advanceTimersByTime(TOUCH_LABEL_HOLD_MS));
    pointer(window, 'pointerup', over(0, 0), { pointerType: 'touch' });
    // No click followed it. A right-click later is a right-click.
    pointer(card('s6'), 'pointerdown', over(1, 2), { button: 2 });
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    act(() => void card('s6').dispatchEvent(menu));
    expect(menu.defaultPrevented).toBe(false);
  });

  it('keeps its drag when a second finger touches down, and leaves nothing running once it lifts', () => {
    vi.useFakeTimers();
    render({ selected: ['s4', 's5'] });
    touchDown('s5', over(1, 1));
    act(() => vi.advanceTimersByTime(TOUCH_LABEL_HOLD_MS));
    // Held at the bottom edge: the grid scrolls.
    pointer(window, 'pointermove', { x: 100, y: HEIGHT - 5 }, { pointerType: 'touch' });
    act(() => vi.advanceTimersByTime(200));
    expect(scroller().scrollTop).toBeGreaterThan(0);

    // A second finger touches a selected card and lifts: no press of its own.
    const second = { pointerType: 'touch', pointerId: 2, isPrimary: false };
    pointer(card('s4'), 'pointerdown', over(1, 0), second);
    pointer(window, 'pointerup', over(1, 0), second);
    expect(dragged()).toEqual(['s4', 's5']);
    expect(picture()).not.toBeNull();

    // The first finger's drag goes on, and its release drops.
    pointer(window, 'pointermove', over(0, 0), { pointerType: 'touch' });
    expect(line()).toEqual({ id: 's1', side: 'before' });
    pointer(window, 'pointerup', over(0, 0), { pointerType: 'touch' });
    expect(drops).toEqual([[['s4', 's5'], 's1']]);
    expectNothingLeft();
  });
});

describe('StepsGrid drag: a pen', () => {
  it('holds still to drag a selected card, as a finger does, and its stroke from another card is a scroll', () => {
    vi.useFakeTimers();
    render({ selected: ['s4'] });
    const pen = { pointerType: 'pen' };
    // From a card that is not selected, a pen's stroke scrolls: nothing is picked or dragged.
    pointer(card('s6'), 'pointerdown', over(1, 2), pen);
    pointer(window, 'pointermove', over(2, 2), pen);
    expect(picks).toEqual([]);
    expect(listbox().hasAttribute('data-dragging')).toBe(false);
    pointer(window, 'pointercancel', over(2, 2), pen);

    // On the selected card, a few pixels of travel are no drag; holding still is.
    const from = over(1, 0);
    pointer(card('s4'), 'pointerdown', from, pen);
    pointer(window, 'pointermove', { x: from.x + 6, y: from.y }, pen);
    expect(listbox().hasAttribute('data-dragging')).toBe(false);
    act(() => vi.advanceTimersByTime(TOUCH_LABEL_HOLD_MS));
    expect(dragged()).toEqual(['s4']);
    pointer(window, 'pointermove', over(0, 0), pen);
    pointer(window, 'pointerup', over(0, 0), pen);
    expect(drops).toEqual([[['s4'], 's1']]);
  });
});

describe('StepsGrid drag: a press while a drag is in hand', () => {
  /** A drag of s4 and s5, held at the bottom edge so the grid scrolls: by the mouse, or a finger. */
  function holdAtTheBottom(pointerType: 'mouse' | 'touch') {
    vi.useFakeTimers();
    render({ selected: ['s4', 's5'] });
    if (pointerType === 'mouse') startDrag('s5', over(1, 1));
    else {
      pointer(card('s5'), 'pointerdown', over(1, 1), { pointerType });
      act(() => vi.advanceTimersByTime(TOUCH_LABEL_HOLD_MS));
    }
    pointer(window, 'pointermove', { x: 100, y: HEIGHT - 5 }, { pointerType });
    act(() => vi.advanceTimersByTime(200));
    expect(dragged()).toEqual(['s4', 's5']);
    expect(scroller().scrollTop).toBeGreaterThan(0);
  }

  it('gives the drag up when its mouse presses again, its release never having come, and takes the press', () => {
    holdAtTheBottom('mouse');
    pointer(card('s8'), 'pointerdown', over(2, 0));
    expectNothingLeft();
    expect(drops).toEqual([]);

    // The press is a press of its own: its click lands, and a drag from it drags.
    pointer(window, 'pointerup', over(2, 0));
    click(card('s8'));
    expect(presses).toEqual(['s8']);
    startDrag('s8', over(2, 0));
    pointer(window, 'pointerup', over(0, 0));
    expect(drops).toEqual([[['s8'], 's1']]);
  });

  it('gives a finger’s drag up when a pen presses beside it, and the finger’s release drops nothing', () => {
    holdAtTheBottom('touch');
    pointer(listbox(), 'pointerdown', over(2, 3), { pointerType: 'pen', pointerId: 3 });
    expectNothingLeft();
    pointer(window, 'pointerup', over(0, 0), { pointerType: 'touch' });
    expect(drops).toEqual([]);
  });
});
