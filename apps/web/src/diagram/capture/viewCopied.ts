import type { DiagramViewCopiedRender } from '../../analytics';
import type { DiagramCpRender } from '../document/diagramDocument';

/** How a step given a view shows its paper, as `diagram view copied` names it; null for a way no view is copied in. */
export function viewCopiedRender(render: DiagramCpRender): DiagramViewCopiedRender | null {
  switch (render.mode) {
    case 'folded-3d':
      return 'folded_3d';
    case 'folded-flat':
      return 'folded_flat';
    case 'crease-pattern':
      return 'crease_pattern';
    case 'simulated':
      return 'simulated';
    default:
      return null;
  }
}
