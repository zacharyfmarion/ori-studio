import { useState } from 'react';
import { useRenderLoopGuard } from '../../../hooks/useRenderLoopGuard';
import { usePreparedSpatialMesh } from '../../../cp-workspace/folded/useSpatialFoldedMesh';
import type { Folded3dMesh } from '../../../paper3d/folded3dMesh';
import type { FoldSpatialScene } from '../../engine/foldEngineSpatialWire';
import type { FoldPlacedMesh } from './foldPlacedMesh';

/** What a 3D state's spread draws (`useFoldPlacedSpread`). */
export interface FoldPlacedSpread {
  /** The mesh the core draws: the spread mesh once its solve is in, else the state's own (`foldPlacedMesh`). */
  mesh: Folded3dMesh | null;
  /** The spatial amount the core poses that mesh at, its `displacementScale`: 0 until the spread mesh is drawn. */
  amount: number;
  /**
   * `idle` with no spread; `preparing` while its solve is on its way (the rest
   * mesh is drawn meanwhile); `ready`; `unavailable` where it cannot spread:
   * the skins fallback, which has no per-plane order (D17), or a solve that
   * failed.
   */
  status: 'idle' | 'preparing' | 'ready' | 'unavailable';
}

/**
 * A 3D state's layer spread (`implementation-plans/fold-3d-folds.md`, D17):
 * the rest mesh from the first frame, then the spread mesh when its solve
 * lands — vertex for vertex the rest mesh at 0 (`spatialBaseMesh`), so the
 * swap moves nothing — posed by a uniform, as Pose does. Each solve goes
 * through the shared spread service (`usePreparedSpatialMesh`), Edit's and
 * the Diagram's, which keeps one per model.
 *
 * Once a state's spread mesh is in it stays the drawn mesh while the state
 * is shown, the spread turned off included (posed at 0), so turning Spread
 * layers off and on uploads nothing new.
 */
export function useFoldPlacedSpread(spatial: FoldSpatialScene | null, built: FoldPlacedMesh | null, amount: number): FoldPlacedSpread {
  const material = built?.kind === 'material';
  const render = material ? spatial?.render : undefined;
  const prepared = usePreparedSpatialMesh(render, spatial?.aux_lines ?? null, material && amount > 0);
  const guard = useRenderLoopGuard('useFoldPlacedSpread');
  const [kept, setKept] = useState<{ render: FoldSpatialScene['render']; mesh: Folded3dMesh } | null>(null);
  if (render && prepared.mesh && kept?.mesh !== prepared.mesh) setKept(guard({ render, mesh: prepared.mesh }));
  const spread = prepared.mesh ?? (render && kept?.render === render ? kept.mesh : null);
  const status: FoldPlacedSpread['status'] =
    amount === 0 || !built
      ? 'idle'
      : !material || prepared.status === 'unavailable'
        ? 'unavailable'
        : spread
          ? 'ready'
          : 'preparing';
  return { mesh: spread ?? built?.mesh ?? null, amount: spread ? amount : 0, status };
}
