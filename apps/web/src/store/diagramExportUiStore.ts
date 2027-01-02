/**
 * The Diagram's export window (`file.exportDiagram`, `file.exportDiagramVideo`,
 * `file.exportDiagramWebPage`; `components/diagram/DiagramExportModal.tsx`): it
 * opens on the kind of file exported last.
 */
import type { DiagramExportTab } from '../diagram/export/diagramExportSettings';
import { createExportWindowStore, type ExportRequest } from './exportWindowStore';
import { useSettingsStore } from './settingsStore';

export type DiagramExportRequest = ExportRequest<DiagramExportTab>;

export const useDiagramExportUiStore = createExportWindowStore<DiagramExportTab>(
  () => useSettingsStore.getState().diagramExport.kind
);
