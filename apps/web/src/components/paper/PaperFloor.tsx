import { useLayoutEffect, useRef } from 'react';
import { floorTransform, type PaperFloorBinding } from '../../paper3d/paperFloor';
import type { PaperGround } from './paperGround';
import styles from './PaperFloor.module.css';

/** The floor's square, CSS px a side: its fill, grid and fade are drawn in shares of it, this finely. */
export const PAPER_FLOOR_SIDE = 1024;

/**
 * The floor under a folded model in 3D (`implementation-plans/fold-3d-hold-still.md`,
 * L31–L34): under the paper, and under the Rotate tool's far rings in Fold, the
 * room's floor as the frame on screen shows it. In Fold's 3D pane it is the
 * pane's ground too; in Pose's 3D view it lies on the stage, under the view's
 * transparent canvas. Placed outside React, at the worker's rate: one write
 * of its square's style each time the floor moves, its `matrix3d` and its
 * opacity (`paperFloorSource`), and none while it does not. Nothing reads it
 * back: it is not in the picks' map, a capture or a card (L34).
 *
 * Moved out of Fold (`FoldFloor`) so Pose's 3D view lays the same floor
 * (`implementation-plans/pose-floor-rotation.md`, section 3).
 */
export function PaperFloor({
  floor,
  ground,
}: {
  floor: PaperFloorBinding;
  /**
   * What the floor is laid on, which sets its look
   * (`implementation-plans/pose-floor-rotation.md`, L18):
   *
   * - `'pane'`: a view whose ground the floor's layer is (Fold's 3D pane),
   *   filled with the ground's colour and the disc's rim fading into it.
   * - `'stage'`: a stage the floor lies on (Pose's 3D view), white or
   *   `--bg-secondary` whatever the theme. No ground and no fill: a grid in an
   *   ink of its own, its rim faded to transparent, and drawn on to the stage's
   *   edges where the stage runs on past the view (under Pose's toolbar).
   */
  ground: PaperGround;
}) {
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
          ? `display: block; width: ${PAPER_FLOOR_SIDE}px; height: ${PAPER_FLOOR_SIDE}px; ` +
            `transform: ${floorTransform(shown, box, PAPER_FLOOR_SIDE)}; opacity: ${shown.opacity};`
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
    <div className={styles.floor} data-ground={ground} data-fold-floor="" aria-hidden="true">
      <div ref={planeRef} className={styles.plane} data-fold-floor-plane="" />
    </div>
  );
}
