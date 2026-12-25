import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { KnownDiagramAnnotation } from '../document/diagramDocument';
import { stepsIn } from '../document/diagramSteps.fixtures';
import { annotationActionEdit, nodeActionEdit, nudgePathNodeEdit } from './annotationActions';
import { ARROW_BEND } from './annotationModel';
import { applyAnnotationEdit } from './applyAnnotationEdit';

const tracked = vi.hoisted(() => ({
  trackDiagramArrowShaped: vi.fn(),
  trackDiagramAnnotationFlipped: vi.fn(),
  trackDiagramEnlargementChanged: vi.fn(),
  trackDiagramMarksActedOn: vi.fn(),
}));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  ...tracked,
}));

/**
 * The one binding every surface makes the catalog's edits through: one undo
 * step each, and `diagram arrow shaped` counted once — when an arc becomes a
 * path — whichever surface or gesture did it.
 */
const state = () => useWorkspaceStore.getState();
const annotations = () => stepsIn(state().diagram!)[0]!.annotations as KnownDiagramAnnotation[];

function stepWith(list: KnownDiagramAnnotation[]): string {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300"/>';
  state().addDiagramPictures([
    { id: 'asset-1', kind: 'svg', svg, widthPx: 400, heightPx: 300, bytes: svg.length },
  ]);
  const stepId = state().diagramSelectedStepId!;
  state().editDiagramAnnotations(stepId, 'Add annotation', () => list);
  return stepId;
}

beforeEach(() => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  tracked.trackDiagramArrowShaped.mockClear();
  tracked.trackDiagramAnnotationFlipped.mockClear();
  tracked.trackDiagramEnlargementChanged.mockClear();
  tracked.trackDiagramMarksActedOn.mockClear();
});

