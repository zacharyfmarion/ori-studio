import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import {
  createDiagram,
  createTurn,
  DEFAULT_SIMULATED_VIEW,
  insertSteps,
  type DiagramEntry,
  type DiagramStep,
  type DiagramStepPlace,
} from '../../diagram/document/diagramDocument';
import { cpStep } from '../../diagram/document/diagramSteps.fixtures';
import { stepsWithFoldLines } from '../../diagram/foldLines/foldLineCounts';
import {
  BOOK,
  BOOK_CREASE,
  diagramOf,
  foldedStep,
  patternStep,
} from '../../diagram/foldLines/foldLines.fixtures';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { TooltipProvider } from '../ui/Tooltip';
import { DiagramBatchStepPane } from './DiagramBatchStepPane';

/**
 * The Step pane with several entries selected
 * (`implementation-plans/diagram-batch-step-actions.md`, PaneStates.dc.html):
 * what is selected, its Duplicate and Delete, Position, Refresh and Reset
 * Layout, each offered only when it can act, and what each does.
 */

const analytics = vi.hoisted(() => ({
  trackDiagramStepsActedOn: vi.fn(),
  trackDiagramStepsReordered: vi.fn(),
}));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  ...analytics,
}));

const queue = vi.hoisted(() => ({
  refreshDiagramSteps: vi.fn(async (_ids: Iterable<string>) => 0),
}));
vi.mock('../../diagram/capture/captureQueue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../diagram/capture/captureQueue')>()),
  ...queue,
}));
const stepsRun = vi.hoisted(() => ({ stopStepsRun: vi.fn() }));
vi.mock('../../diagram/capture/stepsRun', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../diagram/capture/stepsRun')>()),
  ...stepsRun,
}));

// A step with a picture asks before it goes: the question, and its answer when the test gives one.
const confirmation = vi.hoisted(() => ({
  asked: vi.fn(),
  answer: null as ((yes: boolean) => void) | null,
}));
vi.mock('../../store/commandDialogStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../store/commandDialogStore')>()),
  requestConfirmation: (options: unknown) => {
    confirmation.asked(options);
    return new Promise<boolean>((resolve) => {
      confirmation.answer = resolve;
    });
  },
}));

// Every linked step is behind its pattern, but s4; and whether the pane asked for them in the background.
const links = vi.hoisted(() => ({
  statusOf: (step: { id: string }) => (step.id === 's4' ? 'current' : 'stale'),
  background: undefined as boolean | undefined,
}));
vi.mock('../../diagram/capture/useLinkStatus', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../diagram/capture/useLinkStatus')>()),
  useDiagramLinkStatuses: (steps: readonly DiagramStep[], background?: boolean) => {
    links.background = background;
    return new Map(steps.map((step) => [step.id, links.statusOf(step)]));
  },
  linkStatusNow: links.statusOf,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  analytics.trackDiagramStepsActedOn.mockClear();
  analytics.trackDiagramStepsReordered.mockClear();
  queue.refreshDiagramSteps.mockClear();
  stepsRun.stopStepsRun.mockClear();
  confirmation.asked.mockClear();
  confirmation.answer = null;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root?.render(
      <TooltipProvider>
        <DiagramBatchStepPane />
      </TooltipProvider>
    )
  );
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
});

const state = () => useWorkspaceStore.getState();
const order = () => state().diagram!.steps.map((entry) => entry.id);
const PLACE: DiagramStepPlace = { frame: [2, 1], text: [0, 1.5] };

/**
 * `s0 s1 t1 s2 s3 s4 s5`: six linked steps and a turn, s3 placed by hand, any
 * of `locked` made by a newer build, and `simulated` folded part way.
 */
