import { useId, type ReactNode } from 'react';
import styles from './DiagramFeature.module.css';

/**
 * One feature of the diagram editor: what it is for, and a picture of it.
 *
 * `split` sets the words beside the picture, for a drawing that reads at half the page.
 * `stacked` sets them above it, for a capture of the whole window, which needs the page's
 * full width before its panes can be read.
 *
 * A layout and nothing else. What the picture is, and what changes it — a slideshow, a
 * slider — is the caller's: `control` sits under the words, `children` is the picture.
 */
export function DiagramFeature({
  id,
  title,
  body,
  layout = 'split',
  reverse = false,
  control,
  children,
}: {
  /** The section's id, so a link can land on it. */
  id: string;
  title: string;
  body: string;
  layout?: 'split' | 'stacked';
  /** In a split layout, the picture on the left. */
  reverse?: boolean;
  control?: ReactNode;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section
      id={id}
      className={styles.feature}
      data-layout={layout}
      data-reverse={reverse || undefined}
      aria-labelledby={headingId}
    >
      <div className={styles.copy}>
        <h3 id={headingId}>{title}</h3>
        <p>{body}</p>
        {control}
      </div>
      <div className={styles.media}>{children}</div>
    </section>
  );
}
