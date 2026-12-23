import { beforeEach, describe, expect, it } from 'vitest';
import {
  createDiagram,
  createStep,
  createTurn,
  insertSteps,
  stepById,
  stepHasContent,
  type DiagramEntry,
  type DiagramStep,
} from '../../diagram/document/diagramDocument';
import { cpStep } from '../../diagram/document/diagramSteps.fixtures';
import { useWorkspaceStore } from '../workspaceStore';
import { diagramAddAnchor, listedSteps, shownExtraStep } from './diagramState';

/**
 * The extra step: the empty one the Steps view ends in, after a diagram's own
 * steps, there to be filled (`implementation-plans/diagram-always-empty-step.md`).
 * When it shows, what makes it a step of the diagram, what an undo leaves, and
 * what never takes it in.
 */

const state = () => useWorkspaceStore.getState();
const order = () => state().diagram?.steps.map((entry) => entry.id) ?? [];
const past = () => state().diagramHistory.past;
/** The extra step's id while it shows, or null. */
const shown = () => shownExtraStep(state())?.id ?? null;
const selected = () => ({
  ids: state().diagramSelectedStepIds,
  primary: state().diagramSelectedStepId,
});

const TURN = { kind: 'turn-over', axis: 'vertical' } as const;
const plain = { toggle: false, range: false };

/** `steps` as a file opened: no history, nothing selected. */
function install(
  steps: DiagramEntry[] = [cpStep('s1'), cpStep('s2')],
  readOnly = false
): DiagramEntry[] {
  const document = insertSteps(createDiagram({ title: 'Crane' }), steps, 0);
  state().installDiagram({ document, readOnly, raw: {} });
  return steps;
}

beforeEach(() => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});

describe('when the extra step shows', () => {
  it('is there after the last step, or turn', () => {
    install();
    expect(stepHasContent(state().diagramExtraStep)).toBe(false);
    expect(shown()).toBe(state().diagramExtraStep.id);
    expect(listedSteps(state()).map((step) => step.id)).toEqual(['s1', 's2', shown()]);
    install([cpStep('s1'), createTurn(TURN, () => 't1')]);
    expect(shown()).toBe(state().diagramExtraStep.id);
  });

  it('is not there before a step is, nor to be selected: that is the empty state', () => {
    for (const start of [() => undefined, () => void install([])]) {
      start();
      expect(shown()).toBeNull();
      expect(listedSteps(state())).toEqual([]);
      state().selectDiagramStep(state().diagramExtraStep.id);
      expect(selected()).toEqual({ ids: [], primary: null });
      expect(state().openDiagramPatternPicker(state().diagramExtraStep.id)).toBe(false);
    }
  });

  it('goes with the last step deleted, and lets go of the selection', () => {
    install([cpStep('s1')]);
    state().selectDiagramStep(shown());
    state().deleteDiagramSteps(['s1']);
    expect(shown()).toBeNull();
    expect(selected()).toEqual({ ids: [], primary: null });
  });

  it('is not after a step that is empty already, and is once that has something', () => {
    install([cpStep('s1'), createStep(() => 's2')]);
    expect(shown()).toBeNull();
    expect(listedSteps(state()).map((step) => step.id)).toEqual(['s1', 's2']);
    state().setDiagramStepText('s2', 'Unfold.');
    expect(shown()).toBe(state().diagramExtraStep.id);
  });

  it('is not on a diagram that cannot change, in the detail, or on the pages', () => {
    install(undefined, true);
    expect(shown()).toBeNull();
    install();
    state().openDiagramStep('s1');
    expect(shown()).toBeNull();
    state().closeDiagramStep();
    expect(shown()).not.toBeNull();
    state().setDiagramView('pages');
    expect(shown()).toBeNull();
  });

  it('is no part of the diagram: selecting it makes no step, and no unsaved work', () => {
    install();
    state().selectDiagramStep(shown());
    expect(selected()).toEqual({ ids: [shown()], primary: shown() });
    expect(order()).toEqual(['s1', 's2']);
    expect(past()).toHaveLength(0);
    expect(state().dirty).toBe(false);
  });
});

