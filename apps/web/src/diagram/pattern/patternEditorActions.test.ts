// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  openCpEditor,
  type CpEditorDraft,
  type CpEditorRequest,
} from '../../cp-editor/cpEditorGateway';
import type { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type { OristudioCpDocumentState } from '../../engine/oristudioCpTypes';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  cpDocument,
  TWO_SQUARES,
  twoSquaresIndex,
  type FixtureLine,
} from '../capture/capture.fixtures';
import { cpDocumentOf } from '../document/cpDocumentAsset';
import {
  createDiagram,
  createStep,
  createTurn,
  insertSteps,
  type DiagramAsset,
  type DiagramEntry,
} from '../document/diagramDocument';
import { cpDocumentAsset, cpStep, ownedStep } from '../document/diagramSteps.fixtures';
import { commitPattern } from './commitPattern';
import { drawPattern } from './patternEditorActions';
import { linkedStep } from './previousPattern.testSupport';

vi.mock('../../cp-editor/cpEditorGateway', () => ({ openCpEditor: vi.fn() }));
/** The sheets Edit's engine finds when it is asked. */
const kernel = vi.hoisted(() => ({ sheets: vi.fn() }));
vi.mock('../../store/workspaceStore/oristudioCpRuntime', async (original) => ({
  ...(await original<typeof import('../../store/workspaceStore/oristudioCpRuntime')>()),
  fetchOristudioCpSheetIndex: kernel.sheets,
}));
vi.mock('./commitPattern', async (original) => ({
  ...(await original<typeof import('./commitPattern')>()),
  commitPattern: vi.fn(),
}));

const state = () => useWorkspaceStore.getState();
const DRAFT = {} as CpEditorDraft;
const { signal } = new AbortController();

const DRAWN = cpDocumentAsset('drawn', 7);
const ASSETS: Record<string, DiagramAsset> = { drawn: DRAWN };

/**
 * What Draw pattern… asks the editor for, with `steps` in the diagram and
 * `selected` selected, asked as `call` says.
 */
