import { beforeEach, describe, expect, it } from 'vitest';
import {
  createDiagram,
  createTurn,
  insertSteps,
  PAGE_SETTINGS,
  setPageSetup,
  stepById,
  stepsOf,
  type DiagramDocument,
  type DiagramEntry,
  type DiagramStep,
  type DiagramStepPlace,
} from '../../diagram/document/diagramDocument';
import { cpStep } from '../../diagram/document/diagramSteps.fixtures';
import { useWorkspaceStore } from '../workspaceStore';
import { hasDeletableDiagramSelection } from './capabilities';
import { diagramAddAnchor, diagramDeleteTarget } from './diagramState';

/**
 * Several steps and turns selected at once in the Diagram, and the verbs that
 * act on them (`implementation-plans/diagram-batch-step-actions.md`, Wave 1):
 * the selection's invariant, the views that collapse it, how it follows an
 * undo, a redo or a delete, and each batch verb as one undo step.
 */

const state = () => useWorkspaceStore.getState();
const undoSteps = () => state().diagramHistory.past.length;
const lastLabel = () => state().diagramHistory.past.at(-1)?.label;
const PLACE: DiagramStepPlace = { frame: [2, 1], text: [0, 1.5] };

/** What is selected: the set, in order, its primary and its anchor. */
const selected = () => ({
  ids: state().diagramSelectedStepIds,
  primary: state().diagramSelectedStepId,
  anchor: state().diagramSelectionAnchorId,
});

const order = () => state().diagram!.steps.map((entry) => entry.id);

const TURN = { kind: 'turn-over', axis: 'vertical' } as const;

/**
 * `s0 s1 t1 s2 s3 s4 s5`: six steps and a turn, on flow pages of 4 broken at
 * `breaks`, every step placed by hand, installed as a file would be.
 */
function install(breaks: readonly string[] = []): DiagramDocument {
  const step = (id: string): DiagramStep => ({
    ...cpStep(id),
    place: PLACE,
    breakBefore: breaks.includes(id),
  });
  const entries: DiagramEntry[] = [
    step('s0'),
    step('s1'),
    createTurn(TURN, () => 't1'),
    step('s2'),
    step('s3'),
    step('s4'),
    step('s5'),
  ];
  const document = setPageSetup(
    insertSteps(createDiagram({ title: 'Crane', newId: () => 'diagram-1' }), entries, 0),
    { layout: 'flow', stepsPerPage: 4, titleBlock: PAGE_SETTINGS.titleBlock.legacy }
  );
  state().installDiagram({ document, readOnly: false, raw: {} });
  return document;
}

const plain = { toggle: false, range: false };
const cmd = { toggle: true, range: false };
const shift = { toggle: false, range: true };
const cmdShift = { toggle: true, range: true };

beforeEach(() => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});

