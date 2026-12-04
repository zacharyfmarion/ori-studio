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
 * - **A crease clicked** turns the flap it hinges alone
 *   ({@link foldCreaseFlapSide}), whichever side of it the pointer was on:
 *   the side clicked only where both sides, or neither, are such flaps.
 *   Swap picks it from its other side ({@link foldCreaseOtherSidePick}),
 *   whose paper lies in another plane.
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
import {
  FOLDED_3D_EDGE_ATTR_STRIDE,
  FOLDED_3D_FACE_ATTR_STRIDE,
} from '../../engine/oristudioCpTypes';
import type { FoldDirection, FoldModelLine, SheetPoint } from '../document/foldSequenceDocument';
import type { FoldPlacedScene } from '../engine/foldEngineWire';
import { toPair, sideOf } from './foldCanvasGeometry';
import { foldOpenCreaseAngles } from './foldCreasePatternLines';
import {
  sheetFaceAt,
  sheetToScene,
  type FoldPaneId,
  type FoldPick,
  type FoldPickIndex,
  type FoldSegmentPick,
} from './foldPicking';
import type { FoldPlacedPicking } from './placed/foldPlacedPicking';
import { frontRelativeLetter } from '../tools/foldStepBuilder';
import { hingeFaces } from '../tools/needsUpRetry';

/** How far, in the plane's units, a crease's ends may lie off a line and still be on it. */
const ON_LINE = 1e-6;

/**
 * The crease a click at `at` on `pane` takes in Existing crease mode when no
 * crease is in reach, on `index`, a plane of the 3D state `scene` (see the
 * module notes): the hinge of the flap under the pointer, as that pane's
 * index offers it; null off the plane's paper, and where no one crease that
 * stands bounds that flap.
 */
export function foldFlapHinge(
  scene: FoldPlacedScene,
  index: FoldPickIndex,
  pane: FoldPaneId,
  at: Point
): FoldSegmentPick | null {
  const plane = index.placed?.plane;
  if (plane === undefined) return null;
  const face =
    pane === 'folded'
      ? (index.spread?.under(at)?.face ?? null)
      : sheetFaceAt(index.scene, toPair(at));
  if (face === null || planeOfFace(scene, face) !== plane) return null;
  const { hinges } = planeFlap(scene, face);
  if (hinges.size !== 1) return null;
  const [hinge] = hinges;
  const targets = pane === 'folded' ? index.folded : index.creasePattern;
  return targets.segments.find((segment) => segment.edge === hinge && !segment.creaseMark) ?? null;
}

/**
 * The side of the crease `crease` a fold that stands turns when the crease
 * itself is clicked, on the 3D state `scene` (see the module notes): the
 * side clicked (the one whose paper holds the face `clicked`), unless only
 * the other side is a flap the crease hinges alone. Then the other side's
 * paper, with the crease's face there; null to keep the side clicked.
 *
 * A side is the paper of its plane joined to the crease's face there
 * without crossing the crease or a crease that stands. It is a flap the
 * crease hinges alone when no other crease that stands bounds it: a corner
 * folded flat on a base that a flap stands on, or a flap standing on a base
 * with others. A click a pixel either side of the crease then turns the
 * same flap, as the flat Unfold takes the flap beside the bend wherever it
 * is clicked; where both sides are such flaps, or neither, the side clicked
 * is the flap that turns.
 */
export function foldCreaseFlapSide(
  scene: FoldPlacedScene,
  crease: number,
  clicked: number
): { face: number; faces: ReadonlySet<number> } | null {
  const ends = hingeFaces(scene, crease);
  if (!ends) return null;
  const [a, b] = ends.map((face) => ({ face, ...planeFlap(scene, face, crease) }));
  // A crease that does not part its plane's paper has one side.
  if (!a || !b || a.faces.has(b.face)) return null;
  const mine = a.faces.has(clicked) ? a : b.faces.has(clicked) ? b : null;
  if (!mine) return null;
  const other = mine === a ? b : a;
  const alone = (side: { hinges: ReadonlySet<number> }) =>
    [...side.hinges].every((hinge) => hinge === crease);
  return !alone(mine) && alone(other) ? { face: other.face, faces: other.faces } : null;
}

