import { ANALYTICS_EVENTS, type DesignerLinkModel, type DesignerLinkSurface } from './events';
import { track } from './runtime';

/** Record that a link to a shown model's designer was followed, and from where. */
export function trackDesignerLink(input: {
  model: DesignerLinkModel;
  surface: DesignerLinkSurface;
}): void {
  track(ANALYTICS_EVENTS.designerLinkOpened, { model: input.model, surface: input.surface });
}
