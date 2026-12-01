/**
 * Picks on a 3D state (`implementation-plans/fold-3d-folds.md`, "Folding a 3D
 * model", Picking the line; "The 3D paper core", step 6): the flat pick index
 * (`foldPicking.ts`) on one plane at a time, found where the 3D picture draws
 * it.
 *
 * - **A plane's index** is the flat index of the plane read as a flat scene
 *   (`foldPlaneScene`), over the engine's landmarks of that plane
 *   (`plane_landmarks`, seen from the side the eye sees), each target placed
 *   where the picture draws its sheet point (the placed map, as a spread map
 *   places a flat state's). A landmark nearer paper of another plane covers is
 *   not there to click: the engine judges a plane's own paper, the camera the
 *   rest (the screen index's `visible`). Targets are compared in the pane's
 *   frame, so in screen px at the pane's zoom.
 * - **Which plane.** Before the first pick, the plane of the frontmost paper
 *   under the pointer (on the crease-pattern pane, of the face under the
 *   point); after it, the first pick's, fixed: only targets on it light up.
 * - **Every pick carries where it was made** (`FoldPickPlaced`): its plane, a
 *   sheet point inside the face under the pointer, and the side of that face
 *   the eye saw. The first pick's names the fold's plane and reads its letter
 *   (D4, `foldStepBuilder`). Every input stays a sheet point.
 *
 * Pure: no React, no store, no engine.
 */
import type { Point } from '../../../lib/geometry';
import type { FoldPaperSide, SheetPoint } from '../../document/foldSequenceDocument';
import type { FoldPlaneLandmarks } from '../../engine/foldEnginePlaneCalls';
import type { FoldPlaneFrame } from '../../engine/foldEngineSpatialWire';
import type { FoldLandmarks, FoldPlacedScene, FoldScene } from '../../engine/foldEngineWire';
import { applyIsometry, toPoint } from '../foldCanvasGeometry';
import type { FoldPaneSpreadMap } from '../foldPaneSpreadMap';
import {
  foldPickIndex,
  hydratePanePick,
  panePickData,
  sheetToScene,
  type FoldHit,
  type FoldMarkPoint,
  type FoldPaneId,
  type FoldPick,
  type FoldPickIndex,
  type FoldPickPlaced,
  type FoldSegmentPick,
} from '../foldPicking';
import type { FoldPlacedMap } from './foldPlacedMap';
import { foldPlaneScene } from './foldPlaneScene';

/** What a 3D state's picks read: the map of the frame on screen, and each plane's index once its landmarks are in. */
export interface FoldPlacedPicking {
  readonly map: FoldPlacedMap;
  /**
   * A plane's index, seen from the side the eye sees it now, or with `from`
   * (the first pick) from the side that pick saw; null until its landmarks
   * are in.
   */
  index(plane: number, from?: FoldPickPlaced): FoldPickIndex | null;
  /**
   * Whether the engine refuses the fold along a line picked on `plane` both
   * ways (`foldPlacedRefusedLines.ts`): such a line is not offered. Absent
   * while no line a click takes is its fold line (only Existing crease mode
   * judges lines).
   */
  refuses?(plane: number, line: FoldSegmentPick): boolean;
}

/**
 * A plane as the folded pane draws it (the {@link FoldPaneSpreadMap} a
 * plane's index reads): sheet points placed on the plane's paper first,
 * the paper under a point only where it is the plane's, read in the plane's
 * frame, and a point off the paper where the line of sight there meets the
 * plane.
 */
