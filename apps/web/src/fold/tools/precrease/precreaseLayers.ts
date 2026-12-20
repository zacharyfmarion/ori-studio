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
 *   click on the folded paper the top layers there (a depth). Layers a fold
 *   the line crosses joins can only crease together (the engine's groups,
 *   `chosenLayerGroups`), so they are picked as one: a row picks every row
 *   joined to it, and all of them read as chosen — what is creased is what
 *   is chosen, never more. Unpicking the last layer goes back to the
 *   default.
 * - **Only layers the line can crease** are offered: those it crosses, and
 *   those creased along it already (a precrease of an earlier step there),
 *   which it creases again as the precrease of their flap does — within the
 *   extent, for a segment or a pinch, and never a layer it only runs along
 *   the folded or raw edge of.
 *
 * A layer is stored as its row's witness, a sheet point on the moving side
 * (`FoldCrossSectionRow.witness`), in a flaps seed; the op's `layers: 'chosen'`
 * says those points name layers.
 *
 * Pure: no React, no store, no engine.
 */
import type { Point } from '../../../lib/geometry';
import type {
  FoldCrossSection,
  FoldCrossSectionRow,
  FoldLayerGroup,
  FoldLayerJoin,
} from '../../engine/foldEngineWire';
import type { FoldToolId } from '../foldToolCatalog';
import type { FoldPick } from '../../canvas/foldPicking';
import { FOLD_TOP_FLAP, type FoldLayer, type FoldToolSeed } from '../foldToolState';

/** A tool and its picks, as the tools hold them or as a step's intent names them. */
export interface FoldPrecreasePicks {
  tool: FoldToolId | 'precrease';
  picks: readonly FoldPick[];
}

/**
 * Whether the tools' Layers section picks layers rather than flaps: a
 * precrease's on flat paper. On a 3D state — its first pick placed on a
 * plane, the plane the step names (`on`) — a precrease's rows, chips and
 * depth pick flaps as every other fold's do, carried with what the fold
 * carries, and the window says why (`FoldPreview.layersFlatOnly`): only flat
 * paper chooses layers, and the engine refuses it there (`placed_parent`).
 * The one test of flat paper for a precrease: `choosesLayers` and the
 * groups the section offers (`usePrecreaseLayerGroups`) ask it too.
 */
export function picksLayers(tools: FoldPrecreasePicks): boolean {
  return tools.tool === 'precrease' && tools.picks[0]?.placed === undefined;
}

/**
 * Whether a precrease built with `seed` creases only the layers it chooses:
 * the tool's own picks of layers or of a depth, where its Layers section
 * picks layers (`picksLayers`). The default top flap, and a seed of flaps or
 * every layer a fix or another tool left, carry as before; so does every
 * pick on a 3D state.
 */
