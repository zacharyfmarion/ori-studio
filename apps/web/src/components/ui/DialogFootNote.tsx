import type { ReactNode } from 'react';
import { CircleAlert, Info } from 'lucide-react';
import styles from './DialogFootNote.module.css';

/**
 * A line at the start of a dialog's foot, beside its buttons (`ModalFrame`'s
 * `footer`).
 *
 * `danger` says why the button just pressed could not do it: announced at
 * once, and never cut short. `info` is something to know before pressing it:
 * one quiet line, cut short where there is no room, with all of it as its
 * title.
 *
 * `layout` is the dialog's own: `narrow` gives the note a line to itself, over
 * the buttons, as a finger's screen always does.
 */
export function DialogFootNote({
  layout,
  ...note
}: { layout: 'wide' | 'narrow' } & (
  | { tone: 'danger'; children: ReactNode; /** A second sentence, quieter. */ detail?: string }
  | { tone: 'info'; text: string; onHover?: (over: boolean) => void }
)) {
  if (note.tone === 'danger') {
    return (
      <p className={styles.note} data-layout={layout} role="alert">
        <CircleAlert size={14} className={styles.icon} aria-hidden="true" />
        <span>
          {note.children}
          {note.detail && <span className={styles.detail}> {note.detail}</span>}
        </span>
      </p>
    );
  }
  const { text, onHover } = note;
  return (
    <p
      className={styles.note}
      data-tone="info"
      data-layout={layout}
      role="status"
      title={text}
      onPointerEnter={() => onHover?.(true)}
      onPointerLeave={() => onHover?.(false)}
    >
      <Info size={14} className={styles.icon} data-tone="info" aria-hidden="true" />
      <span className={styles.text}>{text}</span>
    </p>
  );
}
