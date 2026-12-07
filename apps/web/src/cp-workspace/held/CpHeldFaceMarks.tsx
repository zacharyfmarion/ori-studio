import { useMemo, useSyncExternalStore } from 'react';
import type {
  OristudioCpFoldedFigureEntry,
  OristudioCpFoldedPaperScene,
} from '../../engine/oristudioCpTypes';
import type { Point } from '../../lib/geometry';
import { cpModelToSvg } from '../../lib/creasePatternViewport';
import { CP_CREASE_WIDTH_FACTOR } from '../../lib/stepDiagram/diagramInk';
import { insetRing, ringInsetPx } from '../../layer-order/panes/faceRing';
import { FACE_RING_PX } from '../../layer-order/panes/layerPaneMarks';
import { HeldFaceDot } from '../../components/paper/HeldFaceDot';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { applyFoldedPlacementToPoint, foldedFigurePivot } from '../adapters/cpFoldedToScene';
import { overlayModelToCss } from '../annotations/annotationTransform';
import { useCpOverlayViews } from '../cpOverlayViewStore';
import type { CpOverlayView } from '../CreasePatternWebglCanvas';
import { isFolded3dFigure } from '../folded/foldedFigureCapabilities';
import { foldedFigureWantsSpread } from '../folded/foldedFlatSpreadScene';
import { heldFacePickHover, subscribeHeldFacePickHover } from './heldFacePickHover';
import { heldFaceFacesOf } from './heldFaceScenes';
import { useHeldFaceRow } from './useHeldFaceRow';
import { useHeldFaceDot, useHeldFaceScene } from './useHeldFaceMarks';
import styles from './CpHeldFaceMarks.module.css';

/** An SVG `points` list. */
function pointsOf(points: readonly Point[]): string {
  return points.map(({ x, y }) => `${x},${y}`).join(' ');
}

/**
 * The face under the pointer, lit where it lies in the folded figure: its
 * folded outline, through the figure's placement, onto the canvas. None while
 * the figure's layers are spread, whose picture is not its outlines.
 */
function litFaceOf(
  scene: OristudioCpFoldedPaperScene,
  face: number,
  figure: OristudioCpFoldedFigureEntry,
  user: CpOverlayView
): string | null {
  const outline = scene.faces[face]?.outline;
  if (!outline || outline.length < 3 || foldedFigureWantsSpread(figure)) return null;
  const pivot = foldedFigurePivot(figure);
  return pointsOf(
    outline.map((point) =>
      overlayModelToCss(
        user,
        applyFoldedPlacementToPoint(cpModelToSvg(point), figure.placement, pivot)
      )
    )
  );
}

/**
 * What the selected flat figure's held face shows on Edit's canvas
 * (`implementation-plans/hold-still-face.md`, D3 and D4):
 *
 * - **the dot** on the crease pattern, inside the face its fold holds still,
 *   while the figure is selected (`useHeldFaceDot`);
 * - while its Hold still pick is armed, the face under the pointer **ringed**
 *   on the crease pattern, inside its creases as the Layer order dialog rings
 *   a face, and **lit** where it lies in the figure.
 *
 * Mounted with the figure's floating toolbar, so it is there exactly while the
 * figure is selected. Screen space, through the live camera, as the other DOM
 * layers over the canvas; it takes no pointer.
 */
export function CpHeldFaceMarks({ figure }: { figure: OristudioCpFoldedFigureEntry }) {
  const views = useCpOverlayViews();
  const { row, picking } = useHeldFaceRow(figure);
  const scene = useHeldFaceScene(figure, picking || row?.held === 'own-face');
  const dot = useHeldFaceDot(figure, row, scene);
  const hover = useSyncExternalStore(subscribeHeldFacePickHover, heldFacePickHover);
  const lineWidth = useWorkspaceStore((state) => state.oristudioCpViewport.lineWidth ?? 1);
  const face = picking && hover?.figureId === figure.id ? hover.face : null;
  const ring = face !== null && scene ? heldFaceFacesOf(scene).rings[face] : undefined;
  const model = views?.model ?? null;
  const ringPoints = useMemo(() => {
    if (!model || !ring || ring.length < 3) return null;
    const inner = insetRing(
      ring.map((point) => overlayModelToCss(model, point)),
      ringInsetPx(FACE_RING_PX, CP_CREASE_WIDTH_FACTOR * lineWidth)
    );
    return inner ? pointsOf(inner) : null;
  }, [model, ring, lineWidth]);
  if (!views || !row || isFolded3dFigure(figure)) return null;
  const lit = face !== null && scene ? litFaceOf(scene, face, figure, views.user) : null;
  const dotAt = dot ? overlayModelToCss(views.model, dot) : null;
  if (!ringPoints && !lit && !dotAt) return null;
  return (
    <svg className={styles.marks} aria-hidden="true" data-held-face-marks={figure.id}>
      {lit && <polygon className={styles.lit} data-held-face-lit={face} points={lit} />}
      {ringPoints && (
        <polygon
          className={styles.ring}
          data-held-face-ring={face}
          points={ringPoints}
          strokeWidth={FACE_RING_PX}
        />
      )}
      {dotAt && <HeldFaceDot at={dotAt} />}
    </svg>
  );
}
