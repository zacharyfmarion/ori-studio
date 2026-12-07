import { ANALYTICS_EVENTS, type HeldFaceVia } from './events';
import { track } from './runtime';

/**
 * `held face changed` (`implementation-plans/hold-still-face.md`, build
 * decision 13): a held face moved — a sheet's picked or put back to the
 * middle of the paper, a Diagram step's own picked or put back to its
 * sheet's, a Fold import's picked — and whether the face it holds now lies
 * across the paper from the one before, where the change knows it. Once per
 * change that landed; never a face, a point or a sheet.
 */
export function trackHeldFaceChanged(properties: {
  via: HeldFaceVia;
  side_changed?: boolean;
}): void {
  track(ANALYTICS_EVENTS.heldFaceChanged, {
    via: properties.via,
    ...(properties.side_changed === undefined ? {} : { side_changed: properties.side_changed }),
  });
}
