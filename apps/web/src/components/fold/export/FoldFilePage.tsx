import { useTranslation } from 'react-i18next';
import { useFoldFileExport } from '../../../fold/io/useFoldFileExport';
import { useFoldFilePicture } from '../../../fold/io/useFoldFilePicture';
import { stepCountLabel } from '../../../fold/sequence/foldSequenceWords';
import { ExportFileNote } from '../../paperExport/ExportFileNote';
import { ExportLead } from '../../paperExport/ExportLead';
import {
  ExportCaption,
  ExportSheet,
  ExportStage,
  ExportStageNote,
} from '../../paperExport/ExportStage';
import { useFocusedExport } from '../../paperExport/useFocusedExport';
import { Button } from '../../ui/Button';
import { PictureLoading } from '../../ui/PictureLoading';
import { PreviewDialogPage } from '../../ui/PreviewDialog';
import styles from './FoldFilePage.module.css';

/**
 * The FOLD tab of Fold's export window: every step in one file, which has
 * nothing to choose. The file does not wait for its picture.
 */
export function FoldFilePage({
  steps,
  active,
  close,
}: {
  /** How many steps fold. */
  steps: number;
  active: boolean;
  close: () => void;
}) {
  const { t } = useTranslation();
  const { filename, work, error, exportNow } = useFoldFileExport(steps, close);
  const exportRef = useFocusedExport(true, active);
  return (
    <PreviewDialogPage
      active={active}
      onClose={close}
      onSubmit={() => void exportNow()}
      busy={work === 'saving'}
      working={work !== null}
      preview={<FoldFilePreview steps={steps} />}
      options={
        <ExportLead>
          {t(
            'dialogs:foldExport.foldHint',
            'Every step in one file, starting from the flat sheet.'
          )}
        </ExportLead>
      }
      footer={
        <>
          <ExportFileNote filename={filename} error={error} />
          <Button size="sm" variant="ghost" disabled={work === 'saving'} onClick={close}>
            {t('dialogs:common.cancel', 'Cancel')}
          </Button>
          <Button
            ref={exportRef}
            size="sm"
            variant="primary"
            type="submit"
            disabled={work !== null}
          >
            {work === null
              ? t('dialogs:export.confirm', 'Export {{format}}', { format: 'FOLD' })
              : t('dialogs:paperExport.exporting', 'Exporting…')}
          </Button>
        </>
      }
    />
  );
}

/** The finished model in front of the crease pattern it folds from. */
function FoldFilePreview({ steps }: { steps: number }) {
  const { t } = useTranslation();
  const picture = useFoldFilePicture();
  return (
    <ExportStage
      label={t('dialogs:export.preview', 'Export preview')}
      busy={picture === null}
      under={
        <ExportCaption>
          {t('dialogs:foldExport.oneFile', '{{steps}} · 1 file', {
            steps: stepCountLabel(t, steps),
          })}
        </ExportCaption>
      }
    >
      {picture === null && <PictureLoading />}
      {picture === 'failed' && (
        <ExportStageNote tone="error">
          {t('dialogs:foldVideo.drawFailed', 'Couldn’t draw the preview.')}
        </ExportStageNote>
      )}
      {picture !== null && picture !== 'failed' && (
        <ExportSheet aspect={1} ground="white">
          <img className={styles.pattern} src={picture.pattern} alt="" />
          {picture.model && <img className={styles.model} src={picture.model} alt="" />}
        </ExportSheet>
      )}
    </ExportStage>
  );
}