describe('the selection', () => {
  it('starts empty, and holds one step as itself, its own anchor', () => {
    install();
    expect(selected()).toEqual({ ids: [], primary: null, anchor: null });
    state().selectDiagramStep('s1');
    expect(selected()).toEqual({ ids: ['s1'], primary: 's1', anchor: 's1' });
    state().pressDiagramStep('s3', plain);
    expect(selected()).toEqual({ ids: ['s3'], primary: 's3', anchor: 's3' });
  });

  it('adds with Cmd, ranges with Shift from the anchor, and adds a range with both, turns included', () => {
    install();
    state().pressDiagramStep('s1', plain);
    state().pressDiagramStep('s3', cmd);
    expect(selected()).toEqual({ ids: ['s1', 's3'], primary: 's3', anchor: 's3' });
    state().pressDiagramStep('s5', shift);
    expect(selected()).toEqual({ ids: ['s3', 's4', 's5'], primary: 's5', anchor: 's3' });
    state().pressDiagramStep('s0', cmd);
    state().pressDiagramStep('t1', cmdShift);
    expect(selected()).toEqual({
      ids: ['s0', 's1', 't1', 's3', 's4', 's5'],
      primary: 't1',
      anchor: 's0',
    });
    // Cmd on a selected one takes it away; the primary taken, the one still selected nearest it is.
    state().pressDiagramStep('t1', cmd);
    expect(selected()).toEqual({
      ids: ['s0', 's1', 's3', 's4', 's5'],
      primary: 's1',
      anchor: 't1',
    });
  });

  it('extends with the keys, selects all and clears, nothing selected as Escape leaves it', () => {
    install();
    state().selectDiagramStep('s2');
    state().extendDiagramSelection('earlier');
    state().extendDiagramSelection('earlier');
    expect(selected()).toEqual({ ids: ['s1', 't1', 's2'], primary: 's1', anchor: 's2' });
    state().selectAllDiagramSteps();
    expect(selected()).toEqual({ ids: order(), primary: 's1', anchor: 's0' });
    state().selectDiagramStep(null);
    expect(selected()).toEqual({ ids: [], primary: null, anchor: null });
    state().selectAllDiagramSteps();
    state().clearDiagramSelection();
    expect(selected().ids).toEqual([]);
    expect(selected().primary).toBeNull();
    // With nothing selected, the keys go on from the focused card's entry.
    state().extendDiagramSelection('later', 't1');
    expect(selected()).toEqual({ ids: ['s2'], primary: 's2', anchor: 's2' });
  });

  it('keeps its array while it selects the same, and a plain select of one of several collapses to it', () => {
    install();
    state().selectDiagramStep('s1');
    const held = state().diagramSelectedStepIds;
    state().selectDiagramStep('s1');
    state().pressDiagramStep('s1', plain);
    expect(state().diagramSelectedStepIds).toBe(held);
    state().pressDiagramStep('s3', shift);
    state().selectDiagramStep('s2');
    expect(selected()).toEqual({ ids: ['s2'], primary: 's2', anchor: 's2' });
  });

  it('ignores a press on an entry the diagram does not hold', () => {
    install();
    state().selectDiagramStep('s1');
    state().pressDiagramStep('missing', cmd);
    expect(selected()).toEqual({ ids: ['s1'], primary: 's1', anchor: 's1' });
  });
});

describe('a view that shows one step', () => {
  it('closes the detail when several are selected, and opening a step collapses them to it', () => {
    install();
    state().openDiagramStep('s1', 'annotate');
    expect(state().diagramDetail).toBe('annotate');
    state().pressDiagramStep('s2', cmd);
    expect(state().diagramDetail).toBeNull();
    expect(selected().ids).toEqual(['s1', 's2']);
    state().openDiagramStep('s2', 'pose');
    expect(state().diagramDetail).toBe('pose');
    expect(selected()).toEqual({ ids: ['s2'], primary: 's2', anchor: 's2' });
  });

  it('collapses several to the primary for the Pages view, by its tab or a part picked on a page', () => {
    install();
    state().pressDiagramStep('s1', plain);
    state().pressDiagramStep('s3', shift);
    state().setDiagramView('pages');
    expect(selected()).toEqual({ ids: ['s3'], primary: 's3', anchor: 's3' });
    state().setDiagramView('steps');
    state().pressDiagramStep('s0', shift);
    state().selectDiagramPagesPart('frame');
    expect(state().diagramView).toBe('pages');
    expect(selected()).toEqual({ ids: ['s0'], primary: 's0', anchor: 's0' });
  });

  it('offers Delete for one selected step or turn, and for several, naming them as several', () => {
    install();
    const inDiagram = () => ({ ...state(), activeEditingContext: 'diagram' as const });
    state().pressDiagramStep('t1', plain);
    expect(hasDeletableDiagramSelection(inDiagram())).toBe(true);
    expect(diagramDeleteTarget(inDiagram())).toBe('step');
    state().pressDiagramStep('s2', cmd);
    expect(hasDeletableDiagramSelection(inDiagram())).toBe(true);
    expect(diagramDeleteTarget(inDiagram())).toBe('steps');
    state().pressDiagramStep('s2', cmd);
    expect(diagramDeleteTarget(inDiagram())).toBe('step');
    // A diagram that opens read-only offers it for none.
    state().pressDiagramStep('s2', cmd);
    useWorkspaceStore.setState({ diagramReadOnly: true });
    expect(hasDeletableDiagramSelection(inDiagram())).toBe(false);
  });
});

