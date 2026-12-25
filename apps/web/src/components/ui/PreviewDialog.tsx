/**
 * Shared preview/options dialog chrome, used by paper export and step import.
 * Keeps the established modal styles and responsive layout in one place.
 * The legacy global class names stay intact until the shared modal CSS migration.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { IconButton } from './IconButton';
import { isTopmostDialog } from '../../keyboard/shortcutDispatcher';
import { useModalDialog } from './useModalDialog';
import styles from './PreviewDialog.module.css';

/** The inputs Enter commits: the ones typed into, not a switch or a colour swatch. */
const TEXT_ENTRY = new Set(['text', 'number', 'search', 'email', 'url', 'tel', 'password']);

export function PreviewDialog({
  title,
  icon,
  onClose,
  onSubmit,
  busy,
  closeOnBackdrop = true,
  returnFocus,
  onKeyDown,
  preview,
  options,
  footer,
}: {
  title: string;
  icon: ReactNode;
  onClose: () => void;
  /** Enter with the dialog focused, or the primary button: the form's submit. */
  onSubmit: () => void;
  /** A save is in flight: the dialog cannot be closed until it settles. */
  busy: boolean;
  /** Off while a stray press on the page behind would cost the reader something, such as an export under way. */
  closeOnBackdrop?: boolean;
  /** Focus goes back here when the dialog closes, if it is still in the document. */
  returnFocus: HTMLElement | null;
  /**
   * The dialog's own keys: each key pressed while it is on top, before the
   * control it was aimed at. Wherever focus is, since focus can slip to the
   * page (a pressed button that goes) with the dialog still open.
   */
  onKeyDown?: (event: KeyboardEvent) => void;
  preview: ReactNode;
  options: ReactNode;
  footer: ReactNode;
}) {
  const { t } = useTranslation();
  const closeRef = useRef(() => {});
  useEffect(() => {
    closeRef.current = () => {
      if (!busy) onClose();
    };
  });
  // Into the dialog at once, so no key meant for it reaches the view behind
  // while its first preview builds; the caller moves it on from there.
  const { rootRef, documentRef, keepFocus } = useModalDialog(() => closeRef.current(), returnFocus);

  useEffect(() => {
    if (!onKeyDown) return;
    const listen = (event: KeyboardEvent) => {
      if (isTopmostDialog(rootRef.current)) onKeyDown(event);
    };
    window.addEventListener('keydown', listen, true);
    return () => window.removeEventListener('keydown', listen, true);
  }, [onKeyDown, rootRef]);

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-shortcut-barrier=""
      className="simple-modal"
      onMouseDown={closeOnBackdrop ? () => closeRef.current() : undefined}
    >
      <div
        ref={documentRef}
        role="document"
        tabIndex={-1}
        className={`simple-modal__document simple-modal__document--export ${styles.surface}`}
        onMouseDown={(event) => event.stopPropagation()}
        onBlur={keepFocus}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.defaultPrevented) return;
          if (event.target === documentRef.current) {
            event.preventDefault();
            onSubmit();
            return;
          }
          // A field takes Enter as "commit" and lets go of focus (NumberField
          // blurs itself); keep it in the dialog, where the next Enter exports.
          // Not the form's implicit submission: that would save the page before
          // the value just typed has reached it.
          if (event.target instanceof HTMLInputElement && TEXT_ENTRY.has(event.target.type)) {
            event.preventDefault();
            documentRef.current?.focus({ preventScroll: true });
          }
        }}
      >
        <header className="simple-modal__header">
          <span>
            {icon}
            {title}
          </span>
          <IconButton
            size="sm"
            aria-label={t('dialogs:common.closeNamed', 'Close {{name}}', { name: title })}
            disabled={busy}
            onClick={() => closeRef.current()}
          >
            <X size={15} />
          </IconButton>
        </header>
        <form
          className="simple-modal__body export-modal paper-export"
          // A NumberField holds itself to its range, and takes numbers between
          // its steps, which the browser would refuse to submit.
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          {preview}
          <div className="export-modal__controls">{options}</div>
          <footer className="simple-modal__footer">{footer}</footer>
        </form>
      </div>
    </div>
  );
}
