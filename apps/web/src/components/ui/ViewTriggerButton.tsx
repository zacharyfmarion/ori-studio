/**
 * The touch layout's View or Settings pill, opening the pane it names as a
 * `ViewSheet`.
 *
 * It wears the pill look the other touch pills share (`canvas-pill`), so it
 * reads as one of them in the canvas's lane; in a panel's toolbar it sits in
 * the row as the toolbar's own buttons do (`inToolbar`).
 */
import type { RefObject } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { Button } from './Button';
import styles from './ViewTriggerButton.module.css';

export function ViewTriggerButton({
  label,
  open,
  sheetId,
  onOpen,
  triggerRef,
  inToolbar = false,
}: {
  label: string;
  open: boolean;
  /** The sheet's id, which `aria-controls` points at. */
  sheetId: string;
  onOpen: () => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
  /** Seated in a panel's toolbar rather than floating over the canvas. */
  inToolbar?: boolean;
}) {
  return (
    <Button
      ref={triggerRef}
      size="md"
      variant="secondary"
      className={`canvas-pill ${styles.trigger}`}
      data-in-toolbar={inToolbar || undefined}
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
