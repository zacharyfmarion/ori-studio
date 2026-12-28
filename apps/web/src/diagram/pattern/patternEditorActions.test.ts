// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  openCpEditor,
  type CpEditorDraft,
  type CpEditorDrawing,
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
import { registerSimulatedSaveNow } from '../capture/openLinkedPose';
import { cpDocumentOf } from '../document/cpDocumentAsset';
import {
  createDiagram,
  createStep,
  createTurn,
  DEFAULT_SIMULATED_VIEW,
  insertSteps,
  type DiagramAsset,
  type DiagramCpRender,
  type DiagramEntry,
} from '../document/diagramDocument';
import { cpDocumentAsset, cpStep, ownedStep } from '../document/diagramSteps.fixtures';
import { commitPattern } from './commitPattern';
import { drawPattern, editStepPattern } from './patternEditorActions';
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
/** The step before is in the project: finding it asks the editor's engine nothing. */
const noKernel = () => Promise.reject(new Error('No engine'));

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
const sheets = (sheetCount: number) =>
  ({ sheets: { sheetCount } as CpSheetIndex }) as CpEditorDrawing;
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
      commitLabel: 'Add as folded figure',
      instead: { label: 'Add as crease pattern' },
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
    expect(request).toMatchObject({
      subject: 'Step 1',
      commitLabel: 'Apply as folded figure',
      instead: { label: 'Apply as crease pattern' },
    });
    expect(request.gate.blockedReason).toBe(
      'Fix the foldability errors to apply it as a folded figure'
    );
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
      commitLabel: 'Apply as folded figure',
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

  it('holds a folded figure for every foldability error, and a crease pattern for none', async () => {
    const { gate, instead } = await asked();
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
    expect(gate.blockedReason).toBe('Fix the foldability errors to add it as a folded figure');
    expect(instead!.gate.checks).toBeUndefined();
  });

  it('holds both for any count of sheets but one', async () => {
    const { gate, instead } = await asked();
    for (const { condition } of [gate, instead!.gate]) {
      expect(condition!(sheets(1))).toBeNull();
      expect(condition!(sheets(0))).toMatch(/No sheet of paper/);
      expect(condition!(sheets(2))).toMatch(/one sheet of paper/);
    }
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
    const found = await waiting.find(noKernel);
    expect(found?.byline).toBe('from step 2, changed in Edit since');
    expect(found?.document.crease_pattern.line_segments).toHaveLength(6);
    // They are known now.
    expect((await asked(steps, 'linked')).start).toEqual({ kind: 'previous', ...found });
  });

  it('is an earlier step’s, or nothing, when Edit has no sheets to give', async () => {
    inEdit(TWO_SQUARES, null);
    const find = async (steps: DiagramEntry[]) => {
      const { start } = await asked(steps, 'linked');
      return 'find' in start ? start.find(noKernel) : undefined;
    };
    expect(await find([ownedStep('owned', 'drawn'), linkedStep('linked')])).toMatchObject({
      byline: 'from step 1',
    });
    expect(await find([linkedStep('linked')])).toBeNull();
  });
});