function install({
  locked = [],
  simulated = [],
}: { locked?: readonly string[]; simulated?: readonly string[] } = {}) {
  const step = (id: string): DiagramStep => ({
    ...cpStep(
      id,
      simulated.includes(id)
        ? { mode: 'simulated', foldPercent: 50, view: DEFAULT_SIMULATED_VIEW }
        : { mode: 'crease-pattern', rotationDeg: 0 }
    ),
    ...(id === 's3' ? { place: PLACE } : {}),
    ...(locked.includes(id) ? { unknown: { id } } : {}),
  });
  const entries: DiagramEntry[] = [
    step('s0'),
    step('s1'),
    createTurn({ kind: 'turn-over', axis: 'vertical' }, () => 't1'),
    step('s2'),
    step('s3'),
    step('s4'),
    step('s5'),
  ];
  act(() =>
    state().installDiagram({
      document: insertSteps(createDiagram({ newId: () => 'diagram-1' }), entries, 0),
      readOnly: false,
      raw: {},
    })
  );
}

/** Select `ids` as Cmd-clicks would, the first plainly. */
function select(...ids: string[]) {
  const [first, ...rest] = ids;
  act(() => {
    state().pressDiagramStep(first!, { toggle: false, range: false });
    for (const id of rest) state().pressDiagramStep(id, { toggle: true, range: false });
  });
}

const row = (id: string) => host!.querySelector<HTMLButtonElement>(`button[data-action="${id}"]`);
const sectionTitles = () =>
  [...host!.querySelectorAll('[data-section-title]')].map((title) => title.textContent);
