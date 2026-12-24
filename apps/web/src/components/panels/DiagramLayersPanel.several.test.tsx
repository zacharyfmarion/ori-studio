import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { splitPathSegment } from '../../diagram/annotate/annotationPath';
import { setBoxedMarks } from '../../diagram/annotate/boxedMarks';
import { EVERY_KIND, markOfKind } from '../../diagram/annotate/everyKind.fixtures';
import {
  createDiagram,
  insertSteps,
  type DiagramAnnotationKind,
  type KnownDiagramAnnotation,
} from '../../diagram/document/diagramDocument';
import { stepsIn } from '../../diagram/document/diagramSteps.fixtures';
import { xrayStepsIn } from '../../diagram/xray/xrayLayers';
import { craneStep } from '../../diagram/zoom/zoom.fixtures';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { TooltipProvider } from '../ui/Tooltip';
import { DiagramLayersPanel } from './DiagramLayersPanel';

const tracked = vi.hoisted(() => ({
  trackDiagramMarksSelected: vi.fn(),
  trackDiagramMarksActedOn: vi.fn(),
  trackDiagramAnnotationRecolored: vi.fn(),
  trackDiagramAnnotationFlipped: vi.fn(),
  trackDiagramMarkStyled: vi.fn(),
  trackDiagramTextStyled: vi.fn(),
}));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  ...tracked,
}));

/**
 * The Layers pane with several marks selected
 * (`implementation-plans/diagram-annotate-multi-select.md`): how its rows
 * select them (D1), what the inspector offers for them (D2), what it says of
 * a value they do not share and how it changes one (D3), and where Delete is
 * (D4). One mark's controls are `DiagramLayersPanel.test.tsx`'s.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;
/** What React says is wrong: two rows with one key leave the first behind when it should go. */
let warned: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  warned = vi.spyOn(console, 'error');
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  Object.values(tracked).forEach((spy) => spy.mockClear());
  // What Radix's select asks of the DOM, which jsdom does not have.
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => undefined;
  Element.prototype.scrollIntoView ??= () => undefined;
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <DiagramLayersPanel />
      </TooltipProvider>
    )
  );
});

afterEach(() => {
  act(() => {
    setBoxedMarks(null);
    root?.unmount();
  });
  root = null;
  host?.remove();
  host = null;
  expect(warned).not.toHaveBeenCalled();
  warned.mockRestore();
});

const state = () => useWorkspaceStore.getState();
const marks = () => stepsIn(state().diagram!)[0]!.annotations as KnownDiagramAnnotation[];
const mark = (id: string) => marks().find((each) => each.id === id)!;
const undoSteps = () => state().diagramHistory.past.length;
const selectedIds = () => [...state().diagramSelectedAnnotationIds];

/** A step carrying `drawn`, open in Annotate. */
function open(...drawn: KnownDiagramAnnotation[]) {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30" viewBox="0 0 40 30"/>';
  act(() => {
    state().addDiagramPictures([
      { id: 'asset-1', kind: 'svg', svg, widthPx: 40, heightPx: 30, bytes: svg.length },
    ]);
    const stepId = state().diagramSelectedStepId!;
    state().editDiagramAnnotations(stepId, 'Add annotation', () => drawn);
    state().openDiagramStep(stepId, 'annotate');
  });
}

/** {@link open}, with every one of `drawn` selected. */
function select(...drawn: KnownDiagramAnnotation[]) {
  open(...drawn);
  act(() => state().selectDiagramAnnotations(drawn.map(({ id }) => id)));
}

const line = (
  id: string,
  kind: DiagramAnnotationKind,
  more: Partial<KnownDiagramAnnotation> = {}
) => ({ id, kind, from: [0.1, 0.2], to: [0.6, 0.2], ...more }) as KnownDiagramAnnotation;
const label = (id: string, text: string, more: Partial<KnownDiagramAnnotation> = {}) =>
  ({
    id,
    kind: 'label',
    from: [0.5, 0.5],
    to: [0.5, 0.5],
    text,
    ...more,
  }) as KnownDiagramAnnotation;

/** The list's rows: what a press on one presses, its Delete aside. */
const listRows = () => [...host!.querySelectorAll<HTMLButtonElement>('ul button[aria-pressed]')];
const row = (name: string) => listRows().find((each) => each.textContent === name)!;
const pressed = () =>
  listRows()
    .filter((each) => each.getAttribute('aria-pressed') === 'true')
    .map((each) => each.textContent);
