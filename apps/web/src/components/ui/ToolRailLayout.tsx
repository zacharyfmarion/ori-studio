import type { ReactNode } from 'react';
import styles from './ToolRailLayout.module.css';

/**
 * A tool rail down the left and its canvas in the rest, so every rail is one
 * width at every size. Without a `rail` the canvas has it all, as it does on a
 * phone, where the rail hides itself.
 */
export function ToolRailLayout({
  rail,
  children,
}: {
  /** The rail (`ToolRail`), or nothing where there is none to show. */
  rail: ReactNode;
  /** The canvas: one element, which fills the column. */
  children: ReactNode;
}) {
  return (
    <div className={styles.layout} data-rail-layout="" data-rail={rail ? '' : undefined}>
      {rail}
      {children}
    </div>
  );
}