describe('what makes it a step', () => {
  it('its first words do, under its own id, in one undo step with the rest of the sitting', () => {
    install();
    const id = shown()!;
    state().selectDiagramStep(id);
    expect(state().setDiagramStepText(id, 'Fold', { session: 1 })).toBe(true);
    expect(state().setDiagramStepText(id, 'Fold in half.', { session: 1 })).toBe(true);
    expect(order()).toEqual(['s1', 's2', id]);
    expect(stepById(state().diagram!, id)!.text).toBe('Fold in half.');
    expect(past().map((entry) => entry.label)).toEqual(['Add step']);
    expect(selected().primary).toBe(id);
    expect(state().dirty).toBe(true);
    // And there is another after it.
    expect(shown()).not.toBeNull();
    expect(shown()).not.toBe(id);
  });

  it('whitespace does not, nor words meant for a diagram since replaced, nor on one that cannot change', () => {
    install();
    expect(state().setDiagramStepText(shown()!, ' \n')).toBe(false);
    expect(state().setDiagramStepText(shown()!, 'Late', { loadId: -1 })).toBe(false);
    expect(past()).toHaveLength(0);
    install(undefined, true);
    expect(state().setDiagramStepText(state().diagramExtraStep.id, 'Fold')).toBe(false);
    expect(state().placeDiagramExtraStep()).toBeNull();
    expect(order()).toEqual(['s1', 's2']);
  });

  it('is put in as it is for a way in that fills a step, the selection left alone', () => {
    install();
    state().selectDiagramStep('s1');
    const id = shown()!;
    expect(state().placeDiagramExtraStep()).toBe(id);
    expect(order()).toEqual(['s1', 's2', id]);
    expect(selected().primary).toBe('s1');
    // It is empty there, so there is no other after it.
    expect(shown()).toBeNull();
  });

  it('becomes a turn at the end, with nothing to ask, and stands after it', async () => {
    install();
    const id = shown()!;
    const turn = await state().confirmMakeDiagramStepTurn(id, TURN);
    expect(order()).toEqual(['s1', 's2', turn]);
    expect(selected().primary).toBe(turn);
    expect(past().map((entry) => entry.label)).toEqual(['Add turn']);
    expect(shown()).toBe(id);
  });

  it('starts enlarged after an enlarged step, as Add step’s does', () => {
    const zoom: DiagramStep['zoom'] = {
      from: 'area',
      shape: 'circle',
      frame: { centre: [0.5, 0.5], radius: 0.2 },
    };
    const enlarged = { ...cpStep('s2'), zoom };
    install([cpStep('s1'), enlarged]);
    const added = state().addDiagramStep()!;
    const seeded = stepById(state().diagram!, added)!.zoom;
    expect(seeded).toMatchObject({ from: 'area', shape: 'circle' });
    install([cpStep('s1'), enlarged]);
    const id = shown()!;
    // It says so beforehand, one object for as long as the diagram is as it is.
    expect(shownExtraStep(state())!.zoom).toEqual(seeded);
    expect(shownExtraStep(state())).toBe(shownExtraStep(state()));
    expect(state().diagramExtraStep.zoom).toBeUndefined();
    state().setDiagramStepText(id, 'Fold.');
    expect(stepById(state().diagram!, id)!.zoom).toEqual(seeded);
    // And the next one, after a step no longer enlarged, does not.
    state().unenlargeDiagramStep(id);
    expect(shownExtraStep(state())!.zoom).toBeUndefined();
  });

  it('is where an add goes when it is selected: the end', () => {
    install();
    state().selectDiagramStep(shown());
    expect(diagramAddAnchor(state())).toEqual({ stepId: null, fills: true });
    const added = state().addDiagramStep()!;
    expect(order()).toEqual(['s1', 's2', added]);
    expect(selected().primary).toBe(added);
  });
});