export function foldPlacedPlaneMap(map: FoldPlacedMap, plane: number, frame: FoldPlaneFrame, scene: FoldScene): FoldPaneSpreadMap {
  const sheet = (point: SheetPoint) => map.sheetIn(plane, point) ?? map.sheet(point);
  const fromScene = (point: Point) => map.fromPlane(frame, point);
  return {
    sheet,
    // An end on no paper of the plane is drawn where the plane's frame has it (behind the eye, as it is: the pane cannot draw it).
    segment: (ends, [a, b]) => [sheet(ends[0]) ?? fromScene(a) ?? a, sheet(ends[1]) ?? fromScene(b) ?? b],
    fromScene,
    under: (drawn) => {
      const paper = map.paperAt(drawn);
      const transform = paper && paper.plane === plane ? scene.face_transforms[paper.face] : undefined;
      return paper && transform ? { face: paper.face, scene: applyIsometry(transform, toPoint(paper.sheet)), sheet: paper.sheet } : null;
    },
    planeOf: (face) => map.planeOf(face),
    visible: (point) => map.visibleIn(plane, point),
    offPaper: (drawn) => map.toPlane(frame, drawn),
    perspective: true,
  };
}

/** Samples along each seen stretch of a line, before the changes between them are narrowed down. */
const LINE_SAMPLES = 8;
/** How many halvings narrow down where a line passes behind other paper. */
const LINE_HALVINGS = 4;

/** A point of the sheet segment `a → b` at `t`. */
const along = ([a, b]: readonly [SheetPoint, SheetPoint], t: number): SheetPoint => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/**
 * The stretches of a line the eye sees, as fractions along it as the pane
 * draws it (the pick index reads them along its drawn ends): the engine's
 * stretches, less what nearer paper of other planes covers.
 */
function seenStretches(
  map: FoldPaneSpreadMap,
  ends: readonly [SheetPoint, SheetPoint],
  visible: readonly (readonly [number, number])[]
): [number, number][] {
  const seen = (t: number) => map.visible(along(ends, t));
  const runs: [number, number][] = [];
  for (const [from, to] of visible) {
    if (!(to - from > 1e-9)) continue;
    const ts = Array.from({ length: LINE_SAMPLES + 1 }, (_, k) => from + ((to - from) * k) / LINE_SAMPLES);
    const shown = ts.map(seen);
    // Where it changes between two samples, halve the gap toward the change.
    const edge = (a: number, b: number, aShown: boolean): number => {
      let lo = a;
      let hi = b;
      for (let k = 0; k < LINE_HALVINGS; k += 1) {
        const mid = (lo + hi) / 2;
        if (seen(mid) === aShown) lo = mid;
        else hi = mid;
      }
      return (lo + hi) / 2;
    };
    let start: number | null = shown[0] ? from : null;
    for (let k = 1; k < ts.length; k += 1) {
      if (shown[k] === shown[k - 1]) continue;
      const at = edge(ts[k - 1]!, ts[k]!, shown[k - 1]!);
      if (shown[k]) start = at;
      else if (start !== null) {
        runs.push([start, at]);
        start = null;
      }
    }
    if (start !== null) runs.push([start, to]);
  }
  // Fractions along the line become fractions along its drawn image: perspective does not keep them.
  const [p, q] = [map.sheet(ends[0]), map.sheet(ends[1])];
  if (!p || !q) return runs;
  const length2 = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
  if (!(length2 > 0)) return runs;
  const drawnAt = (t: number): number => {
    const d = map.sheet(along(ends, t));
    return d ? ((d.x - p.x) * (q.x - p.x) + (d.y - p.y) * (q.y - p.y)) / length2 : t;
  };
  return runs.map(([from, to]) => [drawnAt(from), drawnAt(to)]);
}

/**
 * A plane's landmarks less what nearer paper of other planes covers: a point
 * landmark's sources the eye cannot see are hidden, and a line keeps the
 * stretches the eye sees.
 */
export function foldSeenLandmarks(landmarks: FoldLandmarks, map: FoldPaneSpreadMap): FoldLandmarks {
  const points = landmarks.points.map((point) => {
    if (!point.visible) return point;
    const sources = point.sources.map((source) => (source.visible && !map.visible(source.sheet) ? { ...source, visible: false } : source));
    return { ...point, sources, visible: sources.some((source) => source.visible) };
  });
  const segments = landmarks.segments.map((segment) => ({
    ...segment,
    visible: seenStretches(map, [segment.sheet.a, segment.sheet.b], segment.visible),
  }));
  const marks = landmarks.crease_marks?.map((part) => ({
    ...part,
    visible: seenStretches(map, [part.sheet.a, part.sheet.b], part.visible),
  }));
  return { ...landmarks, points, segments, ...(marks ? { crease_marks: marks } : {}) };
}