/**
 * A crease picked on a 3D state as a fold that stands's own (Existing
 * crease mode's first pick), naming the flap it turns
 * ({@link foldCreaseFlapSide}): `pick` as it is, or, where the other side is
 * the flap, the crease as that side's plane offers it on `pane`, stamped
 * with the face of that side beside the point clicked. `pick` as it is when
 * that plane's index is not in yet.
 */
export function foldCreaseFlapPick(
  scene: FoldPlacedScene,
  picking: Pick<FoldPlacedPicking, 'map' | 'index'>,
  pane: FoldPaneId,
  pick: FoldSegmentPick
): FoldSegmentPick {
  const placed = pick.placed;
  if (!placed || placed.face === undefined || pick.creaseMark) return pick;
  const side = foldCreaseFlapSide(scene, pick.edge, placed.face);
  return (side && pickOnSide(picking, pane, pick, side)) ?? pick;
}

/**
 * The crease that stands which `pick` took as the fold's own, picked from
 * its other side (Swap; plan, "Swap and Layers along a crease"): the paper
 * across it lies in another plane, so the fold is read there and turns that
 * side — the base under a raised flap, say — instead of the side clicked.
 * Null for a pick of no crease that stands, and when the other side's plane
 * has no index yet.
 */
export function foldCreaseOtherSidePick(
  scene: FoldPlacedScene,
  picking: Pick<FoldPlacedPicking, 'map' | 'index'>,
  pane: FoldPaneId,
  pick: FoldPick
): FoldSegmentPick | null {
  if (pick.kind !== 'segment' || pick.creaseMark || !pick.placed || pick.placed.face === undefined)
    return null;
  if (!foldOpenCreaseAngles(scene.spatial).has(pick.edge)) return null;
  const ends = hingeFaces(scene, pick.edge);
  if (!ends) return null;
  const [a, b] = ends.map((face) => ({ face, ...planeFlap(scene, face, pick.edge) }));
  if (!a || !b || a.faces.has(b.face)) return null;
  const clicked = pick.placed.face;
  const other = a.faces.has(clicked) ? b : b.faces.has(clicked) ? a : null;
  return other ? pickOnSide(picking, pane, pick, other) : null;
}

/**
 * The crease `pick` took, as the side of it `side` offers it on `pane`
 * ({@link foldCreaseFlapPick}, {@link foldCreaseOtherSidePick}): that side's
 * plane's segment of it, stamped with that side's face beside the point
 * clicked. Null when that plane's index is not in yet.
 */
function pickOnSide(
  picking: Pick<FoldPlacedPicking, 'map' | 'index'>,
  pane: FoldPaneId,
  pick: FoldSegmentPick,
  side: { face: number; faces: ReadonlySet<number> }
): FoldSegmentPick | null {
  const placed = pick.placed;
  if (!placed) return null;
  const { map } = picking;
  // Beside the point clicked, along the crease: the side's face there.
  const near = alongSegment(pick.sheet, placed.on);
  const face = map.facesAt(near).find((each) => side.faces.has(each)) ?? side.face;
  const plane = map.planeOf(face);
  const index = plane === placed.plane ? null : picking.index(plane);
  const segment =
    plane === placed.plane
      ? pick
      : (pane === 'folded' ? index?.folded : index?.creasePattern)?.segments.find(
          (each) => each.edge === pick.edge && !each.creaseMark
        );
  if (!segment) return null;
  return {
    ...segment,
    placed: { ...placed, plane, on: map.inside(face, near), seen: map.seen(face), face },
  };
}

