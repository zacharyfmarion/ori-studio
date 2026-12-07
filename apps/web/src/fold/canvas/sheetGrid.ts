/**
 * Faces looked up by where their boxes lie on the sheet: a grid over the
 * sheet, so a question about a sheet point visits the faces near it, not
 * every face, and the many asked at once (each landmark's visibility on a
 * 3D frame, each crease-pattern point a plane's pick index keeps) cost what
 * the paper there costs.
 *
 * Two lookups share it, each handing it the boxes its own test needs: the
 * folded pane's map of a 3D state (`placed/foldPlacedMap.ts`, `facesAt`) and
 * a scene's sheet lookup (`foldPicking.ts`, `sheetFaceAt`).
 *
 * Pure: no React, no store, no engine.
 */
import type { SheetPoint } from '../document/foldSequenceDocument';

/** A face's box in sheet points: least x, least y, greatest x, greatest y. */
export type SheetBox = readonly [number, number, number, number];

/** Under this many faces a grid costs more than it saves: every face is listed. */
const GRID_FACES = 16;
/** The most cells along a side. */
const GRID_SIDE = 64;

/**
 * The faces whose box, widened by `pad`, may hold a sheet point, each list in
 * face order. A face without a box (null) is never listed. A point outside
 * every widened box gets none.
 */
export function sheetGrid(
  boxes: readonly (SheetBox | null)[],
  pad: number
): (sheet: SheetPoint) => readonly number[] {
  const all = boxes.flatMap((box, face) => (box ? [face] : []));
  if (all.length < GRID_FACES) return () => all;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const face of all) {
    const [x0, y0, x1, y1] = boxes[face]!;
    minX = Math.min(minX, x0);
    minY = Math.min(minY, y0);
    maxX = Math.max(maxX, x1);
    maxY = Math.max(maxY, y1);
  }
  minX -= pad;
  minY -= pad;
  maxX += pad;
  maxY += pad;
  const side = Math.min(GRID_SIDE, Math.ceil(Math.sqrt(all.length)));
  const w = (maxX - minX) / side || 1;
  const h = (maxY - minY) / side || 1;
  // One rule for placing a box and finding a point: it only grows with the coordinate, so a point in a box is in its cells.
  const cell = (v: number, min: number, size: number) =>
    Math.min(side - 1, Math.max(0, Math.floor((v - min) / size)));
  const cells: number[][] = Array.from({ length: side * side }, () => []);
  for (const face of all) {
    const [x0, y0, x1, y1] = boxes[face]!;
    for (let j = cell(y0 - pad, minY, h); j <= cell(y1 + pad, minY, h); j += 1) {
      for (let i = cell(x0 - pad, minX, w); i <= cell(x1 + pad, minX, w); i += 1)
        cells[j * side + i]!.push(face);
    }
  }
  return ([x, y]) =>
    x < minX || x > maxX || y < minY || y > maxY
      ? []
      : cells[cell(y, minY, h) * side + cell(x, minX, w)]!;
}
