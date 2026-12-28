import type { WorkspaceState } from '../../store/workspaceStore/types';

/**
 * Whether the canvas that is up can be Edit's: over the Diagram it is another
 * editor's. Whatever of Edit's lands late, a fold or a check, asks this before it
 * reads or moves the view, which there is one of.
 */
export function canvasShowsEdit({
  activeEditingContext,
}: Pick<WorkspaceState, 'activeEditingContext'>): boolean {
  return activeEditingContext !== 'diagram';
}
