import { useTranslation } from 'react-i18next';
import { trackDiagramViewSwitched } from '../../analytics';
import type { TFunction } from 'i18next';
import type { CSSProperties } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { DiagramDocument } from '../../diagram/document/diagramDocument';
import type { DiagramExportKind } from '../../diagram/export/diagramExportSettings';
import { PRINT_SHOP_BLEED_MM } from '../../diagram/export/diagramPdf';
import { PT_PER_MM } from '../../lib/paper/paperSvg';
import {
  useDiagramExport,
  type DiagramExportBinding,
  type DiagramExportDependencies,
} from '../../diagram/export/useDiagramExport';
import { DIAGRAM_PAGE_PANE_ID, showDiagramPane } from '../../diagram/useDiagramPaneReveal';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { ExportFileNote } from '../paperExport/ExportFileNote';
import {
  ExportCaption,
  ExportSheet,
  ExportStage,
  ExportStageNote,
} from '../paperExport/ExportStage';
import { formatPageMm } from '../paperExport/PaperExportPreview';
import { useFocusedExport } from '../paperExport/useFocusedExport';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { PreviewDialogPage } from '../ui/PreviewDialog';
import { DiagramExportOptions } from './DiagramExportOptions';
import styles from './DiagramExportPage.module.css';

/**
 * The page of the Diagram's export window that its PDF, SVG and Step files
 * tabs show, each for its own `kind`: the page, spread or file it will write,
 * beside the options. One page between the three, so the fonts load once and a
 * PDF and an SVG share the pages they lay out. The state and the save are
 * `useDiagramExport`'s; this is the layout.
 */
export function DiagramExportPage({
  kind,
  active,
  document,
  close,
  dependencies,
}: {
  kind: DiagramExportKind;
  active: boolean;
  document: DiagramDocument;
  close: () => void;
  dependencies?: DiagramExportDependencies;
}) {
  const { t } = useTranslation();
  const binding = useDiagramExport(document, kind, close, dependencies);
  const exportRef = useFocusedExport(binding.canExport, active);
  return (
    <PreviewDialogPage
      active={active}
      onClose={close}
      onSubmit={() => void binding.exportNow()}
      busy={binding.busy}
      working={binding.phase === 'writing'}
      preview={<DiagramExportPreview binding={binding} />}
      options={
        <DiagramExportOptions
          binding={binding}
          page={document.page}
          onEditPageSetup={() => {
            close();
            showPages();
            showDiagramPane(DIAGRAM_PAGE_PANE_ID);
          }}
        />
      }
      footer={
        <>
          <ExportFileNote
            filename={binding.filename}
            error={
              binding.saveError &&
              t('dialogs:paperExport.saveFailed', 'Couldn’t export: {{message}}', {
                message: binding.saveError,
              })
            }
          />
          <Button size="sm" variant="ghost" disabled={binding.busy} onClick={close}>
            {binding.phase === 'writing'
              ? t('dialogs:diagramExport.stop', 'Stop')
              : t('dialogs:common.cancel', 'Cancel')}
          </Button>
          <Button
            ref={exportRef}
            size="sm"
            variant="primary"
            type="submit"
            disabled={!binding.canExport}
          >
            {exportLabel(t, binding)}
          </Button>
        </>
      }
    />
  );
}

/** Edit page setup: the pages the setup lays out, with the Page tab beside them. */
function showPages(): void {
  const store = useWorkspaceStore.getState();
  if (store.diagramView === 'pages') return;
  store.setDiagramView('pages');
  trackDiagramViewSwitched('pages');
}

/** The primary button: what it will write, or how far it has got. */
function exportLabel(t: TFunction, binding: DiagramExportBinding): string {
  if (binding.progress && binding.progress.done < binding.progress.total) {
    return t('dialogs:diagramExport.exportingFiles', 'Exporting {{done}} of {{total}}…', {
      done: Math.min(binding.progress.done + 1, binding.progress.total),
      total: binding.progress.total,
    });
  }
  if (binding.phase === 'writing' && binding.draft.kind === 'pdf') {
    return t('dialogs:diagramExport.writingPdf', 'Writing PDF…');
  }
  if (binding.phase !== null) return t('dialogs:diagramExport.exporting', 'Exporting…');
  if (binding.draft.kind === 'pdf') return t('dialogs:diagramExport.confirmPdf', 'Export PDF');
  if (binding.draft.kind === 'svg') return t('dialogs:diagramExport.confirmSvg', 'Export SVG');
  return t('dialogs:diagramExport.confirmZip', 'Export {{format}}s as ZIP', {
    format: binding.draft.format.toUpperCase(),
  });
}

