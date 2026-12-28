/**
 * The order a figure shows, carried onto the fold that holds another face
 * still (`implementation-plans/hold-still-face.md`, D6 and build decision 7):
 * a re-hold folds again seeded with the order on screen, so the order never
 * changes, where folding from scratch from a face across the paper picks
 * another one (measured on the kabuto: 14 of 22 spots).
 *
 * - **Relations** (`layerOrderSceneRelations`) are written from the starting
 *   face's front: `upper` nearer a viewer of it. The kernel numbers faces the
 *   same whichever face a fold holds (only the source's digest hashes the
 *   starting face), so the pairs name the same faces on the re-held source;
 *   only a face across the paper looks from the other way, and then every
 *   pair swaps ({@link relationsHeldBy}).
 * - **A record of the order shown**, for a figure that has none but whose
 *   fold has more than one order: a fold seeded with an order remembers it
 *   nowhere else, so a reopen, Another solution and a Refold would each find
 *   another. {@link shownOrderRecord} names that order the way a saved record
 *   names one (`lib/layerOrder/layerOrderRecord.ts`): each face by its
 *   centroid on the paper and its area, each overlapping pair by FOLD's
 *   `faceOrders` sign, which is the paper's own and never the view's. It is
 *   no record to keep: the host engine restores it onto the re-held source
 *   and saves the order it shows (zero constraints, the free pairs alone),
 *   and the caller keeps that only when its relations are the ones seeded
 *   ({@link sameRelations}). A face whose centroid is not where the engine
 *   names it (a sliver) is then not found, and the figure keeps no record
 *   rather than another order.
 *
 * Pure: no store, no kernel, no engine.
 */
import type { OristudioCpFoldedPaperScene } from '../../engine/oristudioCpTypes';
import type {
  LayerOrderFace,
  LayerOrderPair,
  LayerOrderRecord,
} from '../../lib/layerOrder/layerOrderRecord';
import { ringArea, ringCentroid } from '../../layer-order/panes/layerPaneFigure';

/** `relations` as a fold holding a face across the paper from the old one takes them: every pair swapped. */
export function relationsHeldBy(relations: Uint32Array, otherSide: boolean): Uint32Array {
  if (!otherSide) return relations;
  const swapped = new Uint32Array(relations.length);
  for (let i = 0; i + 1 < relations.length; i += 2) {
    swapped[i] = relations[i + 1]!;
    swapped[i + 1] = relations[i]!;
  }
  return swapped;
}

/** Whether two relation lists name the same pairs, each the same way up, whatever their order. */
export function sameRelations(a: Uint32Array, b: Uint32Array): boolean {
  if (a.length !== b.length) return false;
  const pairs = new Set<string>();
  for (let i = 0; i + 1 < a.length; i += 2) pairs.add(`${a[i]}:${a[i + 1]}`);
  for (let i = 0; i + 1 < b.length; i += 2) {
    if (!pairs.has(`${b[i]}:${b[i + 1]}`)) return false;
  }
  return pairs.size * 2 === a.length;
}

/**
 * The order `scene` shows as a record of no constraints: every pair of faces
 * stacked on a spot, the upper one first, with FOLD's sign (1 when it lies on
 * the lower face's front side, which is the side a viewer of the scene sees
 * of that face when it shows its front in this pass). Each pair once. Points
 * are in the crease pattern's coordinates. Null when the scene names no face
 * on the paper (a schema before `sheet_points`) or stacks nothing.
 */
export function shownOrderRecord(
  scene: Pick<OristudioCpFoldedPaperScene, 'faces' | 'subfaces' | 'sheet_points'>
): LayerOrderRecord | null {
  if (scene.sheet_points.length === 0) return null;
  const faces: LayerOrderFace[] = [];
  /** Per scene face, its index in `faces`; -1 for one the paper names no ring of. */
  const named = new Map<number, number>();
  const nameOf = (face: number): number => {
    const known = named.get(face);
    if (known !== undefined) return known;
    const ring = (scene.faces[face]?.points ?? []).flatMap((point) => {
      const at = scene.sheet_points[point];
      return at ? [at] : [];
    });
    const centroid = ring.length >= 3 ? ringCentroid(ring) : null;
    const area = ringArea(ring);
    const index =
      centroid && area > 0 ? faces.push({ at: [centroid.x, centroid.y], area }) - 1 : -1;
    named.set(face, index);
    return index;
  };
  const order: LayerOrderPair[] = [];
  const seen = new Set<string>();
  for (const { faces_top_to_bottom: stack } of scene.subfaces) {
    for (let i = 0; i < stack.length; i += 1) {
      for (let j = i + 1; j < stack.length; j += 1) {
        const upper = stack[i]!;
        const lower = stack[j]!;
        const key = upper < lower ? `${upper}:${lower}` : `${lower}:${upper}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const f = nameOf(upper);
        const g = nameOf(lower);
        if (f < 0 || g < 0) continue;
        order.push([f, g, scene.faces[lower]?.front_up ? 1 : -1]);
      }
    }
  }
  return order.length > 0 ? { faces, constraints: [], order } : null;
}
