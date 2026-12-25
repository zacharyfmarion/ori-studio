import { useImperativeHandle, useRef, type Ref } from 'react';
import { creaseFrameScale, type CameraUniforms } from '@treemaker/origami-simulator';
import type { Folded3dMeshFrameSource } from '../paper3d/useFolded3dMeshRuntime';
import { folded3dConflictPath } from './folded/folded3dConflictMarks';
import styles from './Folded3dConflictLines.module.css';

/** The line's width in CSS px, in a window large enough to draw its creases at their own. */
const LINE_WIDTH_CSS = 3;

export interface Folded3dConflictLinesHandle {
  /** Follow the frame just put on screen, drawn at `camera`. */
  follow: (camera: CameraUniforms, drawn: Folded3dMeshFrameSource) => void;
}

/**
 * Red lines over a folded figure's picture, where its paper passes through
 * itself.
 *
 * Over the paper and not in it, because a crossing is often buried in the
 * layers and a line they hid would say nothing. They are placed by the camera
 * each frame was drawn at, as that frame is shown, so they stay on the paper
 * while it turns; and they thin with a small window as its creases do.
 *
 * Gone while the layers are spread: the paper is no longer where it crosses.
 */
export function Folded3dConflictLines({
  ref,
  lines,
}: {
  ref: Ref<Folded3dConflictLinesHandle>;
  /** Both ends of each line, in the mesh's own frame (`folded3dConflictLines`). */
  lines: Float32Array;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pathRef = useRef<SVGPathElement | null>(null);

  useImperativeHandle(
    ref,
    () => ({
      follow(camera, { settings }) {
        const spread = (settings?.displacementScale ?? 0) > 0;
        const shrink = settings ? creaseFrameScale(settings, camera.width, camera.height) : 1;
        const width = LINE_WIDTH_CSS * (window.devicePixelRatio ?? 1) * shrink;
        svgRef.current?.setAttribute('viewBox', `0 0 ${camera.width} ${camera.height}`);
        pathRef.current?.setAttribute('stroke-width', width.toFixed(2));
        pathRef.current?.setAttribute('d', spread ? '' : folded3dConflictPath(lines, camera));
      },
    }),
    [lines]
  );

  return (
    <svg ref={svgRef} className={styles.lines} preserveAspectRatio="none" aria-hidden="true">
      <path ref={pathRef} className={styles.line} data-conflict-lines />
    </svg>
  );
}