async function asked(
  steps: DiagramEntry[] = [],
  selected: string | null = null,
  ...call: Parameters<typeof drawPattern>
) {
  const diagram =
    steps.length > 0
      ? insertSteps({ ...createDiagram({ title: 'D' }), assets: ASSETS }, steps, 0)
      : null;
  useWorkspaceStore.setState({
    diagram,
    diagramSelectedStepId: selected,
    diagramSelectedStepIds: selected === null ? [] : [selected],
  });
  await drawPattern(...call);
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
    await request.commit(DRAFT, signal, false);
    const target = { loadId: state().diagramLoadId, place: { kind: 'after', stepId: 'two' } };
    expect(commitPattern).toHaveBeenCalledExactlyOnceWith(DRAFT, signal, target, undefined);
    await request.commit(DRAFT, signal, true);
    expect(commitPattern).toHaveBeenLastCalledWith(DRAFT, signal, target, 'crease-pattern');
  });

  it('is for the selected step when that is empty, and then applies', async () => {
    const request = await asked([empty('one'), step('two')], 'one');
    expect(request).toMatchObject({ subject: 'Step 1', commitLabel: 'Apply' });
    expect(request.gate.blockedReason).toBe('Fix the foldability errors to apply this pattern');
    await request.commit(DRAFT, signal, false);
    expect(vi.mocked(commitPattern).mock.lastCall![2].place).toEqual({
      kind: 'fill',
      stepId: 'one',
    });
  });

  it('is for the empty step it is asked for, whatever is selected', async () => {
    const steps = [ownedStep('one', 'drawn'), empty('two'), empty('three')];
    const request = await asked(steps, 'three', 'two');
    expect(request).toMatchObject({
      subject: 'Step 2',
      commitLabel: 'Apply',
      start: { kind: 'previous', byline: 'from step 1' },
    });
    await request.commit(DRAFT, signal, false);
    expect(vi.mocked(commitPattern).mock.lastCall![2].place).toEqual({
      kind: 'fill',
      stepId: 'two',
    });
  });

  it('lands where it was asked for, whatever is selected by then', async () => {
    const request = await asked([step('one'), step('two')], 'one');
    useWorkspaceStore.setState({ diagramSelectedStepId: 'two', diagramSelectedStepIds: ['two'] });
    await request.commit(DRAFT, signal, false);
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

describe('what it starts on', () => {
  /** Open `lines` in Edit, its sheets not looked for yet. */
  const inEdit = (lines: FixtureLine[], sheets: CpSheetIndex | null = twoSquaresIndex()) => {
    kernel.sheets.mockResolvedValue(sheets);
    const oristudioCpDocument = { document: cpDocument(lines) } as OristudioCpDocumentState;
    useWorkspaceStore.setState({ oristudioCpDocument });
  };
  const changed = TWO_SQUARES.map((line, at): FixtureLine =>
    at === 7 ? [0, 0, 100, 100, 'Blue2'] : line
  );

  it('is the pattern of the step before, and says which step that is', async () => {
    const steps = [step('linked'), ownedStep('owned', 'drawn'), empty('empty'), step('last')];
    const { start } = await asked(steps, 'empty');
    expect(start).toEqual({
      kind: 'previous',
      document: cpDocumentOf(DRAWN),
      byline: 'from step 2',
    });
  });

  it('is nothing where no step before has a pattern', async () => {
    const { start } = await asked([empty('one'), ownedStep('two', 'drawn')], 'one');
    expect(start).toEqual({ kind: 'empty' });
  });

  it('is a linked step’s own sheet, once Edit’s sheets are known', async () => {
    inEdit(changed);
    const steps = [ownedStep('owned', 'drawn'), linkedStep('linked')];
    const waiting = (await asked(steps, 'linked')).start;
    if (!('find' in waiting)) throw new Error('it should look for the sheets first');
    const found = await waiting.find();
    expect(found?.byline).toBe('from step 2, changed in Edit since');
    expect(found?.document.crease_pattern.line_segments).toHaveLength(6);
    // They are known now.
    expect((await asked(steps, 'linked')).start).toEqual({ kind: 'previous', ...found });
  });

  it('is an earlier step’s, or nothing, when Edit has no sheets to give', async () => {
    inEdit(TWO_SQUARES, null);
    const find = async (steps: DiagramEntry[]) => {
      const { start } = await asked(steps, 'linked');
      return 'find' in start ? start.find() : undefined;
    };
    expect(await find([ownedStep('owned', 'drawn'), linkedStep('linked')])).toMatchObject({
      byline: 'from step 1',
    });
    expect(await find([linkedStep('linked')])).toBeNull();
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
    await request.commit(DRAFT, signal, false);
    expect(request.returnFocus()).toBe(added);
  });

  it('goes back to what opened it when nothing landed, or no card shows', async () => {
    const from = opener();
    const request = await asked([step('one')], 'one');
    const shown = card('one');
    vi.mocked(commitPattern).mockResolvedValue({ status: 'stopped' });
    await request.commit(DRAFT, signal, false);
    expect(request.returnFocus()).toBe(from);
    vi.mocked(commitPattern).mockResolvedValue({ status: 'committed' });
    await request.commit(DRAFT, signal, false);
    shown.remove();
    expect(request.returnFocus()).toBe(from);
  });

  it('goes back to what it was opened from, not to what had it', async () => {
    opener();
    const shown = card('two');
    const request = await asked([step('one'), empty('two')], 'one', 'two', shown);
    expect(request.returnFocus()).toBe(shown);
  });

  it('is on the step open in detail, where its picture has taken the button’s place', async () => {
    const detail = document.createElement('div');
    detail.dataset.stepDetail = '';
    detail.tabIndex = -1;
    document.body.append(detail);
    const from = opener();
    const request = await asked([empty('one')], 'one', 'one');
    expect(request.returnFocus()).toBe(from);
    vi.mocked(commitPattern).mockResolvedValue({ status: 'committed' });
    await request.commit(DRAFT, signal, false);
    from.remove();
    expect(request.returnFocus()).toBe(detail);
  });

  it('is on the step’s card when what opened it is gone', async () => {
    const from = opener();
    const request = await asked([step('one')], 'one');
    const shown = card('one');
    from.remove();
    expect(request.returnFocus()).toBe(shown);
  });
});
