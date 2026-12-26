import type { ReactNode } from 'react';
import styles from './ExportFoot.module.css';

/**
 * The foot of an export's page: what it has to say, and its buttons. On a phone
 * the note has a line of its own over them, whatever it says, so they stay in
 * place.
 */
export function ExportFoot({ note, children }: { note: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.foot}>
      <div className={styles.note}>{note}</div>
      {children}
    </div>
  );
}
