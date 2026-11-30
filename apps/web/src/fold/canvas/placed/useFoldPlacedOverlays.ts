import { useCallback, useMemo, useState } from 'react';
import type { FillGeometry, Rgba } from '../../../cp-workspace/renderer/types';
import type { Point } from '../../../lib/geometry';
import type { SpatialFaceFills } from '../../../paper3d/spatialFaceFills';
import type { FoldPlacedScene } from '../../engine/foldEngineWire';
import type { FoldStepBuild } from '../../tools/foldStepBuilder';
import { foldHoverEcho } from '../foldPaneOverlays';
import type { FoldHit, FoldPick } from '../foldPicking';
import type { FoldCanvasInks } from '../useFoldCanvasInks';
import { foldPlacedDimFills, foldPlacedFill, foldPlacedLocatedLine } from './foldPlacedOverlays';
import type { FoldPlacedPicks } from './useFoldPlacedPicking';

/** What the folded pane draws of a tool on a 3D state, beside the picks its map places. */
export interface FoldPlacedOverlays {
  /** The located line across the picked plane's paper, where the pane draws it; null for none, or on a flat state. */
  located: readonly (readonly [Point, Point])[] | null;
  /** Refused ink for the located line, when the engine refuses the fold ("Held paper"). */
  locatedInk: Rgba | null;
  /** The moving set's tint where the pane draws it, on a 3D state; the flat tint as it is on a flat one. */
  tint: (flat: FillGeometry | null) => FillGeometry | null;
  /** Paper of other planes than the first pick's, dimmed on the picture. */
  faceFills: SpatialFaceFills | null;
  /** The point a click on the crease-pattern pane would take, placed on the 3D picture through its face; null on a flat state. */
  echo: FoldPick | null;
  /** The crease-pattern pane's hover, for the echo. */
  onCreaseHover: (hit: FoldHit | null) => void;
}

/**
 * The tool's overlays on a 3D state (`foldPlacedOverlays.ts`): the located
 * line and the moving set's tint carried onto the picture, the other planes
 * dimmed once a pick has fixed one, and the crease-pattern pane's hover
 * echoed on the 3D model. On a flat state, nothing changes.
 */
export function useFoldPlacedOverlays(input: {
  /** The pane is 3D (`FoldStateView.placed`). */
  placed: boolean;
  scene: FoldPlacedScene | null;
  picks: FoldPlacedPicks;
  /** The plane the first pick fixed; null before it. */
  plane: number | null;
  build: FoldStepBuild;
  refused: boolean;
  inks: FoldCanvasInks | null;
}): FoldPlacedOverlays {
  const { placed, scene, picks, plane, build, refused, inks } = input;
  const index = placed ? picks.index : null;
  const sceneLine = build.status === 'built' ? build.sceneLine : null;
  const located = useMemo(() => {
    const line = index && sceneLine ? foldPlacedLocatedLine(index, sceneLine) : null;
    return line ? [line] : null;
  }, [index, sceneLine]);
  const toPane = index?.placed?.toPane ?? null;
  const tint = useCallback(
    (flat: FillGeometry | null) => (placed ? foldPlacedFill(flat, toPane) : flat),
    [placed, toPane]
  );
  const ground = inks?.ground ?? null;
  const faceFills = useMemo(() => (placed ? foldPlacedDimFills(scene, plane, ground) : null), [placed, scene, plane, ground]);
  const [echo, setEcho] = useState<FoldPick | null>(null);
  const onCreaseHover = useCallback((hit: FoldHit | null) => setEcho((was) => foldHoverEcho(hit, was)), []);
  return {
    located,
    locatedInk: placed && refused && inks ? inks.danger : null,
    tint,
    faceFills,
    echo: placed ? echo : null,
    onCreaseHover,
  };
}