describe('applyAnnotationEdit', () => {
  it('counts a deleted enlarge area as an enlargement changed, and never a deleted oval, rectangle or x-ray (Revision 3)', () => {
    const stepId = stepWith([
      { id: 'o', kind: 'oval', from: [0.5, 0.5], to: [0.5, 0.5], size: [0.3, 0.2] },
      { id: 'r', kind: 'rectangle', from: [0.4, 0.4], to: [0.4, 0.4], size: [0.2, 0.2], angle: 30 },
      { id: 'x', kind: 'x-ray', from: [0.6, 0.4], to: [0.6, 0.4], radius: 0.1, depth: 2 },
      { id: 'z', kind: 'zoom', from: [0.3, 0.3], to: [0.3, 0.3], size: [0.2, 0.2] },
    ]);
    expect(applyAnnotationEdit(state(), stepId, annotationActionEdit('delete', ['o']))).toBe(true);
    expect(applyAnnotationEdit(state(), stepId, annotationActionEdit('delete', ['r']))).toBe(true);
    expect(applyAnnotationEdit(state(), stepId, annotationActionEdit('delete', ['x']))).toBe(true);
    expect(tracked.trackDiagramEnlargementChanged).not.toHaveBeenCalled();
    expect(applyAnnotationEdit(state(), stepId, annotationActionEdit('delete', ['z']))).toBe(true);
    expect(tracked.trackDiagramEnlargementChanged.mock.calls).toEqual([['area', 'deleted']]);
    expect(annotations()).toEqual([]);
  });

  it('counts each flip that turns a mark over, by its kind as the events spell it and the way it went', () => {
    const stepId = stepWith([
      {
        id: 's',
        kind: 'white-arrow',
        from: [0.2, 0.5],
        to: [0.6, 0.4],
        path: [{ at: [0.2, 0.5] }, { at: [0.6, 0.4] }],
        width: 'narrow',
        tail: 'square',
        fill: 'black',
      },
      { id: 'l', kind: 'valley-line', from: [0.2, 0.7], to: [0.6, 0.7] },
    ]);
    const past = state().diagramHistory.past.length;
    expect(applyAnnotationEdit(state(), stepId, annotationActionEdit('flip-vertical', ['s']))).toBe(
      true
    );
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Flip vertical');
    // A level line turned over top to bottom is itself: nothing changed, nothing counted.
    expect(applyAnnotationEdit(state(), stepId, annotationActionEdit('flip-vertical', ['l']))).toBe(
      false
    );
    expect(tracked.trackDiagramAnnotationFlipped.mock.calls).toEqual([['solid_arrow', 'vertical']]);
  });

  it('counts an arc shaped once, by the gesture that shaped it, and never the edits after', () => {
    const stepId = stepWith([
      { id: 'm', kind: 'mountain-arrow', from: [0.2, 0.5], to: [0.6, 0.5], bend: ARROW_BEND },
    ]);
    const past = state().diagramHistory.past.length;
    expect(applyAnnotationEdit(state(), stepId, nudgePathNodeEdit('m', 1, [0.01, 0]))).toBe(true);
    expect(annotations()[0]!.path).toHaveLength(2);
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    expect(tracked.trackDiagramArrowShaped.mock.calls).toEqual([['mountain_arrow', 'nudge']]);
    applyAnnotationEdit(state(), stepId, nodeActionEdit('add-node', 'm', { node: 0 }));
    expect(annotations()[0]!.path).toHaveLength(3);
    expect(tracked.trackDiagramArrowShaped).toHaveBeenCalledOnce();
  });

  it('counts a fold-and-unfold arrow shaped once, by the gesture and the half it touched, and again after a Reset', () => {
    const unfold: KnownDiagramAnnotation = {
      id: 'u',
      kind: 'fold-unfold-arrow',
      from: [0.2, 0.3],
      to: [0.6, 0.3],
      bend: ARROW_BEND,
    };
    const stepId = stepWith([unfold]);
    // The outgoing half first: both halves are written, and the arrow counted as shaped there.
    applyAnnotationEdit(state(), stepId, nudgePathNodeEdit('u', 0, [0.01, 0]));
    expect(annotations()[0]!.back).toBeDefined();
    expect(tracked.trackDiagramArrowShaped.mock.calls).toEqual([
      ['fold_unfold_arrow', 'nudge', 'out'],
    ]);
    // Then a node on the return (the third: tail, tip, the return's end): shaped already.
    applyAnnotationEdit(state(), stepId, nudgePathNodeEdit('u', 2, [0, 0.01]));
    expect(tracked.trackDiagramArrowShaped).toHaveBeenCalledOnce();
    applyAnnotationEdit(
      state(),
      stepId,
      annotationActionEdit('reset-path', ['u'], { frame: { width: 1, height: 1 } })
    );
    expect(annotations()[0]!.back).toBeUndefined();
    // The return first, after a Reset; the tip moved counts as the outgoing half's.
    applyAnnotationEdit(state(), stepId, nodeActionEdit('add-node', 'u', { node: 1 }));
    applyAnnotationEdit(
      state(),
      stepId,
      annotationActionEdit('reset-path', ['u'], { frame: { width: 1, height: 1 } })
    );
    applyAnnotationEdit(state(), stepId, nudgePathNodeEdit('u', 1, [0, 0.01]));
    expect(tracked.trackDiagramArrowShaped.mock.calls).toEqual([
      ['fold_unfold_arrow', 'nudge', 'out'],
      ['fold_unfold_arrow', 'add_node', 'return'],
      ['fold_unfold_arrow', 'nudge', 'out'],
    ]);
  });

  it('counts an arc shaped again after a Reset, and not the Reset', () => {
    const stepId = stepWith([
      { id: 'f', kind: 'fold-unfold-arrow', from: [0.2, 0.5], to: [0.6, 0.5], bend: 0.5 },
    ]);
    applyAnnotationEdit(state(), stepId, nodeActionEdit('corner-node', 'f', { node: 1 }));
    applyAnnotationEdit(state(), stepId, annotationActionEdit('reset-path', ['f']));
    expect(annotations()[0]!.path).toBeUndefined();
    applyAnnotationEdit(state(), stepId, nodeActionEdit('add-node', 'f', { node: 0 }));
    expect(tracked.trackDiagramArrowShaped.mock.calls).toEqual([
      ['fold_unfold_arrow', 'node_type', 'out'],
      ['fold_unfold_arrow', 'add_node', 'out'],
    ]);
  });

  it('counts a white arrow shaped once it is no longer the straight one it was laid as, and again after a Reset', () => {
    const straight = [
      { at: [0.2, 0.5] as [number, number] },
      { at: [0.6, 0.5] as [number, number] },
    ];
    const stepId = stepWith([
      {
        id: 'w',
        kind: 'white-arrow',
        from: [0.2, 0.5],
        to: [0.6, 0.5],
        path: straight,
        width: 'regular',
        tail: 'pointed',
      },
    ]);
    applyAnnotationEdit(state(), stepId, nodeActionEdit('add-node', 'w', { node: 0 }));
    expect(annotations()[0]!.path).toHaveLength(3);
    applyAnnotationEdit(state(), stepId, nudgePathNodeEdit('w', 1, [0, 0.05]));
    expect(tracked.trackDiagramArrowShaped.mock.calls).toEqual([['white_arrow', 'add_node']]);
    applyAnnotationEdit(state(), stepId, annotationActionEdit('reset-path', ['w']));
    expect(annotations()[0]!.path).toEqual(straight);
    // Its tip moved: a straight arrow between other ends, not shaped.
    applyAnnotationEdit(state(), stepId, nudgePathNodeEdit('w', 1, [0, 0.05]));
    expect(annotations()[0]!.path).toHaveLength(2);
    expect(tracked.trackDiagramArrowShaped).toHaveBeenCalledOnce();
    applyAnnotationEdit(state(), stepId, nodeActionEdit('add-node', 'w', { node: 0 }));
    expect(tracked.trackDiagramArrowShaped.mock.calls).toEqual([
      ['white_arrow', 'add_node'],
      ['white_arrow', 'add_node'],
    ]);
  });

  it('counts nothing for an edit that changed nothing, deleted the arrow, or was not a shaping one', () => {
    const stepId = stepWith([
      { id: 'v', kind: 'valley-arrow', from: [0.2, 0.5], to: [0.6, 0.5], bend: ARROW_BEND },
    ]);
    // A 60° arc has no node between its ends to make a corner of.
    expect(
      applyAnnotationEdit(state(), stepId, nodeActionEdit('corner-node', 'v', { node: 0 }))
    ).toBe(false);
    applyAnnotationEdit(state(), stepId, annotationActionEdit('flip-arc', ['v']));
    expect(annotations()[0]!.bend).toBeCloseTo(-ARROW_BEND, 12);
    // Its last node out of two: the arrow goes, unshaped.
    applyAnnotationEdit(state(), stepId, nodeActionEdit('delete-node', 'v', { node: 1 }));
    expect(annotations()).toHaveLength(0);
    expect(tracked.trackDiagramArrowShaped).not.toHaveBeenCalled();
  });

  it('selects the node the edit names, on the arrow selected', () => {
    const stepId = stepWith([
      { id: 'v', kind: 'valley-arrow', from: [0.2, 0.5], to: [0.6, 0.5], bend: ARROW_BEND },
    ]);
    state().selectDiagramAnnotation('v');
    applyAnnotationEdit(state(), stepId, nodeActionEdit('add-node', 'v', { node: 0 }));
    expect(state().diagramSelectedPathNode).toEqual({ annotationId: 'v', node: 1, nodes: 3 });
  });

  it('counts a verb on several marks once, for how many it took and where it was done, and none of it as one mark’s', () => {
    const stepId = stepWith([
      { id: 'v', kind: 'valley-arrow', from: [0.2, 0.5], to: [0.6, 0.5], bend: 0.2 },
      { id: 'm', kind: 'mountain-arrow', from: [0.2, 0.7], to: [0.6, 0.7], bend: 0.2 },
      { id: 'l', kind: 'valley-line', from: [0.1, 0.2], to: [0.5, 0.3] },
    ]);
    const apply = (edit: Parameters<typeof applyAnnotationEdit>[2], via?: 'pane') =>
      applyAnnotationEdit(state(), stepId, edit, via ? { via } : {});
    expect(apply(annotationActionEdit('flip-vertical', ['v', 'm', 'l']), 'pane')).toBe(true);
    expect(apply(annotationActionEdit('flip-arc', ['v', 'm']))).toBe(true);
    expect(apply(annotationActionEdit('delete', ['v', 'l']))).toBe(true);
    expect(tracked.trackDiagramMarksActedOn.mock.calls).toEqual([
      ['flip', 3, 'pane'],
      ['flip_arc', 2, 'keys'],
      ['delete', 2, 'keys'],
    ]);
    expect(tracked.trackDiagramAnnotationFlipped).not.toHaveBeenCalled();
    // One mark is one mark's: nothing here.
    expect(apply(annotationActionEdit('delete', ['m']))).toBe(true);
    expect(tracked.trackDiagramMarksActedOn).toHaveBeenCalledTimes(3);
    expect(annotations()).toEqual([]);
  });
});
