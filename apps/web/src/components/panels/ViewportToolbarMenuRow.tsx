import { Check } from 'lucide-react';
import { MenuCheckboxItem, MenuItem, MenuItemIcon, MenuItemLabel } from '../ui/Menu';
import type { ViewportToolbarAction } from './viewportToolbarLayout';

/**
 * One of the viewport toolbar's controls as a menu row: in the touch `⋯` menu,
 * where the bar's controls collapse, and on a pointer device in the layers
 * menu and the `⋯` menus a surface builds from the bar's actions (Fold's 3D
 * view menu, and its header's when the header is narrow). One row for all of
 * them, so a layer toggle looks and behaves the same whichever it is in.
 *
 * A mode is a checkbox row and a verb a plain one; see
 * {@link ViewportToolbarAction} for why an action is never both.
 *
 * Either carries its action's `title` as its tooltip, as a right-click menu's
 * rows carry their hints (`ContextMenu`), so a control says on hover in a menu
 * what its button says on the bar. Only a title of its own: one that repeats
 * the label is noise beside the label itself. A disabled row keeps its title
 * too, as `ContextMenu`'s do, but it does not show: `Menu`'s stylesheet takes
 * a disabled row out of hit testing (`pointer-events: none`).
 */
export function ViewportToolbarMenuRow({
  action,
  onOpenDialog,
}: {
  action: ViewportToolbarAction;
  /** Told before the select runs, so the close that follows keeps its hands off focus. */
  onOpenDialog?: () => void;
}) {
  const title = action.title && action.title !== action.label ? action.title : undefined;
  if (action.checked === undefined) {
    return (
      <MenuItem
        disabled={action.disabled}
        title={title}
        onSelect={() => {
          if (action.opensDialog) onOpenDialog?.();
          action.onSelect();
        }}
      >
        <MenuItemIcon>{action.icon}</MenuItemIcon>
        <MenuItemLabel>{action.label}</MenuItemLabel>
      </MenuItem>
    );
  }

  return (
    <MenuCheckboxItem
      checked={action.checked}
      disabled={action.disabled}
      title={title}
      // A verb closes the menu; a mode does not. Radix closes on select unless
      // the event is canceled, and the modes here arrive in runs — the packing
      // pane has twelve layer toggles, and closing after each one would cost
      // twelve reopenings to set three of them.
      onSelect={(event) => {
        event.preventDefault();
        action.onSelect();
      }}
    >
      {/* A tick while on and nothing while off, as `ContextMenu` draws a checked
          item. The mode's own icon in the off slot read as a mark of its own. */}
      <MenuItemIcon>{action.checked && <Check size={12} />}</MenuItemIcon>
      <MenuItemLabel>{action.label}</MenuItemLabel>
    </MenuCheckboxItem>
  );
}
