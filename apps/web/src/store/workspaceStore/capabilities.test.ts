import { describe, expect, it } from 'vitest';
import { createCpSuppressionRegion } from '../../cp-workspace/annotations/suppressionRegion';
import {
  cpSolvablePatternCount,
  foldActivePathPlaced,
  foldPageAtCursor,
  hasDeletableDiagramSelection,
  historyCountForContext,
} from './capabilities';
import { initialFoldReaderState } from '../../fold/document/foldReaderState';
import { sequenceOf, step, valleyAt } from '../../fold/document/foldSequence.fixtures';
import { createDiagram, createStep, insertSteps } from '../../diagram/document/diagramDocument';
import { discardDiagramState } from './diagramState';
import type { WorkspaceState } from './types';
import {
  singleBoxPleatDesignTab,
  singleDesignTab,
  type DesignTab,
} from './designTabs';

/**
 * Which history the Edit menu is counting.
 *
 * This used to name the kinds it knew and return 0 for everything else, which
 * *disabled* Undo and Redo for any design kind not on the list — and made the
 * dispatch behind them unreachable, so the bug read as "undo does nothing"
 * rather than as a greyed menu item. It asks the kind now.
 */
describe('historyCountForContext', () => {
  const cp = 4;

  function tabWith(kind: 'treemaker' | 'box-pleat' | 'explori', past: number, future: number): DesignTab {
    const base =
      kind === 'box-pleat'
        ? singleBoxPleatDesignTab({}).designTabs[0]
        : singleDesignTab(kind, 'Untitled').designTabs[0];
    if (base.kind === 'treemaker') {
      return { ...base, treemaker: { ...base.treemaker, historyPast: Array(past).fill('x'), historyFuture: Array(future).fill('x') } };
    }
    if (base.kind === 'box-pleat') {
      return { ...base, boxPleat: { ...base.boxPleat, historyPast: Array(past).fill({}), historyFuture: Array(future).fill({}) } } as DesignTab;
    }
    if (base.kind === 'explori') {
      return { ...base, explori: { ...base.explori, historyPast: Array(past).fill('{}'), historyFuture: Array(future).fill('{}') } };
    }
    return base;
  }

  /** Only the crease-pattern editor has a history among the workspaces. */
  const cpOnly = { cp, diagram: 0, fold: 0 };

  it('asks the active design kind for its own depth', () => {
    expect(historyCountForContext('treemaker-tree', tabWith('treemaker', 3, 1), cpOnly, 'past')).toBe(3);
    expect(historyCountForContext('bp-tree', tabWith('box-pleat', 5, 2), cpOnly, 'past')).toBe(5);
    expect(historyCountForContext('bp-packing', tabWith('box-pleat', 5, 2), cpOnly, 'future')).toBe(2);
    // The one the old switch could not answer, which is the whole point.
    expect(historyCountForContext('explori-tree', tabWith('explori', 7, 0), cpOnly, 'past')).toBe(7);
    expect(historyCountForContext('explori-results', tabWith('explori', 7, 4), cpOnly, 'future')).toBe(4);
  });

  it('lets the crease-pattern editor, the Diagram and Fold answer for themselves', () => {
    // Workspaces rather than design kinds, so none is in the registry.
    const counts = { cp, diagram: 6, fold: 2 };
    expect(historyCountForContext('crease-pattern', tabWith('treemaker', 3, 3), counts, 'past')).toBe(cp);
    expect(historyCountForContext('diagram', tabWith('treemaker', 3, 3), counts, 'past')).toBe(6);
    expect(historyCountForContext('fold', tabWith('treemaker', 3, 3), counts, 'past')).toBe(2);
    // And none answers for another.
    expect(historyCountForContext('crease-pattern', tabWith('treemaker', 3, 3), { cp: 0, diagram: 6, fold: 2 }, 'past')).toBe(0);
    expect(historyCountForContext('fold', tabWith('treemaker', 3, 3), cpOnly, 'past')).toBe(0);
  });

  it('reports zero for read-only/consumer contexts so undo stays inert', () => {
    // Simulate consumes the folded model and has no history of its own; the NUX
    // chooser predates any editable document.
    expect(historyCountForContext('simulate', tabWith('treemaker', 3, 3), cpOnly, 'past')).toBe(0);
    expect(historyCountForContext('design-nux', tabWith('treemaker', 3, 3), cpOnly, 'past')).toBe(0);
  });

  it('reports zero when the tab is of a different kind than the context', () => {
    // A transient state on a tab switch: the context still names the outgoing
    // design's pane. Answering with the *incoming* tab's history would enable
    // undo against a stack that is not there.
    expect(historyCountForContext('bp-tree', tabWith('explori', 9, 9), cpOnly, 'past')).toBe(0);
  });
});

/**
 * Which regions count as a solvable pattern.
 *
 * `cp.exactSolve`'s whole gate hangs off this number, and getting it from the
 * store is the step that turns the menu item from inert to live. It counts
 * *attachments*, not paper squares: an `ExactSolveInput` arrives on the
 * suppression region a detection import places, one per added candidate, and a
 * hand-drawn CP has nothing to solve from until the cold-rebuild tier lands.
 */