/** A press on a row, with the platform's Cmd or Shift held: Cmd on Apple, Ctrl elsewhere. */
const press = (name: string, { cmd = false, shift = false } = {}) =>
  act(() => {
    row(name).dispatchEvent(
      new MouseEvent('click', { bubbles: true, metaKey: cmd, ctrlKey: cmd, shiftKey: shift })
    );
  });
/** The bins at the rows' ends, by name. */
const bins = () =>
  [...host!.querySelectorAll<HTMLButtonElement>('ul button[aria-label^="Delete"]')].map((each) =>
    each.getAttribute('aria-label')
  );

const inspector = () => host!.querySelector<HTMLElement>('[data-layers-inspector]');
const header = () => host!.querySelector('[data-inspector-header]')!.textContent;
/** The names of the inspector's rows, in order. */
const rows = () =>
  [...inspector()!.querySelectorAll('[data-field-row] [data-field-label]')].map(
    (each) => each.textContent
  );
/** The inspector's other verbs, by name: those in its toolbar, and its Delete. */
const verbs = () =>
  [
    ...inspector()!.querySelectorAll<HTMLButtonElement>(
      '[data-annotation-toolbar] button, [data-action]'
    ),
  ].map((each) => each.getAttribute('aria-label') ?? each.textContent!.trim());
const action = (id: string) =>
  inspector()!.querySelector<HTMLButtonElement>(`button[data-action="${id}"]`);

const options = (group: string) => [
  ...inspector()!.querySelectorAll<HTMLButtonElement>(
    `[role="group"][aria-label="${group}"] button`
  ),
];
const nameOf = (button: HTMLButtonElement) =>
  button.getAttribute('aria-label') ?? button.textContent!.trim();
const option = (group: string, name: string) =>
  options(group).find((each) => nameOf(each) === name)!;
/** What a segmented row has pressed: one, or none where they differ. */
const chosen = (group: string) =>
  options(group)
    .filter((each) => each.getAttribute('aria-pressed') === 'true')
    .map(nameOf);
const control = (name: string) =>
  inspector()!.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
const input = (name: string) =>
  inspector()!.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!;
