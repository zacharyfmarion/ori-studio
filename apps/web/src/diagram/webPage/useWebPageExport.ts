/** The Web page tab's state and verbs: what the page is to be, the page itself (`useWebPage.ts`), and the file. */
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { PaperExportLastSave } from '../../analytics/events';
import {
  trackDiagramWebPageExportDismissed,
  trackDiagramWebPageExported,
} from '../../analytics/trackDiagramWebPage';
import type {
  DocumentPaperStyle,
  DocumentPaperStyleChoice,
} from '../../lib/paper/documentPaperStyle';
import { useExportPaperStyle } from '../../lib/paper/useExportPaperStyle';
import { exportFilename } from '../../platform/exportFilename';
import { useSettingsStore } from '../../store/settingsStore';
import { reportWebPageFailure } from './reportWebPageFailure';
import { useWebPage, type StepRange, type WebPageMaking } from './useWebPage';
import type { WebPageServices } from './webPageServices';

export interface WebPageExportBinding extends WebPageMaking {
  /** Null for all of the steps. */
  range: StepRange | null;
  setRange: (range: StepRange | null) => void;
  style: DocumentPaperStyle;
  ownStyle: DocumentPaperStyle;
  setStyle: (choice: DocumentPaperStyleChoice) => void;
  creasePatterns: boolean;
  setCreasePatterns: (creasePatterns: boolean) => void;
  filename: string;
  isSaving: boolean;
  exportError: string | null;
  canExport: boolean;
  exportNow: () => Promise<void>;
  dismiss: () => void;
}

export function useWebPageExport({
  services,
  close,
}: {
  services: WebPageServices;
  close: () => void;
}): WebPageExportBinding {
  const { t } = useTranslation();
  const { document } = services;
  const [range, setRange] = useState<StepRange | null>(null);
  const [creasePatterns, setCreasePatterns] = useState(
    () => useSettingsStore.getState().diagramExport.creasePatterns
  );
  const paperStyle = useExportPaperStyle(document.style);
  const making = useWebPage(services, { range, style: paperStyle.style, creasePatterns });
  const { page, isMaking, failure, isEmpty } = making;

  const [isSaving, setSaving] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const lastSave = useRef<PaperExportLastSave>('none');
  // As the Diagram's other exports name their files.
  const title = document.title.trim() || 'Diagram';
  const filename = exportFilename(
    range ? `${title} steps ${range.from}-${range.to}` : title,
    'html'
  );
  const canExport = page !== null && !isMaking && !failure && !isEmpty && !isSaving;

  const exportNow = async () => {
    if (!canExport) return;
    lastSave.current = 'none';
    setExportError(null);
    setSaving(true);
    try {
      const saved = await services.fileService().saveBinaryFile({
        title: 'Export Web Page',
        bytes: new Uint8Array(await page.file.arrayBuffer()),
        suggestedName: filename,
        path: null,
        extensions: ['html'],
        mimeType: 'text/html',
      });
      if (!saved) {
        lastSave.current = 'cancelled';
        return;
      }
      const { diagramExport, rememberDiagramExport } = useSettingsStore.getState();
      rememberDiagramExport({ ...diagramExport, kind: 'web-page', creasePatterns });
      trackDiagramWebPageExported({
        scope: range ? 'some' : 'all',
        patterns: page.patterns,
        ...paperStyle.counted(),
        steps: page.steps.length,
        bytes: page.file.size,
      });
      toast.success(t('toasts:paperExport.saved', 'Exported {{name}}', { name: saved.name }));
      close();
    } catch (cause) {
      lastSave.current = 'failed';
      reportWebPageFailure('save', cause);
      setExportError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  };

  /** Another page is no longer the one that could not be saved. */
  const changing =
    <Value>(change: (value: Value) => void) =>
    (value: Value) => {
      setExportError(null);
      change(value);
    };
  return {
    ...making,
    range,
    setRange: changing(setRange),
    style: paperStyle.documentStyle,
    ownStyle: document.style,
    setStyle: changing(paperStyle.choose),
    creasePatterns,
    setCreasePatterns: changing(setCreasePatterns),
    filename,
    isSaving,
    exportError,
    canExport,
    exportNow,
    dismiss: () => {
      trackDiagramWebPageExportDismissed(lastSave.current);
      close();
    },
  };
}
