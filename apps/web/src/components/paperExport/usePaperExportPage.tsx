import type { ComponentProps } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type { PaperExportMark } from '../../lib/paperExportSettings';
import {
  usePaperExportDialog,
  type PaperExportDialogBinding,
} from '../../paperExport/usePaperExportDialog';
import type { PaperExportRequest } from '../../store/paperExportUiStore';
import { Button } from '../ui/Button';
import type { PreviewDialogPage } from '../ui/PreviewDialog';
import { ExportFileNote } from './ExportFileNote';
import { ExportLead } from './ExportLead';
import { ObjSpreadPreview } from './ObjSpreadPreview';
import { PaperExportOptions } from './PaperExportOptions';
import { PaperExportPreview } from './PaperExportPreview';
import { paperExportPinsHint } from './PaperStylePicker';
import { useFocusedExport } from './useFocusedExport';

const NO_MARKS: readonly PaperExportMark[] = [];

/** What a tab of an export window says that a dialog's own title would. */
export interface PaperExportTab {
  active: boolean;
  /** What the tab writes, in a line over its options. */
  lead: string;
}

/**
 * The export of a paper surface's pictures as the page of a dialog, and that
 * dialog's title: one of its own (`PaperExportModal`), or a tab of a
 * workspace's export window. The state and the save are
 * `usePaperExportDialog`'s; this is the layout.
 */
export function usePaperExportPage(
  request: Pick<PaperExportRequest, 'target' | 'format' | 'scope'>,
  close: () => void,
  tab: PaperExportTab | null = null
): { title: string; page: Omit<ComponentProps<typeof PreviewDialogPage>, 'active'> } {
  const { t, i18n } = useTranslation();
  const { target } = request;
  const dialog = usePaperExportDialog(request, close);
  const exportRef = useFocusedExport(dialog.canExport, tab?.active);
  const { draft, patch } = dialog;
  const styleHint = [paperExportPinsHint(t, i18n.language, target.pins), target.hint ?? null]
    .filter(Boolean)
    .join(' ');
  return {
    title: dialog.title,
    page: {
      onClose: dialog.dismiss,
      onSubmit: () => void dialog.exportNow(),
      busy: dialog.busy,
      working: dialog.saving,
      preview: (
        <PaperExportPreview
          status={dialog.status}
          error={dialog.error}
          image={dialog.preview}
          transparent={draft.background === null}
          format={draft.format}
          pngSize={dialog.pngSize}
          pngTooLarge={dialog.pngTooLarge}
          hiddenFacesDropped={dialog.hiddenFacesDropped}
          pager={dialog.pager}
          stage={
            draft.format === 'obj' && dialog.objSpread ? (
              <ObjSpreadPreview
                preparation={dialog.objSpread.preparation}
                spread={dialog.objSpread.value}
                style={dialog.paintedStyle}
              />
            ) : null
          }
        />
      ),
      options: (
        <>
          {tab && <ExportLead>{tab.lead}</ExportLead>}
          <PaperExportOptions
            obj={target.obj}
            objSpread={dialog.objSpread}
            draft={draft}
            patch={patch}
            buriesFaces={target.buriesFaces}
            sizeMeasures={target.sizeMeasures}
            marks={target.marks ?? NO_MARKS}
            scopes={dialog.scopes}
            fixed={dialog.fixed}
            styleHint={styleHint || null}
          />
        </>
      ),
      footer: (
        <>
          <ExportFileNote
            filename={tab && dialog.filename}
            error={
              dialog.saveError &&
              t('dialogs:paperExport.saveFailed', 'Couldn’t export: {{message}}', {
                message: dialog.saveError,
              })
            }
          />
          <Button size="sm" variant="ghost" disabled={dialog.busy} onClick={dialog.dismiss}>
            {t('dialogs:common.cancel', 'Cancel')}
          </Button>
          <Button
            ref={exportRef}
            size="sm"
            variant="primary"
            type="submit"
            disabled={!dialog.canExport}
          >
            {exportLabel(t, dialog, draft.format.toUpperCase())}
          </Button>
        </>
      ),
    },
  };
}

/** The primary button: what it will write, or how far it has got. */
function exportLabel(t: TFunction, dialog: PaperExportDialogBinding, format: string): string {
  if (dialog.progress) {
    return t('dialogs:paperExport.exportingPages', 'Exporting {{done}} of {{total}}…', {
      done: Math.min(dialog.progress.done + 1, dialog.progress.total),
      total: dialog.progress.total,
    });
  }
  if (dialog.saving) return t('dialogs:paperExport.exporting', 'Exporting…');
  if (dialog.pager)
    return t('dialogs:paperExport.confirmZip', 'Export {{format}}s as ZIP', { format });
  return t('dialogs:export.confirm', 'Export {{format}}', { format });
}