/** The Position field, found by its label. */
function position(): HTMLInputElement | null {
  const label = [...host!.querySelectorAll('label')].find(
    (each) => each.textContent === 'Position'
  );
  return label ? (document.getElementById(label.htmlFor) as HTMLInputElement | null) : null;
}
function typeInto(field: HTMLInputElement, value: string) {
  act(() => {
    field.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const press = (field: HTMLInputElement, key: string) =>
  act(() => field.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));

describe('DiagramBatchStepPane', () => {
  it('is nothing with fewer than two entries selected', () => {
    install();
    select('s1');
    expect(host!.textContent).toBe('');
  });

  it('names the selection in the header, and lists Duplicate and Delete first, named for what they take', () => {
    install();
    select('s1', 't1', 's2', 's4');
    expect(host!.textContent).toContain('Steps 2–3, 5 · 1 turn');
    // Rows with their names, not header icons: as icons they were missed.
    expect(host!.querySelectorAll('button[aria-label]')).toHaveLength(0);
    expect(sectionTitles()[0]).toBe('Selection');
    const verbs = host!.querySelector('[role="group"][aria-label="Selection actions"]')!;
    expect([...verbs.querySelectorAll('button')].map((each) => each.textContent)).toEqual([
      'Duplicate 3 Steps and 1 Turn',
      'Delete 3 Steps and 1 Turn',
    ]);
    expect(row('delete')?.dataset.tone).toBe('danger');
    act(() => row('duplicate')!.click());
    expect(order()).toHaveLength(11);
    expect(state().diagramHistory.past).toHaveLength(1);
    expect(analytics.trackDiagramStepsActedOn).toHaveBeenCalledWith('duplicate', 4, 'pane');
  });

  it('asks before Delete takes the selection, then takes it as one undo step', async () => {
    install();
    select('s1', 's2');
    act(() => row('delete')!.click());
    expect(confirmation.asked).toHaveBeenCalledOnce();
    expect(confirmation.asked.mock.calls[0]![0]).toMatchObject({ title: 'Delete 2 steps?' });
    // Nothing goes until it is answered.
    expect(order()).toHaveLength(7);
    await act(async () => confirmation.answer?.(true));
    await vi.waitFor(() => expect(order()).toEqual(['s0', 't1', 's3', 's4', 's5']));
    expect(state().diagramHistory.past).toHaveLength(1);
    expect(analytics.trackDiagramStepsActedOn).toHaveBeenCalledWith('delete', 2, 'pane');
  });

  it('offers its sections with Picture last, and leaves out what cannot act', () => {
    install();
    select('s1', 's3');
    expect(sectionTitles()).toEqual([
      'Selection',
      'Order',
      'Pose',
      'Annotations',
      'On the Page',
      'Picture',
    ]);
    expect(row('refresh-picture')?.textContent).toBe('Refresh 2 Pictures');
    expect(row('reset-layout')?.textContent).toBe('Reset Layout');
    // Nothing behind, nothing placed: no Picture, no On the Page.
    select('t1', 's4');
    expect(sectionTitles()).toEqual(['Selection', 'Order', 'Pose', 'Annotations']);
  });

  it('moves nothing above Picture when a run ends and takes its Stop away', () => {
    install();
    select('s1', 's3');
    act(() =>
      useWorkspaceStore.setState({ diagramStepsRun: { kind: 'refresh', total: 2, done: 2 } })
    );
    const running = sectionTitles();
    const resetLayout = row('reset-layout');
    expect(row('stop-refreshing')).not.toBeNull();
    // The run refreshed both: nothing is behind now, and it ends.
    const statusOf = links.statusOf;
    onTestFinished(() => {
      links.statusOf = statusOf;
    });
    links.statusOf = () => 'current';
    act(() => useWorkspaceStore.setState({ diagramStepsRun: null }));
    expect(row('stop-refreshing')).toBeNull();
    expect(row('refresh-picture')).toBeNull();
    // Picture went from the end, so every section above it is as it was, and
    // Reset Layout the same row in the same place: not slid up into where the
    // Stop a late click was meant for had been.
    expect(running.at(-1)).toBe('Picture');
    expect(sectionTitles()).toEqual(running.slice(0, -1));
    expect(row('reset-layout')).toBe(resetLayout);
  });

  it('moves the selection so its first step is the number typed, gathered, and puts back what is not a number to go to', () => {
    install();
    select('s0', 's2');
    const field = position()!;
    expect(field.value).toBe('1');
    expect(host!.textContent).toContain('of 6');
    for (const bad of ['0', '7', 'two', '1']) {
      typeInto(field, bad);
      press(field, 'Enter');
      expect(field.value).toBe('1');
    }
    typeInto(field, '4');
    press(field, 'Escape');
    expect(field.value).toBe('1');
    expect(order()).toEqual(['s0', 's1', 't1', 's2', 's3', 's4', 's5']);
    typeInto(field, '4');
    act(() => field.blur());
    expect(order()).toEqual(['s1', 't1', 's3', 's4', 's0', 's2', 's5']);
    expect(position()!.value).toBe('4');
    expect(analytics.trackDiagramStepsReordered).toHaveBeenCalledWith('position', 2, true);
  });

  it('has no Position for turns alone, which have no number', () => {
    install();
    let second = '';
    act(() => {
      second = state().insertDiagramTurn(
        { kind: 'turn-over', axis: 'horizontal' },
        { stepId: 's4', where: 'after' }
      )!;
    });
    select('t1', second);
    expect(host!.textContent).toContain('2 turns');
    expect(position()).toBeNull();
    expect(sectionTitles()).toEqual(['Selection']);
    expect(row('delete')?.textContent).toBe('Delete 2 Turns');
    expect(row('duplicate')).toBeNull();
  });

  it('refreshes the selected steps that are behind, and while a run goes, stops it', () => {
    install();
    select('s1', 's2', 's4');
    act(() => row('refresh-picture')!.click());
    expect(queue.refreshDiagramSteps).toHaveBeenCalledWith(['s1', 's2', 's4']);
    act(() =>
      useWorkspaceStore.setState({ diagramStepsRun: { kind: 'refresh', total: 2, done: 1 } })
    );
    expect(row('refresh-picture')).toBeNull();
    const stop = row('stop-refreshing')!;
    expect(stop.textContent).toBe('Stop Refreshing (1 of 2)');
    act(() => stop.click());
    expect(stepsRun.stopStepsRun).toHaveBeenCalledOnce();
    // The header's run, on a selection with nothing behind: its Stop all the same.
    select('s4', 's5');
    expect(row('stop-refreshing')).not.toBeNull();
  });

  it('checks the selected steps’ links in the background, as the grid checks its cards’', () => {
    links.background = undefined;
    install();
    select('s1', 's2');
    // ⌘A can select hundreds: checked in a render, they would block the pane.
    expect(links.background).toBe(true);
  });

  it('names the steps Refresh leaves for Pose Again, and offers none when they are all', () => {
    install({ simulated: ['s2'] });
    select('s1', 's2');
    expect(row('refresh-picture')).toMatchObject({
      textContent: 'Refresh 1 Picture',
      title: '1 step folded part way in the simulator needs Pose Again.',
    });
    select('s2', 's4');
    expect(row('refresh-picture')).toBeNull();
  });

  it('resets the layout of the selected steps placed by hand', () => {
    install();
    select('s2', 's3');
    act(() => row('reset-layout')!.click());
    expect(state().diagram!.steps.find((entry) => entry.id === 's3')).not.toHaveProperty(
      'place',
      PLACE
    );
    expect(row('reset-layout')).toBeNull();
    expect(analytics.trackDiagramStepsActedOn).toHaveBeenCalledWith('reset_layout', 2, 'pane');
  });

  it('draws the fold lines of the selected steps, waiting while they are worked out, and takes them away', async () => {
    const steps = [
      patternStep('sheet', 'blank'),
      foldedStep('book', 'book', BOOK),
      foldedStep('last', 'book', BOOK),
    ];
    act(() =>
      state().installDiagram({
        document: diagramOf(steps, { blank: [], book: [BOOK_CREASE] }),
        readOnly: false,
        raw: {},
      })
    );
    select('sheet', 'book');
    act(() => row('add-fold-lines')!.click());
    expect(row('add-fold-lines')!.getAttribute('aria-disabled')).toBe('true');
    await act(() => vi.waitFor(() => expect(stepsWithFoldLines(state().diagram)).toBe(1)));
    expect(row('add-fold-lines')).toBeNull();
    expect(analytics.trackDiagramStepsActedOn).toHaveBeenLastCalledWith(
      'add_fold_lines',
      2,
      'pane'
    );
    await act(async () => row('remove-fold-lines')!.click());
    expect(stepsWithFoldLines(state().diagram)).toBe(0);
    expect(row('add-fold-lines')?.getAttribute('aria-disabled')).toBeNull();
    expect(analytics.trackDiagramStepsActedOn).toHaveBeenLastCalledWith(
      'remove_fold_lines',
      2,
      'pane'
    );
    expect(state().diagramHistory.past).toHaveLength(2);
  });

  it('says which selected steps a newer build made, and does not offer to copy them', () => {
    install({ locked: ['s4', 's5'] });
    select('s1', 's4');
    expect(host!.textContent).toContain(
      'Step 5 was made with a newer Ori Studio. It can be moved or deleted here, not copied or changed.'
    );
    expect(row('duplicate')).toBeNull();
    expect(row('delete')?.textContent).toBe('Delete 2 Steps');
    select('s1', 's4', 's5');
    expect(host!.textContent).toContain(
      'Steps 5–6 were made with a newer Ori Studio. They can be moved or deleted here, not copied or changed.'
    );
    select('s1', 's2');
    expect(host!.textContent).not.toContain('newer Ori Studio');
  });

  it('greys what would change a diagram that opens read-only, saying why', () => {
    install();
    select('s1', 's3');
    act(() => useWorkspaceStore.setState({ diagramReadOnly: true }));
    const why = 'This diagram was made with a newer Ori Studio and opens read-only';
    expect(row('duplicate')).toMatchObject({ disabled: true, title: why });
    expect(row('delete')).toMatchObject({ disabled: true, title: why });
    expect(row('refresh-picture')).toMatchObject({ disabled: true, title: why });
    expect(row('reset-layout')).toMatchObject({ disabled: true, title: why });
    expect(position()!.disabled).toBe(true);
  });
});
