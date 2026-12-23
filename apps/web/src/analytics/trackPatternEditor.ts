import { ANALYTICS_EVENTS } from './events';
import { track } from './runtime';

/** The crease pattern editor's window opened: where from, and on what. */
export function trackPatternEditorOpened(properties: {
  surface: 'diagram';
  start: 'previous' | 'step' | 'empty';
}): void {
  track(ANALYTICS_EVENTS.patternEditorOpened, properties);
}

/**
 * It closed: how, what stood in the way of landing the pattern, and what the
 * pattern started from. `gate` is left out when the pattern was never checked.
 */
export function trackPatternEditorClosed({
  gate,
  ...properties
}: {
  outcome: 'committed' | 'unchanged' | 'cancelled' | 'failed';
  gate: 'ok' | 'warn' | 'blocked' | null;
  start: 'previous' | 'step' | 'file' | 'blank' | 'none';
}): void {
  track(ANALYTICS_EVENTS.patternEditorClosed, { ...properties, ...(gate && { gate }) });
}
