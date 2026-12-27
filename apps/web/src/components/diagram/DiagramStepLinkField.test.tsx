import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createDiagram,
  createStep,
  stepById,
  type DiagramStep,
  type KnownDiagramAnnotation,
} from '../../diagram/document/diagramDocument';
import { useStepAnnotations } from '../../diagram/annotate/useStepAnnotations';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { DiagramMarkTextRow } from './DiagramMarkTextRow';
import { DiagramStepInstruction } from './DiagramStepInstruction';

/**
 * A text whose step numbers follow their steps
 * (`implementation-plans/diagram-linked-step-numbers.md`), through its field:
 * typed, picked from the list, let go, and lost.
 */
const analytics = vi.hoisted(() => ({ trackDiagramStepLinkChanged: vi.fn() }));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  ...analytics,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const state = () => useWorkspaceStore.getState();
const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300"/>';

const mark = () =>
  stepById(state().diagram!, 's10')!.annotations[0] as KnownDiagramAnnotation & { text: string };
const instruction = () => stepById(state().diagram!, 's10')!.text;

function setUp(kind: 'callout' | 'label', text: string) {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  const steps = Array.from({ length: 12 }, (_step, index): DiagramStep => ({
    ...createStep(),
    id: `s${index + 1}`,
    text: `Do ${index + 1}`,
  }));
  state().installDiagram({
    document: { ...createDiagram({ title: 'Crane' }), steps },
    readOnly: false,
    raw: {},
  });
  state().setDiagramStepPicture('s10', {
    id: 'asset',
    kind: 'svg',
    svg: SVG,
    widthPx: 400,
    heightPx: 300,
    bytes: SVG.length,
  });
  state().editDiagramAnnotations('s10', 'Add annotation', () => [
    kind === 'callout'
      ? { id: 'm1', kind, from: [0.3, 0.3], to: [0.6, 0.2], text }
      : { id: 'm1', kind, from: [0.3, 0.3], to: [0.3, 0.3], text },
  ]);
}

function Row({ editable = true }: { editable?: boolean }) {
  const step = useWorkspaceStore((each) => stepById(each.diagram!, 's10'))!;
  const annotations = useStepAnnotations(step);
  return (
    <DiagramMarkTextRow
      mark={step.annotations[0] as KnownDiagramAnnotation}
      stepId="s10"
      editable={editable}
      onCommit={annotations.setText}
    />
  );
}

function Instruction() {
  const step = useWorkspaceStore((each) => stepById(each.diagram!, 's10'))!;
  return <DiagramStepInstruction step={step} via="step_pane" />;
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;
const show = (ui: ReactNode) => {
  if (!root) {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  }
  act(() => root!.render(ui));
};

const field = () => host!.querySelector('textarea')!;
const buttonNamed = (name: string) =>
  [...document.querySelectorAll('button')].find((each) => each.textContent === name)!;
const button = () => buttonNamed('Step number');
const listbox = () => document.querySelector('[role="listbox"]');
const options = () => [...listbox()!.querySelectorAll('[role="option"]')];
const numberOf = (option: Element) => Number(/^Step (\d+)/.exec(option.textContent!)![1]);
const option = (number: number) => options().find((each) => numberOf(each) === number)!;
/** The steps the list shows the number naming. */
const named = () =>
  options()
    .filter((each) => each.getAttribute('aria-selected') === 'true')
    .map(numberOf);
/** The line under the list. */
const foot = () => listbox()!.nextElementSibling!.querySelector('span')!.textContent;
const tints = () =>
  [...document.querySelectorAll('[data-text-mark]')].map((each) => [
    each.textContent,
    each.getAttribute('data-text-mark'),
  ]);

const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
/** The field's text and caret, as a key or an input method leaves them. */
const input = (text: string, caret = text.length, isComposing = false) =>
  act(() => {
    setValue.call(field(), text);
    field().setSelectionRange(caret, caret);
    field().dispatchEvent(new InputEvent('input', { bubbles: true, isComposing }));
  });
/** `text` typed at the caret, a character at a time. */
const type = (text: string) => {
  if (document.activeElement !== field()) {
    act(() => field().focus());
    field().setSelectionRange(field().value.length, field().value.length);
  }
  for (const character of text) {
    const { value, selectionStart: at, selectionEnd: end } = field();
    input(value.slice(0, at) + character + value.slice(end), at + 1);
  }
};
const press = (key: string) => {
  const down = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  act(() => void field().dispatchEvent(down));
  const { value, selectionStart: at } = field();
  if (key === 'Backspace') input(value.slice(0, at - 1) + value.slice(at), at - 1);
  return down.defaultPrevented;
};
/** A press as a browser makes it: the focus leaves the field unless the press says not to. */
const click = (target: Element) =>
  act(() => {
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    target.dispatchEvent(down);
    if (!down.defaultPrevented && target !== field()) field().blur();
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
const hover = (target: Element) =>
  act(() => void target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true })));
