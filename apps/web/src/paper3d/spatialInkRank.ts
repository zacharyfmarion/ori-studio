import type { SpatialPlaneSchedule } from './spatialDrawPlan';

/**
 * The ink's rank field: stencil bits 3–7, above the fill's two coverage bits
 * and the ink masks' one, so no pass of either touches it. A field holds,
 * at each pixel, the rank of the highest of a component's layers covering it,
 * counted from the bottom on the side the eye sees, and a run of creases
 * whose owner's blockers are every layer from some rank up tests that one
 * value instead of drawing its own mask.
 */
export const RANK_SHIFT = 3;
export const RANK_BITS = 0xf8;
/** Ranks a field tells apart: values 1–30, one band of ranks at a time;
 * every layer above the band writes 31, which no test passes. */
const BAND = 30;
const ABOVE = 31;

/** Which field a mask's rank test reads, and the value it passes at or
 * under (unshifted). */
export interface SpatialRankTest {
  field: number;
  ref: number;
}
export interface SpatialRankField {
  plane: number;
  /** The layers the field draws, each with the value it writes, in drawing
   * order: the band's layers bottom first, then every layer above it. */
  draws: { layers: number[]; value: number }[];
  /** Their triangles: what a load of the field draws. */
  triangles: number;
}

/**
 * The rank fields of `schedule`'s planes and the masks that may test one.
 *
 * A mask may when its layers are exactly the top ones of their component in
 * that side's order: every layer ranked at or over some `s` and none under
 * it (on the back, the order turned over). A pixel then shows the run's
 * crease exactly when no layer ranked `s` or over covers it, which is what
 * the field answers: the layers are drawn bottom first, each writing its
 * rank, so a pixel keeps the highest rank covering it. Ranks are counted per
 * component; nothing outside a mask's component is drawn into its field, so
 * an unrelated layer beside it, which an order never puts over its paper,
 * never masks it. A cyclic plane has no bottom-first order, and keeps its
 * masks.
 *
 * Each field covers one band of {@link BAND} ranks and writes {@link ABOVE}
 * for every layer over it, so a component of any depth needs one field per
 * band of `s`, each drawing the layers from the band's foot up.
 * `triangles[f]` is face `f`'s triangle count.
 */
export function spatialRankFields(
  schedule: readonly SpatialPlaneSchedule[],
  triangles: readonly number[]
): {
  tests: (SpatialRankTest | null)[][][];
  fields: SpatialRankField[];
} {
  const fields: SpatialRankField[] = [];
  const tests = schedule.map(({ layers, order, front, back }, plane) => {
    const sides = [front, back];
    if (layers.cyclic) return sides.map((side) => side.masks.map(() => null));
    const layerTriangles = layers.members.map((faces) =>
      faces.reduce((n, f) => n + triangles[f]!, 0)
    );
    return sides.map((side, s) => {
      const ordered = order.components.map((own) =>
        s === 0 ? own : [...own].reverse()
      );
      const rank: number[] = [];
      for (const own of ordered) own.forEach((layer, r) => (rank[layer] = r));
      const fieldOf = new Map<string, number>();
      return side.masks.map(({ layers: mask }) => {
        if (!mask.length) return null;
        const c = order.component[mask[0]!]!;
        const own = ordered[c]!;
        const s0 = own.length - mask.length;
        if (mask.some((l) => order.component[l] !== c || rank[l]! < s0))
          return null;
        const band = Math.floor((s0 - 1) / BAND);
        const foot = band * BAND;
        const key = `${c}:${band}`;
        let field = fieldOf.get(key);
        if (field === undefined) {
          field = fields.length;
          fieldOf.set(key, field);
          const draws = own
            .slice(foot, foot + BAND)
            .map((layer, i) => ({ layers: [layer], value: i + 1 }));
          if (own.length > foot + BAND)
            draws.push({ layers: own.slice(foot + BAND), value: ABOVE });
          fields.push({
            plane,
            draws,
            triangles: own
              .slice(foot)
              .reduce((n, layer) => n + layerTriangles[layer]!, 0),
          });
        }
        return { field, ref: s0 - foot };
      });
    });
  });
  return { tests, fields };
}

/** What one owner's runs of creases cost on each side of its plane. */
export interface SpatialInkOwnerWork {
  plane: number;
  /** Front then back: the triangles its own mask draws, a cycle's survivor
   * coverage included. */
  masks: readonly [number, number];
  /** Front then back: the rank field it may test instead, or -1. */
  fields: readonly [number, number];
}

/**
 * Which runs of creases test a rank field, on each side of their plane, and
 * the mask triangles the ink then draws per plane and side — the one
 * schedule the ink plan follows and the draw budget counts.
 *
 * Runs keep their order. A run whose one owner may test a field, on the side
 * its plane shows, belongs to a window: the runs of that plane and side that
 * test the same field with no load of another field between. A field stays
 * in the stencil until another is loaded, so a window loads its field once,
 * and takes it when that draws fewer triangles than its runs' own masks.
 * Any run that may load a field on either side of its plane ends the other
 * planes' windows, since the eye decides which side it shows; a run of the
 * same plane that tests another field on that side ends it too. Runs that
 * draw their masks (several owners, a cyclic plane, a mask that is not the
 * top of its component, or no mask) load nothing and end nothing.
 *
 * So no frame draws more than `work` on the sides it shows, and a run added
 * anywhere never makes `work` smaller: an aux piece's run, which the budget
 * counts before the mesh exists, can only cost more than it shows.
 */
export function spatialInkSchedule(
  runs: readonly (readonly SpatialInkOwnerWork[])[],
  fieldTriangles: readonly number[],
  planeCount: number
): { rank: [boolean, boolean][]; work: [number, number][] } {
  const work = Array.from(
    { length: planeCount },
    () => [0, 0] as [number, number]
  );
  const rank = runs.map(() => [false, false] as [boolean, boolean]);
  /** Per plane and side (`2 p + side`): the open window, its runs, what
   * their own masks draw, and its last run's place among the loading runs. */
  const open = new Map<
    number,
    { field: number; runs: number[]; masks: number; at: number }
  >();
  const close = (key: number) => {
    const window = open.get(key);
    if (!window) return;
    open.delete(key);
    const side = key & 1;
    const load = fieldTriangles[window.field]!;
    const takes = load < window.masks;
    work[key >> 1]![side] += takes ? load : window.masks;
    if (takes) for (const r of window.runs) rank[r]![side] = true;
  };
  // The loading runs so far, and where the current streak of one plane's began.
  let loading = 0,
    streakPlane = -1,
    streakStart = 0;
  runs.forEach((owners, r) => {
    const only = owners.length === 1 ? owners[0]! : null;
    if (!only || (only.fields[0] < 0 && only.fields[1] < 0)) {
      for (const { plane, masks } of owners) {
        work[plane]![0] += masks[0];
        work[plane]![1] += masks[1];
      }
      return;
    }
    if (only.plane !== streakPlane) {
      streakPlane = only.plane;
      streakStart = loading;
    }
    const at = loading++;
    for (const side of [0, 1] as const) {
      const field = only.fields[side];
      if (field < 0) {
        work[only.plane]![side] += only.masks[side];
        continue;
      }
      const key = 2 * only.plane + side;
      const window = open.get(key);
      if (window && window.field === field && window.at >= streakStart) {
        window.runs.push(r);
        window.masks += only.masks[side];
        window.at = at;
      } else {
        close(key);
        open.set(key, { field, runs: [r], masks: only.masks[side], at });
      }
    }
  });
  for (const key of [...open.keys()]) close(key);
  return { rank, work };
}
