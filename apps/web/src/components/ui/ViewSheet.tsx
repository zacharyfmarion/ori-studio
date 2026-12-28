/**
 * The touch layout's sheet for a View or Settings pane, in from the right. The
 * chrome only — the dialog, its backdrop, the header and the body.
 *
 * Mount it to open it. Where it renders is the caller's: a sheet left where its
 * pill is would take the pill lane's `pointer-events: none` and its place under
 * the modal tier. The shell puts its own in the sheet layer (`SheetLayer`), a
 * dialog in the dialog's layer (`useFloatingLayer`). So is Escape
 * (`useSheetEscape`).
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { IconButton } from './IconButton';
import styles from './ViewSheet.module.css';

export function ViewSheet({
  sheetId,
  title,
  closeLabel,
  close,
  tabs,
  children,
}: {
  /** DOM id the trigger points `aria-controls` at, and this dialog wears. */
  sheetId: string;
  title: string;
  closeLabel: string;
  close: () => void;
  /** The switch between the sheet's panes, when it has more than one: it takes the title's place. */
  tabs?: ReactNode;
  children: ReactNode;
}) {
  // Focus the dialog itself rather than the first control in it, so a screen
  // reader announces what just opened before reading its contents.
  const sheetRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    sheetRef.current?.focus();
  }, []);

  return (
    <div
      id={sheetId}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className={styles.backdrop}
      /*
        `click`, not `pointerdown`.

        Dismissing on `pointerdown` unmounts this backdrop inside the same
        commit, and the browser then retargets the rest of the gesture to
        whatever is newly under the finger — so the tap that dismissed the
        sheet also pressed the control behind it. Measured on an iPad: a
        backdrop tap over the tool rail closed the drawer *and* switched the
        active tool to Eraser, which leaves the next canvas tap deleting a
        crease the user never aimed at. `preventDefault()` here does not help;
        it suppresses the compatibility *mouse* events, not `click`.

        `click` fires only after the whole press/release has resolved against
        this element, so there is nothing left to retarget. It is also
        reliable under touch, which is the objection that pushed the first
        version onto a pointer event — that objection applies to `mousedown`,
        which the other modals in this repo use and which Safari does suppress.
      */
      onClick={close}
    >
      <div
        ref={sheetRef}
        role="document"
        tabIndex={-1}
        className={styles.sheet}
        /* Clicks inside the sheet are not a dismissal. */
        onClick={(event) => event.stopPropagation()}
      >
        <header className={styles.header}>
          {tabs ?? <span className={styles.title}>{title}</span>}
          <IconButton size="sm" aria-label={closeLabel} onClick={close}>
            <X size={15} />
          </IconButton>
        </header>
        <div className={styles.body}>{children}</div>
      </div>
    </div>
  );
}
