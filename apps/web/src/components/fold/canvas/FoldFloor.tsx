import { useLayoutEffect, useRef } from 'react';
import { foldFloorTransform, type FoldFloorBinding } from '../../../fold/canvas/placed/foldFloor';
import styles from './FoldFloor.module.css';

/** The floor's square, CSS px a side: its fill, grid and fade are drawn in shares of it, this finely. */
export const FOLD_FLOOR_SIDE = 1024;

/**
 * The floor in Fold's 3D pane (`implementation-plans/fold-3d-hold-still.md`,
 * L31–L34): the pane's ground, under the Rotate tool's far rings and the
 * paper, and on it the room's floor as the frame on screen shows it. Placed
 * outside React, at the worker's rate: one write of its square's style each
 * time the floor moves, its `matrix3d` and its opacity
 * (`foldFloorSource`), and none while it does not. Nothing reads it back: it
 * is not in the picks' map, a capture or a card (L34).
 */
export function FoldFloor({ floor }: { floor: FoldFloorBinding }) {
  const planeRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const plane = planeRef.current;
    const ground = plane?.parentElement;
    if (!plane || !ground) return;
    // The box the frame is stretched over, CSS px: measured when it changes, never per frame.
    const rect = ground.getBoundingClientRect();
    let box = { width: rect.width, height: rect.height };
    let written = '';
    const draw = () => {
      const shown = floor.shown();
      const next =
        shown && box.width > 0 && box.height > 0
          ? `display: block; width: ${FOLD_FLOOR_SIDE}px; height: ${FOLD_FLOOR_SIDE}px; ` +
            `transform: ${foldFloorTransform(shown, box, FOLD_FLOOR_SIDE)}; opacity: ${shown.opacity};`
          : '';
      if (next === written) return;
      written = next;
      plane.style.cssText = next;
    };
    draw();
    const stop = floor.subscribe(draw);
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver((entries) => {
            const size = entries[entries.length - 1]?.contentRect;
            if (!size) return;
            box = { width: size.width, height: size.height };
            draw();
          });
    observer?.observe(ground);
    return () => {
      stop();
      observer?.disconnect();
    };
  }, [floor]);
  return (
    <div className={styles.floor} data-fold-floor="" aria-hidden="true">
      <div ref={planeRef} className={styles.plane} data-fold-floor-plane="" />
    </div>
  );
}
