/**
 * The touch layout's View or Settings pill, opening the pane it names as a
 * `ViewSheet`.
 */
import type { RefObject } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { Button } from './Button';

export function ViewTriggerButton({
  label,
  open,
  sheetId,
  onOpen,
  triggerRef,
}: {
  label: string;
  open: boolean;
  /** The sheet's id, which `aria-controls` points at. */
  sheetId: string;
  onOpen: () => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <Button
      ref={triggerRef}
      size="md"
      variant="secondary"
      className="view-drawer__trigger"
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls={sheetId}
      onClick={onOpen}
    >
      <SlidersHorizontal size={15} aria-hidden="true" />
      {label}
    </Button>
  );
}
