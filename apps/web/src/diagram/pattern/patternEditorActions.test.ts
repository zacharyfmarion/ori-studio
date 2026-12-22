// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  openCpEditor,
  type CpEditorDraft,
  type CpEditorRequest,
} from '../../cp-editor/cpEditorGateway';
import type { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  createDiagram,
  createStep,
  createTurn,
  insertSteps,
  type DiagramEntry,
} from '../document/diagramDocument';
import { cpStep } from '../document/diagramSteps.fixtures';
import { commitPattern } from './commitPattern';
import { drawPattern } from './patternEditorActions';

vi.mock('../../cp-editor/cpEditorGateway', () => ({ openCpEditor: vi.fn() }));
vi.mock('./commitPattern', async (original) => ({
  ...(await original<typeof import('./commitPattern')>()),
  commitPattern: vi.fn(),
}));

const state = () => useWorkspaceStore.getState();
const DRAFT = {} as CpEditorDraft;
const { signal } = new AbortController();

/** What Draw pattern… asks the editor for, with `steps` in the diagram and `selected` selected. */
async function asked(steps: DiagramEntry[] = [], selected: string | null = null) {
  const diagram = steps.length > 0 ? insertSteps(createDiagram({ title: 'D' }), steps, 0) : null;
  useWorkspaceStore.setState({
    diagram,
    diagramSelectedStepId: selected,
    diagramSelectedStepIds: selected === null ? [] : [selected],
  });
  await drawPattern();
  return vi.mocked(openCpEditor).mock.lastCall![0] as CpEditorRequest;
}
const empty = (id: string) => createStep(() => id);
const step = (id: string) => cpStep(id);
const sheets = (sheetCount: number) => ({ sheetCount }) as CpSheetIndex;
/** The card the steps grid shows for a step. */
function card(stepId: string): HTMLElement {
  const element = document.createElement('div');
  element.setAttribute('role', 'option');
  element.dataset.stepId = stepId;
  element.tabIndex = 0;
  document.body.append(element);
  return element;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(openCpEditor).mockResolvedValue('cancelled');
  vi.mocked(commitPattern).mockResolvedValue({ status: 'stopped' });
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});
afterEach(() => document.body.replaceChildren());

describe('Draw pattern…', () => {
  it('starts with nothing, for the first step of a project with no diagram', async () => {
    const request = await asked();
    expect(request).toMatchObject({
      surface: 'diagram',
      title: 'Draw pattern',
      subject: 'Step 1',
      start: { kind: 'empty' },
      commitLabel: 'Add step',
      discardMessage:
        'Your changes to this pattern aren’t in the diagram yet. Close and discard them?',
    });
    expect(state().diagram).toBeNull();
  });

  it('is for the step after the selected one, turns not counted', async () => {
    const turn = createTurn({ kind: 'turn-over', axis: 'vertical' }, () => 'turn');
    const request = await asked([step('one'), turn, step('two'), step('three')], 'two');
    expect(request.subject).toBe('Step 3');
    await request.commit(DRAFT, signal);
    expect(commitPattern).toHaveBeenCalledExactlyOnceWith(DRAFT, signal, {
      loadId: state().diagramLoadId,
      place: { kind: 'after', stepId: 'two' },
    });
  });

  it('is for the selected step when that is empty, and then applies', async () => {
    const request = await asked([empty('one'), step('two')], 'one');
    expect(request).toMatchObject({ subject: 'Step 1', commitLabel: 'Apply' });
    expect(request.gate.blockedReason).toBe('Fix the foldability errors to apply this pattern');
    await request.commit(DRAFT, signal);
    expect(vi.mocked(commitPattern).mock.lastCall![2].place).toEqual({
      kind: 'fill',
      stepId: 'one',
    });
  });

  it('lands where it was asked for, whatever is selected by then', async () => {
    const request = await asked([step('one'), step('two')], 'one');
    useWorkspaceStore.setState({ diagramSelectedStepId: 'two', diagramSelectedStepIds: ['two'] });
    await request.commit(DRAFT, signal);
    expect(vi.mocked(commitPattern).mock.lastCall![2].place).toMatchObject({ stepId: 'one' });
  });

  it('blocks on every foldability error, and on any count of sheets but one', async () => {
    const { gate } = await asked();
    expect(gate.checks).toEqual({
      numberOfFolds: 'block',
      maekawa: 'block',
      kawasaki: 'block',
      bigLittleBig: 'block',
      vertexClosure: 'block',
      interiorBorder: 'warn',
      checkFailed: 'warn',
      undecided: 'ignore',
      unexamined: 'ignore',
    });
    expect(gate.blockedReason).toBe('Fix the foldability errors to add this step');
    expect(gate.condition!(sheets(1))).toBeNull();
    expect(gate.condition!(sheets(0))).toMatch(/No sheet of paper/);
    expect(gate.condition!(sheets(2))).toMatch(/one sheet of paper/);
  });

  it('puts down a point being picked, and opens nothing on a diagram that can’t change', async () => {
    await asked([step('one')], 'one');
    useWorkspaceStore.setState({ diagramAnchorPick: { stepId: 'one', target: 'frame' } });
    await drawPattern();
    expect(state().diagramAnchorPick).toBeNull();
    vi.mocked(openCpEditor).mockClear();
    useWorkspaceStore.setState({ diagramReadOnly: true });
    await drawPattern();
    expect(openCpEditor).not.toHaveBeenCalled();
  });
});

describe('the focus, once the window is gone', () => {
  const opener = () => {
    const button = document.createElement('button');
    document.body.append(button);
    button.focus();
    return button;
  };
  it('is on the card of the step it added', async () => {
    const from = opener();
    const request = await asked([step('one')], 'one');
    card('one');
    const added = card('new');
    vi.mocked(commitPattern).mockImplementation(async () => {
      useWorkspaceStore.setState({ diagramSelectedStepId: 'new' });
      return { status: 'committed' };
    });
    expect(request.returnFocus()).toBe(from);
    await request.commit(DRAFT, signal);
    expect(request.returnFocus()).toBe(added);
  });

  it('goes back to what opened it when nothing landed, or no card shows', async () => {
    const from = opener();
    const request = await asked([step('one')], 'one');
    const shown = card('one');
    vi.mocked(commitPattern).mockResolvedValue({ status: 'stopped' });
    await request.commit(DRAFT, signal);
    expect(request.returnFocus()).toBe(from);
    vi.mocked(commitPattern).mockResolvedValue({ status: 'committed' });
    await request.commit(DRAFT, signal);
    shown.remove();
    expect(request.returnFocus()).toBe(from);
  });

  it('is on the step’s card when what opened it is gone', async () => {
    const from = opener();
    const request = await asked([step('one')], 'one');
    const shown = card('one');
    from.remove();
    expect(request.returnFocus()).toBe(shown);
  });
});
