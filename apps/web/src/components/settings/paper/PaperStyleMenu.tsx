import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Copy, Download, Ellipsis, Pencil, Trash2 } from 'lucide-react';
import type { PaperPresetRow } from '../../../lib/paperPresetRows';
import { MenuContent, MenuItem, MenuItemIcon, MenuItemLabel } from '../../ui/Menu';
import { MenuIconButton } from '../../ui/MenuIconButton';

/** What can be done to a style, behind a ⋯. A built-in can only be copied, or written to a file. */
export function PaperStyleMenu({
  row,
  name,
  onRename,
  onDuplicate,
  onExport,
  onDelete,
  onOpenChange,
}: {
  row: PaperPresetRow;
  name: string;
  /** Left out where the name is a field already. */
  onRename?: () => void;
  onDuplicate: () => void;
  /** Left out beside an Export… of its own. */
  onExport?: () => void;
  onDelete: () => void;
  onOpenChange?: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const own = row.builtIn === null;
  /**
   * What to do as the menu shuts. It gives the keyboard back to its button then, which would take
   * it from a name's field opened any sooner.
   */
  const next = useRef<(() => void) | null>(null);
  return (
    <DropdownMenu.Root modal={false} onOpenChange={onOpenChange}>
      <MenuIconButton
        size="sm"
        variant="default"
        label={t('dialogs:settings.paper.styles.more', 'More for {{name}}', { name })}
        icon={<Ellipsis size={16} />}
      />
      <MenuContent
        align="end"
        sideOffset={4}
        onCloseAutoFocus={() => {
          const action = next.current;
          next.current = null;
          action?.();
        }}
      >
        {own && onRename && (
          <MenuItem
            onSelect={() => {
              next.current = onRename;
            }}
          >
            <MenuItemIcon>
              <Pencil size={14} />
            </MenuItemIcon>
            <MenuItemLabel>{t('dialogs:settings.paper.styles.rename', 'Rename')}</MenuItemLabel>
          </MenuItem>
        )}
        <MenuItem
          onSelect={() => {
            next.current = onDuplicate;
          }}
        >
          <MenuItemIcon>
            <Copy size={14} />
          </MenuItemIcon>
          <MenuItemLabel>{t('dialogs:settings.paper.styles.duplicate', 'Duplicate')}</MenuItemLabel>
        </MenuItem>
        {onExport && (
          <MenuItem onSelect={onExport}>
            <MenuItemIcon>
              <Download size={14} />
            </MenuItemIcon>
            <MenuItemLabel>{t('dialogs:settings.paper.presets.export', 'Export…')}</MenuItemLabel>
          </MenuItem>
        )}
        {own && (
          <MenuItem
            data-danger=""
            onSelect={() => {
              next.current = onDelete;
            }}
          >
            <MenuItemIcon>
              <Trash2 size={14} />
            </MenuItemIcon>
            <MenuItemLabel>{t('dialogs:settings.paper.presets.delete', 'Delete')}</MenuItemLabel>
          </MenuItem>
        )}
      </MenuContent>
    </DropdownMenu.Root>
  );
}