/** The plane of a face of the render model. */
function planeOfFace(scene: FoldPlacedScene, face: number): number {
  return scene.spatial.render.face_attr[face * FOLDED_3D_FACE_ATTR_STRIDE] ?? -1;
}

/**
 * The paper of `face`'s plane joined to it, edge by edge, never across a
 * crease that stands nor the crease `cut`; and the creases that stand along
 * its edge.
 */
function planeFlap(
  scene: FoldPlacedScene,
  face: number,
  cut: number | null = null
): { faces: ReadonlySet<number>; hinges: ReadonlySet<number> } {
  const render = scene.spatial.render;
  const plane = planeOfFace(scene, face);
  const open = foldOpenCreaseAngles(scene.spatial);
  const edges = scene.spatial.edge_ids;
  const endsOf = (edge: number) =>
    [
      render.edge_attr[edge * FOLDED_3D_EDGE_ATTR_STRIDE] ?? -1,
      render.edge_attr[edge * FOLDED_3D_EDGE_ATTR_STRIDE + 1] ?? -1,
    ] as const;
  const joined = new Map<number, number[]>();
  const join = (a: number, b: number) => joined.set(a, [...(joined.get(a) ?? []), b]);
  for (let edge = 0; edge < edges.length; edge += 1) {
    const crease = edges[edge] ?? -1;
    const [a, b] = endsOf(edge);
    if (a < 0 || b < 0 || a === b || crease === cut || open.has(crease)) continue;
    if (planeOfFace(scene, a) !== plane || planeOfFace(scene, b) !== plane) continue;
    join(a, b);
    join(b, a);
  }
  const flap = new Set([face]);
  for (const queue = [face]; queue.length > 0;) {
    for (const next of joined.get(queue.pop()!) ?? []) {
      if (flap.has(next)) continue;
      flap.add(next);
      queue.push(next);
    }
  }
  const hinges = new Set<number>();
  for (let edge = 0; edge < edges.length; edge += 1) {
    const crease = edges[edge] ?? -1;
    if (!open.has(crease)) continue;
    const [a, b] = endsOf(edge);
    if (flap.has(a) !== flap.has(b)) hinges.add(crease);
  }
  return { faces: flap, hinges };
}

/** The point of the sheet segment `[p, q]` nearest `x`, kept a tenth clear of its ends. */
function alongSegment([p, q]: readonly [SheetPoint, SheetPoint], x: SheetPoint): SheetPoint {
  const d = [q[0] - p[0], q[1] - p[1]] as const;
  const length2 = d[0] * d[0] + d[1] * d[1];
  const t = length2 > 0 ? ((x[0] - p[0]) * d[0] + (x[1] - p[1]) * d[1]) / length2 : 0.5;
  const at = Math.min(0.9, Math.max(0.1, t));
  return [p[0] + d[0] * at, p[1] + d[1] * at];
}

/**
 * The letter, as the eye saw it on the face of `pick`, that keeps the crease
 * it picked where it stands (see the module notes): the crease's own,
 * front-relative, read on that face's front. Null for a pick on a flat
 * state, of no crease, or of a crease lying flat or folded flat.
 */
export function foldStandingLetter(
  scene: FoldPlacedScene | null | undefined,
  pick: FoldPick
): FoldDirection | null {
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
export function foldHingeAlong(
  scene: FoldPlacedScene,
  index: FoldPickIndex,
  line: FoldModelLine
): number | null {
  const open = foldOpenCreaseAngles(scene.spatial);
  for (const crease of index.scene.creases) {
    if (!open.has(crease.id)) continue;
    const a = sheetToScene(index.scene, toPair(crease.from));
    const b = sheetToScene(index.scene, toPair(crease.to));
    if (a && b && Math.abs(sideOf(line, a)) <= ON_LINE && Math.abs(sideOf(line, b)) <= ON_LINE)
      return crease.id;
  }
  return null;
}
