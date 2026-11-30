import { useEffect } from 'react';
import { ANALYTICS_EVENTS } from './events';
import { track } from './runtime';

/**
 * Emit `fold 3d view shown` as the folded pane's 3D view mounts: once each
 * time the pane goes from flat to 3D. The view stays mounted across 3D
 * steps, so stepping between them counts nothing more.
 *
 * From the view rather than from the predicate's consumers, so every way into
 * 3D counts — a step committed, the cursor moved, a file opened on a 3D step.
 */
export function useFold3dViewShownEvent(): void {
  useEffect(() => {
    track(ANALYTICS_EVENTS.fold3dViewShown);
  }, []);
}
