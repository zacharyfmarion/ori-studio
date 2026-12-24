import { beforeEach, describe, expect, it, vi } from 'vitest';
import { englishT } from '../i18n/english.testSupport';
import { useWorkspaceStore } from '../store/workspaceStore';
import { diagramStepCommand, type DiagramStepActionId } from './actions/diagramActions';
import {
  createDiagram,
  createTurn,
  insertSteps,
  type DiagramEntry,
  type DiagramStep,
  type DiagramStepPlace,
} from './document/diagramDocument';
import { cpStep } from './document/diagramSteps.fixtures';
import { diagramBatchActions, runDiagramBatchCommand } from './useDiagramBatchActions';

/**
 * The batch verbs bound to the store (`useDiagramBatchActions.ts`): each acts
 * on the selection it was built for, as one undo step, and says where it was
 * pressed once it changed something — "diagram steps acted on" and "diagram
 * steps reordered" (`docs/analytics.md`).
 */

const analytics = vi.hoisted(() => ({
  trackDiagramStepsActedOn: vi.fn(),
  trackDiagramStepsReordered: vi.fn(),
}));
vi.mock('../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../analytics')>()),
  ...analytics,
}));

// The run captures through the kernel; here, how many it would refresh, and its Stop.
const queue = vi.hoisted(() => ({
  refreshDiagramSteps: vi.fn(async (_ids: Iterable<string>) => 2),
}));
vi.mock('./capture/captureQueue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./capture/captureQueue')>()),
  ...queue,
}));
const stepsRun = vi.hoisted(() => ({ stopStepsRun: vi.fn() }));
vi.mock('./capture/stepsRun', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./capture/stepsRun')>()),
  ...stepsRun,
}));

// Every linked step is behind its pattern, but s4: what Refresh counts.
vi.mock('./capture/useLinkStatus', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./capture/useLinkStatus')>()),
  linkStatusNow: (step: DiagramStep) => (step.id === 's4' ? 'current' : 'stale'),
}));

// A step with a picture asks before it goes; here, yes.
vi.mock('../store/commandDialogStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../store/commandDialogStore')>()),
  requestConfirmation: vi.fn(async () => true),
}));

const t = englishT();

const state = () => useWorkspaceStore.getState();
const order = () => state().diagram!.steps.map((entry) => entry.id);
const undoSteps = () => state().diagramHistory.past.length;
const PLACE: DiagramStepPlace = { frame: [2, 1], text: [0, 1.5] };

/**
 * `s0 s1 t1 s2 s3 s4`: five linked steps and a turn, s1 and s3 placed by
 * hand, any of `locked` — the turn too — made by a newer build.
 */
function install(locked: readonly string[] = []) {
  const step = (id: string): DiagramStep => ({
    ...cpStep(id),
    ...(id === 's1' || id === 's3' ? { place: PLACE } : {}),
    ...(locked.includes(id) ? { unknown: { id } } : {}),
  });
  const turn = createTurn({ kind: 'turn-over', axis: 'vertical' }, () => 't1');
  const entries: DiagramEntry[] = [
    step('s0'),
    step('s1'),
    locked.includes('t1') ? { ...turn, unknown: { id: 't1', kind: 'spin' } } : turn,
    step('s2'),
    step('s3'),
    step('s4'),
  ];
  const document = insertSteps(createDiagram({ newId: () => 'diagram-1' }), entries, 0);
  state().installDiagram({ document, readOnly: false, raw: {} });
}

/** Select `ids` as Cmd-clicks would, the first plainly. */
function select(...ids: string[]) {
  const [first, ...rest] = ids;
  state().pressDiagramStep(first!, { toggle: false, range: false });
  for (const id of rest) state().pressDiagramStep(id, { toggle: true, range: false });
}

function run(via: 'pane' | 'menu' | 'keys', id: DiagramStepActionId) {
  diagramStepCommand(diagramBatchActions(t, via)!.actions, id)!.run();
}

beforeEach(() => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  analytics.trackDiagramStepsActedOn.mockClear();
  analytics.trackDiagramStepsReordered.mockClear();
  queue.refreshDiagramSteps.mockClear();
  stepsRun.stopStepsRun.mockClear();
});

