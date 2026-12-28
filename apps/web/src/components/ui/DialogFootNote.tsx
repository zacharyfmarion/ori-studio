import type { ReactNode } from 'react';
import { CircleAlert, Info } from 'lucide-react';
import { Button } from './Button';
import styles from './DialogFootNote.module.css';

/**
 * A line at the start of a dialog's foot, beside its buttons (`ModalFrame`'s
 * `footer`).
 *
 * `danger` says why the button just pressed could not do it: announced at
 * once, and never cut short. `detail` goes under it and `action`, a way out,
 * after both: the foot stays as high as its buttons, and they stay in place.
 * `info` is something to know before pressing it: one quiet line, cut short
 * where there is no room, with all of it as its title.
 *
 * `layout` is the dialog's own: `narrow` gives the note a line to itself, over
 * the buttons, and its action one under the words, as a finger's screen always
 * does.
 */
export function DialogFootNote({
  layout,
  ...note
}: { layout: 'wide' | 'narrow' } & (
  | {
      tone: 'danger';
      children: ReactNode;
      detail?: string;
      action?: { label: string; run: () => void };
    }
  | { tone: 'info'; text: string; onHover?: (over: boolean) => void }
)) {
  if (note.tone === 'danger') {
    const { detail, action } = note;
    return (
      <p className={styles.note} data-layout={layout} role="alert">
        <CircleAlert size={14} className={styles.icon} aria-hidden="true" />
        <span className={styles.body}>
          <span className={styles.words} data-two-lines={detail ? '' : undefined}>
            {note.children}
            {detail && <span className={styles.detail}> {detail}</span>}
          </span>
          {action && (
            <Button size="sm" className={styles.action} onClick={action.run}>
              {action.label}
            </Button>
          )}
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