describe('an undo and a redo', () => {
  it('give it back under its id, still selected with its picker open, and make it a step again', () => {
    install();
    const id = shown()!;
    state().openDiagramPatternPicker(id);
    state().setDiagramStepText(id, 'Fold in half.');
    const after = shown();
    state().undoDiagram();
    expect(order()).toEqual(['s1', 's2']);
    expect(shown()).toBe(id);
    expect(state().diagramExtraStep.text).toBe('');
    expect(selected()).toEqual({ ids: [id], primary: id });
    expect(state().diagramPatternPicker).toBe(id);
    state().redoDiagram();
    expect(order()).toEqual(['s1', 's2', id]);
    expect(selected()).toEqual({ ids: [id], primary: id });
    // One id is never two steps.
    expect([id, after]).not.toContain(shown());
  });

  it('take back a step that is not selected without moving the selection', () => {
    install();
    const id = shown()!;
    state().setDiagramStepText(id, 'Fold in half.');
    const after = shown();
    state().selectDiagramStep('s1');
    state().undoDiagram();
    expect(shown()).toBe(after);
    expect(selected().primary).toBe('s1');
    state().redoDiagram();
    expect(order()).toEqual(['s1', 's2', id]);
  });

  it('close a detail open on the step they take back', () => {
    install();
    const added = state().addDiagramStep()!;
    state().openDiagramStep(added);
    state().undoDiagram();
    expect(state().diagramDetail).toBeNull();
    expect(selected().primary).toBe(added);
    expect(shown()).toBe(added);
  });

  it('leave nothing selected where they leave no step: the first one taken back', () => {
    const first = state().addDiagramStep()!;
    state().undoDiagram();
    expect(order()).toEqual([]);
    expect(shown()).toBeNull();
    expect(selected()).toEqual({ ids: [], primary: null });
    state().redoDiagram();
    expect(order()).toEqual([first]);
  });

  it('let go of it where the restored diagram ends in an empty step', () => {
    install([cpStep('s1')]);
    const empty = state().addDiagramStep()!;
    state().setDiagramStepText(empty, 'Unfold.');
    state().selectDiagramStep(shown());
    state().undoDiagram();
    expect(shown()).toBeNull();
    expect(selected()).toEqual({ ids: [], primary: null });
  });
});

describe('what it is never part of', () => {
  it('a selection of several: only a plain press selects it, and alone', () => {
    install();
    const id = shown()!;
    state().pressDiagramStep('s1', plain);
    state().pressDiagramStep(id, { toggle: true, range: false });
    state().pressDiagramStep(id, { toggle: false, range: true });
    expect(selected()).toEqual({ ids: ['s1'], primary: 's1' });
    state().pressDiagramStep(id, plain);
    expect(selected()).toEqual({ ids: [id], primary: id });
    // Nor does a Cmd or a Shift press from it take it along.
    state().pressDiagramStep('s2', { toggle: true, range: false });
    expect(selected()).toEqual({ ids: ['s2'], primary: 's2' });
    state().pressDiagramStep(id, plain);
    state().pressDiagramStep('s1', { toggle: false, range: true });
    expect(selected()).toEqual({ ids: ['s1'], primary: 's1' });
  });

  it('Select All, or a selection grown with the keys', () => {
    install();
    const id = shown()!;
    state().selectAllDiagramSteps();
    expect(selected().ids).toEqual(['s1', 's2']);
    state().selectDiagramStep('s2');
    state().extendDiagramSelection('later');
    expect(selected().ids).toEqual(['s2']);
    state().selectDiagramStep(id);
    state().extendDiagramSelection('later');
    expect(selected().ids).toEqual([id]);
    state().extendDiagramSelection('earlier');
    expect(selected().ids).toEqual(['s2']);
  });

  it('the batch verbs and the detail', () => {
    install();
    const id = shown()!;
    state().selectDiagramStep(id);
    expect(state().openDiagramStep(id)).toBe(false);
    expect(state().deleteDiagramSteps([id])).toBe(false);
    expect(state().duplicateDiagramSteps([id])).toBeNull();
    expect(state().moveDiagramSteps([id], 's1')).toBe(false);
    expect(order()).toEqual(['s1', 's2']);
    expect(past()).toHaveLength(0);
    expect(selected().primary).toBe(id);
  });

  it('the pages, which let it go: there is no card of it on them', () => {
    install();
    state().selectDiagramStep(shown());
    state().setDiagramView('pages');
    expect(selected()).toEqual({ ids: [], primary: null });
  });

  it('another diagram, which has one of its own', () => {
    install();
    const id = shown()!;
    state().selectDiagramStep(id);
    install([cpStep('other')]);
    expect(shown()).not.toBe(id);
    expect(selected()).toEqual({ ids: [], primary: null });
  });
});
