import { useTranslation } from 'react-i18next';
import { useFoldCode } from '../fold/useFoldCode';
import { ExportFoot } from '../paperExport/ExportFoot';
import { ExportStage } from '../paperExport/ExportStage';
import { Button } from '../ui/Button';
import { DialogFootNote } from '../ui/DialogFootNote';
import { PictureLoading } from '../ui/PictureLoading';
import { PreviewDialogPage } from '../ui/PreviewDialog';

/**
 * The Video tab of the Diagram's export window. What makes a video is Fold's
 * code (`foldEntry.ts`), asked for when the tab is first shown; until it has
 * come, the page is there without its picture. One that cannot come says so,
 * with the reload that alone fetches it again: the diagram is open, and a tab
 * that reloaded the page by itself would close it.
 */
export function DiagramVideoPage({ active, close }: { active: boolean; close: () => void }) {
  const { t } = useTranslation();
  const { fold, failed } = useFoldCode({ reload: false });
  if (fold) return <fold.DiagramVideoExportPage active={active} close={close} />;
  return (
    <PreviewDialogPage
      active={active}
      onClose={close}
      onSubmit={() => undefined}
      busy={false}
      preview={<ExportStage busy={!failed}>{!failed && <PictureLoading />}</ExportStage>}
      options={null}
      footer={
        <ExportFoot
          note={
            failed && (
              <DialogFootNote
                tone="danger"
                layout="wide"
                action={{
                  label: t('errors:boundary.reload', 'Reload'),
                  run: () => window.location.reload(),
                }}
              >
                {t(
                  'dialogs:foldVideo.loadFailed',
                  'The video export couldn’t be loaded. Check your connection, then reload Ori Studio.'
                )}
              </DialogFootNote>
            )
          }
        >
          <Button size="sm" variant="ghost" onClick={close}>
            {t('dialogs:common.cancel', 'Cancel')}
          </Button>
          <Button size="sm" variant="primary" type="submit" aria-disabled>
            {t('dialogs:foldVideo.confirm', 'Export video')}
          </Button>
        </ExportFoot>
      }
    />
  );
}