describe('cpSolvablePatternCount', () => {
  function stateWith(annotations: unknown[]): WorkspaceState {
    return { oristudioCpAnnotations: annotations } as unknown as WorkspaceState;
  }

  const withSolve = createCpSuppressionRegion({
    center: { x: 0.5, y: 0.5 },
    width: 1,
    height: 1,
    solveInput: { spans: [] },
  });
  const withoutSolve = createCpSuppressionRegion({
    center: { x: 0.5, y: 0.5 },
    width: 1,
    height: 1,
  });

  it('counts only regions carrying a solve input', () => {
    expect(cpSolvablePatternCount(stateWith([]))).toBe(0);
    expect(cpSolvablePatternCount(stateWith([withoutSolve]))).toBe(0);
    expect(cpSolvablePatternCount(stateWith([withSolve]))).toBe(1);
    expect(cpSolvablePatternCount(stateWith([withSolve, withoutSolve, withSolve]))).toBe(2);
  });

  it('ignores annotations of other kinds', () => {
    // A reference image sits beside the region a detection import places, and it
    // is not a pattern. Narrowing by kind first is what keeps it out.
    const image = { kind: 'cpImage', id: 'img', solveInput: { spans: [] } };
    expect(cpSolvablePatternCount(stateWith([image]))).toBe(0);
  });
});

describe('hasDeletableDiagramSelection', () => {
  const step = createStep(() => 'step-1');
  const diagram = insertSteps(createDiagram(), [step], 0);
  const state = (patch: Partial<WorkspaceState>) =>
    ({
      ...discardDiagramState(),
      activeEditingContext: 'diagram',
      diagram,
      diagramSelectedStepId: step.id,
      ...patch,
    }) as WorkspaceState;

  it('holds for a selected step of a diagram this build may change, in the Diagram', () => {
    expect(hasDeletableDiagramSelection(state({}))).toBe(true);
  });

  it('does not hold anywhere else, with nothing selected, or on a read-only diagram', () => {
    expect(hasDeletableDiagramSelection(state({ activeEditingContext: 'crease-pattern' }))).toBe(false);
    expect(hasDeletableDiagramSelection(state({ diagramSelectedStepId: null }))).toBe(false);
    expect(hasDeletableDiagramSelection(state({ diagramSelectedStepId: 'gone' }))).toBe(false);
    expect(hasDeletableDiagramSelection(state({ diagramReadOnly: true }))).toBe(false);
    expect(hasDeletableDiagramSelection(state({ diagram: null }))).toBe(false);
  });
});

/**
 * Export Step opens on the step on screen, or the numbered step before it: a
 * turn takes no number and gets no page, so a turn before the first step has
 * nothing to open on, as the sheet has not.
 */
describe('foldPageAtCursor', () => {
  const document = sequenceOf([
    step('t', null, { kind: 'turn', axis: 'vertical' }),
    step('a', 't', valleyAt(0.5)),
    step('r', 'a', { kind: 'rotate', rotate: { amount: 'quarter', direction: 'cw' } }),
  ]);
  const at = (cursor: string | null) =>
    foldPageAtCursor({
      foldSequences: [{ document, readOnlyRaw: null }],
      foldReader: { ...initialFoldReaderState(document.id), cursor },
    });

  it('is a numbered step at the reader or before it on its path', () => {
    expect(at('a')).toBe(true);
    // A turn after a step: that step's page.
    expect(at('r')).toBe(true);
  });

  it('is none on the sheet, on a turn before the first step, or with no sequence', () => {
    expect(at(null)).toBe(false);
    expect(at('t')).toBe(false);
    expect(foldPageAtCursor({ foldSequences: [], foldReader: null })).toBe(false);
  });
});

/** Whether the active path holds a 3D state, by its document alone: what disables the menu bar's Export FOLD. */
describe('foldActivePathPlaced', () => {
  const raised = { ...valleyAt(0.5), angle: 90 };
  // The sheet's newest child is the raised step; its own newest child folds it flat again.
  const document = sequenceOf([step('a', null, valleyAt(0.25)), step('b', null, raised), step('c', 'b', valleyAt(0.75))]);
  const along = (activeChild: Record<string, string>) =>
    foldActivePathPlaced({
      foldSequences: [{ document, readOnlyRaw: null }],
      foldReader: { ...initialFoldReaderState(document.id), activeChild },
    });

  it('holds while the active path holds a fold that stands, at the reader or after it', () => {
    expect(along({})).toBe(true);
    expect(along({ '': 'b' })).toBe(true);
  });

  it('does not hold on a flat path, for another sequence’s reader, or with no sequence', () => {
    expect(along({ '': 'a' })).toBe(false);
    expect(
      foldActivePathPlaced({ foldSequences: [{ document, readOnlyRaw: null }], foldReader: initialFoldReaderState('other') })
    ).toBe(false);
    expect(foldActivePathPlaced({ foldSequences: [], foldReader: null })).toBe(false);
  });
});
