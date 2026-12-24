import { useCallback } from 'react';
import { ANALYTICS_EVENTS, track } from '../../analytics';
import type { OristudioCpOperationId } from '../../lib/oristudioCpCommands';
import type { CpOverlayView } from '../CreasePatternWebglCanvas';
import type { UseCpVertexPins } from '../pins/useCpVertexPins';
import type { ModelPoint } from '../renderer/types';
import { cpSuppressionBoxFromCommitPoints } from './suppressionBox';
import { useCpRegionActions } from './useCpRegions';

/** What the tools whose commit is no kernel command make of it: a pinned vertex, or a region. */
export function useWebSideToolCommit(
  vertexPins: UseCpVertexPins,
  webglOverlayView: CpOverlayView | null
): (operationId: OristudioCpOperationId, points: readonly ModelPoint[]) => void {
  // Verbs only — the rail tool's commit lands here and needs `addRegion`. The
  // full `useCpRegions` also derives each region's hidden-findings count, which
  // costs a pass over every diagnostic and which nothing on this path reads;
  // `CpRegionLayer` is the one consumer of that.
  const regionActions = useCpRegionActions();
  return useCallback(
    (operationId, points) => {
      if (operationId === 'VertexPin') {
        // The surface resolved the press to a vertex and committed its exact
        // position, so this is a toggle at a known point rather than a hit test.
        if (points[0]) vertexPins.toggle(points[0]);
      } else {
        const box = cpSuppressionBoxFromCommitPoints(points, webglOverlayView);
        if (box) {
          regionActions.addRegion(box);
          track(ANALYTICS_EVENTS.cpSuppressionRegionCreated, { source: 'tool' });
        }
      }
    },
    [regionActions, webglOverlayView, vertexPins]
  );
}
