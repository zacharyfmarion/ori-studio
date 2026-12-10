import { ANALYTICS_EVENTS, type PaperStyleSurface } from './events';
import { track } from './runtime';

/**
 * New style… was picked from a document's paper-style list, opening Settings ▸
 * Paper: whether the way in gets used, which `settings section viewed` cannot
 * tell from the gear or File ▸ Settings.
 */
export function trackPaperStyleSettingsOpened(surface: PaperStyleSurface): void {
  track(ANALYTICS_EVENTS.paperStyleSettingsOpened, { surface });
}
