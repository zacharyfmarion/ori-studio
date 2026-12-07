import type { RefObject } from 'react';
import styles from './FoldPaperBitmap.module.css';
/**
 * Paper under the transparent input/tool canvas. The host owns presentation.
 * Its frames clear transparent where there is no paper, so without its
 * `ground` (the pane's) what is under it shows there: the Rotate tool's far
 * rings, which carry the ground themselves.
 */
export function FoldPaperBitmap({
  canvasRef,
  ground = true,
}: {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  ground?: boolean;
}) {
  return (
    <canvas
      ref={canvasRef}
      className={styles.paper}
      aria-hidden="true"
      data-fold-paper-bitmap=""
      data-ground={ground ? undefined : 'none'}
    />
  );
}
