/**
 * Steps and turns dragged in the Diagram's Steps grid, through the store
 * (`implementation-plans/diagram-batch-step-actions.md`, "Drag to reorder"):
 * a drop moves them as one block in one undo, keeps them selected and counts
 * the reorder; a finger's long press on a selected card drags it, and opens
 * the card's menu (its set's, for several) when it lets go where it held; a
 * phone and a read-only diagram drag nothing.
 *
 * jsdom lays nothing out, so the grid is stubbed into four columns of 200px,
 * 16px apart, its rows 100px apart, the whole grid in view.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOUCH_LABEL_HOLD_MS } from '../ui/useTouchLabel';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { stepsIn } from '../../diagram/document/diagramSteps.fixtures';
import { TooltipProvider } from '../ui/Tooltip';
import { DiagramPanel } from './DiagramPanel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const analytics = vi.hoisted(() => ({ trackDiagramStepsReordered: vi.fn() }));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  ...analytics,
}));
const surface = vi.hoisted(() => ({ phone: false }));
vi.mock('../../platform/mobileSurface', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/mobileSurface')>()),
  useIsPhoneSurface: () => surface.phone,
}));

const COLUMNS = 4;
const TRACK = 200;
const GAP = 16;
const ROW = 100;
const WIDTH = COLUMNS * TRACK + (COLUMNS - 1) * GAP;

const initialState = useWorkspaceStore.getInitialState();
let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
    this: HTMLElement
  ) {
    return this.hasAttribute('data-index') ? ROW : 1000;
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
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
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    right: WIDTH,
    bottom: 1000,
    width: WIDTH,
    height: 1000,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect);
  Object.defineProperty(Element.prototype, 'setPointerCapture', {
    configurable: true,
    writable: true,
    value: () => {},
  });
  surface.phone = false;
  analytics.trackDiagramStepsReordered.mockClear();
  useWorkspaceStore.setState(initialState, true);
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

const state = () => useWorkspaceStore.getState();
const order = () => state().diagram?.steps.map((entry) => entry.id) ?? [];
const card = (id: string) =>
  host!.querySelector<HTMLElement>(`[role="option"][data-step-id="${id}"]`)!;
const menuItems = () => document.querySelectorAll('[role="menuitem"]');

function render() {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root?.render(
      <TooltipProvider>
        <DiagramPanel />
      </TooltipProvider>
    )
  );
}

/** Eight steps with a turn after the first: s1 t s2 s3 | s4 s5 s6 s7 | s8 and the Add step tile. */
function build(): string[] {
  render();
  const buttonNamed = (name: string) =>
    [...host!.querySelectorAll('button')].find((button) => button.textContent === name);
  for (let index = 0; index < 8; index++) act(() => buttonNamed('Add step')?.click());
  const steps = stepsIn(state().diagram!).map((step) => step.id);
  act(() => {
    state().insertDiagramTurn(
      { kind: 'turn-over', axis: 'vertical' },
      {
        stepId: steps[0]!,
        where: 'after',
      }
    );
  });
  return order();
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

/** Press a card, drag it to a point and let go there, and the click the browser sends after. */
function dragTo(id: string, from: { x: number; y: number }, to: { x: number; y: number }) {
  pointer(card(id), 'pointerdown', from);
  pointer(window, 'pointermove', { x: from.x + 20, y: from.y });
  pointer(window, 'pointermove', to);
  pointer(window, 'pointerup', to);
  act(() => {
    host!
      .querySelector('[role="listbox"]')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
}

describe('Dragging Diagram cards', () => {
  it('moves a split selection as one block, in one undo, still selected, the primary focused', () => {
    const [s1, t, s2, s3, s4, s5, s6, s7, s8] = build();
    act(() => {
      state().selectDiagramStep(s2!);
      state().pressDiagramStep(s4!, { toggle: true, range: false });
    });
    expect(state().diagramSelectedStepIds).toEqual([s2, s4]);
    const past = state().diagramHistory.past.length;
    act(() => card(s4!).focus());

    dragTo(s4!, over(1, 0), over(2, 0, 'left'));

    expect(order()).toEqual([s1, t, s3, s5, s6, s7, s2, s4, s8]);
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Move steps');
    // Still selected, the primary the same, and the click that ended the drag changed nothing.
    expect(state().diagramSelectedStepIds).toEqual([s2, s4]);
    expect(state().diagramSelectedStepId).toBe(s4);
    expect(document.activeElement).toBe(card(s4!));
    // Gathered: they did not stand together.
    expect(analytics.trackDiagramStepsReordered).toHaveBeenCalledExactlyOnceWith('drag', 2, true);

    act(() => void state().undoDiagram());
    expect(order()).toEqual([s1, t, s2, s3, s4, s5, s6, s7, s8]);
  });

  it('drags a card that is not selected by itself, selecting it alone', () => {
    const [s1, t, s2, s3, s4, s5, s6, s7, s8] = build();
    act(() => state().selectDiagramStep(s1!));

    dragTo(s6!, over(1, 2), over(0, 1, 'left'));

    expect(order()).toEqual([s1, s6, t, s2, s3, s4, s5, s7, s8]);
    expect(state().diagramSelectedStepIds).toEqual([s6]);
    expect(analytics.trackDiagramStepsReordered).toHaveBeenCalledExactlyOnceWith('drag', 1, false);
  });

  it('drags a turn as any entry', () => {
    const [s1, t, s2, s3, s4, s5, s6, s7, s8] = build();

    dragTo(t!, over(0, 1), over(2, 0, 'right'));

    expect(order()).toEqual([s1, s2, s3, s4, s5, s6, s7, s8, t]);
    expect(state().diagramSelectedStepIds).toEqual([t]);
  });

  it('moves nothing and counts nothing for a drop where the cards already are', () => {
    const before = build();
    const s5 = before[5]!;

    dragTo(s5, over(1, 1), over(1, 2, 'left'));

    expect(order()).toEqual(before);
    expect(analytics.trackDiagramStepsReordered).not.toHaveBeenCalled();
  });

  it('drags nothing on a phone, where a finger on the grid is a scroll and its long press the menu', () => {
    surface.phone = true;
    const before = build();

    dragTo(before[5]!, over(1, 1), over(0, 0));

    expect(order()).toEqual(before);
    expect(host!.querySelector('[role="listbox"][data-dragging]')).toBeNull();
  });

  it('drags nothing on a diagram that cannot change', () => {
    const before = build();
    act(() => useWorkspaceStore.setState({ diagramReadOnly: true }));

    dragTo(before[5]!, over(1, 1), over(0, 0));

    expect(order()).toEqual(before);
  });
});

describe('A finger’s long press on a card', () => {
  /** Android's long press: the menu the browser raises as the hold ends. */
  function longPressMenu(id: string) {
    act(() => {
      card(id).dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: 50,
          clientY: 140,
        })
      );
    });
  }

  it('drags a selected card, and its menu does not open', () => {
    vi.useFakeTimers();
    const [s1, t, s2, s3, s4, s5, s6, s7, s8] = build();
    act(() => state().selectDiagramStep(s4!));
    pointer(card(s4!), 'pointerdown', over(1, 0), { pointerType: 'touch' });
    // The drag takes the browser's menu.
    longPressMenu(s4!);
    expect(menuItems()).toHaveLength(0);
    expect(host!.querySelector('[role="listbox"][data-dragging]')).not.toBeNull();
    pointer(window, 'pointermove', over(0, 0), { pointerType: 'touch' });
    pointer(window, 'pointerup', over(0, 0), { pointerType: 'touch' });
    expect(order()).toEqual([s4, s1, t, s2, s3, s5, s6, s7, s8]);
    expect(menuItems()).toHaveLength(0);
  });

  it('opens the selected card’s menu when the long press lets go where it held, moving nothing', () => {
    vi.useFakeTimers();
    const before = build();
    const s4 = before[4]!;
    act(() => state().selectDiagramStep(s4));
    const past = state().diagramHistory.past.length;
    pointer(card(s4), 'pointerdown', over(1, 0), { pointerType: 'touch' });
    longPressMenu(s4);
    pointer(window, 'pointerup', over(1, 0), { pointerType: 'touch' });
    expect(host!.querySelector('[role="listbox"][data-dragging]')).toBeNull();
    expect(menuItems().length).toBeGreaterThan(0);
    expect(order()).toEqual(before);
    expect(state().diagramHistory.past).toHaveLength(past);
  });

  it('opens the menu of the set, kept, for a card among several selected', () => {
    vi.useFakeTimers();
    const [, , s2, , s4] = build();
    act(() => {
      state().selectDiagramStep(s2!);
      state().pressDiagramStep(s4!, { toggle: true, range: false });
    });
    pointer(card(s4!), 'pointerdown', over(1, 0), { pointerType: 'touch' });
    act(() => vi.advanceTimersByTime(TOUCH_LABEL_HOLD_MS));
    pointer(window, 'pointerup', over(1, 0), { pointerType: 'touch' });
    expect(state().diagramSelectedStepIds).toEqual([s2, s4]);
    expect([...menuItems()].map((item) => item.textContent)).toContain('Duplicate 2 Steps');
  });

  it('opens the menu on a card that is not selected, as it always has', () => {
    vi.useFakeTimers();
    const [s1, , , , s4] = build();
    act(() => state().selectDiagramStep(s1!));
    pointer(card(s4!), 'pointerdown', over(1, 0), { pointerType: 'touch' });
    act(() => vi.advanceTimersByTime(TOUCH_LABEL_HOLD_MS));
    act(() => {
      card(s4!).dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: 50,
          clientY: 140,
        })
      );
    });
    expect(host!.querySelector('[role="listbox"][data-dragging]')).toBeNull();
    expect(menuItems().length).toBeGreaterThan(0);
  });
});
