import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StepsGivenView } from '../../diagram/capture/stepsGivenView';
import {
  createDiagram,
  createTurn,
  DEFAULT_SIMULATED_VIEW,
  type DiagramCpRender,
  type DiagramEntry,
  type DiagramStep,
} from '../../diagram/document/diagramDocument';
import { cpStep } from '../../diagram/document/diagramSteps.fixtures';
import { DEFAULT_FOLDED_3D_CAMERA } from '../../paper3d/folded3dCamera';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { TooltipProvider } from '../ui/Tooltip';
import { DiagramBatchStepPane } from './DiagramBatchStepPane';

/**
 * Copy view from for several steps, in the pane it is in
 * (`implementation-plans/diagram-batch-copy-view.md`): what its list starts
 * on, what Apply says ahead of the press and after one, and its Stop. What a
 * press does is told with the real kernels (`applyViewToSteps.wasm.test.ts`).
 */

const press = vi.hoisted(() => ({
  applyViewToSteps: vi.fn(
    async (_sourceId: string, _stepIds: Iterable<string>, _from: string) =>
      null as StepsGivenView | 'unread' | null
  ),
}));
vi.mock('../../diagram/capture/applyViewToSteps', () => press);
const stepsRun = vi.hoisted(() => ({ stopStepsRun: vi.fn() }));
vi.mock('../../diagram/capture/stepsRun', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../diagram/capture/stepsRun')>()),
  ...stepsRun,
}));
// Each step's link as a test has it stand: up to date, unless it says otherwise.
const links = vi.hoisted(() => ({ stale: new Set<string>() }));
vi.mock('../../diagram/capture/useLinkStatus', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../diagram/capture/useLinkStatus')>()),
  useDiagramLinkStatuses: (steps: readonly DiagramStep[]) =>
    new Map(steps.map(({ id }) => [id, links.stale.has(id) ? 'stale' : 'current'])),
}));
// A pattern shown in 3D is folded to be read, which only a press does.
const views = vi.hoisted(() => ({ readStepView: vi.fn() }));
vi.mock('../../diagram/capture/stepViewModels', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../diagram/capture/stepViewModels')>()),
  ...views,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pattern = (rotationDeg: number): DiagramCpRender => ({
  mode: 'crease-pattern',
  rotationDeg,
});
const spatial = (yaw: number): DiagramCpRender => ({
  mode: 'folded-3d',
  camera: { ...DEFAULT_FOLDED_3D_CAMERA, yaw },
  side: 'front',
});

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  vi.clearAllMocks();
  links.stale.clear();
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <TooltipProvider>
        <DiagramBatchStepPane />
      </TooltipProvider>
    )
  );
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const state = () => useWorkspaceStore.getState();

function install(...steps: DiagramEntry[]) {
  act(() =>
    state().installDiagram({
      document: { ...createDiagram({ newId: () => 'diagram-1' }), steps },
      readOnly: false,
      raw: {},
    })
  );
}

/** Six crease patterns shown as they are, but for `turned`. */
function patterns(turned: Readonly<Record<string, number>> = {}) {
  install(...['a', 'b', 'c', 'd', 'e', 'f'].map((id) => cpStep(id, pattern(turned[id] ?? 0))));
}

/** The steps from `first` to `last` selected, as a click and a Shift-click would. */
function select(first: string, last: string) {
  act(() => {
    state().pressDiagramStep(first, { toggle: false, range: false });
    state().pressDiagramStep(last, { toggle: false, range: true });
  });
}

/** The steps `renders` names shown as it says, as one edit of the user's leaves them. */
function edit(renders: Readonly<Record<string, DiagramCpRender>>) {
  const before = state().diagram!;
  act(() =>
    useWorkspaceStore.setState(({ diagramHistory }) => ({
      diagram: {
        ...before,
        steps: before.steps.map((entry) =>
          renders[entry.id]
            ? { ...entry, source: cpStep(entry.id, renders[entry.id]).source }
            : entry
        ) as DiagramEntry[],
      },
      diagramHistory: {
        past: [...diagramHistory.past, { snapshot: before, label: 'Adjust pose', timestamp: '' }],
        future: [],
      },
    }))
  );
}

