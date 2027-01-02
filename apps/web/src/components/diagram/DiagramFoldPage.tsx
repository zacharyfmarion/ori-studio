import { useTranslation } from 'react-i18next';
import { useFoldCode } from '../fold/useFoldCode';
import { ExportFoot } from '../paperExport/ExportFoot';
import { ExportStage } from '../paperExport/ExportStage';
import { Button } from '../ui/Button';
import { DialogFootNote } from '../ui/DialogFootNote';
import { PictureLoading } from '../ui/PictureLoading';
import { PreviewDialogPage } from '../ui/PreviewDialog';

/**
 * A tab of the Diagram's export window whose file shows how the paper moves: the
 * video, or the web page. What works that out is Fold's code (`foldEntry.ts`),
 * asked for when the tab is first shown; until it has come, the page is there
 * without its picture. One that cannot come says so, with the reload that alone
 * fetches it again: the diagram is open, and a tab that reloaded the page by
 * itself would close it.
 */
export function DiagramFoldPage({
  page,
  active,
  close,
  confirm,
  loadFailed,
}: {
  page: 'DiagramVideoExportPage' | 'DiagramWebPageExportPage';
  active: boolean;
  close: () => void;
  /** What its Export button says. */
  confirm: string;
  /** What it says where Fold's code cannot come. */
  loadFailed: string;
}) {
  const { t } = useTranslation();
  const { fold, failed } = useFoldCode({ reload: false });
  if (fold) {
    const Page = fold[page];
    return <Page active={active} close={close} />;
  }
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
                {loadFailed}
              </DialogFootNote>
            )
          }
        >
          <Button size="sm" variant="ghost" onClick={close}>
            {t('dialogs:common.cancel', 'Cancel')}
          </Button>
          <Button size="sm" variant="primary" type="submit" aria-disabled>
            {confirm}
          </Button>
        </ExportFoot>
      }
    />
  );
}
