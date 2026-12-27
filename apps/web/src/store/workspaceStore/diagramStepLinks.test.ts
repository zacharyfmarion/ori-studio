import { beforeEach, describe, expect, it } from 'vitest';
import {
  createDiagram,
  createStep,
  stepById,
  type DiagramStep,
  type KnownDiagramAnnotation,
} from '../../diagram/document/diagramDocument';
import { readDiagram, writeDiagram } from '../../diagram/document/diagramFile';
import { linkedTextOf, stepOrder, stepsWithBrokenLinks } from '../../diagram/stepLinks/stepLinks';
import { plainText } from '../../diagram/stepLinks/stepLinkText';
import { finished, typed } from '../../diagram/stepLinks/stepLinkTyping';
import { useWorkspaceStore } from '../workspaceStore';

/**
 * Linked step numbers through the store: whatever changes the diagram's order,
 * its words follow in the same undo step.
 */
const state = () => useWorkspaceStore.getState();
const diagram = () => state().diagram!;
const step = (id: string) => stepById(diagram(), id)!;
const text = (id = 's10') => step(id).text;
const callouts = (id = 's10') =>
  (step(id).annotations as KnownDiagramAnnotation[]).map((mark) => mark.text);

const written = (words: string, alone = false) => {
  const context = { order: stepOrder(diagram()), alone };
  const { linked, unfinished } = typed(plainText(''), words, words.length, null, context);
  return finished(linked, unfinished, context);
};

const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300"/>';
const picture = (id: string) => ({
  id,
  kind: 'svg' as const,
  svg: SVG,
  widthPx: 400,
  heightPx: 300,
  bytes: SVG.length,
});

beforeEach(() => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  const steps = Array.from({ length: 12 }, (_step, index): DiagramStep => ({
    ...createStep(),
    id: `s${index + 1}`,
  }));
  state().installDiagram({
    document: { ...createDiagram({ title: 'Crane' }), steps },
    readOnly: false,
    raw: {},
  });
  // A picture, for a mark to stand on.
  state().setDiagramStepPicture('s10', picture('asset-1'));
  state().setDiagramStepPicture('s11', picture('asset-2'));
  const linked = written('Repeat steps 6-9 behind');
  state().setDiagramStepText('s10', linked.text, { links: linked.links });
  const words = written('6-9', true);
  state().editDiagramAnnotations(
    's10',
    'Add annotation',
    () => [{ id: 'c1', kind: 'callout', from: [0.3, 0.3], to: [0.6, 0.2], text: words.text }],
    { links: { c1: words } }
  );
  entries = state().diagramHistory.past.length;
});

/** The undo steps it took to set the diagram up. */
let entries = 0;

/** A step added after `id`. */
const add = (id: string) => {
  state().selectDiagramStep(id);
  state().addDiagramStep();
};

/** The callout of step 10 copied, or cut. */
const takeCallout = (take: 'copySelection' | 'cutSelection') => {
  useWorkspaceStore.setState({ activePanelId: 'diagram' });
  state().openDiagramStep('s10', 'annotate');
  state().selectDiagramAnnotation('c1');
  state()[take]();
};

const both = (range: string, id = 's10') => {
  expect(text(id)).toBe(`Repeat steps ${range} behind`);
  expect(callouts(id)).toEqual([range]);
};

