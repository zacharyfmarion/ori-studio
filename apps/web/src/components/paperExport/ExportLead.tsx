import type { ReactNode } from 'react';
import styles from './ExportLead.module.css';

/** What a tab of an export window writes, in a line over its options. */
export function ExportLead({ children }: { children: ReactNode }) {
  return <p className={styles.lead}>{children}</p>;
}
