import { ANALYTICS_EVENTS, COUNT_BUCKETS, bucketCount } from './events';
import type {
  DiagramFoldLinesDrawnVia,
  DiagramFoldLinesEdit,
  DiagramFoldLinesSwitch,
  DiagramFoldLinesSwitchedVia,
} from './events';
import { track } from './runtime';

/**
 * Lines the app drew for the folds between two steps
 * (`implementation-plans/diagram-fold-lines-between-steps.md`), as a step was
 * drawn, linked or imported, or as steps were switched on: which way, and how
 * many (bucketed). Never a line, nor where it is.
 */
export function trackDiagramFoldLinesDrawn(via: DiagramFoldLinesDrawnVia, lines: number): void {
  track(ANALYTICS_EVENTS.diagramFoldLinesDrawn, {
    via,
    count_bucket: bucketCount(lines, COUNT_BUCKETS),
  });
}

/** One step's fold lines switched on or off, and where. Several steps' are `diagram steps acted on`. */
export function trackDiagramFoldLinesSwitched(
  to: DiagramFoldLinesSwitch,
  via: DiagramFoldLinesSwitchedVia
): void {
  track(ANALYTICS_EVENTS.diagramFoldLinesSwitched, { to, via });
}

/**
 * Lines the app drew that one edit made the author's, or deleted: which, and
 * how many (bucketed). Fired by the edit, so after an undo a fresh edit counts
 * again: a rough count of how often what is drawn is not what they want.
 */
export function trackDiagramFoldLinesEdited(edit: DiagramFoldLinesEdit, lines: number): void {
  track(ANALYTICS_EVENTS.diagramFoldLinesEdited, {
    edit,
    count_bucket: bucketCount(lines, COUNT_BUCKETS),
  });
}
