import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { FileUp } from 'lucide-react';
import { useIsCoarsePointerSurface } from '../../platform/pointerSurface';
import styles from './PatternDropZone.module.css';

/**
 * Where a crease-pattern file comes in: a dashed box that says what can be
 * dropped, and a button to browse for one. It only shows a drag: the dialog
 * around it takes the files, wherever on it they land (`useDialogFileDrop`).
 */
export function PatternDropZone({
  dragging,
  disabled = false,
  multiple = false,
  onBrowse,
  ref,
}: {
  /** A file is being dragged over the dialog. */
  dragging: boolean;
  disabled?: boolean;
  /** Say that several files are taken at once; one otherwise. */
  multiple?: boolean;
  /** A press: open the file picker, inside the gesture a browser asks for. */
  onBrowse: () => void;
  ref?: Ref<HTMLButtonElement>;
}) {
  const { t } = useTranslation();
  // A finger taps, as the tool window's touch instructions say.
  const coarse = useIsCoarsePointerSurface();
  return (
    <button
      ref={ref}
      type="button"
      className={styles.drop}
      data-dragging={dragging || undefined}
      disabled={disabled}
      onClick={onBrowse}
    >
      <FileUp size={20} aria-hidden="true" />
      <span className={styles.dropTitle}>
        {multiple
          ? t('dialogs:foldImport.dropFiles', 'Drop .cp, .fold, .ori or .orh files')
          : t('dialogs:foldImport.drop', 'Drop a .cp, .fold, .ori or .orh file')}
      </span>
      <span className={styles.dropHint}>
        {coarse
          ? t('dialogs:foldImport.browseTouch', 'or tap to browse')
          : t('dialogs:foldImport.browse', 'or click to browse')}
      </span>
    </button>
  );
}
