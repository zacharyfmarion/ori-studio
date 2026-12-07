import { useMemo } from 'react';
import type { FoldModelDirection } from '../../document/foldSequenceDocument';
import type { FoldOverlayInks, FoldOverlayMarks } from '../foldPaneOverlays';
import type { FoldPaneCreaseLine } from '../foldPaneScenes';
import type { FoldPickIndex } from '../foldPicking';
import type { FoldPlacedMap } from '../placed/foldPlacedMap';
import { foldPlacedVertexGuides } from '../placed/foldPlacedVertexGuides';
import type { FoldVertexPreview } from './useFoldVertexStep';
import { vertexCreaseLines, vertexOverlayMarks } from './vertexOverlay';

const NONE: readonly boolean[] = [];
const NO_CREASES: readonly FoldPaneCreaseLine[] = [];

/**
 * A vertex tool's marks over the folded pane (`vertexOverlay`), once the
 * engine has described its flap, line or fan: from its answer for the fold
 * as it will be folded when there is one (a squash's spine where it was
 * aimed), else its first, with where the spine was aimed (`target`) drawn
 * faint when that fold was refused. Rebuilt when those, the fourth crease
 * taken, or the pane's inks change — never on a pointer move, which redraws
 * the overlay with them as they are. A new 3D camera frame reprojects the
 * marks and diagram creases onto the visible material of the flap.
 */
export function useFoldVertexGuides(
  index: FoldPickIndex | null,
  vertex: FoldVertexPreview | null,
  target: FoldModelDirection | null,
  inks: FoldOverlayInks | null,
  map: FoldPlacedMap | null
): { marks: FoldOverlayMarks | null; placedCreases: readonly FoldPaneCreaseLine[] } {
  const answered = vertex?.answer?.analysis ?? null;
  const analysis = answered ?? vertex?.base?.analysis ?? null;
  const emergent = vertex?.emergent ?? null;
  const emergents = vertex?.base?.emergents ?? NONE;
  // The tools keep the target until it is aimed again: its identity is its value.
  const aimed = answered ? null : target;
  const direction = vertex?.direction;
  return useMemo(() => {
    if (!index || !analysis) return { marks: null, placedCreases: NO_CREASES };
    const marks = inks
      ? vertexOverlayMarks(
          index,
          { analysis, emergent, emergents, aimed: aimed && [aimed[0], aimed[1]] },
          inks
        )
      : null;
    if (!index.placed) return { marks, placedCreases: NO_CREASES };
    if (!map || !direction) return { marks: null, placedCreases: NO_CREASES };
    const creases = vertexCreaseLines(index, { analysis, emergent }, direction);
    const faces =
      analysis.kind === 'squash'
        ? [...analysis.lower, ...analysis.upper]
        : analysis.kind === 'petal'
          ? [...analysis.top, ...analysis.second]
          : analysis.layers;
    const placed = foldPlacedVertexGuides(index, map, faces, creases, marks);
    return { marks: placed.marks, placedCreases: placed.creases };
  }, [index, analysis, emergent, emergents, aimed, direction, inks, map]);
}

/**
 * A vertex tool's creases on the folded pane, each by the letter it folds by
 * as the viewer sees it (`vertexCreaseLines`), from the same answer its marks
 * are drawn from: none until the engine has described the fold. Null for no
 * vertex tool, whose fold the pane pictures by its action's line instead.
 */
export function useFoldVertexCreases(
  index: FoldPickIndex | null,
  vertex: FoldVertexPreview | null
): readonly FoldPaneCreaseLine[] | null {
  const vertexing = vertex !== null;
  const analysis = vertex?.answer?.analysis ?? vertex?.base?.analysis ?? null;
  const emergent = vertex?.emergent ?? null;
  const direction = vertex?.direction ?? null;
  return useMemo(() => {
    if (!vertexing) return null;
    return index && analysis && direction
      ? vertexCreaseLines(index, { analysis, emergent }, direction)
      : NO_CREASES;
  }, [vertexing, index, analysis, emergent, direction]);
}
