import { ANALYTICS_EVENTS, type HeldFaceVia } from './events';
import { track } from './runtime';

/**
 * `held face changed` (`implementation-plans/hold-still-face.md`, build
 * decision 13): a sheet's held face moved — picked, or put back to the
 * middle of the paper — and whether the face it holds now lies across the
 * paper from the one before. Once per change that landed; never a face, a
 * point or a sheet.
 */
export function trackHeldFaceChanged(properties: { via: HeldFaceVia; side_changed: boolean }): void {
  track(ANALYTICS_EVENTS.heldFaceChanged, { via: properties.via, side_changed: properties.side_changed });
}