/** What a number row reads: its number, or the word in place of one. */
const reads = (name: string) => input(name).value || input(name).placeholder;
function type(name: string, value: string) {
  act(() => {
    input(name).focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      input(name),
      value
    );
    input(name).dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => input(name).blur());
}
/** The names a select offers, opened. */
function listed(name: string) {
  act(() => {
    control(name)!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  return [...document.querySelectorAll<HTMLElement>('[role="option"]')];
}
function choose(name: string, value: string) {
  const found = listed(name).find((each) => each.textContent === value)!;
  act(() => {
    found.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
}

describe('selecting rows (D1)', () => {
  const drawn = [label('a', 'A'), label('b', 'B'), label('c', 'C'), label('d', 'D')];

  it('adds and takes away one with Cmd, selects a run with Shift, and one alone with a plain press', () => {
    open(...drawn);
    press('B');
    expect(pressed()).toEqual(['B']);
    press('D', { cmd: true });
    expect(pressed()).toEqual(['B', 'D']);
    press('B', { cmd: true });
    expect(pressed()).toEqual(['D']);
    press('A');
    press('D', { shift: true });
    expect(pressed()).toEqual(['A', 'B', 'C', 'D']);
    press('C');
    expect(pressed()).toEqual(['C']);
    // Alone and pressed again, it is let go, as it always was.
    press('C');
    expect(pressed()).toEqual([]);
    expect(inspector()).toBeNull();
    // Counted as each set of several is made.
    expect(tracked.trackDiagramMarksSelected.mock.calls).toEqual([
      ['list', 2],
      ['list', 4],
    ]);
  });

  it('puts Select in hand, as a press on one does', () => {
    open(...drawn);
    press('A');
    act(() => state().setDiagramAnnotateTool('line'));
    press('B', { cmd: true });
    expect(state().diagramAnnotateTool).toBeNull();
    expect(selectedIds()).toEqual(['a', 'b']);
  });

  it('shows what a box in hand on the canvas would leave selected, the store told nothing yet', () => {
    open(...drawn);
    press('A');
    act(() => setBoxedMarks(['b', 'c']));
    expect(pressed()).toEqual(['B', 'C']);
    expect(header()).toContain('2 marks');
    expect(selectedIds()).toEqual(['a']);
    act(() => setBoxedMarks(null));
    expect(pressed()).toEqual(['A']);
  });
});

describe('what several are offered (D2)', () => {
  it('says how many they are where one says its name, over their step', () => {
    select(label('a', 'A'), label('b', 'B'), label('c', 'C'));
    expect(header()).toBe('3 marksStep 1');
    press('A');
    expect(header()).toBe('AStep 1');
  });

  it.each([
    [['valley-line', 'mountain-line'], ['Type']],
    [['solid-line', 'hidden-line'], ['Type']],
    [['solid-line', 'label'], ['Color']],
    [['solid-line', 'shade'], ['Color']],
    [['valley-arrow', 'pleat-arrow'], ['Constant Arrowhead Size']],
    [
      ['valley-arrow', 'mountain-arrow'],
      ['Shape', 'Constant Arrowhead Size'],
    ],
    [['angle-mark', 'divisions'], ['Ticks']],
    [['star', 'oval'], ['Rotation']],
    // Alike in name only: a star is Filled or Outline, a white arrow Filled or Empty.
    [['star', 'white-arrow'], []],
    [['valley-arrow', 'push-arrow'], []],
    [['label', 'callout'], []],
    [['valley-line', 'circle'], []],
  ] as [DiagramAnnotationKind[], string[]][])('gives %j the rows %j', (kinds, expected) => {
    select(...kinds.map((kind) => markOfKind(kind)));
    expect(rows()).toEqual(expected);
  });

  it('takes one label’s Text away as another joins it, and gives it back to one alone', () => {
    open(label('a', 'A'), label('b', 'B'));
    press('A');
    expect(inspector()!.querySelector('textarea')!.value).toBe('A');
    press('B', { cmd: true });
    expect(inspector()!.querySelector('textarea')).toBeNull();
    press('A', { cmd: true });
    expect(inspector()!.querySelector('textarea')!.value).toBe('B');
  });

  // One test for each kind, against the kinds after it: every pair in one test runs past its time on a slow machine.
  it.each(EVERY_KIND.map((mark, at) => [mark.kind, mark, EVERY_KIND.slice(at + 1)] as const))(
    'gives %s no row with another kind that either lacks alone, and two of it every row but Text and an anchor',
    (_kind, mark, others) => {
      const twin = { ...mark, id: `${mark.id}-2` };
      open(mark, twin, ...others);
      const rowsOf = (...ids: string[]) => {
        act(() => state().selectDiagramAnnotations(ids));
        return rows();
      };
      const own = rowsOf(mark.id).filter((name) => !['Text', 'Anchor', 'Point'].includes(name!));
      expect(rowsOf(mark.id, twin.id)).toEqual(own);
      for (const { id: other } of others) {
        const both = rowsOf(other).filter((name) => own.includes(name));
        const together = rowsOf(mark.id, other);
        expect(
          together.filter((name) => !both.includes(name)),
          `with ${other}`
        ).toEqual([]);
      }
    }
  );

  it('offers the flips, and Flip Arc and Reset Shape where every one could; never Turn 90°', () => {
    open(
      label('a', 'A'),
      label('b', 'B'),
      splitPathSegment(markOfKind('valley-arrow', 'shaped'), 0, 0.5),
      markOfKind('mountain-arrow', 'arc'),
      markOfKind('right-angle', 'corner-1'),
      markOfKind('right-angle', 'corner-2')
    );
    const verbsOf = (...ids: string[]) => {
      act(() => state().selectDiagramAnnotations(ids));
      return verbs();
    };
    const flips = ['Flip Horizontal', 'Flip Vertical'];
    // Labels have no side of their own, but one lies to a side of the other.
    expect(verbsOf('a', 'b')).toEqual([...flips, 'Delete 2 Marks']);
    expect(verbsOf('shaped', 'arc')).toEqual([
      ...flips,
      'Flip Arc',
      'Reset Shape',
      'Delete 2 Marks',
    ]);
    expect(verbsOf('a', 'shaped', 'arc')).toEqual([...flips, 'Delete 3 Marks']);
    expect(verbsOf('corner-1', 'corner-2')).toEqual([...flips, 'Delete 2 Marks']);
  });

  it('flips them as one picture, about the middle of them all, as one undo step counted once', () => {
    select(label('a', 'A', { from: [0.2, 0.5], to: [0.2, 0.5] }), label('b', 'B'));
    const past = undoSteps();
    act(() => control('Flip Horizontal')!.click());
    expect(mark('a').from[0]).toBeCloseTo(0.5, 12);
    expect(mark('b').from[0]).toBeCloseTo(0.2, 12);
    expect(undoSteps()).toBe(past + 1);
    expect(tracked.trackDiagramMarksActedOn.mock.calls).toEqual([['flip', 2, 'pane']]);
    expect(tracked.trackDiagramAnnotationFlipped).not.toHaveBeenCalled();
  });
});

describe('a value they do not share (D3)', () => {
  it('has nothing pressed in a segmented row, and a choice sets it on every one, as one undo step counted once', () => {
    select(line('v', 'valley-line'), line('m', 'mountain-line'), line('h', 'hidden-line'));
    expect(chosen('Type')).toEqual([]);
    const past = undoSteps();
    act(() => option('Type', 'Mountain').click());
    expect(marks().map(({ id, kind }) => [id, kind])).toEqual([
      ['v', 'mountain-line'],
      ['m', 'mountain-line'],
      ['h', 'mountain-line'],
    ]);
    expect(chosen('Type')).toEqual(['Mountain']);
    expect(undoSteps()).toBe(past + 1);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Change line type');
    expect(tracked.trackDiagramMarksActedOn.mock.calls).toEqual([['style', 3, 'pane']]);
    // Chosen again, it changes nothing: no undo step, no count.
    act(() => option('Type', 'Mountain').click());
    expect(undoSteps()).toBe(past + 1);
    expect(tracked.trackDiagramMarksActedOn).toHaveBeenCalledTimes(1);
    // They stay selected, and one Undo puts each back as it was.
    expect(selectedIds()).toEqual(['v', 'm', 'h']);
    act(() => void state().undoDiagram());
    expect(marks().map(({ kind }) => kind)).toEqual([
      'valley-line',
      'mountain-line',
      'hidden-line',
    ]);
  });

  it('stands a switch halfway, and a press turns it on for every one', () => {
    select(label('a', 'A', { bold: true }), label('b', 'B'));
    expect(control('Bold')!.getAttribute('aria-checked')).toBe('mixed');
    expect(control('Halo')!.getAttribute('aria-checked')).toBe('false');
    act(() => control('Bold')!.click());
    expect(marks().map(({ bold }) => bold)).toEqual([true, true]);
    expect(control('Bold')!.getAttribute('aria-checked')).toBe('true');
    act(() => control('Bold')!.click());
    expect(marks().map((each) => 'bold' in each)).toEqual([false, false]);
    expect(tracked.trackDiagramMarksActedOn.mock.calls).toEqual([
      ['style', 2, 'pane'],
      ['style', 2, 'pane'],
    ]);
    expect(tracked.trackDiagramTextStyled).not.toHaveBeenCalled();
  });

  it('reads “Mixed” for a number: a step moves each from its own, one typed sets them all', () => {
    select(
      { ...markOfKind('pleat-arrow', 'p-1'), kinks: 1 },
      { ...markOfKind('pleat-arrow', 'p-2'), kinks: 4 }
    );
    expect(reads('Kinks')).toBe('Mixed');
    const past = undoSteps();
    act(() => control('Increase Kinks')!.click());
    expect(marks().map(({ kinks }) => kinks)).toEqual([2, 5]);
    // The second can go no further, and the first still can: the button is on while any moves.
    act(() => control('Increase Kinks')!.click());
    expect(marks().map(({ kinks }) => kinks)).toEqual([3, 5]);
    expect(undoSteps()).toBe(past + 2);
    type('Kinks', '4');
    expect(marks().map(({ kinks }) => kinks)).toEqual([4, 4]);
    expect(reads('Kinks')).toBe('4');
    expect(undoSteps()).toBe(past + 3);
    // Visited and left, it commits nothing.
    act(() => input('Kinks').focus());
    act(() => input('Kinks').blur());
    expect(undoSteps()).toBe(past + 3);
  });

  it('reads “Mixed” for a colour or a size, which one choice settles', () => {
    select(
      label('a', 'A', { color: '#e03131', sizePt: 9 }),
      label('b', 'B'),
      line('s', 'solid-line', { color: '#e03131' })
    );
    expect(control('Color')!.textContent).toBe('Mixed');
    choose('Color', 'Blue');
    expect(marks().map(({ color }) => color)).toEqual(['#1971c2', '#1971c2', '#1971c2']);
    expect(control('Color')!.textContent).toBe('Blue');
    choose('Color', 'Ink');
    expect(marks().map((each) => 'color' in each)).toEqual([false, false, false]);
    expect(control('Color')!.textContent).toBe('Ink');
    expect(tracked.trackDiagramAnnotationRecolored).not.toHaveBeenCalled();
    expect(tracked.trackDiagramMarksActedOn).toHaveBeenCalledTimes(2);
    act(() => state().selectDiagramAnnotations(['a', 'b']));
    expect(control('Size')!.textContent).toBe('Mixed');
    choose('Size', 'With the picture');
    expect(marks().map((each) => 'sizePt' in each)).toEqual([false, false, false]);
  });

  it('leaves Ink out for shades with lines, whose own colour is Auto and theirs Ink', () => {
    select(markOfKind('shade'), line('s', 'solid-line'));
    // Neither has a colour of its own, which is not one colour.
    expect(control('Color')!.textContent).toBe('Mixed');
    expect(listed('Color').map((each) => each.textContent)).not.toContain('Ink');
    act(() => {
      document
        .querySelectorAll<HTMLElement>('[role="option"]')[1]!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(marks()[0]!.color).toBe(marks()[1]!.color);
    expect(marks()[0]!.color).toBeDefined();
  });

  it('puts shades of different colours back to Auto together from their well’s reset', () => {
    select(
      { ...markOfKind('shade', 's-1'), color: '#c0d8ff' },
      { ...markOfKind('shade', 's-2'), color: '#ffd8c0' }
    );
    expect(control('Color: Mixed')).not.toBeNull();
    act(() => control('Reset Color to default')!.click());
    expect(marks().map((each) => 'color' in each)).toEqual([false, false]);
    expect(control('Color: Auto')).not.toBeNull();
  });

  it('makes every move of one colour pick on several one undo step, counted once', async () => {
    select(line('s-1', 'solid-line'), line('s-2', 'solid-line', { color: '#e03131' }));
    const picker = inspector()!.querySelector<HTMLInputElement>('input[type="color"]')!;
    picker.showPicker = vi.fn();
    choose('Color', 'Custom…');
    // The list hands back the focus a moment after it closes: the picker opens then.
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    const past = undoSteps();
    for (const value of ['#102030', '#405060']) {
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
          picker,
          value
        );
        picker.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }
    expect(marks().map(({ color }) => color)).toEqual(['#405060', '#405060']);
    expect(undoSteps()).toBe(past + 1);
    expect(tracked.trackDiagramMarksActedOn.mock.calls).toEqual([['style', 2, 'pane']]);
  });

  it('keeps the way each rotate mark turns as they take a new amount', () => {
    select(
      { ...markOfKind('rotate', 'r-1'), rotate: { amount: 'quarter', direction: 'cw' } },
      { ...markOfKind('rotate', 'r-2'), rotate: { amount: 'half', direction: 'ccw' } }
    );
    expect(chosen('Turn')).toEqual([]);
    act(() => option('Turn', '1/8').click());
    expect(marks().map(({ rotate }) => rotate)).toEqual([
      { amount: 'eighth', direction: 'cw' },
      { amount: 'eighth', direction: 'ccw' },
    ]);
  });

  it('turns boxed marks each a step on from its own, or all to the angle typed', () => {
    select({ ...markOfKind('star'), angle: 10 }, { ...markOfKind('eye'), angle: 40 });
    expect(reads('Rotation')).toBe('Mixed');
    act(() => control('Increase Rotation')!.click());
    expect(marks().map(({ angle }) => angle)).toEqual([11, 41]);
    type('Rotation', '90');
    expect(marks().map(({ angle }) => angle)).toEqual([90, 90]);
    expect(reads('Rotation')).toBe('90');
  });

  it('gives an angle mark and divisions their ticks together', () => {
    select(markOfKind('angle-mark'), { ...markOfKind('divisions'), ticks: 1 });
    expect(chosen('Ticks')).toEqual([]);
    act(() => option('Ticks', '3').click());
    expect(marks().map(({ ticks }) => ticks)).toEqual([3, 3]);
  });

  it('keeps an arrow too short to hook an arc when the rest take a hook', () => {
    const short = line('short', 'valley-arrow', { from: [0.3, 0.3], to: [0.3, 0.3], bend: 0.1 });
    select(line('long', 'valley-arrow', { bend: 0.1 }), short);
    expect(chosen('Shape')).toEqual(['Arc']);
    expect(option('Shape', 'Hook').disabled).toBe(false);
    act(() => option('Shape', 'Hook').click());
    expect(mark('long').hook).toBeDefined();
    expect(mark('short')).toEqual(short);
    // The one that took it, and the one that could not: not one shape.
    expect(chosen('Shape')).toEqual([]);
  });

  it('changes nothing on a step that cannot change', () => {
    select(line('v', 'valley-line'), line('m', 'mountain-line'));
    act(() => useWorkspaceStore.setState({ diagramReadOnly: true }));
    expect(options('Type').every(({ disabled }) => disabled)).toBe(true);
    expect(action('delete')!.disabled).toBe(true);
    expect(control('Flip Horizontal')!.getAttribute('aria-disabled')).toBe('true');
    expect(bins()).toEqual([]);
  });
});

describe('x-rays together', () => {
  const xray = (id: string, y: number, depth: number): KnownDiagramAnnotation => ({
    id,
    kind: 'x-ray',
    from: [0.3, y],
    to: [0.3, y],
    radius: 0.04,
    depth,
  });

  it('take a Depth each no deeper than its own window goes, with no Point of theirs', () => {
    const step = craneStep('S.none');
    const [one, two] = [xray('x-1', 0.4, 1), xray('x-2', 0.7, 2)];
    const most = [one, two].map((each) => xrayStepsIn(step, each)!);
    expect(most[0]).toBeLessThan(most[1]!);
    act(() => {
      useWorkspaceStore.setState({
        diagram: insertSteps(
          createDiagram({ title: 'Crane' }),
          [{ ...step, annotations: [one, two], annotatedPictureKey: step.picture!.key }],
          0
        ),
      });
      state().openDiagramStep(step.id, 'annotate');
      state().selectDiagramAnnotations(['x-1', 'x-2']);
    });
    expect(reads('Depth')).toBe('Mixed');
    expect(rows()).toEqual(['Depth']);
    const past = undoSteps();
    type('Depth', String(Math.max(...most)));
    expect(marks().map(({ depth }) => depth)).toEqual(most);
    expect(undoSteps()).toBe(past + 1);
    expect(tracked.trackDiagramMarksActedOn.mock.calls).toEqual([['style', 2, 'pane']]);
    expect(tracked.trackDiagramMarkStyled).not.toHaveBeenCalled();
  });
});

describe('deleting them (D4)', () => {
  const drawn = [label('a', 'A'), label('b', 'B'), label('c', 'C')];

  it('is one row in the inspector that says how many, the selected rows’ bins gone and their room kept', () => {
    open(...drawn);
    expect(bins()).toEqual(['Delete A', 'Delete B', 'Delete C']);
    press('A');
    // One selected keeps its own, and the header's.
    expect(bins()).toEqual(['Delete A', 'Delete B', 'Delete C']);
    expect(host!.querySelector('[data-inspector-header] button[aria-label="Delete"]')).toBeTruthy();
    press('C', { cmd: true });
    expect(bins()).toEqual(['Delete B']);
    expect(host!.querySelectorAll('ul [data-space]')).toHaveLength(2);
    expect(host!.querySelector('[data-inspector-header] button')).toBeNull();
    expect(action('delete')!.textContent).toBe('Delete 2 Marks');
    const past = undoSteps();
    act(() => action('delete')!.click());
    expect(marks().map(({ id }) => id)).toEqual(['b']);
    expect(selectedIds()).toEqual([]);
    expect(inspector()).toBeNull();
    expect(undoSteps()).toBe(past + 1);
    expect(tracked.trackDiagramMarksActedOn.mock.calls).toEqual([['delete', 2, 'pane']]);
    act(() => void state().undoDiagram());
    expect(marks().map(({ id }) => id)).toEqual(['a', 'b', 'c']);
  });

  it('deletes one that is not selected from its own bin, the rest still selected', () => {
    open(...drawn);
    press('A');
    press('C', { cmd: true });
    act(() => host!.querySelector<HTMLButtonElement>('button[aria-label="Delete B"]')!.click());
    expect(marks().map(({ id }) => id)).toEqual(['a', 'c']);
    expect(pressed()).toEqual(['A', 'C']);
    expect(tracked.trackDiagramMarksActedOn).not.toHaveBeenCalled();
  });
});
