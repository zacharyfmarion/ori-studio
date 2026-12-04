import type { Point } from '../../../lib/geometry';
import type { FoldSquashAnalysis } from '../../engine/foldEngineSquashWire';
import { alongLine, applyIsometry, chordOfConvex, invertIsometry, lineThrough, pointOnLine } from '../foldCanvasGeometry';
import type { FoldOverlayMarks } from '../foldPaneOverlays';
import type { FoldPaneCreaseLine } from '../foldPaneScenes';
import type { FoldPickIndex } from '../foldPicking';
import type { FoldPlacedMap } from './foldPlacedMap';
import { foldPlacedVisibleSegment } from './foldPlacedVisibleSegment';

/** Put the same crease, vertex and spine guides as a flat squash on the visible
 * walls of its flap. The fold analysis is in the working plane. Each material
 * face has its own placement when the layers are spread or the camera turns. */
export function foldPlacedSquashGuides(
  index: FoldPickIndex,
  map: FoldPlacedMap,
  flap: Pick<FoldSquashAnalysis, 'upper' | 'lower'>,
  creases: readonly FoldPaneCreaseLine[],
  marks: FoldOverlayMarks | null
) {
  const ids = new Set([...flap.upper, ...flap.lower]);
  const walls = index.scene.lineage.flatMap(({ id }, face) => {
    const transform = index.scene.face_transforms[face];
    if (!transform || !ids.has(id)) return [];
    return [{ face, outline: index.scene.faces[face]!.outline, toSheet: invertIsometry(transform) }];
  });
  function visible(a: Point, b: Point): [Point, Point][] {
    const axis = lineThrough(a, b);
    if (!axis) return [];
    const start = alongLine(axis, a);
    const end = alongLine(axis, b);
    return walls.flatMap(({ face, outline, toSheet }) => {
      const chord = chordOfConvex(outline, axis, 1e-7);
      if (!chord) return [];
      const lo = Math.max(chord[0], start);
      const hi = Math.min(chord[1], end);
      if (hi - lo < 1e-9) return [];
      const from = applyIsometry(toSheet, pointOnLine(axis, lo));
      const to = applyIsometry(toSheet, pointOnLine(axis, hi));
      return foldPlacedVisibleSegment(map, face, from, to);
    });
  }
  return {
    creases: creases.flatMap(crease => visible(...crease.line).map(line => ({ ...crease, line }))),
    marks: marks && {
      strokes: marks.strokes.flatMap(s => visible(s.a, s.b).map(([a, b]) => ({ ...s, a, b }))),
      dots: marks.dots.flatMap(dot => {
        for (const { face, toSheet } of walls) {
          const { x, y } = applyIsometry(toSheet, dot.at);
          if (!map.visibleOn(face, [x, y])) continue;
          const at = map.sheetOn(face, [x, y]);
          if (at) return [{ ...dot, at }];
        }
        return [];
      }),
    },
  };
}