const blur = () => act(() => field().blur());
/** A click in the field, with the caret at `at`, on none of its linked numbers. */
const pressAt = (at: number) => {
  act(() => field().focus());
  field().setSelectionRange(at, at);
  click(field());
};
/** A place `right` px past the left edge of the linked number that reads `text`, which is drawn 30 wide. */
const placeOn = (text: string, right = 15) => {
  const mark = [...document.querySelectorAll('[data-text-mark]')].find(
    (each) => each.textContent === text
  )!;
  mark.getClientRects = () => [new DOMRect(100, 20, 30, 16)] as unknown as DOMRectList;
  return { bubbles: true, clientX: 100 + right, clientY: 28 };
};
/** A click there. */
const pressOn = (text: string, right?: number) => {
  act(() => field().focus());
  act(() => void field().dispatchEvent(new MouseEvent('click', placeOn(text, right))));
};
/** A finger put down there and lifted `across` px along, `ms` later: iOS sends no click beside the caret. */
const tapOn = (text: string, { across = 0, ms = 90 } = {}) => {
  const pointerType = 'touch';
  const at = placeOn(text);
  const down = new PointerEvent('pointerdown', { ...at, pointerType });
  const up = new PointerEvent('pointerup', { ...at, clientX: at.clientX + across, pointerType });
  Object.defineProperty(up, 'timeStamp', { value: down.timeStamp + ms });
  act(() => void field().dispatchEvent(down));
  act(() => void field().dispatchEvent(up));
};
const addStep = () =>
  act(() => {
    state().selectDiagramStep('s1');
    state().addDiagramStep();
  });
const undo = () => act(() => void state().undoDiagram());

beforeEach(() => {
  setUp('callout', '');
  analytics.trackDiagramStepLinkChanged.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
});

describe('typing a step’s number', () => {
  it('links it once the caret has left it, tints it, and it follows a step added', () => {
    show(<Row />);
    type('Repeat steps 6-9');
    expect(tints()).toEqual([]);
    type(' behind');
    expect(tints()).toEqual([['6-9', 'accent']]);
    blur();
    addStep();
    expect(mark().text).toBe('Repeat steps 7-10 behind');
    expect(field().value).toBe('Repeat steps 7-10 behind');
    expect(analytics.trackDiagramStepLinkChanged).toHaveBeenCalledExactlyOnceWith(
      'typed',
      'callout'
    );
  });

  it('links one it ends with as the field is left, and a callout’s that is all it says', () => {
    show(<Row />);
    type('6-9');
    blur();
    addStep();
    expect(mark().text).toBe('7-10');
  });

  it('leaves a label’s bare number, and any that names no step', () => {
    setUp('label', '');
    show(<Row />);
    type('3');
    blur();
    addStep();
    expect(mark().text).toBe('3');
    input('');
    type('Repeat 3 times, step 40 ');
    expect(tints()).toEqual([]);
    expect(analytics.trackDiagramStepLinkChanged).not.toHaveBeenCalled();
  });

  it('is taken whole by Backspace, and one undo step with the rest of the sitting', () => {
    show(<Row />);
    type('See step 4 ');
    press('Backspace');
    press('Backspace');
    expect(field().value).toBe('See step ');
    type('5 now');
    blur();
    expect(mark().text).toBe('See step 5 now');
    undo();
    expect(field().value).toBe('');
  });

  it('never changes what an input method is still composing', () => {
    show(<Row />);
    act(() => field().focus());
    input('#4 ', 3, true);
    expect(field().value).toBe('#4 ');
  });
});