/**
 * The pick index of one plane of `scene` (see the module notes): `plane` is
 * the plane the landmarks were asked of, by a face of it, and `seesUp`
 * whether its stacks read from its render frame's up (by default, as the eye
 * sees it now).
 */
export function foldPlacedPlaneIndex(
  scene: FoldPlacedScene,
  map: FoldPlacedMap,
  plane: number,
  landmarks: FoldPlaneLandmarks,
  marks: readonly FoldMarkPoint[],
  seesUp: boolean = map.seesUp(plane)
): FoldPickIndex {
  const { frame } = landmarks;
  const planeScene = foldPlaneScene(scene, map.kernel, { plane, frame, seesUp, seen: map.seen });
  const planeMap = foldPlacedPlaneMap(map, plane, frame, planeScene);
  const index = foldPickIndex(planeScene, foldSeenLandmarks(landmarks, planeMap), marks, planeMap);
  // The crease pattern's points on this plane's paper only: a point of another plane is no input here.
  const creasePattern = panePickData(index.creasePattern);
  return {
    ...index,
    creasePattern: hydratePanePick({ ...creasePattern, points: creasePattern.points.filter((point) => sheetToScene(planeScene, point.sheet) !== null) }),
    placed: { plane, frame, toPane: (point: Point) => map.fromPlane(frame, point) },
  };
}

/** The directions a point off the paper looks for paper in, within its reach: eight round it. */
const AROUND = Array.from({ length: 8 }, (_, k) => ({ x: Math.cos((k * Math.PI) / 4), y: Math.sin((k * Math.PI) / 4) }));

/**
 * The plane a click at `at` on `pane` picks on: the first pick's, or that of
 * the paper under the point — on the folded pane the frontmost, on the
 * crease-pattern pane the face holding it. Just off the paper, the nearest
 * paper within `reach` (the pane's frame), so a target on the paper's outline
 * snaps from all round it, as a flat state's does.
 */
export function foldPlacedPlaneAt(map: FoldPlacedMap, pane: FoldPaneId, at: Point, picks: readonly FoldPick[], reach = 0): number | null {
  const fixed = picks[0]?.placed?.plane;
  if (fixed !== undefined) return fixed;
  const planeAt = (point: Point): number | null => {
    if (pane === 'folded') return map.paperAt(point)?.plane ?? null;
    const [face] = map.facesAt([point.x, point.y]);
    return face === undefined ? null : map.planeOf(face);
  };
  const under = planeAt(at);
  if (under !== null || !(reach > 0)) return under;
  for (const share of [0.5, 1]) {
    for (const direction of AROUND) {
      const plane = planeAt({ x: at.x + direction.x * reach * share, y: at.y + direction.y * reach * share });
      if (plane !== null) return plane;
    }
  }
  return null;
}

/** A sheet point a pick names: its point, a line's middle, a free point's paper. */
function pickSheet(pick: FoldPick): SheetPoint | null {
  if (pick.kind === 'segment') return [(pick.sheet[0][0] + pick.sheet[1][0]) / 2, (pick.sheet[0][1] + pick.sheet[1][1]) / 2];
  return pick.sheet;
}

/**
 * Where a click at `at` on `pane` that took `pick` on `plane` was made: the
 * face under the pointer when it is the plane's — on the folded pane the
 * frontmost paper, on the crease-pattern pane the face holding the point —
 * else the plane's face at the pick's own sheet point; a point strictly
 * inside it, and the side of it the eye saw. Null when no face of the plane
 * is there.
 */
