import { useEffect, useRef } from 'react';
import { ANALYTICS_EVENTS } from './events';
import { track } from './runtime';

/**
 * Emit `fold 3d view shown` as the folded pane's 3D view mounts: once each
 * time the pane goes from flat to 3D. The view stays mounted across 3D
 * steps, so stepping between them counts nothing more.
 *
 * From the view rather than from the predicate's consumers, so every way into
 * 3D counts — a step committed, the cursor moved, a file opened on a 3D step.
 *
 * `drawer` says who draws it: `gpu`, the worker; `cpu`, the pane's own canvas
 * where the worker cannot (WebKitGTK), which costs far more a frame on a
 * large model. Null while the worker's answer is out: the event waits for it,
 * the first answer the view is mounted for being the one it carries.
 */
export function useFold3dViewShownEvent(drawer: 'gpu' | 'cpu' | null): void {
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current || drawer === null) return;
    sent.current = true;
    track(ANALYTICS_EVENTS.fold3dViewShown, { drawer });
  }, [drawer]);
}
