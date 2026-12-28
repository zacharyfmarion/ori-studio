import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EDIT_PATH } from '../../diagram/annotate/annotateTools';
import type {
  DiagramAnnotation,
  KnownDiagramAnnotation,
} from '../../diagram/document/diagramDocument';
import { stepsIn } from '../../diagram/document/diagramSteps.fixtures';
import { ZOOM_FRAME_ID } from '../../diagram/zoom/zoomModel';
import { useWorkspaceStore } from '../workspaceStore';
import { diagramDeleteTarget, selectedDiagramAnnotations } from './diagramState';

/**
 * Several of a step's marks selected at once in Annotate
 * (`implementation-plans/diagram-annotate-multi-select.md`, D1 and D5): how
 * the canvas and the Layers list change the selection, the enlarged step's
 * frame, which is selected alone, how it follows an edit, an undo and
 * another step, and when Layers stays in front of nothing selected.
 */

const state = () => useWorkspaceStore.getState();

/** What is selected: the marks, in the step's order, the primary and the anchor. */
const selected = () => ({
  ids: state().diagramSelectedAnnotationIds,
  primary: state().diagramSelectedAnnotationId,
  anchor: state().diagramAnnotationAnchorId,
});
const NOTHING = { ids: [], primary: null };

const line = (id: string, y: number): KnownDiagramAnnotation => ({
  id,
  kind: 'valley-line',
  from: [0.1, y],
  to: [0.9, y],
});
/** Four lines, and one kind from a newer version, which this one can neither draw nor select. */
const MARKS: readonly DiagramAnnotation[] = [
  line('a', 0.1),
  line('b', 0.2),
  { id: 'newer', unknown: { kind: 'sparkle' } } as DiagramAnnotation,
  line('c', 0.3),
  line('d', 0.4),
];

const plain = { toggle: false, range: false };
const cmd = { toggle: true, range: false };
const shift = { toggle: false, range: true };
const cmdShift = { toggle: true, range: true };

const picture = (id: string) => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="3" viewBox="0 0 4 3"/>';
  return { id, kind: 'svg' as const, svg, widthPx: 4, heightPx: 3, bytes: svg.length };
};

let stepId = '';
let otherStepId = '';

/** Two steps with pictures, the first open in Annotate with {@link MARKS} on it; `enlarged` gives it a frame. */
function annotating(enlarged = false): void {
  [stepId, otherStepId] = state().addDiagramPictures([picture('asset-1'), picture('asset-2')])!
    .stepIds as [string, string];
  const frame = { centre: [0.5, 0.4] as [number, number], radius: 0.2 };
  useWorkspaceStore.setState({
    activePanelId: 'diagram',
    diagram: {
      ...state().diagram!,
      steps: state().diagram!.steps.map((entry) =>
        entry.id === stepId
          ? {
              ...entry,
              annotations: MARKS,
              ...(enlarged ? { zoom: { from: 'area', shape: 'circle' as const, frame } } : {}),
            }
          : entry
      ),
    } as never,
  });
  state().openDiagramStep(stepId, 'annotate');
}

const remaining = () =>
  stepsIn(state().diagram!)
    .find(({ id }) => id === stepId)!
    .annotations.map(({ id }) => id);

const remove = (...ids: string[]) =>
  state().editDiagramAnnotations(stepId, 'Delete', (marks) =>
    marks.filter(({ id }) => !ids.includes(id))
  );

