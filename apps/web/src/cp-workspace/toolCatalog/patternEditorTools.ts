import { FOLD_WITH_LAYER_ORDER_SHORTCUT_ID } from '../../keyboard/shortcuts';
import type { OristudioCpActionId } from '../../lib/oristudioCpActions';

/**
 * What only the Edit workspace can do. Everything else is offered, a tool with a
 * key and no button included.
 */
const ONLY_IN_EDIT: ReadonlySet<OristudioCpActionId> = new Set<OristudioCpActionId>([
  // They make canvas objects and pins, which Edit keeps beside the pattern and not in it.
  'cp.action.text',
  'cp.action.check-suppression-region-create',
  'cp.action.vertex-pin',
  // They fold the pattern, or act on a folded figure, on Edit's canvas.
  'cp.action.fold',
  'cp.action.folding-estimate',
  FOLD_WITH_LAYER_ORDER_SHORTCUT_ID,
  'cp.action.change-standard-face',
]);

/**
 * Does the crease pattern editor, the one over the Diagram, have this tool? Its
 * tool lists, its keys and its menu commands all ask here, so that no key takes
 * in hand a tool that no list shows.
 */
export function offersInPatternEditor(id: OristudioCpActionId): boolean {
  return !ONLY_IN_EDIT.has(id);
}