describe('the selection through an edit', () => {
  it('keeps the primary and drops the other deleted entries when the primary stays', () => {
    install();
    state().pressDiagramStep('s1', plain);
    state().pressDiagramStep('s3', shift);
    expect(state().deleteDiagramSteps(['s2'])).toBe(true);
    expect(selected()).toEqual({ ids: ['s1', 't1', 's3'], primary: 's3', anchor: 's1' });
  });

  it('selects the entry that took the first deleted one’s place when the primary goes, as for one', () => {
    install();
    state().pressDiagramStep('s1', plain);
    state().pressDiagramStep('s3', shift);
    expect(state().deleteDiagramSteps(selected().ids)).toBe(true);
    expect(undoSteps()).toBe(1);
    expect(lastLabel()).toBe('Delete steps');
    expect(selected()).toEqual({ ids: ['s4'], primary: 's4', anchor: 's4' });
  });

  it('keeps on an undo or a redo the selected entries it restores, and drops those it takes away', () => {
    install();
    state().duplicateDiagramSteps(['s1']);
    const [copy] = selected().ids;
    state().selectDiagramStep('s3');
    state().pressDiagramStep(copy!, cmd);
    state().pressDiagramStep('s5', cmd);
    expect(selected()).toEqual({ ids: [copy, 's3', 's5'], primary: 's5', anchor: 's5' });
    // The copy goes with the undo; the rest stay selected as they were.
    state().undoDiagram();
    expect(selected()).toEqual({ ids: ['s3', 's5'], primary: 's5', anchor: 's5' });
    state().redoDiagram();
    expect(selected()).toEqual({ ids: ['s3', 's5'], primary: 's5', anchor: 's5' });
  });

  it('keeps the selected entries in the diagram’s order through an undo that moves them back', () => {
    install();
    state().pressDiagramStep('s4', plain);
    state().pressDiagramStep('s5', cmd);
    expect(state().moveDiagramSteps(['s4', 's5'], 's0')).toBe(true);
    state().pressDiagramStep('s0', cmd);
    expect(selected()).toEqual({ ids: ['s4', 's5', 's0'], primary: 's0', anchor: 's0' });
    state().undoDiagram();
    expect(order()).toEqual(['s0', 's1', 't1', 's2', 's3', 's4', 's5']);
    expect(selected()).toEqual({ ids: ['s0', 's4', 's5'], primary: 's0', anchor: 's0' });
    // And back again with the redo.
    state().redoDiagram();
    expect(selected().ids).toEqual(['s4', 's5', 's0']);
  });

  it('passes the primary to the last selected entry an undo keeps, and the anchor to the primary', () => {
    install();
    state().duplicateDiagramSteps(['s1']);
    const [copy] = selected().ids;
    state().selectDiagramStep('s3');
    state().pressDiagramStep(copy!, cmd);
    expect(selected()).toEqual({ ids: [copy, 's3'], primary: copy, anchor: copy });
    state().undoDiagram();
    expect(selected()).toEqual({ ids: ['s3'], primary: 's3', anchor: 's3' });
  });

  it('starts a newly installed diagram with nothing selected', () => {
    install();
    state().selectAllDiagramSteps();
    install();
    expect(selected()).toEqual({ ids: [], primary: null, anchor: null });
  });
});

