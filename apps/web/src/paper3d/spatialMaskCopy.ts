import type { SpatialDrawPlane } from './spatialDrawPlan';
import type { SpatialInkGroup } from './spatialInkPlan';

type Range = { start: number; count: number };

/**
 * The most indices one mesh's mask copy holds: 2,097,152, which is 8 MiB of
 * GPU memory for as long as the mesh stays loaded.
 *
 * The copy buys calls with memory. The owner's model (940 one-face display
 * layers in a partial order, whose 1,849 masks of more than one run take
 * 54,748 runs) copies 536,097 indices, 2.1 MB: the cap holds it four times
 * over. Admission bounds the copy far less tightly. A frame may draw
 * 2,000,000 mask triangles (`SPATIAL_DRAWS`), so both sides of a model at
 * that budget would copy 48 MB, and the worker keeps up to 64 meshes loaded
 * (`MAX_LIVE_FOLDED_MESHES`): a Diagram holds one per 3D step, all of one
 * model. 8 MiB keeps a mesh's copy within about three times what a dense
 * figure's position textures take (three RGBA32F at 256², 3 MiB). Past it,
 * masks keep their runs: the same picture, in more calls.
 */
export const SPATIAL_MASK_COPY_INDICES = 2 * 1024 * 1024;

/** A mesh's mask copy: the indices to upload, and which mask is where. */
export interface SpatialMaskCopy {
  /** The copied masks' triangles, a mask a run: the mesh's `maskIndices`. */
  indices: Uint32Array;
  /**
   * Each copied mask's run of {@link indices}, keyed by the plans' own list
   * of its runs of the face buffer (the list `renderSpatialMesh` draws it
   * from): a group's `maskRanges`, an ink owner's side, a rank field draw's
   * `ranges`. The plans hand every group and owner that shares a mask the
   * same list, so a mask is copied once however many draw it.
   */
  runs: ReadonlyMap<readonly Range[], Range>;
}

/**
 * Every mask a frame of `plan` and `ink` draws in more than one call, its
 * triangles copied from `faceIndices` (the laid-out buffer the plans' runs
 * refer to) into one run of a second buffer, so the renderer draws it in one.
 *
 * The same picture, because of what a mask is: a union of triangles written
 * to the stencil with REPLACE under a constant reference, testing no bit it
 * writes, with the depth test off and colour and depth writes off
 * (`renderSpatialMesh`: a group's mask, a cycle's coverage, an owner's ink
 * mask, one value of a rank field). Each sample then ends as "covered by any
 * of them" whatever the order and however many calls carry them, and the face
 * shader places a vertex by its index alone, so a triangle copied index for
 * index covers the samples it covered where it was. Which call carries a
 * triangle changes no sample; only a triangle lost or added could, and the
 * copy takes exactly the triangles of the mask's runs, in their order.
 *
 * A mask of one run already draws in one call and is left as it is. The
 * masks are taken plane by plane, front then back, in the plan's order; then
 * the ink owners' (the plan's own lists, already taken); then the rank
 * fields' draws, each value its own mask, since values overwrite each other
 * and only a value's own runs may share a call. One that would take the copy
 * past `limit` keeps its runs, and a later, smaller one may still fit. So
 * does a mask with a run that is not whole triangles inside the buffer, which
 * the plans never make.
 */
export function spatialMaskCopy(
  faceIndices: Uint32Array,
  plan: readonly SpatialDrawPlane[],
  ink: readonly SpatialInkGroup[],
  limit = SPATIAL_MASK_COPY_INDICES
): SpatialMaskCopy {
  const masks: (readonly Range[])[] = [];
  const seen = new Set<readonly Range[]>();
  const take = (ranges: readonly Range[]) => {
    if (ranges.length < 2 || seen.has(ranges)) return;
    seen.add(ranges);
    masks.push(ranges);
  };
  for (const { front, back } of plan)
    for (const { maskRanges } of [...front, ...back]) take(maskRanges);
  for (const { owners } of ink)
    for (const owner of owners) {
      take(owner.front);
      take(owner.back);
    }
  for (const { rank } of ink)
    for (const test of [rank?.front, rank?.back])
      for (const { ranges } of test?.field.draws ?? []) take(ranges);

  const copied: { ranges: readonly Range[]; count: number }[] = [];
  let size = 0;
  for (const ranges of masks) {
    if (!ranges.every(({ start, count }) => wholeTriangles(start, count, faceIndices.length)))
      continue;
    const count = ranges.reduce((n, range) => n + range.count, 0);
    if (size + count > limit) continue;
    copied.push({ ranges, count });
    size += count;
  }
  const indices = new Uint32Array(size);
  const runs = new Map<readonly Range[], Range>();
  let at = 0;
  for (const { ranges, count } of copied) {
    runs.set(ranges, { start: at, count });
    for (const { start, count: n } of ranges) {
      indices.set(faceIndices.subarray(start, start + n), at);
      at += n;
    }
  }
  return { indices, runs };
}

/** Whether indices `[start, start + count)` are whole triangles of a buffer of `length`. */
function wholeTriangles(start: number, count: number, length: number): boolean {
  return (
    Number.isInteger(start) &&
    Number.isInteger(count) &&
    start >= 0 &&
    count >= 0 &&
    start % 3 === 0 &&
    count % 3 === 0 &&
    start + count <= length
  );
}