const sections = () =>
  [...host.querySelectorAll('[data-section-title]')].map((title) => title.textContent);
const list = () => host.querySelector<HTMLButtonElement>('[role="combobox"]')!;
const button = (label: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('button')].find(
    (each) => each.textContent === label && each.getAttribute('role') !== 'combobox'
  );
const line = () => host.querySelector<HTMLElement>('[aria-live]')!;
/** A click on `target`, the `nth` of a run of them. */
const click = (target: HTMLElement, nth = 1) =>
  act(async () => {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: nth }));
  });
/** Once the row says `says` on Apply: a walk its first slice does not end goes on between frames. */
const applySays = (says: string) =>
  act(() => vi.waitFor(() => expect(button('Apply')!.title).toBe(says)));

describe('Copy view from, for several steps', () => {
  it('has its place in the pane, for a selection that can take a view', () => {
    install(
      cpStep('a', pattern(0)),
      cpStep('b', { mode: 'simulated', foldPercent: 50, view: DEFAULT_SIMULATED_VIEW }),
      createTurn({ kind: 'turn-over', axis: 'vertical' }, () => 'turn'),
      cpStep('c', { mode: 'simulated', foldPercent: 50, view: DEFAULT_SIMULATED_VIEW }),
      cpStep('d', pattern(0))
    );
    select('a', 'b');
    expect(sections()).toEqual(['Selection', 'Order', 'Pose']);
    // Nothing here can take one: no row, as the pane offers no other verb that cannot act.
    select('b', 'c');
    expect(sections()).toEqual(['Selection', 'Order']);
  });

  it('starts on the step turned last, and gives the others its view', async () => {
    patterns();
    edit({ c: pattern(90) });
    select('b', 'f');
    await applySays('Give 4 steps the view of step 3');
    expect(list().textContent).toBe('Step 3');
    expect(line().textContent).toBe('');
    await click(button('Apply')!);
    expect(press.applyViewToSteps.mock.calls).toEqual([
      ['c', ['b', 'c', 'd', 'e', 'f'], 'selected'],
    ]);
  });

  it('keeps what it started on through every edit after, for this selection alone', async () => {
    patterns();
    edit({ c: pattern(90) });
    select('b', 'f');
    await applySays('Give 4 steps the view of step 3');
    // As Apply leaves them, then one of them turned on its own.
    edit({ b: pattern(90), d: pattern(90), e: pattern(90), f: pattern(90) });
    await applySays('Same view as step 3');
    expect(line().textContent).toBe('Same view as step 3');
    edit({ e: pattern(45) });
    await applySays('Give 1 step the view of step 3');
    // The step turned last of another run: that run's own start.
    select('d', 'f');
    await applySays('Give 2 steps the view of step 5');
    expect(list().textContent).toBe('Step 5');
  });

  it('starts on Previous step when that is the one turned', async () => {
    patterns();
    edit({ a: pattern(90) });
    select('b', 'f');
    await applySays('Give 5 steps the view of step 1');
    expect(list().textContent).toBe('Previous step (1)');
    await click(button('Apply')!);
    expect(press.applyViewToSteps.mock.calls[0]![2]).toBe('previous');
  });

  it('waits for a picture still landing before it says which step it starts on', async () => {
    patterns();
    act(() => useWorkspaceStore.setState({ diagramCaptures: { d: { token: 1 } } as never }));
    select('b', 'f');
    expect(list().textContent).toBe('');
    expect(button('Apply')!.getAttribute('aria-busy')).toBe('true');
    await click(button('Apply')!);
    expect(press.applyViewToSteps).not.toHaveBeenCalled();
    // The turn lands, then its capture ends.
    edit({ d: pattern(90) });
    expect(list().textContent).toBe('');
    act(() => useWorkspaceStore.setState({ diagramCaptures: {} }));
    await applySays('Give 4 steps the view of step 4');
    expect(list().textContent).toBe('Step 4');
  });

  it('counts the steps that cannot take it, each named with why in its tooltip', async () => {
    install(
      cpStep('a', spatial(1)),
      cpStep('b', spatial(0)),
      cpStep('c', spatial(0)),
      cpStep('d', pattern(0)),
      cpStep('e', pattern(0)),
      cpStep('f', spatial(0))
    );
    links.stale.add('c');
    select('a', 'f');
    await applySays('Give 2 steps the view, layer spread and light of step 1');
    expect(line().textContent).toBe('3 steps can’t take it');
    expect(line().title).toBe('Step 3 needs a Refresh first\nSteps 4–5 aren’t shown in 3D');
    // Told with nothing folded: that is the press's.
    expect(views.readStepView).not.toHaveBeenCalled();
  });

  it('says what a press found of steps only it can tell, until one of them changes', async () => {
    install(
      cpStep('a', spatial(1)),
      cpStep('b', spatial(0)),
      cpStep('c', spatial(0)),
      cpStep('d', spatial(0))
    );
    select('a', 'd');
    await applySays('Give 3 steps the view, layer spread and light of step 1');
    press.applyViewToSteps.mockResolvedValueOnce(
      new Map([
        ['b', 'given'],
        ['c', 'too-little-kept'],
        ['d', 'same'],
      ])
    );
    await click(button('Apply')!);
    await applySays('Same view as step 1\nStep 3 shares too little of the paper');
    expect(line().textContent).toBe('1 step shares too little of the paper');
    edit({ d: spatial(2) });
    await applySays('Give 3 steps the view, layer spread and light of step 1');
    expect(line().textContent).toBe('');
  });

  it('is Stop while pictures are captured, wherever that was pressed, and no double-click’s second', async () => {
    patterns();
    edit({ c: pattern(90) });
    select('b', 'f');
    await applySays('Give 4 steps the view of step 3');
    const apply = button('Apply')!;
    expect(apply.querySelector('[data-label="Stop"]')).not.toBeNull();
    act(() => useWorkspaceStore.setState({ diagramStepsRun: { kind: 'view', total: 4, done: 1 } }));
    const stop = button('Stop')!;
    // The same button, as wide as before: it keeps the room of the label it had.
    expect(stop).toBe(apply);
    expect(stop.querySelector('[data-label="Apply"]')).not.toBeNull();
    expect(line().textContent).toBe('1 of 4');
    expect(list().disabled).toBe(true);
    await click(stop, 2);
    expect(stepsRun.stopStepsRun).not.toHaveBeenCalled();
    await click(stop);
    expect(stepsRun.stopStepsRun).toHaveBeenCalledOnce();
    expect(press.applyViewToSteps).not.toHaveBeenCalled();
    select('d', 'e');
    expect(button('Stop')).toBeDefined();
    act(() => useWorkspaceStore.setState({ diagramStepsRun: null }));
    expect(button('Stop')).toBeUndefined();
    expect(list().disabled).toBe(false);
  });

  it('waits its turn behind a Refresh', async () => {
    patterns();
    edit({ c: pattern(90) });
    select('b', 'f');
    act(() =>
      useWorkspaceStore.setState({ diagramStepsRun: { kind: 'refresh', total: 2, done: 0 } })
    );
    await applySays('Steps are being refreshed. Wait for that to finish, or stop it.');
    await click(button('Apply')!);
    expect(press.applyViewToSteps).not.toHaveBeenCalled();
  });

  it('is there, held with why, on a diagram that opens read-only', () => {
    patterns();
    select('b', 'f');
    act(() => useWorkspaceStore.setState({ diagramReadOnly: true }));
    expect(list().disabled).toBe(true);
    expect(button('Apply')!.title).toBe(
      'This diagram was made with a newer Ori Studio and opens read-only'
    );
  });
});
