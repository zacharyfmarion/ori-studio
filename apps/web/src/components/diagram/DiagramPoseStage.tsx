import type { MouseEventHandler, ReactNode, Ref } from 'react';
import { useTranslation } from 'react-i18next';
import type { DiagramAnnotation } from '../../diagram/document/diagramDocument';
import type { StepZoomView } from '../../diagram/zoom/stepView';
import type { SceneBounds } from '../../lib/paper/paperScene';
import { FoldViewCubeCorner } from '../fold/canvas/FoldViewCubeCorner';
import { ViewportStatusReadout } from '../ui/ViewportStatusReadout';
import styles from './DiagramPoseStage.module.css';

/** How much of an annotation shows in Pose: a ghost of where it is (D8). */
const GHOST_OPACITY = 0.3;

/** The step's stage, the bar at its foot included (`DiagramStepDetail`). */
const STEP_STAGE = '[data-step-stage]';

/**
 * The view cube's box: raised clear of the bar where the bar reaches the
 * cube's corner, as a phone's, wrapped to two or three rows, does.
 */
function cubeCorner(cube: ReactNode) {
  return <FoldViewCubeCorner frame={STEP_STAGE}>{cube}</FoldViewCubeCorner>;
}

/** The step's annotations, and the frame of the capture they were drawn on. */
export interface DiagramPoseAnnotations {
  annotations: readonly DiagramAnnotation[];
  /** The stored scene's bounds: the picture's frame (D8). */
  bounds: SceneBounds;
  /** An enlarged step's frame: its marks are on its window, and its frame is outlined (Revision 2). */
  zoom?: StepZoomView | null;
}

/** The step's annotations, painted for the view in its own device px. */
export interface DiagramPoseGhost {
  markup: string;
  width: number;
  height: number;
}

/**
 * A live view in Pose (D5, D19) — a step folded in 3D, or shown Simulated —
 * over the stage, above the toolbar floating at its foot: the view itself
 * (`children`, handed the class that sizes its canvas and the box its view
 * cube goes in, clear of that toolbar), the step's annotations ghosted over
 * it while it shows the pose they were drawn at, its camera's yaw and pitch in
 * the corner, and how to turn it. Positioned, so the view cube anchors to it.
 *
 * Under the view, what it is given to lay there (`under`: the 3D view's
 * floor). Then its canvas is positioned, so it paints over that layer, and
 * the cube, the ghost, the readout and the hint over it, as before
 * (`implementation-plans/pose-floor-rotation.md`, section 5). A view given
 * none is laid out as it always was.
 *
 * A tool rail (`rail`: the simulator's, on a Simulated step) floats over its
 * left edge, between the readout and the view cube, placed here so it never
 * moves anything else on the stage. The hint's corner is a tool window's
 * while one shows there (`hint` null): one surface in that corner, never two.
 */
export function DiagramPoseStage({
  ref,
  status,
  finalPicture,
  under,
  hidden = false,
  ghost,
  yaw,
  pitch,
  children,
  rail,
  hint,
  onContextMenu,
  cameraReadout = true,
  fullHeight = false,
}: {
  /** The stage itself, for what is placed against it or listens on it. */
  ref?: Ref<HTMLDivElement>;
  /** A tool rail floating over the stage's left edge; nothing when absent. */
  rail?: ReactNode;
  /** Final Pages rendering at rest; the live canvas and its controls stay mounted. */
  finalPicture?: ReactNode;
  /** Laid on the stage under the view's canvas, which shows it where it is clear (the 3D view's floor). */
  under?: ReactNode;
  /** How to turn the view, in the bottom-right corner; the orbit's words when absent, and nothing when null. */
  hint?: string | null;
  /** A right-click on the stage: the view's context menu. */
  onContextMenu?: MouseEventHandler<HTMLDivElement>;
  cameraReadout?: boolean;
  /** Diagram framing includes toolbar clearance in its camera fit already. */
  fullHeight?: boolean;
  /** The view's own state, for the inspector (`data-status`). */
  status: string;
  /** Laid out but not shown: a view still loading sizes itself under the picture. */
  hidden?: boolean;
  ghost: DiagramPoseGhost | null;
  /** Degrees, as the readout says them. */
  yaw: number;
  pitch: number;
  /** The view, given the class for its canvas and its viewport's `viewCubeCorner`. */
  children: (canvasClassName: string, viewCubeCorner: (cube: ReactNode) => ReactNode) => ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div
      ref={ref}
      className={styles.view}
      data-full-height={fullHeight || undefined}
      data-status={status}
      data-hidden={hidden || undefined}
      data-final={!!finalPicture || undefined}
      data-under={under ? '' : undefined}
      onContextMenu={onContextMenu}
    >
      {under}
      {finalPicture}
      {children(styles.canvas, cubeCorner)}
      {ghost && (
        <svg
          className={styles.ghost}
          viewBox={`0 0 ${ghost.width} ${ghost.height}`}
          preserveAspectRatio="none"
          aria-hidden="true"
          data-annotation-ghost=""
        >
          <g opacity={GHOST_OPACITY} dangerouslySetInnerHTML={{ __html: ghost.markup }} />
        </svg>
      )}
      {rail && <div className={styles.rail}>{rail}</div>}
      {cameraReadout && (
        <ViewportStatusReadout>
          <span>
            {t('panels:diagram.pose.cameraReadout', 'Yaw {{yaw}}° · Pitch {{pitch}}°', {
              yaw,
              pitch,
            })}
          </span>
        </ViewportStatusReadout>
      )}
      {hint !== null && (
        <p className={styles.hint} aria-hidden="true" data-stage-hint="">
          {hint ?? t('panels:diagram.pose.orbitHint', 'Drag to turn · Double-click to reset')}
        </p>
      )}
    </div>
  );
}