export function choosesLayers(
  tools: FoldPrecreasePicks,
  seed: Pick<FoldToolSeed, 'scope'>
): boolean {
  return picksLayers(tools) && (seed.scope === 'layers' || seed.scope === 'depth');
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
export function distanceAlongSection(
  section: Pick<FoldCrossSection, 'from' | 'to'>,
  at: Point
): number | null {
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
 * Per section row, whether a precrease can choose it: the line crosses it or
 * is creased along it already, and — for a segment or a pinch — meets it
 * within the stretch.
 */
export function offeredRows(
  section: Pick<FoldCrossSection, 'rows'>,
  stretch: FoldExtentStretch | null
): boolean[] {
  return section.rows.map(
    (row) =>
      (row.crossed || row.creased) &&
      (stretch === null ||
        row.spans.some(
          ([start, end]) => Math.min(stretch[1], end) - Math.max(stretch[0], start) > CROSSES
        ))
  );
}

/**
 * What picking one row chooses: the rows a precrease through chosen layers
 * can only crease together with it, and what it creases of them.
 */
export interface FoldLayerPick {
  /**
   * The rows picked as one, ascending: the row and every row a fold the line
   * crosses joins to it. None when the line can't crease it there
   * (`offeredRows`).
   */
  rows: readonly number[];
  /**
   * The faces it creases: the engine's group (`FoldLayerGroup.faces`), the
   * faces the line crosses, or those that turn about a crease along it.
   */
  faces: readonly number[];
  /** The folded edges that join those rows, which the canvas lights. */
  joins: readonly FoldLayerJoin[];
}

const NOT_OFFERED: FoldLayerPick = { rows: [], faces: [], joins: [] };

/**
 * Per section row, what picking it chooses (`FoldLayerPick`), from the
 * engine's groups (`chosenLayerGroups`): every row holding a face of a
 * group one of its faces is in. While the groups are on their way — or the
 * engine refused them — each row the line can crease (`offered`) is picked
 * alone, and the engine's answer, when it comes, shows any row it joins.
 */
export function layerPicks(
  section: Pick<FoldCrossSection, 'rows'>,
  groups: readonly FoldLayerGroup[] | null,
  offered: readonly boolean[]
): FoldLayerPick[] {
  if (!groups) {
    return section.rows.map((row, index) =>
      offered[index] ? { rows: [index], faces: row.faces, joins: [] } : NOT_OFFERED
    );
  }
  const groupOf = new Map<number, number>();
  groups.forEach((group, k) => group.faces.forEach((face) => groupOf.set(face, k)));
  const rowsOf = groups.map(() => new Set<number>());
  section.rows.forEach((row, index) =>
    row.faces.forEach((face) => {
      const k = groupOf.get(face);
      if (k !== undefined) rowsOf[k]?.add(index);
    })
  );
  return section.rows.map((row) => {
    const taken = [...new Set(row.faces.flatMap((face) => groupOf.get(face) ?? []))].sort(
      (a, b) => a - b
    );
    if (taken.length === 0) return NOT_OFFERED;
    const picked = taken.flatMap((k) => groups[k] ?? []);
    return {
      rows: [...new Set(taken.flatMap((k) => [...(rowsOf[k] ?? [])]))].sort((a, b) => a - b),
      faces: picked.flatMap((group) => group.faces),
      joins: picked.flatMap((group) => group.joins),
    };
  });
}

/**
 * The seed after `rows` are picked as one: all chosen, or — when every one
 * already is — all let go; letting go of the last chosen layer is the
 * default again. A row is never chosen without the rows picked with it.
 */
export function toggledRows(
  seed: FoldToolSeed,
  section: Pick<FoldCrossSection, 'rows'>,
  rows: readonly number[]
): FoldToolSeed {
  const layers = rows.flatMap((index) => {
    const row = section.rows[index];
    return row ? [layerOfRow(row)] : [];
  });
  if (layers.length === 0) return seed;
  const picked = seed.scope === 'layers' ? seed.layers : [];
  const all = layers.every((layer) => picked.some((each) => sameLayer(each, layer)));
  const next = all
    ? picked.filter((each) => !layers.some((layer) => sameLayer(each, layer)))
    : [...picked, ...layers.filter((layer) => !picked.some((each) => sameLayer(each, layer)))];
  return next.length > 0 ? { scope: 'layers', layers: next } : FOLD_TOP_FLAP;
}

/**
 * The rows a flap's chip picks in a precrease: what picking each of its rows
 * the line can crease chooses, together — a layer creased along the line
 * already with the rest of its flap.
 */
export function flapLayerRows(
  section: Pick<FoldCrossSection, 'rows'>,
  flap: number,
  picks: readonly FoldLayerPick[]
): number[] {
  const rows = section.rows.flatMap((row, index) =>
    row.flap === flap ? (picks[index]?.rows ?? []) : []
  );
  return [...new Set(rows)].sort((a, b) => a - b);
}

/**
 * What the pointer over a row, or over a flap's chip, would choose
 * (`FoldLayerPick`): the faces it would crease, lit on the canvas, and the
 * folded edges that join them. Null over neither.
 */
export function hoveredLayerPick(
  section: Pick<FoldCrossSection, 'rows'>,
  picks: readonly FoldLayerPick[],
  hovered: { row: number | null; flap: number | null }
): FoldLayerPick | null {
  if (hovered.row !== null) return picks[hovered.row] ?? null;
  if (hovered.flap === null) return null;
  const rows = section.rows.flatMap((row, index) =>
    row.flap === hovered.flap ? [picks[index] ?? NOT_OFFERED] : []
  );
  return {
    rows: flapLayerRows(section, hovered.flap, picks),
    faces: [...new Set(rows.flatMap((pick) => pick.faces))],
    joins: uniqueJoins(rows.flatMap((pick) => pick.joins)),
  };
}

/** Each folded edge once, by its edge. */
export function uniqueJoins(joins: readonly FoldLayerJoin[]): FoldLayerJoin[] {
  const seen = new Set<number>();
  return joins.filter((join) => (seen.has(join.edge) ? false : (seen.add(join.edge), true)));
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
  const creased = section.rows.flatMap((row, index) =>
    row.faces.some((face) => creasedFaces.has(face)) ? [index] : []
  );
  if (seed?.scope !== 'layers') return { chosen: seed?.scope === 'depth' ? creased : [], creased };
  const chosen = section.rows.flatMap((row, index) =>
    seed.layers.some((layer) => sameLayer(layer, row)) ? [index] : []
  );
  return { chosen, creased: [...new Set([...creased, ...chosen])].sort((a, b) => a - b) };
}
