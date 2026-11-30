/**
 * A precrease through chosen layers (`FoldPrecreaseOp.layers: 'chosen'`, the
 * engine's `fold/chosen.rs`), as the Precrease tool's Layers section picks
 * it: the same section, rows and chips every fold along a line offers, but a
 * row picks its own layer rather than its flap, and a flap's chip every
 * layer of that flap.
 *
 * - **Nothing picked** is today's precrease: the top flap, and every layer a
 *   fold of it carries. Nothing new is stored, so a step reads as it always
 *   did.
 * - **A pick** chooses layers: a row its layer, a chip its flap's layers, a
 *   click on the folded paper the top layers there (a depth). The engine
 *   creases those, and the layers the line joins to them where it crosses a
 *   fold or a crease — the rows the section's brackets join on the line —
 *   which the picker shows as creased with them. Unpicking the last layer
 *   goes back to the default.
 * - **Only layers the line crosses** are offered: within the extent, for a
 *   segment or a pinch, and never a layer it only runs along.
 *
 * A layer is stored as its row's witness, a sheet point on the moving side
 * (`FoldCrossSectionRow.witness`), in a flaps seed; the op's `layers: 'chosen'`
 * says those points name layers.
 *
 * Pure: no React, no store, no engine.
 */
import type { Point } from '../../../lib/geometry';
import type { FoldCrossSection, FoldCrossSectionRow } from '../../engine/foldEngineWire';
import type { FoldToolId } from '../foldToolCatalog';
import { FOLD_TOP_FLAP, type FoldLayer, type FoldToolSeed } from '../foldToolState';

/**
 * Whether a precrease built with `seed` creases only the layers it chooses:
 * the tool's own picks of layers or of a depth. The default top flap, and a
 * seed of flaps or every layer a fix or another tool left, carry as before.
 */
export function choosesLayers(tool: FoldToolId | 'precrease', seed: Pick<FoldToolSeed, 'scope'>): boolean {
  return tool === 'precrease' && (seed.scope === 'layers' || seed.scope === 'depth');
}

/** A section row as a layer the seed names. */
export function layerOfRow(row: Pick<FoldCrossSectionRow, 'faces' | 'witness'>): FoldLayer {
  return { faces: row.faces, witness: row.witness };
}

/** The same layer, by its faces: how a new section of the same line finds a pick again. */
export function sameLayer(a: Pick<FoldLayer, 'faces'>, b: Pick<FoldLayer, 'faces'>): boolean {
  return a.faces.length === b.faces.length && a.faces.every((face, k) => face === b.faces[k]);
}

/** The stretch of the section's line an extent covers, as distances from its `from`. */
export type FoldExtentStretch = readonly [number, number];

/** How far a row must run within the stretch to be crossed there: a touch at an end does not count. */
const CROSSES = 1e-7;

/** A scene point taken square onto the section's line, as a distance from its start. */
export function distanceAlongSection(section: Pick<FoldCrossSection, 'from' | 'to'>, at: Point): number | null {
  const dx = section.to.x - section.from.x;
  const dy = section.to.y - section.from.y;
  const length = Math.hypot(dx, dy);
  if (!(length > 0)) return null;
  return ((at.x - section.from.x) * dx + (at.y - section.from.y) * dy) / length;
}

/**
 * The stretch of a segment between two scene points, or of a pinch `length`
 * scene units long centred on one, along the section's line. Null when the
 * section has no length to measure along.
 */
export function extentStretch(
  section: Pick<FoldCrossSection, 'from' | 'to'>,
  extent: { kind: 'segment'; from: Point; to: Point } | { kind: 'pinch'; at: Point; length: number }
): FoldExtentStretch | null {
  if (extent.kind === 'segment') {
    const a = distanceAlongSection(section, extent.from);
    const b = distanceAlongSection(section, extent.to);
    return a === null || b === null ? null : [Math.min(a, b), Math.max(a, b)];
  }
  const at = distanceAlongSection(section, extent.at);
  return at === null ? null : [at - extent.length / 2, at + extent.length / 2];
}

/**
 * Per section row, whether a precrease can choose it: the line crosses it,
 * and — for a segment or a pinch — does so within the stretch.
 */
export function offeredRows(section: Pick<FoldCrossSection, 'rows'>, stretch: FoldExtentStretch | null): boolean[] {
  return section.rows.map(
    (row) =>
      row.crossed &&
      (stretch === null ||
        row.spans.some(([start, end]) => Math.min(stretch[1], end) - Math.max(stretch[0], start) > CROSSES))
  );
}

/** The seed after a row's layer is picked or unpicked: the last one unpicked is the default again. */
export function toggledLayer(seed: FoldToolSeed, layer: FoldLayer): FoldToolSeed {
  const picked = seed.scope === 'layers' ? seed.layers : [];
  const has = picked.some((each) => sameLayer(each, layer));
  const next = has ? picked.filter((each) => !sameLayer(each, layer)) : [...picked, layer];
  return next.length > 0 ? { scope: 'layers', layers: next } : FOLD_TOP_FLAP;
}

/**
 * The seed after a flap's chip is pressed in a precrease: every offered layer
 * of that flap chosen, or — when every one already is — let go.
 */
export function toggledFlapLayers(
  seed: FoldToolSeed,
  section: Pick<FoldCrossSection, 'rows'>,
  flap: number,
  offered: readonly boolean[]
): FoldToolSeed {
  const layers = section.rows.flatMap((row, index) => (row.flap === flap && offered[index] ? [layerOfRow(row)] : []));
  if (layers.length === 0) return seed;
  const picked = seed.scope === 'layers' ? seed.layers : [];
  const all = layers.every((layer) => picked.some((each) => sameLayer(each, layer)));
  const next = all
    ? picked.filter((each) => !layers.some((layer) => sameLayer(each, layer)))
    : [...picked, ...layers.filter((layer) => !picked.some((each) => sameLayer(each, layer)))];
  return next.length > 0 ? { scope: 'layers', layers: next } : FOLD_TOP_FLAP;
}

/**
 * The rows a precrease through chosen layers picks and creases, as indices
 * into the section's rows: `chosen`, the rows of the layers the seed names,
 * and `creased`, every row with a face the engine creases (`moving`), the
 * chosen ones and those the line joins to them. A depth names no rows of
 * its own: every row it creases reads as chosen.
 */
export function chosenRows(
  section: Pick<FoldCrossSection, 'rows'>,
  seed: FoldToolSeed | null,
  moving: readonly number[] | null
): { chosen: number[]; creased: number[] } {
  const creasedFaces = new Set(moving ?? []);
  const creased = section.rows.flatMap((row, index) => (row.faces.some((face) => creasedFaces.has(face)) ? [index] : []));
  if (seed?.scope !== 'layers') return { chosen: seed?.scope === 'depth' ? creased : [], creased };
  const chosen = section.rows.flatMap((row, index) => (seed.layers.some((layer) => sameLayer(layer, row)) ? [index] : []));
  return { chosen, creased: [...new Set([...creased, ...chosen])].sort((a, b) => a - b) };
}