describe('the batch verbs, bound', () => {
  it('are none with fewer than two entries selected', () => {
    install();
    expect(diagramBatchActions(t, 'menu')).toBeNull();
    select('s1');
    expect(diagramBatchActions(t, 'menu')).toBeNull();
  });

  it('count what the selection holds, as the diagram has it', () => {
    install();
    select('s1', 't1', 's3', 's4');
    const batch = diagramBatchActions(t, 'pane')!;
    expect(batch.title).toBe('Steps 2, 4–5 · 1 turn');
    expect(diagramStepCommand(batch.actions, 'refresh-picture')?.label).toBe('Refresh 2 Pictures');
    expect(diagramStepCommand(batch.actions, 'duplicate')?.label).toBe(
      'Duplicate 3 Steps and 1 Turn'
    );
    expect(diagramStepCommand(batch.actions, 'reset-layout')).not.toBeNull();
    // The last entry is selected: nothing to move it later past.
    expect(diagramStepCommand(batch.actions, 'move-later')).toBeNull();
    expect(batch.position).toMatchObject({ number: 2, count: 5 });
  });

  it('say why there is no Duplicate when a newer build made a selected turn', () => {
    install(['t1']);
    select('s1', 't1', 's2');
    const batch = diagramBatchActions(t, 'pane')!;
    expect(diagramStepCommand(batch.actions, 'duplicate')).toBeNull();
    expect(batch.lockedNote).toBe(
      '1 turn was made with a newer Ori Studio. It can be moved or deleted here, not copied or changed.'
    );
    // It moves and goes all the same.
    expect(diagramStepCommand(batch.actions, 'move-later')).not.toBeNull();
    expect(diagramStepCommand(batch.actions, 'delete')?.label).toBe('Delete 2 Steps and 1 Turn');
  });

  it('duplicate the selection as one undo step, counted where pressed', () => {
    install();
    select('s1', 's2');
    run('menu', 'duplicate');
    expect(order()).toHaveLength(8);
    expect(undoSteps()).toBe(1);
    expect(analytics.trackDiagramStepsActedOn).toHaveBeenCalledWith('duplicate', 2, 'menu');
  });

  it('move each run one place, counted as the keys or a menu moved it', () => {
    install();
    select('s0', 's2');
    run('keys', 'move-later');
    expect(order()).toEqual(['s1', 's0', 't1', 's3', 's2', 's4']);
    expect(analytics.trackDiagramStepsReordered).toHaveBeenLastCalledWith('keys', 2, false);
    run('pane', 'move-earlier');
    expect(order()).toEqual(['s0', 's1', 't1', 's2', 's3', 's4']);
    expect(analytics.trackDiagramStepsReordered).toHaveBeenLastCalledWith('menu', 2, false);
  });

  it('move to a number by Position, saying a split selection was gathered', () => {
    install();
    select('s0', 's2');
    diagramBatchActions(t, 'pane')!.position!.moveTo(3);
    expect(order()).toEqual(['s1', 't1', 's3', 's0', 's2', 's4']);
    expect(analytics.trackDiagramStepsReordered).toHaveBeenCalledWith('position', 2, true);
    // Gathered now: moving the block again gathers nothing.
    diagramBatchActions(t, 'pane')!.position!.moveTo(1);
    expect(order()).toEqual(['s0', 's2', 's1', 't1', 's3', 's4']);
    expect(analytics.trackDiagramStepsReordered).toHaveBeenLastCalledWith('position', 2, false);
  });

  it('reset the layout of the steps placed by hand, counted once', () => {
    install();
    select('s1', 's2', 's3');
    run('pane', 'reset-layout');
    expect(state().diagram!.steps.some((entry) => 'place' in entry && entry.place)).toBe(false);
    expect(analytics.trackDiagramStepsActedOn).toHaveBeenCalledWith('reset_layout', 3, 'pane');
  });

  it('delete the selection once confirmed, counted once it went', async () => {
    install();
    select('s1', 't1', 's2');
    run('menu', 'delete');
    await vi.waitFor(() => expect(order()).toEqual(['s0', 's3', 's4']));
    expect(analytics.trackDiagramStepsActedOn).toHaveBeenCalledWith('delete', 3, 'menu');
  });

  it('refresh the selected steps that are behind, counting the pictures refreshed, and stop a run', async () => {
    install();
    select('s1', 's4');
    run('pane', 'refresh-picture');
    expect(queue.refreshDiagramSteps).toHaveBeenCalledWith(['s1', 's4']);
    await vi.waitFor(() =>
      expect(analytics.trackDiagramStepsActedOn).toHaveBeenCalledWith('refresh', 2, 'pane')
    );
    useWorkspaceStore.setState({ diagramStepsRun: { kind: 'refresh', total: 2, done: 1 } });
    run('pane', 'stop-refreshing');
    expect(stepsRun.stopStepsRun).toHaveBeenCalledOnce();
  });

  it('count nothing for a verb that changed nothing', () => {
    install();
    select('s1', 's2');
    const batch = diagramBatchActions(t, 'menu')!;
    // The selection is deleted under the menu: its Duplicate copies nothing.
    state().deleteDiagramSteps(['s1', 's2']);
    diagramStepCommand(batch.actions, 'duplicate')!.run();
    expect(analytics.trackDiagramStepsActedOn).not.toHaveBeenCalled();
  });
});

describe('a batch verb by the keys', () => {
  it('runs as the menu would, and declines one the menu would not offer', () => {
    install(['s2']);
    select('s1', 's2');
    expect(runDiagramBatchCommand('duplicate')).toBe(false);
    // Each run one place: s1 past the turn, s2 past s3.
    expect(runDiagramBatchCommand('move-later')).toBe(true);
    expect(order()).toEqual(['s0', 't1', 's1', 's3', 's2', 's4']);
    expect(analytics.trackDiagramStepsReordered).toHaveBeenCalledWith('keys', 2, false);
  });

  it('declines with one entry selected, and on a diagram that opens read-only', () => {
    install();
    select('s1');
    expect(runDiagramBatchCommand('move-later')).toBe(false);
    select('s1', 's2');
    useWorkspaceStore.setState({ diagramReadOnly: true });
    expect(runDiagramBatchCommand('move-later')).toBe(false);
    expect(order()).toEqual(['s0', 's1', 't1', 's2', 's3', 's4']);
  });
});
