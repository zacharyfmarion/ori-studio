import {
  ANALYTICS_EVENTS,
  bucketCount,
  COUNT_BUCKETS,
  DIAGRAM_WEB_PAGE_KB_BUCKETS,
  type DiagramStyleChoiceName,
  type PaperExportLastSave,
} from './events';
import { track } from './runtime';

/** A saved web page, as its tab knows it. */
export interface DiagramWebPageExportedEvent {
  scope: 'all' | 'some';
  /** Whether its author lets readers have the crease patterns, and whether there are any. */
  creasePatterns: boolean;
  hasPatterns: boolean;
  style: DiagramStyleChoiceName;
  /** Whether that is not the style the diagram is kept in. */
  styleChanged: boolean;
  steps: number;
  bytes: number;
}

/** A diagram was saved as a web page: its choices as enums, its counts bucketed. */
export function trackDiagramWebPageExported(page: DiagramWebPageExportedEvent): void {
  track(ANALYTICS_EVENTS.diagramWebPageExported, {
    scope: page.scope,
    pattern: !page.creasePatterns ? 'off' : page.hasPatterns ? 'on' : 'none',
    style: page.style,
    style_changed: page.styleChanged ? 'yes' : 'no',
    step_count_bucket: bucketCount(page.steps, COUNT_BUCKETS),
    size_kb_bucket: bucketCount(page.bytes / 1024, DIAGRAM_WEB_PAGE_KB_BUCKETS),
  });
}

/** The window was closed from the tab without a file: how the last press of Export went. */
export function trackDiagramWebPageExportDismissed(lastSave: PaperExportLastSave): void {
  track(ANALYTICS_EVENTS.diagramWebPageExportDismissed, { last_save: lastSave });
}

/** What the tab was doing: loading the page's own code, reading the diagram, drawing its steps, writing the page, saving it. */
export type DiagramWebPageStage = 'load' | 'read' | 'draw' | 'write' | 'save';

/** Something in the tab failed: at which stage, never the message. */
export function trackDiagramWebPageExportFailed(stage: DiagramWebPageStage): void {
  track(ANALYTICS_EVENTS.diagramWebPageExportFailed, { stage });
}
