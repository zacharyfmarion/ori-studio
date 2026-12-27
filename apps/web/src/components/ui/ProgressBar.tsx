import styles from './ProgressBar.module.css';

/** How much of something under way is done, as a bar that fills. */
export function ProgressBar({
  label,
  percent,
}: {
  /** What is under way, for a reader who cannot see the bar. */
  label: string;
  /** 0 to 100. */
  percent: number;
}) {
  return (
    <div
      className={styles.track}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
    >
      <div className={styles.fill} style={{ width: `${percent}%` }} />
    </div>
  );
}