beforeEach(() => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('on the canvas', () => {
  it('selects one alone, adds and takes away others, and selects what a box touched, in the step’s order', () => {
    annotating();
    state().selectDiagramAnnotation('c');
    expect(selected()).toEqual({ ids: ['c'], primary: 'c', anchor: 'c' });
    state().toggleDiagramAnnotation('a');
    expect(selected()).toEqual({ ids: ['a', 'c'], primary: 'a', anchor: 'a' });
    state().toggleDiagramAnnotation('a');
    expect(selected()).toEqual({ ids: ['c'], primary: 'c', anchor: 'a' });
    state().toggleDiagramAnnotation('c');
    expect(selected()).toMatchObject(NOTHING);
    state().selectDiagramAnnotations(['d', 'b', 'newer', 'gone']);
    expect(selected()).toEqual({ ids: ['b', 'd'], primary: 'd', anchor: 'd' });
    state().selectDiagramAnnotations([]);
    expect(selected()).toMatchObject(NOTHING);
    // A mark this version cannot read is never selected.
    state().toggleDiagramAnnotation('newer');
    expect(selected()).toMatchObject(NOTHING);
  });

  it('keeps its array while it selects the same', () => {
    annotating();
    state().selectDiagramAnnotations(['a', 'b']);
    const held = state().diagramSelectedAnnotationIds;
    state().selectDiagramAnnotations(['b', 'a']);
    expect(state().diagramSelectedAnnotationIds).toBe(held);
    state().editDiagramAnnotations(stepId, 'Move', (marks) =>
      marks.map((mark) => ({ ...mark, from: [0.2, mark.from[1]] }))
    );
    expect(state().diagramSelectedAnnotationIds).toBe(held);
  });

  it('selects every mark there is with Select All, Select in hand to move them, and none where there is none', () => {
    annotating();
    state().setDiagramAnnotateTool('circle');
    state().selectAllDiagramAnnotations();
    expect(selected()).toEqual({ ids: ['a', 'b', 'c', 'd'], primary: 'd', anchor: 'a' });
    expect(state().diagramAnnotateTool).toBeNull();
    remove('a', 'b', 'c', 'd');
    state().setDiagramAnnotateTool('circle');
    state().selectAllDiagramAnnotations();
    expect(selected()).toMatchObject(NOTHING);
    expect(state().diagramAnnotateTool).toBe('circle');
  });
});

describe('in the Layers list', () => {
  it('takes a plain press alone, Cmd to add or take away, Shift for a range, and both to add one', () => {
    annotating();
    state().pressDiagramLayer('b', plain);
    state().pressDiagramLayer('d', shift);
    expect(selected()).toEqual({ ids: ['b', 'c', 'd'], primary: 'd', anchor: 'b' });
    state().pressDiagramLayer('c', cmd);
    expect(selected()).toEqual({ ids: ['b', 'd'], primary: 'd', anchor: 'c' });
    state().pressDiagramLayer('a', cmdShift);
    expect(selected()).toEqual({ ids: ['a', 'b', 'c', 'd'], primary: 'a', anchor: 'c' });
    // Alone, one of several: it stays, and the rest go.
    state().pressDiagramLayer('b', plain);
    expect(selected()).toEqual({ ids: ['b'], primary: 'b', anchor: 'b' });
    // The only one selected, pressed again, is let go.
    state().pressDiagramLayer('b', plain);
    expect(selected()).toMatchObject(NOTHING);
  });
});

describe('an enlarged step’s frame', () => {
  it('is selected alone: a mark added to it takes its place, by any press', () => {
    annotating(true);
    for (const press of [plain, cmd, shift, cmdShift]) {
      state().selectDiagramAnnotations(['a', 'b']);
      state().pressDiagramLayer(ZOOM_FRAME_ID, press);
      expect(selected()).toEqual({
        ids: [ZOOM_FRAME_ID],
        primary: ZOOM_FRAME_ID,
        anchor: ZOOM_FRAME_ID,
      });
      state().pressDiagramLayer('b', press);
      expect(selected()).toMatchObject({ ids: ['b'], primary: 'b' });
    }
    state().toggleDiagramAnnotation(ZOOM_FRAME_ID);
    expect(selected().ids).toEqual([ZOOM_FRAME_ID]);
    state().toggleDiagramAnnotation('a');
    expect(selected()).toEqual({ ids: ['a'], primary: 'a', anchor: 'a' });
    // Neither a box nor Select All takes it with the marks.
    state().selectDiagramAnnotations([ZOOM_FRAME_ID, 'a', 'c']);
    expect(selected().ids).toEqual(['a', 'c']);
    state().selectAllDiagramAnnotations();
    expect(selected().ids).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('what several selected put down', () => {
  it('is Edit Path, which shapes one arrow: taken in hand, it keeps the last one pressed', () => {
    annotating();
    state().editDiagramAnnotations(stepId, 'Arrows', (marks) =>
      marks.map((mark) => ({ ...mark, kind: 'valley-arrow', bend: 0.2 }))
    );
    state().selectDiagramAnnotation('a');
    state().toggleDiagramAnnotation('c');
    state().setDiagramAnnotateTool(EDIT_PATH);
    expect(selected()).toEqual({ ids: ['c'], primary: 'c', anchor: 'c' });
    expect(state().diagramAnnotateTool).toBe(EDIT_PATH);
    state().toggleDiagramAnnotation('b');
    expect(selected().ids).toEqual(['b', 'c']);
    expect(state().diagramAnnotateTool).toBeNull();
  });

  it('is an anchor pick, which anchors one area', () => {
    annotating();
    state().editDiagramAnnotations(stepId, 'Area', (marks) => [
      ...marks,
      { id: 'area', kind: 'zoom', from: [0.5, 0.4], to: [0.5, 0.4], radius: 0.1 },
    ]);
    state().selectDiagramAnnotation('area');
    state().setDiagramAnchorPick({ stepId, target: 'area' });
    expect(state().diagramAnchorPick).not.toBeNull();
    state().toggleDiagramAnnotation('a');
    expect(state().diagramAnchorPick).toBeNull();
  });
});

describe('after an edit', () => {
  it('keeps those still there; the primary gone, the last still selected takes its place', () => {
    annotating();
    state().selectDiagramAnnotations(['a', 'b', 'd']);
    remove('d');
    expect(selected()).toEqual({ ids: ['a', 'b'], primary: 'b', anchor: 'b' });
    // Another mark deleted: nothing of the selection changes.
    const held = state().diagramSelectedAnnotationIds;
    remove('c');
    expect(state().diagramSelectedAnnotationIds).toBe(held);
    expect(remaining()).toEqual(['a', 'b', 'newer']);
  });

  it('selects what it says: one, several, or none', () => {
    annotating();
    const again = (marks: readonly KnownDiagramAnnotation[]) => [...marks];
    const move = (marks: readonly KnownDiagramAnnotation[]) =>
      marks.map(
        (mark) => ({ ...mark, from: [mark.from[0] + 0.01, 0.5] }) as KnownDiagramAnnotation
      );
    state().editDiagramAnnotations(stepId, 'Move', move, { select: ['c', 'a'] });
    expect(selected()).toEqual({ ids: ['a', 'c'], primary: 'c', anchor: 'c' });
    state().editDiagramAnnotations(stepId, 'Move', move, { select: 'b' });
    expect(selected()).toEqual({ ids: ['b'], primary: 'b', anchor: 'b' });
    state().editDiagramAnnotations(stepId, 'Move', move, { select: null });
    expect(selected()).toMatchObject(NOTHING);
    // One that changes nothing selects nothing either.
    state().editDiagramAnnotations(stepId, 'Again', again, { select: 'b' });
    expect(remaining()).toEqual(['a', 'b', 'newer', 'c', 'd']);
  });

  it('follows an undo and a redo as far as the marks do', () => {
    annotating();
    state().editDiagramAnnotations(stepId, 'Add', (marks) => [...marks, line('e', 0.5)], {
      select: 'e',
    });
    state().toggleDiagramAnnotation('b');
    expect(selected().ids).toEqual(['b', 'e']);
    void state().undo();
    expect(selected()).toMatchObject({ ids: ['b'], primary: 'b' });
    void state().redo();
    expect(selected()).toMatchObject({ ids: ['b'], primary: 'b' });
  });

  it('selects nothing on another step, nor back on the first', () => {
    annotating();
    state().selectDiagramAnnotations(['a', 'b']);
    state().openDiagramStep(otherStepId, 'annotate');
    expect(selected()).toMatchObject(NOTHING);
    state().openDiagramStep(stepId, 'annotate');
    expect(selected()).toMatchObject(NOTHING);
  });
});

describe('Layers kept in front with nothing selected (D5)', () => {
  const kept = () => state().diagramKeepsLayers;

  it('once every mark selected is deleted, whether one or several, until anything is selected or the canvas lets go', () => {
    annotating();
    state().selectDiagramAnnotations(['a', 'b']);
    remove('a');
    expect(kept()).toBe(false);
    remove('b');
    expect(kept()).toBe(true);
    // Edits after it leave it so: a mark deleted by its row's own bin.
    remove('c');
    expect(kept()).toBe(true);
    state().selectDiagramAnnotation('d');
    expect(kept()).toBe(false);
    remove('d');
    expect(kept()).toBe(true);
    state().selectDiagramAnnotation(null);
    expect(kept()).toBe(false);
  });

  it('once a row is let go in the list, and not for a press on the canvas or an undo', () => {
    annotating();
    state().pressDiagramLayer('a', plain);
    state().pressDiagramLayer('a', plain);
    expect(kept()).toBe(true);
    state().pressDiagramLayer('a', cmd);
    expect(kept()).toBe(false);
    state().pressDiagramLayer('a', cmd);
    expect(selected()).toMatchObject(NOTHING);
    expect(kept()).toBe(true);
    state().toggleDiagramAnnotation('a');
    state().toggleDiagramAnnotation('a');
    expect(selected()).toMatchObject(NOTHING);
    expect(kept()).toBe(false);
    state().editDiagramAnnotations(stepId, 'Add', (marks) => [...marks, line('e', 0.5)], {
      select: 'e',
    });
    void state().undo();
    expect(selected()).toMatchObject(NOTHING);
    expect(kept()).toBe(false);
  });

  it('never past the step it was deleted on, nor out of Annotate and back', () => {
    annotating();
    state().selectDiagramAnnotation('a');
    remove('a');
    expect(kept()).toBe(true);
    state().openDiagramStep(stepId, 'pose');
    state().openDiagramStep(stepId, 'annotate');
    expect(kept()).toBe(false);
    state().selectDiagramAnnotation('b');
    remove('b');
    state().openDiagramStep(otherStepId, 'annotate');
    expect(kept()).toBe(false);
  });

  it('never for a selection the edit replaces, nor for one there was none of', () => {
    annotating();
    remove('a');
    expect(kept()).toBe(false);
    state().selectDiagramAnnotation('b');
    state().editDiagramAnnotations(
      stepId,
      'Swap',
      (marks) => marks.filter(({ id }) => id !== 'b'),
      {
        select: 'c',
      }
    );
    expect(selected().ids).toEqual(['c']);
    expect(kept()).toBe(false);
  });
});

describe('the readers of it', () => {
  it('give Delete all of them, and take a primary set without its set as that one alone', () => {
    annotating();
    state().selectDiagramAnnotations(['b', 'd']);
    expect(selectedDiagramAnnotations(state()).map(({ id }) => id)).toEqual(['b', 'd']);
    expect(diagramDeleteTarget(state())).toBe('annotations');
    useWorkspaceStore.setState({ diagramSelectedAnnotationId: 'c' });
    expect(selectedDiagramAnnotations(state()).map(({ id }) => id)).toEqual(['c']);
    expect(diagramDeleteTarget(state())).toBe('annotation');
    state().toggleDiagramAnnotation('a');
    expect(selected().ids).toEqual(['a', 'c']);
  });
});
