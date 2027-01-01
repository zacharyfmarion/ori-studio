import { useTranslation } from 'react-i18next';
import type { WebPageExportBinding } from '../../../diagram/webPage/useWebPageExport';
import { ExportFoot } from '../../paperExport/ExportFoot';
import { formatFileSize } from '../../paperExport/PaperExportPreview';
import { Button } from '../../ui/Button';
import { DialogFootNote } from '../../ui/DialogFootNote';
import { ProgressBar } from '../../ui/ProgressBar';
import styles from './WebPageFooter.module.css';

/** The file to be, or what stands in its way, and Cancel and Export. */
export function WebPageFooter({ binding }: { binding: WebPageExportBinding }) {
  const { t } = useTranslation();
  const { canExport, isSaving, dismiss } = binding;
  return (
    <ExportFoot note={<Note binding={binding} />}>
      {/* Refused rather than disabled while they wait: disabled, the one just pressed would drop focus. */}
      <Button
        size="sm"
        variant="ghost"
        aria-disabled={isSaving || undefined}
        onClick={isSaving ? undefined : dismiss}
      >
        {t('dialogs:common.cancel', 'Cancel')}
      </Button>
      <Button size="sm" variant="primary" type="submit" aria-disabled={!canExport || undefined}>
        {t('dialogs:webPage.confirm', 'Export web page')}
      </Button>
    </ExportFoot>
  );
}

/** One line: how far the page is, why there is none, why it was not saved, or the file it will be. */
function Note({ binding }: { binding: WebPageExportBinding }) {
  const { t } = useTranslation();
  const { percent, failure, retry, exportError, page, isEmpty, filename } = binding;
  if (percent !== null) {
    return <ProgressBar label={t('dialogs:webPage.making', 'Making the page')} percent={percent} />;
  }
  if (failure === 'load') {
    return (
      <DialogFootNote
        tone="danger"
        layout="wide"
        action={{
          label: t('errors:boundary.reload', 'Reload'),
          run: () => window.location.reload(),
        }}
      >
        {t(
          'dialogs:webPage.loadFailed',
          'The web page export couldn’t be loaded. Check your connection, then reload Ori Studio.'
        )}
      </DialogFootNote>
    );
  }
  if (failure === 'make') {
    return (
      <DialogFootNote
        tone="danger"
        layout="wide"
        action={{ label: t('dialogs:diagramExport.retry', 'Try again'), run: retry }}
      >
        {t('dialogs:webPage.failed', 'Couldn’t make the page.')}
      </DialogFootNote>
    );
  }
  if (exportError !== null) {
    return (
      <DialogFootNote tone="danger" layout="wide">
        {t('dialogs:paperExport.saveFailed', 'Couldn’t export: {{message}}', {
          message: exportError,
        })}
      </DialogFootNote>
    );
  }
  // The preview says why there is no page.
  if (isEmpty || !page) return null;
  return (
    <>
      <span className={styles.name} title={filename}>
        {filename}
      </span>
      <span className={styles.size}>{` · ${formatFileSize(t, page.bytes.length)}`}</span>
    </>
  );
}