describe('the batch verbs', () => {
  it('move a split selection as one block in one undo step, the moved entries still selected', () => {
    install();
    state().pressDiagramStep('s1', plain);
    state().pressDiagramStep('s4', cmd);
    expect(state().moveDiagramSteps(['s1', 's4'], 's0')).toBe(true);
    expect(order()).toEqual(['s1', 's4', 's0', 't1', 's2', 's3', 's5']);
    expect(undoSteps()).toBe(1);
    expect(lastLabel()).toBe('Move steps');
    expect(selected()).toEqual({ ids: ['s1', 's4'], primary: 's4', anchor: 's4' });
    // Nowhere to go: no undo step.
    expect(state().moveDiagramSteps(['s1', 's4'], 's0')).toBe(false);
    expect(undoSteps()).toBe(1);
    state().undoDiagram();
    expect(order()).toEqual(['s0', 's1', 't1', 's2', 's3', 's4', 's5']);
    expect(selected().ids).toEqual(['s1', 's4']);
  });

  it('nudge each run one place, and move a block to a number, each one undo step', () => {
    install();
    state().pressDiagramStep('s2', plain);
    state().pressDiagramStep('s3', shift);
    expect(state().nudgeDiagramSteps(selected().ids, -1)).toBe(true);
    expect(order()).toEqual(['s0', 's1', 's2', 's3', 't1', 's4', 's5']);
    expect(lastLabel()).toBe('Move steps');
    expect(state().moveDiagramStepsToNumber(selected().ids, 5)).toBe(true);
    expect(order()).toEqual(['s0', 's1', 't1', 's4', 's5', 's2', 's3']);
    expect(undoSteps()).toBe(2);
    expect(selected()).toEqual({ ids: ['s2', 's3'], primary: 's3', anchor: 's2' });
    // At the end already: nothing, and no undo step.
    expect(state().nudgeDiagramSteps(selected().ids, 1)).toBe(false);
    expect(undoSteps()).toBe(2);
  });

  it('select the moved entries when they were not the selection, the one named last the primary', () => {
    install();
    state().selectDiagramStep('s0');
    expect(state().moveDiagramSteps(['s2', 's3'], null)).toBe(true);
    expect(selected()).toEqual({ ids: ['s2', 's3'], primary: 's3', anchor: 's2' });
  });

  it('duplicate the selection in one undo step and select the copies, the primary’s copy the primary', () => {
    install();
    state().pressDiagramStep('s1', plain);
    state().pressDiagramStep('t1', shift);
    state().pressDiagramStep('s4', cmd);
    const copies = state().duplicateDiagramSteps(selected().ids)!;
    expect(copies).toHaveLength(3);
    expect(undoSteps()).toBe(1);
    expect(lastLabel()).toBe('Duplicate steps');
    expect(order()).toEqual([
      's0',
      's1',
      't1',
      copies[0],
      copies[1],
      's2',
      's3',
      's4',
      copies[2],
      's5',
    ]);
    expect(selected()).toEqual({ ids: copies, primary: copies[2], anchor: copies[2] });
    expect(state().diagram!.steps.find((entry) => entry.id === copies[1])).toMatchObject(TURN);
    state().undoDiagram();
    expect(order()).toEqual(['s0', 's1', 't1', 's2', 's3', 's4', 's5']);
    expect(selected()).toEqual({ ids: [], primary: null, anchor: null });
  });

  it('duplicate no lone turn, the copy of what is copied then the primary', () => {
    install();
    state().pressDiagramStep('s3', plain);
    state().pressDiagramStep('t1', cmd);
    expect(selected()).toEqual({ ids: ['t1', 's3'], primary: 't1', anchor: 't1' });
    const copies = state().duplicateDiagramSteps(selected().ids)!;
    expect(copies).toHaveLength(1);
    expect(order()).toEqual(['s0', 's1', 't1', 's2', 's3', copies[0], 's4', 's5']);
    expect(selected()).toEqual({ ids: copies, primary: copies[0], anchor: copies[0] });
    // A turn alone copies nothing, and adds no undo step.
    expect(state().duplicateDiagramSteps(['t1'])).toBeNull();
    expect(undoSteps()).toBe(1);
  });

  it('refuse to duplicate a newer build’s step, adding no undo step', () => {
    const document = install();
    const locked = {
      ...document,
      steps: document.steps.map((entry) =>
        entry.id === 's2' ? { ...entry, unknown: { id: 's2', hologram: true } } : entry
      ),
    };
    state().installDiagram({ document: locked, readOnly: false, raw: {} });
    expect(state().duplicateDiagramSteps(['s1', 's2'])).toBeNull();
    expect(undoSteps()).toBe(0);
  });

  it('reset the layout of the selected steps alone, in one undo step', () => {
    install();
    expect(state().resetDiagramStepPlaces(['s1', 's3'])).toBe(true);
    expect(undoSteps()).toBe(1);
    expect(lastLabel()).toBe('Reset layout');
    const placeOf = (id: string) => stepById(state().diagram!, id)!.place;
    expect(placeOf('s1')).toBeUndefined();
    expect(placeOf('s3')).toBeUndefined();
    expect(placeOf('s2')).toEqual(PLACE);
    expect(state().resetDiagramStepPlaces(['s1', 's3'])).toBe(false);
    expect(state().resetDiagramStepPlaces([])).toBe(false);
    expect(undoSteps()).toBe(1);
  });
});

