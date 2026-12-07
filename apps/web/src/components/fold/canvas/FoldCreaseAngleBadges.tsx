import { useMemo } from 'react';
import { overlayModelToCss } from '../../../cp-workspace/annotations/annotationTransform';
import type { CpOverlayView } from '../../../cp-workspace/CreasePatternWebglCanvas';
import { planFoldAngleBadges } from '../../../cp-workspace/foldAngle/foldAngleBadges';
import { FoldAngleBadgeLayer } from '../../../cp-workspace/foldAngle/FoldAngleBadgeLayer';
import {
  foldCreaseAngleBadgeInputs,
  type FoldCreasePatternLines,
} from '../../../fold/canvas/foldCreasePatternLines';
import { useWorkspaceStore } from '../../../store/workspaceStore';

/**
 * The crease-pattern pane's fold-angle badges: each crease of a 3D state that
 * stands short of flat with its number at its middle, as Edit's canvas badges
 * the same pattern — Edit's plan (`planFoldAngleBadges`), its badge
 * (`FoldAngleBadgeLayer`), and Edit's View switch for them, which Fold's pane
 * follows as it follows Edit's line style. Nothing on a flat state.
 *
 * `view` is the pane's camera, the pane's frame (sheet units) to CSS px.
 */
export function FoldCreaseAngleBadges({
  lines,
  view,
}: {
  lines: FoldCreasePatternLines | null;
  view: CpOverlayView;
}) {
  const visible = useWorkspaceStore(
    (state) => state.oristudioCpViewport.foldAngleLabelsVisible !== false
  );
  const badges = useMemo(
    () =>
      lines && visible
        ? planFoldAngleBadges(
            foldCreaseAngleBadgeInputs(lines, (point) => overlayModelToCss(view, point))
          )
        : [],
    [lines, view, visible]
  );
  if (badges.length === 0) return null;
  return <FoldAngleBadgeLayer badges={badges} />;
}
