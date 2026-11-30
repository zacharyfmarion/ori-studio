/**
 * Creases that stand on a 3D state, as the tools pick and read them
 * (`implementation-plans/fold-3d-folds.md`, "Changing a fold that stands"):
 * "a fold along its hinge: click the flap, or its crease in either pane
 * (Existing crease mode)".
 *
 * - **A flap clicked** takes the crease it stands on ({@link foldFlapHinge}):
 *   the paper of the picked plane joined to the face under the pointer
 *   without crossing a crease that stands, when exactly one crease that
 *   stands bounds it. A base with several flaps standing round it names none,
 *   so a click there takes nothing, as off a crease today.
 * - **The letter** that keeps a crease that stands where it stands, as the
 *   eye sees it on the pick's face ({@link foldStandingLetter}): the tools
 *   take it up with the first pick, so the Fold angle row starts at the
 *   crease's own angle and the other letter is the one that swings it
 *   through flat.
 * - **The crease a line runs along** ({@link foldHingeAlong}): what a line
 *   fold turns about when it lays a standing flap flat, for D5's `up`.
 *
 * A crease stands while its angle is neither flat nor folded flat
 * (`foldOpenCreaseAngles`, the crease-pattern pane's own reading).
 *
 * Pure: no React, no store, no engine.
 */
import type { Point } from '../../lib/geometry';
import { FOLDED_3D_EDGE_ATTR_STRIDE, FOLDED_3D_FACE_ATTR_STRIDE } from '../../engine/oristudioCpTypes';
import type { FoldDirection, FoldModelLine } from '../document/foldSequenceDocument';
import type { FoldPlacedScene } from '../engine/foldEngineWire';
import { toPair, sideOf } from './foldCanvasGeometry';
import { foldOpenCreaseAngles } from './foldCreasePatternLines';
import { sheetFaceAt, sheetToScene, type FoldPaneId, type FoldPick, type FoldPickIndex, type FoldSegmentPick } from './foldPicking';
import { frontRelativeLetter } from '../tools/foldStepBuilder';

/** How far, in the plane's units, a crease's ends may lie off a line and still be on it. */
const ON_LINE = 1e-6;

/**
 * The crease a click at `at` on `pane` takes in Existing crease mode when no
 * crease is in reach, on `index`, a plane of the 3D state `scene` (see the
 * module notes): the hinge of the flap under the pointer, as that pane's
 * index offers it; null off the plane's paper, and where no one crease that
 * stands bounds that flap.
 */
export function foldFlapHinge(scene: FoldPlacedScene, index: FoldPickIndex, pane: FoldPaneId, at: Point): FoldSegmentPick | null {
  const plane = index.placed?.plane;
  if (plane === undefined) return null;
  const face = pane === 'folded' ? (index.spread?.under(at)?.face ?? null) : sheetFaceAt(index.scene, toPair(at));
  if (face === null) return null;
  const render = scene.spatial.render;
  const planeOf = (each: number) => render.face_attr[each * FOLDED_3D_FACE_ATTR_STRIDE] ?? -1;
  if (planeOf(face) !== plane) return null;
  const open = foldOpenCreaseAngles(scene.spatial);
  // The plane's paper joined to the face, edge by edge, never across a crease that stands.
  const edges = scene.spatial.edge_ids;
  const joined = new Map<number, number[]>();
  const join = (a: number, b: number) => joined.set(a, [...(joined.get(a) ?? []), b]);
  for (let edge = 0; edge < edges.length; edge += 1) {
    const a = render.edge_attr[edge * FOLDED_3D_EDGE_ATTR_STRIDE] ?? -1;
    const b = render.edge_attr[edge * FOLDED_3D_EDGE_ATTR_STRIDE + 1] ?? -1;
    if (a < 0 || b < 0 || a === b || open.has(edges[edge] ?? -1) || planeOf(a) !== plane || planeOf(b) !== plane) continue;
    join(a, b);
    join(b, a);
  }
  const flap = new Set([face]);
  for (const queue = [face]; queue.length > 0; ) {
    for (const next of joined.get(queue.pop()!) ?? []) {
      if (flap.has(next)) continue;
      flap.add(next);
      queue.push(next);
    }
  }
  // The creases that stand along its edge.
  const hinges = new Set<number>();
  for (let edge = 0; edge < edges.length; edge += 1) {
    const crease = edges[edge] ?? -1;
    if (!open.has(crease)) continue;
    const a = render.edge_attr[edge * FOLDED_3D_EDGE_ATTR_STRIDE] ?? -1;
    const b = render.edge_attr[edge * FOLDED_3D_EDGE_ATTR_STRIDE + 1] ?? -1;
    if (flap.has(a) !== flap.has(b)) hinges.add(crease);
  }
  if (hinges.size !== 1) return null;
  const [hinge] = hinges;
  const targets = pane === 'folded' ? index.folded : index.creasePattern;
  return targets.segments.find((segment) => segment.edge === hinge && !segment.creaseMark) ?? null;
}

/**
 * The letter, as the eye saw it on the face of `pick`, that keeps the crease
 * it picked where it stands (see the module notes): the crease's own,
 * front-relative, read on that face's front. Null for a pick on a flat
 * state, of no crease, or of a crease lying flat or folded flat.
 */
export function foldStandingLetter(scene: FoldPlacedScene | null | undefined, pick: FoldPick): FoldDirection | null {
  if (!scene || pick.kind !== 'segment' || pick.creaseMark || !pick.placed) return null;
  if (!foldOpenCreaseAngles(scene.spatial).has(pick.edge)) return null;
  const letter = scene.creases.find((crease) => crease.id === pick.edge)?.letter ?? null;
  return letter === null ? null : frontRelativeLetter(letter, pick.placed.seen);
}

/**
 * The crease that stands which a line fold along `line`, located on
 * `index` (a plane of the 3D state `scene`, in its frame), runs along: both
 * its ends on the line where the plane's paper places them. Null for none.
 */
export function foldHingeAlong(scene: FoldPlacedScene, index: FoldPickIndex, line: FoldModelLine): number | null {
  const open = foldOpenCreaseAngles(scene.spatial);
  for (const crease of index.scene.creases) {
    if (!open.has(crease.id)) continue;
    const a = sheetToScene(index.scene, toPair(crease.from));
    const b = sheetToScene(index.scene, toPair(crease.to));
    if (a && b && Math.abs(sideOf(line, a)) <= ON_LINE && Math.abs(sideOf(line, b)) <= ON_LINE) return crease.id;
  }
  return null;
}