describe('the list of steps', () => {
  it('opens from the button and puts a range where the caret is, one undo step', () => {
    setUp('callout', 'Repeat behind');
    show(<Row />);
    pressAt(6);
    click(button());
    expect(document.activeElement).toBe(field());
    expect(foot()).toBe('Click a step');
    // Every step but the callout's own.
    expect(options()).toHaveLength(11);
    click(option(6));
    expect(mark().text).toBe('Repeat 6 behind');
    expect(foot()).toBe('Click the last step of a range');
    hover(option(9));
    expect(named()).toEqual([6, 7, 8, 9]);
    expect(field().value).toBe('Repeat 6–9 behind');
    expect(mark().text).toBe('Repeat 6 behind');
    click(option(9));
    expect(listbox()).toBeNull();
    expect(mark().text).toBe('Repeat 6–9 behind');
    expect(field().selectionStart).toBe('Repeat 6–9'.length);
    expect(analytics.trackDiagramStepLinkChanged.mock.calls).toEqual([['picked', 'callout']]);
    undo();
    expect(mark().text).toBe('Repeat behind');
  });

  it('takes a range from either end, and one step clicked twice', () => {
    show(<Row />);
    click(button());
    click(option(9));
    click(option(6));
    expect(mark().text).toBe('6–9');
    click(button());
    expect(named()).toEqual([6, 7, 8, 9]);
    click(option(4));
    click(option(4));
    expect(mark().text).toBe('4');
  });

  it('opens on a click in a linked number, and Unlink leaves its words', () => {
    show(<Row />);
    type('Repeat steps 6-9 behind');
    pressAt(4);
    expect(listbox()).toBeNull();
    pressOn('6-9');
    expect(named()).toEqual([6, 7, 8, 9]);
    click(buttonNamed('Unlink'));
    expect(listbox()).toBeNull();
    expect(tints()).toEqual([]);
    addStep();
    expect(mark().text).toBe('Repeat steps 6-9 behind');
    expect(analytics.trackDiagramStepLinkChanged).toHaveBeenLastCalledWith('unlinked', 'callout');
    // Typing on does not link it again.
    blur();
    type(' too');
    expect(field().value).toBe('Repeat steps 6-9 behind too');
    expect(tints()).toEqual([]);
  });

  it('goes by where the press is, not by the caret, and gives a finger room round the number', () => {
    show(<Row />);
    type('Repeat steps 6-9 behind');
    // iOS puts the caret at the start of the next word.
    field().setSelectionRange(17, 17);
    // The edge of its tint, a little past its words, is on it.
    pressOn('6-9', 31);
    expect(named()).toEqual([6, 7, 8, 9]);
    pressOn('6-9', 38);
    expect(listbox()).toBeNull();
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }));
    pressOn('6-9', 38);
    expect(named()).toEqual([6, 7, 8, 9]);
    pressOn('6-9', 48);
    expect(listbox()).toBeNull();
    // A press that ends a selection chooses nothing.
    field().setSelectionRange(7, 16);
    pressOn('6-9');
    expect(listbox()).toBeNull();
  });

  it('opens as a finger lifts from a number, but not from a scroll or a hold', () => {
    show(<Row />);
    type('Repeat steps 6-9 ');
    tapOn('6-9', { across: 40 });
    expect(listbox()).toBeNull();
    tapOn('6-9', { ms: 700 });
    expect(listbox()).toBeNull();
    tapOn('6-9');
    expect(named()).toEqual([6, 7, 8, 9]);
    // The click a tap away from the caret sends after it is the same press again.
    pressOn('6-9');
    expect(named()).toEqual([6, 7, 8, 9]);
  });

  it('opens at #, which goes as a step is picked or its number typed', () => {
    show(<Row />);
    type('Like #');
    expect(listbox()).not.toBeNull();
    click(option(3));
    press('Escape');
    expect(listbox()).toBeNull();
    expect(document.activeElement).toBe(field());
    expect(field().value).toBe('Like 3');
    type(' and #');
    type('5 ');
    expect(listbox()).toBeNull();
    expect(field().value).toBe('Like 3 and 5 ');
    expect(tints().map(([text]) => text)).toEqual(['3', '5']);
  });

  it('gives the number a space from the words beside it, and none it does not need', () => {
    show(<Row />);
    type('Repeat step#');
    click(option(6));
    expect(field().value).toBe('Repeat step 6');
    press('Escape');
    type(' (');
    click(button());
    click(option(3));
    expect(field().value).toBe('Repeat step 6 (3');
    press('Escape');
    input('步骤');
    click(button());
    click(option(4));
    expect(field().value).toBe('步骤4');
  });

  it('is open for one field at a time, where a finger’s press leaves the focus out of them too', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }));
    show(
      <>
        <Row />
        <Instruction />
      </>
    );
    const buttons = [...host!.querySelectorAll('button')].filter(
      ({ textContent }) => textContent === 'Step number'
    );
    const open = () => buttons.map((each) => each.getAttribute('aria-expanded'));
    const tap = (target: Element) => {
      act(() => void target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
      click(target);
    };
    tap(buttons[0]!);
    expect(open()).toEqual(['true', 'false']);
    tap(buttons[1]!);
    expect(open()).toEqual(['false', 'true']);
    expect(document.querySelectorAll('[role="listbox"]')).toHaveLength(1);
    tap(buttons[1]!);
    expect(open()).toEqual(['false', 'false']);
  });

  it('shuts when an undo changes the words under it, and stays shut when they come back', () => {
    setUp('callout', 'Repeat behind');
    show(<Row />);
    pressAt(6);
    click(button());
    click(option(6));
    expect(field().value).toBe('Repeat 6 behind');
    undo();
    expect(field().value).toBe('Repeat behind');
    expect(listbox()).toBeNull();
    act(() => void state().redoDiagram());
    expect(field().value).toBe('Repeat 6 behind');
    expect(listbox()).toBeNull();
    // Nor does a step added under it leave it at a place that has moved.
    pressOn('6');
    addStep();
    expect(field().value).toBe('Repeat 7 behind');
    expect(listbox()).toBeNull();
  });

  it('is worked by the arrows and Enter, and Escape shuts it before it leaves the field', () => {
    show(<Row />);
    click(button());
    press('ArrowDown');
    const at = field().getAttribute('aria-activedescendant');
    expect(document.getElementById(at!)).toBe(option(6));
    press('Enter');
    press('ArrowDown');
    press('ArrowDown');
    press('ArrowDown');
    press('Enter');
    expect(mark().text).toBe('6–9');
    click(button());
    press('Escape');
    expect(document.activeElement).toBe(field());
    press('Escape');
    expect(document.activeElement).not.toBe(field());
  });

  it('shuts from its button, and is not there for a mark that cannot change', () => {
    show(<Row />);
    click(button());
    click(button());
    expect(listbox()).toBeNull();
    show(<Row editable={false} />);
    expect(button().disabled).toBe(true);
  });
});

describe('a number whose steps were deleted', () => {
  it('is a ? with a line under the field, until another step is picked', () => {
    show(<Row />);
    type('Like step 3 again');
    act(() => {
      field().blur();
      state().deleteDiagramSteps(['s3']);
    });
    expect(field().value).toBe('Like step ? again');
    expect(tints()).toEqual([['?', 'warning']]);
    expect(document.getElementById(field().getAttribute('aria-describedby')!)?.textContent).toBe(
      'The linked step was deleted. Choose another, or type over it.'
    );
    click(button());
    click(option(2));
    expect(mark().text).toBe('Like step 2 again');
    expect(field().hasAttribute('aria-describedby')).toBe(false);
  });
});

it('a step’s instruction links the same way, from its section’s own button', () => {
  show(<Instruction />);
  type('. Repeat steps 6 to 9.');
  pressOn('6 to 9');
  expect(named()).toEqual([6, 7, 8, 9]);
  press('Escape');
  blur();
  addStep();
  expect(instruction()).toBe('Do 10. Repeat steps 7 to 10.');
  expect(analytics.trackDiagramStepLinkChanged.mock.calls).toEqual([['typed', 'instruction']]);
});
