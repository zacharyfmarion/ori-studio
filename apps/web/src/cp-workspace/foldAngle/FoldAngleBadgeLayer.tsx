/**
 * Fold-angle readouts at crease midpoints, as a DOM layer over a canvas: the
 * badges a plan (`planFoldAngleBadges`) placed, each the number (`-90°`) or,
 * with little room, a dot. Edit's canvas (`CpFoldAngleLayer`) and Fold's
 * crease-pattern pane (`FoldCreaseAngleBadges`) draw the same badge; where the
 * badges go, and on which camera, is theirs.
 *
 * The container is positioned over its parent and passes every pointer
 * through. Its ref is the caller's, for a layer that pans by moving the
 * container (`usePannedOverlayView`).
 */
import { forwardRef } from 'react';
import { formatFoldAngle } from '../../lib/foldAngle';
import type { FoldAngleBadge } from './foldAngleBadges';
import styles from './FoldAngleBadgeLayer.module.css';

export interface FoldAngleBadgeLayerProps {
  /** The creases' badges. */
  badges: readonly FoldAngleBadge[];
  /** A tool's proposed creases' badges, accented as a proposal; keyed apart from `badges`. */
  candidates?: readonly FoldAngleBadge[];
}

export const FoldAngleBadgeLayer = forwardRef<HTMLDivElement, FoldAngleBadgeLayerProps>(
  function FoldAngleBadgeLayer({ badges, candidates = [] }, ref) {
    return (
      <div
        ref={ref}
        className={styles.layer}
        data-fold-angle-badges=""
        style={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          overflow: 'visible',
          // Same band as the measure and text layers: above the WebGL canvas and
          // grid, below the annotation overlay.
          zIndex: 7,
        }}
        aria-hidden="true"
      >
        {badges.map((badge) => (
          <Badge key={badge.lineId} badge={badge} />
        ))}
        {candidates.map((badge) => (
          <Badge key={`candidate-${badge.lineId}`} badge={badge} candidate />
        ))}
      </div>
    );
  }
);

function Badge({ badge, candidate = false }: { badge: FoldAngleBadge; candidate?: boolean }) {
  return (
    <div
      className={styles.badge}
      data-fold-angle-badge=""
      data-detail={badge.detail}
      data-candidate={candidate ? 'true' : undefined}
      style={{ transform: `translate(-50%, -50%) translate(${badge.at.x}px, ${badge.at.y}px)` }}
    >
      {badge.detail === 'number' ? formatFoldAngle(badge.degrees) : null}
    </div>
  );
}
