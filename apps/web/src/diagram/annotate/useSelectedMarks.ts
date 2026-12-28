import { useMemo } from 'react';
import { listSelectionOf } from '../../lib/listSelection';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { marksSelected } from '../../store/workspaceStore/diagramState';
import type { DiagramStep, KnownDiagramAnnotation } from '../document/diagramDocument';
import { useBoxedMarks } from './boxedMarks';

const NO_MARKS: readonly KnownDiagramAnnotation[] = [];

/**
 * What is selected in Annotate, by id: the marks, or an enlarged step's frame
 * (`ZOOM_FRAME_ID`), alone. While a box is dragged on the canvas, what it would
 * leave selected (`boxedMarks.ts`), so the Layers pane keeps up with it.
 */
export function useSelectedMarkIds(): readonly string[] {
  const primary = useWorkspaceStore((state) => state.diagramSelectedAnnotationId);
  const selected = useWorkspaceStore((state) => state.diagramSelectedAnnotationIds);
  const boxed = useBoxedMarks();
  const ids = useMemo(() => listSelectionOf(primary, selected, null).ids, [primary, selected]);
  return boxed ?? ids;
}

/** The marks of `step` that `ids` selects, in the order they were drawn: those this build reads, never the frame. */
export function useSelectedMarks(
  step: DiagramStep | null,
  ids: readonly string[]
): readonly KnownDiagramAnnotation[] {
  return useMemo(
    () => (step ? marksSelected(step.annotations, ids.at(-1) ?? null, ids) : NO_MARKS),
    [step, ids]
  );
}
