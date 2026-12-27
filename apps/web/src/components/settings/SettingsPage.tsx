import { useId, type ReactNode } from 'react';
import styles from './SettingsPage.module.css';

/** A section of Settings that is a column of groups, scrolling under the window's bar. */
export function SettingsPage({
  wide = false,
  children,
}: {
  /** For a grid of cards rather than rows to read. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={styles.page}>
      <div className={styles.column} data-wide={wide || undefined}>
        {children}
      </div>
    </div>
  );
}

/** Settings that belong together, under their heading. */
export function SettingsGroup({
  title,
  children,
  'data-testid': testId,
}: {
  title: string;
  children: ReactNode;
  'data-testid'?: string;
}) {
  const titleId = useId();
  return (
    <section className={styles.group} aria-labelledby={titleId} data-testid={testId}>
      <h2 className={styles.title} id={titleId}>
        {title}
      </h2>
      {children}
    </section>
  );
}

/** The card a group's rows are on, a line between them. */
export function SettingsCard({ children }: { children: ReactNode }) {
  return <div className={styles.card}>{children}</div>;
}