describe('where an add lands with several selected (D7)', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4" viewBox="0 0 4 4"/>';
  const picture = (id: string) => ({
    id,
    kind: 'svg' as const,
    svg,
    widthPx: 4,
    heightPx: 4,
    bytes: svg.length,
  });

  it('puts Add step and a turn after the last selected entry, whichever is the primary, and selects it alone', () => {
    install();
    state().pressDiagramStep('s3', plain);
    state().pressDiagramStep('s1', cmd);
    expect(diagramAddAnchor(state())).toEqual({ stepId: 's3', fills: false });
    const step = state().addDiagramStep()!;
    expect(order()).toEqual(['s0', 's1', 't1', 's2', 's3', step, 's4', 's5']);
    expect(selected()).toEqual({ ids: [step], primary: step, anchor: step });
    state().pressDiagramStep('t1', plain);
    state().pressDiagramStep('s0', cmd);
    const turn = state().insertDiagramTurn(TURN)!;
    expect(order().slice(0, 4)).toEqual(['s0', 's1', 't1', turn]);
    expect(selected().ids).toEqual([turn]);
  });

  it('puts one picture after the last of them rather than into it, where one selected empty step takes it (D2)', () => {
    install();
    const empty = state().insertDiagramStep('s3', 'after')!;
    expect(diagramAddAnchor(state())).toEqual({ stepId: empty, fills: true });
    state().pressDiagramStep('s2', shift);
    expect(selected().ids).toEqual(['s2', 's3', empty]);
    const added = state().addDiagramPictures([picture('asset-a')])!;
    expect(added.filled).toBe(false);
    expect(order().slice(4, 7)).toEqual(['s3', empty, added.stepIds[0]]);
    expect(selected().ids).toEqual(added.stepIds);
    state().selectDiagramStep(empty);
    expect(state().addDiagramPictures([picture('asset-b')])).toEqual({
      stepIds: [empty],
      filled: true,
    });
  });
});

describe('page breaks through the store (D5)', () => {
  const breaks = () =>
    stepsOf(state().diagram!)
      .filter((step) => step.breakBefore)
      .map((step) => step.id);

  it('hands a deleted step’s break to the next step that remains, in the delete’s one undo step', () => {
    install(['s2']);
    expect(state().deleteDiagramSteps(['s2'])).toBe(true);
    expect(breaks()).toEqual(['s3']);
    expect(undoSteps()).toBe(1);
    state().undoDiagram();
    expect(breaks()).toEqual(['s2']);
  });

  it('keeps a break at its place through a move of its step, one or several', () => {
    install(['s2']);
    expect(state().moveDiagramStep('s2', 6)).toBe(true);
    expect(breaks()).toEqual(['s3']);
    install(['s2']);
    expect(state().moveDiagramSteps(['s0', 's2'], null)).toBe(true);
    expect(breaks()).toEqual(['s3']);
  });

  it('moves a page’s first step off its start on one step’s Move Earlier, as a nudge of it does', () => {
    // `s0 s1 t1 s2 | s3 s4 s5`: s3 starts a page.
    install(['s3']);
    expect(state().moveDiagramStep('s3', 3)).toBe(true);
    expect(order()).toEqual(['s0', 's1', 't1', 's3', 's2', 's4', 's5']);
    expect(breaks()).toEqual(['s4']);
    install(['s3']);
    expect(state().nudgeDiagramSteps(['s3'], -1)).toBe(true);
    expect(order()).toEqual(['s0', 's1', 't1', 's3', 's2', 's4', 's5']);
    expect(breaks()).toEqual(['s4']);
  });
});
