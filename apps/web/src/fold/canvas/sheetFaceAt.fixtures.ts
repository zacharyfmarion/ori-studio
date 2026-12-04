/**
 * What `sheetFaceAt` (`foldPicking.ts`) must answer, for its tests: the scan
 * it replaced, every face in order, kept here as the reference; and the
 * sheet points to ask it at.
 *
 * Test-only.
 */
import { insideConvex } from '../../cp-workspace/picking/polygonContains';
import type { Point } from '../../lib/geometry';
import type { SheetPoint } from '../document/foldSequenceDocument';
import type { FoldScene } from '../engine/foldEngineWire';

/** The first face whose paper holds a sheet point, with a transform to place it by: every face tested, in order. */
export function sheetFaceByScan(
  scene: FoldScene,
  [x, y]: SheetPoint,
  epsilon = 1e-7
): number | null {
  for (const [face, { points }] of scene.faces.entries()) {
    const outline = points.map((vertex) => scene.sheet_points[vertex]);
    if (outline.some((corner) => corner === undefined)) continue;
    if (!insideConvex(outline as Point[], { x, y }, epsilon)) continue;
    if (scene.face_transforms[face]) return face;
  }
  return null;
}

/**
 * The scene's own sheet points — each vertex, each crease's ends and middle,
 * and `extra` — then `count` points from a seeded stream over the sheet's
 * box and a tenth of it round every side.
 */
export function sheetProbes(
  scene: FoldScene,
  count: number,
  extra: readonly SheetPoint[] = [],
  seed = 1
): SheetPoint[] {
  const probes: SheetPoint[] = [...extra, ...scene.sheet_points.map((p): SheetPoint => [p.x, p.y])];
  for (const { from, to } of scene.creases)
    probes.push([from.x, from.y], [to.x, to.y], [(from.x + to.x) / 2, (from.y + to.y) / 2]);
  const xs = scene.sheet_points.map((p) => p.x);
  const ys = scene.sheet_points.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const [mx, my] = [(x1 - x0) / 10, (y1 - y0) / 10];
  let state = seed;
  const random = () => {
    state = (state * 1103515245 + 12345) % 2 ** 31;
    return state / 2 ** 31;
  };
  for (let k = 0; k < count; k += 1)
    probes.push([x0 - mx + (x1 - x0 + 2 * mx) * random(), y0 - my + (y1 - y0 + 2 * my) * random()]);
  return probes;
}