/** The page, spread or file the export will write, how big it is, and how many there are. */
function DiagramExportPreview({ binding }: { binding: DiagramExportBinding }) {
  const { t, i18n } = useTranslation();
  const number = (value: number) => value.toLocaleString(i18n.language);
  const { preview, sheet, pager, draft } = binding;
  const pdf = draft.kind === 'pdf';
  const parts: string[] = [];
  if (sheet) {
    // The whole sheet's size, though one spread is on show.
    parts.push(
      t('dialogs:diagramExport.sizeMm', '{{width}} × {{height}} mm', {
        width: formatPageMm(sheet.widthMm * PT_PER_MM),
        height: formatPageMm(sheet.heightMm * PT_PER_MM),
      }),
      t('dialogs:diagramExport.pageCount', '{{count}} pages', {
        count: binding.count,
        defaultValue_one: '{{count}} page',
      }),
      t('dialogs:diagramExport.spreadCount', '{{count}} spreads', {
        count: sheet.spreads,
        defaultValue_one: '{{count}} spread',
      })
    );
  } else if (preview) {
    parts.push(
      t('dialogs:diagramExport.sizeMm', '{{width}} × {{height}} mm', {
        width: formatPageMm(preview.page.widthPt),
        height: formatPageMm(preview.page.heightPt),
      })
    );
    if (binding.pngSize) {
      parts.push(
        t('dialogs:diagramExport.sizePx', '{{width}} × {{height}} px', {
          width: number(binding.pngSize.width),
          height: number(binding.pngSize.height),
        })
      );
    }
    parts.push(
      pdf
        ? t('dialogs:diagramExport.pageCount', '{{count}} pages', {
            count: binding.count,
            defaultValue_one: '{{count}} page',
          })
        : t('dialogs:diagramExport.fileCount', '{{count}} files · ZIP', {
            count: binding.count,
            defaultValue_one: '{{count}} file · ZIP',
          })
    );
    if (pdf && draft.pdf === 'print-shop') {
      parts.push(
        t('dialogs:diagramExport.bleedNote', 'with {{bleed}} mm bleed', {
          bleed: PRINT_SHOP_BLEED_MM,
        })
      );
    }
  }

  let state: string | null = null;
  if (binding.status === 'loading')
    state = t('dialogs:diagramExport.preparing', 'Preparing preview…');
  else if (binding.status === 'failed') {
    state = t(
      'dialogs:diagramExport.fontsFailed',
      'The diagram’s fonts couldn’t be loaded. Check your connection and try again.'
    );
  } else if (!preview && !sheet) {
    state = t(
      'dialogs:diagramExport.nothing',
      'No step has a picture yet: there is nothing to export.'
    );
  }

  return (
    <ExportStage
      label={t('dialogs:export.preview', 'Export preview')}
      busy={binding.status === 'loading'}
      under={
        <>
          {pager && (
            <div className={styles.pager}>
              <IconButton
                size="sm"
                aria-label={
                  sheet
                    ? t('dialogs:diagramExport.previousSpread', 'Previous spread')
                    : pdf
                      ? t('dialogs:diagramExport.previousPage', 'Previous page')
                      : t('dialogs:diagramExport.previousFile', 'Previous step')
                }
                disabled={pager.index <= 0}
                onClick={() => pager.setIndex(pager.index - 1)}
              >
                <ChevronLeft size={14} />
              </IconButton>
              <span aria-live="polite">
                {t('dialogs:diagramExport.pagerLabel', '{{label}} · {{index}} of {{total}}', {
                  label: pager.label,
                  index: pager.index + 1,
                  total: pager.count,
                })}
              </span>
              <IconButton
                size="sm"
                aria-label={
                  sheet
                    ? t('dialogs:diagramExport.nextSpread', 'Next spread')
                    : pdf
                      ? t('dialogs:diagramExport.nextPage', 'Next page')
                      : t('dialogs:diagramExport.nextFile', 'Next step')
                }
                disabled={pager.index >= pager.count - 1}
                onClick={() => pager.setIndex(pager.index + 1)}
              >
                <ChevronRight size={14} />
              </IconButton>
            </div>
          )}
          <ExportCaption tone={binding.pngTooLarge ? 'error' : undefined}>
            {binding.pngTooLarge && binding.pngSize
              ? t(
                  'dialogs:diagramExport.pngTooLarge',
                  'Too large to export as PNG: {{width}} × {{height}} px. Lower the resolution or the size.',
                  { width: number(binding.pngSize.width), height: number(binding.pngSize.height) }
                )
              : parts.join(' · ')}
          </ExportCaption>
        </>
      }
    >
      {sheet && (
        <ExportSheet
          aspect={(sheet.spread.length * sheet.pageMm.width) / sheet.pageMm.height}
          ground="none"
        >
          <div
            className={styles.spread}
            style={{ '--spread-across': String(sheet.spread.length) } as CSSProperties}
          >
            {sheet.spread.map((url, side) =>
              url === null ? (
                <span key={side} />
              ) : (
                <span key={side} className={styles.page}>
                  <img src={url} alt="" />
                </span>
              )
            )}
          </div>
        </ExportSheet>
      )}
      {preview && (
        <ExportSheet
          aspect={preview.page.widthPt / preview.page.heightPt}
          ground={!pdf && draft.transparent ? 'transparent' : 'white'}
        >
          <img src={preview.url} alt="" />
        </ExportSheet>
      )}
      {state && (
        <ExportStageNote tone={binding.status === 'failed' ? 'error' : undefined}>
          {state}
          {binding.status === 'failed' && (
            <Button size="sm" variant="secondary" onClick={binding.retry}>
              {t('dialogs:diagramExport.retry', 'Try again')}
            </Button>
          )}
        </ExportStageNote>
      )}
    </ExportStage>
  );
}
