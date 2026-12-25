import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { foldVideoLackNote } from '../../../fold/video/foldVideoLackNote';
import type { FoldVideoExportBinding } from '../../../fold/video/useFoldVideoExport';
import { Button } from '../../ui/Button';
import { DialogFootNote } from '../../ui/DialogFootNote';
import { ProgressBar } from '../../ui/ProgressBar';
import styles from './FoldVideoFooter.module.css';

/** The file to be, or what stands in its way, and Cancel and Export. */
export function FoldVideoFooter({ binding }: { binding: FoldVideoExportBinding }) {
  const { t } = useTranslation();
  const { work, percent, canExport, dismiss } = binding;
  const settling = work === 'stopping' || work === 'saving';
  const confirm = t('dialogs:foldVideo.confirm', 'Export video');
  return (
    <div className={styles.footer}>
      <div className={styles.note}>
        <Note binding={binding} />
      </div>
      {/* Refused rather than disabled while they wait: disabled, the one just pressed would drop focus. */}
      <Button
        size="sm"
        variant="ghost"
        aria-disabled={settling || undefined}
        onClick={settling ? undefined : dismiss}
      >
        {work === 'making' || work === 'stopping'
          ? t('dialogs:diagramExport.stop', 'Stop')
          : t('dialogs:common.cancel', 'Cancel')}
      </Button>
      <Button size="sm" variant="primary" type="submit" aria-disabled={!canExport || undefined}>
        <span className={styles.export}>
          <span data-covered={percent !== null || undefined}>{confirm}</span>
          {percent !== null && (
            <span className={styles.share}>
              {t('dialogs:foldVideo.share', '{{percent}}%', { percent })}
            </span>
          )}
        </span>
      </Button>
    </div>
  );
}

/** One line: how an export is going or why it failed, what keeps it from starting, or the file it will make. */
function Note({ binding }: { binding: FoldVideoExportBinding }) {
  const { t } = useTranslation();
  const { player, percent, exportError, status, reading, range, stepsIn, retry } = binding;
  const { filename, size, records, recordsNone, diagramsMissing, retryDiagrams } = binding;
  const picture = useSyncExternalStore(player.subscribe, player.picture);
  const tryAgain = t('dialogs:diagramExport.retry', 'Try again');

  if (percent !== null) {
    return (
      <ProgressBar label={t('dialogs:foldVideo.making', 'Making the video')} percent={percent} />
    );
  }
  if (status === 'failed') {
    return (
      <DialogFootNote tone="danger" layout="wide" action={{ label: tryAgain, run: retry }}>
        {t('dialogs:foldVideo.readFailed', 'Couldn’t work out how the paper moves.')}
      </DialogFootNote>
    );
  }
  // The preview says why there is no video.
  if (status === 'undrawable' || (reading && !range)) return null;
  if (records === false) {
    return (
      <DialogFootNote tone="danger" layout="wide">
        {foldVideoLackNote(recordsNone ? 'encoding' : 'size', t)}
      </DialogFootNote>
    );
  }
  if (exportError !== null || picture === 'failed') {
    // Without a preview the studio itself may be gone: only another can make the file.
    const action = picture === 'failed' ? { label: tryAgain, run: retry } : undefined;
    return (
      <DialogFootNote tone="danger" layout="wide" action={action}>
        {exportError === null
          ? t('dialogs:foldVideo.drawFailed', 'Couldn’t draw the preview.')
          : t('dialogs:paperExport.saveFailed', 'Couldn’t export: {{message}}', {
              message: exportError,
            })}
      </DialogFootNote>
    );
  }
  if (diagramsMissing === 'failed') {
    return (
      <DialogFootNote tone="danger" layout="wide" action={{ label: tryAgain, run: retryDiagrams }}>
        {t('dialogs:foldVideo.diagramsFailed', 'Couldn’t draw the diagrams.')}
      </DialogFootNote>
    );
  }
  if (status === 'reading') {
    return reading ? (
      <span>
        {t('dialogs:foldVideo.readingOf', 'Working out the motion… {{done}} of {{total}}', {
          done: stepsIn,
          total: reading.script.steps.length,
        })}
      </span>
    ) : (
      <span>{t('dialogs:foldVideo.reading', 'Working out the motion…')}</span>
    );
  }
  if (diagramsMissing === 'coming') {
    return <span>{t('dialogs:foldVideo.drawingDiagrams', 'Drawing the diagrams…')}</span>;
  }
  return (
    <>
      <span className={styles.name} title={filename}>
        {filename}
      </span>
      <span className={styles.size}>{` · ${size.width} × ${size.height}`}</span>
    </>
  );
}