describe('Edit Pattern…', () => {
  /** What it asks the editor for, with `steps` in the diagram and `selected` selected. */
  async function editing(
    steps: DiagramEntry[],
    selected: string | null,
    ...call: Parameters<typeof editStepPattern>
  ) {
    const assets = { ...ASSETS, unread: { ...DRAWN, id: 'unread', document: '{' } };
    useWorkspaceStore.setState({
      diagram: insertSteps({ ...createDiagram({ title: 'D' }), assets }, steps, 0),
      diagramSelectedStepId: selected,
      diagramSelectedStepIds: selected === null ? [] : [selected],
    });
    vi.mocked(openCpEditor).mockClear();
    await editStepPattern(...call);
    return vi.mocked(openCpEditor).mock.lastCall?.[0] as CpEditorRequest | undefined;
  }
  const own = (id: string, render?: DiagramCpRender) => ownedStep(id, 'drawn', render);

  it('opens on the step’s own pattern, to be applied to it', async () => {
    const request = await editing([own('one'), empty('two'), own('three')], null, 'three');
    expect(request).toMatchObject({
      surface: 'diagram',
      title: 'Edit pattern',
      subject: 'Step 3',
      start: { kind: 'step', document: cpDocumentOf(DRAWN) },
      commitLabel: 'Apply',
    });
    // The step stays as it is shown: there is no other way to choose.
    expect(request!.instead).toBeUndefined();

    const ending = { status: 'unchanged' } as const;
    vi.mocked(commitPattern).mockResolvedValue(ending);
    expect(await request!.commit(DRAFT, signal, false)).toBe(ending);
    const place = { kind: 'step', stepId: 'three' };
    expect(vi.mocked(commitPattern).mock.lastCall![2]).toEqual({
      loadId: state().diagramLoadId,
      place,
    });
  });

  it('is held by the errors of a step that is shown as a fold, not as its crease pattern', async () => {
    const { gate: folded } = await asked();
    const gateOf = async (render: DiagramCpRender) =>
      (await editing([own('one', render)], null, 'one'))!.gate;
    for (const render of [
      { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 },
      { mode: 'simulated', foldPercent: 40, view: DEFAULT_SIMULATED_VIEW },
    ] as const) {
      const gate = await gateOf(render);
      expect(gate.checks).toEqual(folded.checks);
      expect(gate.blockedReason).toBe('Fix the foldability errors to apply this pattern');
      expect(gate.condition!(sheets(2))).toMatch(/one sheet of paper/);
    }
    const drawn = await gateOf({ mode: 'crease-pattern', rotationDeg: 90 });
    expect(drawn.checks).toBeUndefined();
    expect(drawn.condition!(sheets(2))).toMatch(/one sheet of paper/);
  });

  it('selects the step, and leaves it open in Pose with no point being picked', async () => {
    await editing([own('one'), own('two')], 'one', 'two');
    expect(state()).toMatchObject({
      diagramSelectedStepId: 'two',
      diagramSelectedStepIds: ['two'],
      diagramDetail: null,
    });
    useWorkspaceStore.setState({
      diagramDetail: 'pose',
      diagramAnchorPick: { stepId: 'two', target: 'frame' },
    });
    await editStepPattern('two');
    expect(state()).toMatchObject({ diagramDetail: 'pose', diagramAnchorPick: null });
    expect(openCpEditor).toHaveBeenCalledTimes(2);
  });

  it('saves the fold Pose shows of the step first, which Apply goes on from', async () => {
    const save = vi.fn(() => expect(openCpEditor).not.toHaveBeenCalled());
    const letGo = registerSimulatedSaveNow('one', save);
    await editing([own('one'), own('two')], 'one', 'two');
    expect(save).not.toHaveBeenCalled();
    await editing([own('one'), own('two')], 'one', 'one');
    expect(save).toHaveBeenCalledOnce();
    expect(openCpEditor).toHaveBeenCalledOnce();
    letGo();
  });

  it('opens nothing for a step with no pattern of its own, one that does not read, or one that can’t change', async () => {
    const newer = { ...own('newer'), unknown: { id: 'newer' } };
    const steps = [linkedStep('linked'), empty('empty'), ownedStep('bad', 'unread'), newer];
    for (const id of ['linked', 'empty', 'bad', 'newer', 'gone'])
      expect(await editing(steps, 'linked', id), id).toBeUndefined();
    expect(state().diagramSelectedStepId).toBe('linked');
    await editing([own('one')], 'one', 'one');
    expect(openCpEditor).toHaveBeenCalledOnce();
    useWorkspaceStore.setState({ diagramReadOnly: true });
    await editStepPattern('one');
    expect(openCpEditor).toHaveBeenCalledOnce();
  });

  it('gives the focus back to what opened it, applied or not, or to the step', async () => {
    const list = document.createElement('div');
    list.setAttribute('role', 'group');
    const [first, from] = ['first', 'edit-pattern'].map((action) => {
      const row = document.createElement('button');
      row.dataset.action = action;
      list.append(row);
      return row;
    });
    document.body.append(list);
    from!.focus();
    const request = (await editing([own('one')], 'one', 'one'))!;
    const shown = card('one');
    expect(request.returnFocus()).toBe(from);
    vi.mocked(commitPattern).mockResolvedValue({ status: 'committed' });
    await request.commit(DRAFT, signal, false);
    expect(first!.isConnected).toBe(true);
    expect(request.returnFocus()).toBe(from);
    list.remove();
    expect(request.returnFocus()).toBe(shown);
    shown.remove();
    const detail = document.createElement('div');
    detail.dataset.stepDetail = '';
    document.body.append(detail);
    expect(request.returnFocus()).toBe(detail);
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
