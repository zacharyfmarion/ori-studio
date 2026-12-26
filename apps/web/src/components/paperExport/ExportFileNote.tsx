import styles from './ExportFileNote.module.css';

/**
 * The start of an export's footer: the name the save dialog will offer, or why
 * the last press of Export wrote no file.
 */
export function ExportFileNote({
  filename,
  error,
}: {
  /** Null where the dialog's title already says what is exported. */
  filename: string | null;
  /** The reason, in a sentence. */
  error: string | null;
}) {
  if (error !== null) {
    return (
      <span className={styles.error} role="alert">
        {error}
      </span>
    );
  }
  if (filename === null) return null;
  return (
    <span className={styles.name} title={filename}>
      {filename}
    </span>
  );
}
