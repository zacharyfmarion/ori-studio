import { trackDiagramMarksSelected } from '../../analytics';
import type { DiagramMarksSelectedVia } from '../../analytics/events';
import { useWorkspaceStore } from '../../store/workspaceStore';

/**
 * Change which marks are selected, by `select`, counting it (`diagram marks
 * selected`) where it makes one, or none, several: once as a set is made, not
 * for each mark added to it after. For every way in: the list, the canvas, a
 * box, Select All.
 */
export function countMarksSelected(via: DiagramMarksSelectedVia, select: () => void): void {
  const count = () => useWorkspaceStore.getState().diagramSelectedAnnotationIds.length;
  const before = count();
  select();
  const now = count();
  if (before < 2 && now > 1) trackDiagramMarksSelected(via, now);
}