export function foldPlacedPickStamp(map: FoldPlacedMap, pane: FoldPaneId, at: Point, pick: FoldPick, plane: number): FoldPickPlaced | null {
  // Which side of each plane the eye saw, for D5's `up` (`tools/needsUpRetry`).
  const stamp = (face: number, near: SheetPoint, seen: FoldPaperSide): FoldPickPlaced => ({
    plane,
    on: map.inside(face, near),
    seen,
    face,
    seesUp: Array.from({ length: map.planes }, (_, each) => map.seesUp(each)),
  });
  if (pane === 'folded') {
    const paper = map.paperAt(at);
    if (paper && paper.plane === plane) return stamp(paper.face, paper.sheet, paper.seen);
  } else {
    const sheet: SheetPoint = [at.x, at.y];
    const face = map.facesAt(sheet).find((each) => map.planeOf(each) === plane);
    if (face !== undefined) return stamp(face, sheet, map.seen(face));
  }
  const sheet = pickSheet(pick);
  const face = sheet ? map.facesAt(sheet).find((each) => map.planeOf(each) === plane) : undefined;
  return sheet && face !== undefined ? stamp(face, sheet, map.seen(face)) : null;
}

/** A pick with where it was made on a 3D state, or as it is when that cannot be said. */
export function foldPlacedStamped<P extends FoldPick>(map: FoldPlacedMap, pane: FoldPaneId, at: Point, pick: P, plane: number): P {
  const placed = foldPlacedPickStamp(map, pane, at, pick, plane);
  return placed ? { ...pick, placed } : pick;
}

/**
 * The index a click at `at` on `pane` resolves against on a 3D state, and
 * its plane: the first pick's plane as it saw it, or the plane of the paper
 * under the point. Null off the paper before a pick, or while that plane's
 * landmarks are on their way.
 */
export function foldPlacedHitIndex(
  picking: FoldPlacedPicking,
  pane: FoldPaneId,
  at: Point,
  picks: readonly FoldPick[],
  reach = 0
): { index: FoldPickIndex; plane: number } | null {
  const plane = foldPlacedPlaneAt(picking.map, pane, at, picks, reach);
  const index = plane === null ? null : picking.index(plane, picks[0]?.placed);
  return index && plane !== null ? { index, plane } : null;
}

/**
 * What a click at `at` on `pane` takes on a 3D state: what `resolve` finds
 * in a plane's index — the first pick's plane, or the paper's under the
 * point (just off the paper, within `reach`) — a line the engine refuses
 * taken away (it never lights), and its pick carrying where it was made.
 */
export function foldPlacedHitTest(
  picking: FoldPlacedPicking,
  pane: FoldPaneId,
  at: Point,
  picks: readonly FoldPick[],
  reach: number,
  resolve: (index: FoldPickIndex) => FoldHit | null
): FoldHit | null {
  const found = foldPlacedHitIndex(picking, pane, at, picks, reach);
  const hit = found ? resolve(found.index) : null;
  if (!found || !hit) return null;
  const refused = hit.pick?.kind === 'segment' && picking.refuses?.(found.plane, hit.pick) === true;
  const placed = foldPlacedHit(picking.map, found.index, found.plane, refused ? { ...hit, pick: null } : hit, at);
  // The first pick names the fold's plane and reads its letter: one that cannot say where it was made (a free end off the paper) takes nothing.
  return picks.length === 0 && placed.pick && !placed.pick.placed ? { ...placed, pick: null } : placed;
}

/**
 * A hit on a 3D state as the canvas takes it: its pick carries where it was
 * made, and on the folded pane its point is read in the plane's frame, the
 * index's scene frame — the paper under it, or where the line of sight there
 * meets the plane — as a flat state's hit is read in its scene frame.
 */
export function foldPlacedHit(map: FoldPlacedMap, index: FoldPickIndex, plane: number, hit: FoldHit, at: Point): FoldHit {
  const pick = hit.pick ? foldPlacedStamped(map, hit.pane, at, hit.pick, plane) : null;
  if (hit.pane !== 'folded') return { ...hit, pick };
  const scene = index.spread?.under(at)?.scene ?? index.spread?.offPaper?.(at) ?? at;
  return { ...hit, at: scene, pick };
}