describe('linked step numbers in the store', () => {
  it('follow a step added, in its undo step', () => {
    both('6-9');
    add('s2');
    both('7-10');
    expect(state().diagramHistory.past).toHaveLength(entries + 1);
    state().undoDiagram();
    both('6-9');
    state().redoDiagram();
    both('7-10');
  });

  it('follow steps deleted, moved, duplicated and made a turn', () => {
    state().deleteDiagramSteps(['s1', 's7']);
    both('5-7');
    state().undoDiagram();
    state().moveDiagramSteps(['s9'], 's1');
    both('7-9');
    state().undoDiagram();
    state().nudgeDiagramSteps(['s9'], 1);
    both('6-8');
    state().undoDiagram();
    state().moveDiagramStepsToNumber(['s12'], 7);
    both('6-10');
    state().undoDiagram();
    state().duplicateDiagramStep('s8');
    both('6-10');
    state().undoDiagram();
    state().makeDiagramStepTurn('s3', { kind: 'turn-over', axis: 'vertical' });
    both('5-8');
  });

  it('follow pictures added', () => {
    state().selectDiagramStep('s4');
    state().addDiagramPictures([picture('a'), picture('b')]);
    both('8-11');
  });

  it('are linked in a step’s copy, and in a callout pasted on another step', () => {
    const [copy] = state().duplicateDiagramSteps(['s10'])!;
    takeCallout('copySelection');
    state().openDiagramStep('s11', 'annotate');
    void state().pasteClipboard();
    expect(callouts('s11')).toEqual(['6-9']);
    add('s1');
    both('7-10', copy);
    expect(callouts('s11')).toEqual(['7-10']);
  });

  it.each([
    ['a step was added', () => add('s1'), '7-10'],
    ['the last of them was dragged away', () => state().moveDiagramSteps(['s9'], 's1'), '7-9'],
    ['the last of them was deleted', () => state().deleteDiagramSteps(['s9']), '6-8'],
    ['all of them were', () => state().deleteDiagramSteps(['s6', 's7', 's8', 's9']), '?'],
  ])('stand as the steps do in a callout copied or cut, and pasted once %s', (_when, edit, now) => {
    for (const take of ['copySelection', 'cutSelection'] as const) {
      takeCallout(take);
      edit();
      state().openDiagramStep('s11', 'annotate');
      void state().pasteClipboard();
      expect(callouts('s11')).toEqual([now]);
      expect(stepsWithBrokenLinks(diagram()).has('s11')).toBe(now === '?');
      while (state().diagramHistory.past.length > entries) state().undoDiagram();
    }
  });

  it('stay lost in a callout cut and put back', () => {
    state().deleteDiagramSteps(['s6', 's7', 's8', 's9']);
    takeCallout('cutSelection');
    void state().pasteClipboard();
    both('?');
    state().setDiagramStepText('s10', '');
    expect([...stepsWithBrokenLinks(diagram())]).toEqual(['s10']);
  });

  it('are plain in a callout pasted into another diagram', () => {
    takeCallout('copySelection');
    state().installDiagram(
      readDiagram(
        writeDiagram({
          ...createDiagram({ title: 'Other' }),
          steps: [{ ...createStep(), id: 'other' }],
        })
      )!
    );
    state().setDiagramStepPicture('other', picture('asset-3'));
    useWorkspaceStore.setState({ activePanelId: 'diagram' });
    state().openDiagramStep('other', 'annotate');
    void state().pasteClipboard();
    expect(callouts('other')).toEqual(['6-9']);
    expect(diagram().stepLinks).toBeUndefined();
  });

  it('leave the diagram as it is where the step or the mark they were typed in is gone', () => {
    const linked = written('See step 3 ');
    const mark = written('3', true);
    const was = diagram();
    expect(state().setDiagramStepText('gone', linked.text, { links: linked.links })).toBe(false);
    expect(
      state().editDiagramAnnotations('s10', 'Edit label', (list) => list, { links: { gone: mark } })
    ).toBe(false);
    expect(diagram()).toBe(was);
    expect(state().diagramHistory.past).toHaveLength(entries);
  });

  it('are one undo step with the typing of a sitting, and unlinking is one of its own', () => {
    const linked = written('See step 3 ');
    state().setDiagramStepText('s1', 'See step 3', { session: 901, links: [] });
    state().setDiagramStepText('s1', linked.text, { session: 901, links: linked.links });
    expect(state().diagramHistory.past).toHaveLength(entries + 1);
    const again = { session: 902, links: linked.links };
    expect(state().setDiagramStepText('s1', linked.text, again)).toBe(false);
    expect(state().setDiagramStepText('s1', linked.text, { session: 902, links: [] })).toBe(true);
    expect(linkedTextOf(diagram(), 's1', text('s1')).links).toEqual([]);
    expect(state().setDiagramStepText('s1', linked.text, { session: 903, links: [] })).toBe(false);
    state().undoDiagram();
    expect(linkedTextOf(diagram(), 's1', text('s1')).links).toHaveLength(1);
  });
});
