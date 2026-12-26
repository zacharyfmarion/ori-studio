import type { CSSProperties, ReactNode } from 'react';
import styles from './ExportStage.module.css';

/**
 * The preview beside an export's options: the ground its picture stands on, at
 * fit, and what goes under that — a pager, a player, what the file will be.
 */
export function ExportStage({
  label,
  busy,
  children,
  under,
}: {
  /** The picture's name for assistive tech, where the picture has none of its own. */
  label?: string;
  /** The picture is still to come. */
  busy: boolean;
  children?: ReactNode;
  under?: ReactNode;
}) {
  return (
    <div className={styles.column}>
      <div className={styles.stage} aria-label={label} aria-busy={busy}>
        {children}
      </div>
      {under}
    </div>
  );
}

/**
 * What will be written, at fit on the stage: a box of its own shape rather
 * than an image fitted, so that its ground covers it and no more. An `<img>`
 * alone in it fills it.
 */
export function ExportSheet({
  aspect,
  ground,
  children,
}: {
  /** Its width over its height. */
  aspect: number;
  /** What shows through it: white paper, a checkerboard where it is transparent, or nothing of its own. */
  ground: 'white' | 'transparent' | 'none';
  children: ReactNode;
}) {
  return (
    <div
      className={styles.sheet}
      data-ground={ground}
      style={{ '--page-aspect': String(aspect) } as CSSProperties}
    >
      {children}
    </div>
  );
}

/** What stands in for the picture, or over the last one: it is being made, there is none, it failed. */
export function ExportStageNote({ tone, children }: { tone?: 'error'; children: ReactNode }) {
  return (
    <span className={styles.note} data-tone={tone}>
      {children}
    </span>
  );
}

/** What will be written, in a line under the picture: its size, and how many of them. */
export function ExportCaption({ tone, children }: { tone?: 'error'; children: ReactNode }) {
  return (
    <p className={styles.caption} data-tone={tone} aria-live="polite">
      {children}
    </p>
  );
}
