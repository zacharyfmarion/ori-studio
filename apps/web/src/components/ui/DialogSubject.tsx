import styles from './DialogSubject.module.css';

/**
 * What a dialog is about, after its title (`ModalFrame`'s `detail`): a rule,
 * the thing's name ("Step 5"), then a quieter byline ("from step 4").
 */
export function DialogSubject({ name, byline }: { name: string; byline?: string }) {
  return (
    <span className={styles.subject}>
      <span className={styles.separator} aria-hidden="true" />
      <span className={styles.name}>{name}</span>
      {byline && <span className={styles.byline}>{byline}</span>}
    </span>
  );
}
