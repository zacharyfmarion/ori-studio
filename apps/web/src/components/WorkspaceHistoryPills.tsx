import { handleMenuAction } from '../commands/menuActions';
import { useCanvasHistoryPills } from '../hooks/useCanvasHistoryPills';
import { CanvasHistoryPills } from './CanvasHistoryPills';

/**
 * The shell's {@link CanvasHistoryPills}: the active workspace's own history.
 *
 * Dispatched through `handleMenuAction`, which is the analytics chokepoint — so
 * these are captured already and must not also `track()` (see docs/analytics.md).
 * It is also what keeps one implementation behind the menu item, the keyboard
 * chord and this button.
 */
export function WorkspaceHistoryPills() {
  const { actions } = useCanvasHistoryPills();
  if (!actions) return null;

  return (
    <CanvasHistoryPills
      undo={{
        label: actions.undo.label,
        enabled: actions.undo.enabled,
        run: () => void handleMenuAction('edit.undo'),
      }}
      redo={{
        label: actions.redo.label,
        enabled: actions.redo.enabled,
        run: () => void handleMenuAction('edit.redo'),
      }}
    />
  );
}
