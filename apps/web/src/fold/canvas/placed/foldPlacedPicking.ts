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
 *   point); after it, the first pick's. While a line is still being located
 *   from points, so is every other plane whose paper touches each of them
 *   where it lies in space (`foldPlacedOpenPlanes`): targets on all of them
 *   light up, the nearest is taken, and a pick on another plane takes the
 *   points before it again on that plane's paper, at the same places
 *   (`FoldHit.retaken`). Only targets on the planes open light up.
 * - **Every pick carries where it was made** (`FoldPickPlaced`): its plane, a
 *   sheet point inside the face under the pointer, and the side of that face
 *   the eye saw. The first pick's names the fold's plane and reads its letter
 *   (D4, `foldStepBuilder`). Every input stays a sheet point.
 *
 * Pure: no React, no store, no engine.
 */
import { distanceToSegment } from '../../../cp-workspace/picking/lineHitIndex';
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
  sameSheet,
  sheetToScene,
  type FoldHit,
  type FoldMarkPoint,
  type FoldPaneId,
  type FoldPick,
  type FoldPickIndex,
  type FoldPickPlaced,
  type FoldSegmentPick,
} from '../foldPicking';
import type { FoldPaperAt, FoldPlacedMap } from './foldPlacedMap';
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
 * A plane the next pick may be made on while a fold's line is still being
 * located from points (see the module notes): the first pick's own, or
 * another whose paper touches every point picked so far where it lies.
 */
export interface FoldPlacedOpenPlane {
  plane: number;
  /** The first pick as it would have been made on this plane: the side of it the plane is seen from (`FoldPlacedPicking.index`). */
  from: FoldPickPlaced;
  /**
   * Each pick's paper on this plane, in pick order: a face of it at the
   * pick's place, and that face's own sheet point there. Null on the first
   * pick's plane, where the picks stay as they are.
   */
  papers: readonly FoldPaperAt[] | null;
  /**
   * Each pick's place on this plane, in pick order: every sheet point the
   * plane's paper has there — more than one where its layers are folded onto
   * one another. A target at one is that pick again. Null on the first
   * pick's plane, whose targets are offered as they are.
   */
  places: readonly (readonly SheetPoint[])[] | null;
}

/**
 * A pick made on `paper`, a face of `plane`, instead: strictly inside that
 * face, and the side of it the eye saw then (`seesUp`, kept from the pick).
 */
function stampedOn(map: FoldPlacedMap, placed: FoldPickPlaced, plane: number, paper: FoldPaperAt): FoldPickPlaced {
  const up = placed.seesUp?.[plane] ?? map.seesUp(plane);
  return { ...placed, plane, on: map.inside(paper.face, paper.sheet), seen: map.facesUp(paper.face) === up ? 'front' : 'back', face: paper.face };
}

/**
 * The planes the next pick may be made on, after the picks so far (owner
 * feedback, 2026-12-03: a point picked where faces meet snaps on every face
 * connected to it, not just one of them): the first pick's plane first, then
 * by index every other plane whose paper touches each pick where it lies in
 * space (`FoldPlacedMap.touching`) — a corner where planes meet, or a corner
 * folded onto another plane's edge. Null while the picks are not all points
 * made on the first pick's plane: a line picked lies in its own plane, and so
 * does a free line's end.
 */
export function foldPlacedOpenPlanes(map: FoldPlacedMap, picks: readonly FoldPick[]): FoldPlacedOpenPlane[] | null {
  const first = picks[0]?.placed;
  if (!first) return null;
  // Each pick's paper, by plane: every face of the plane at the pick's place, with its own sheet point there.
  const touching: { sheet: SheetPoint; planes: Map<number, FoldPaperAt[]> }[] = [];
  for (const pick of picks) {
    if (pick.kind !== 'point' || pick.placed?.plane !== first.plane) return null;
    const face = map.facesAt(pick.sheet).find((each) => map.planeOf(each) === first.plane);
    if (face === undefined) return null;
    const planes = new Map<number, FoldPaperAt[]>();
    for (const paper of map.touching(face, pick.sheet)) {
      const plane = map.planeOf(paper.face);
      planes.set(plane, [...(planes.get(plane) ?? []), paper]);
    }
    touching.push({ sheet: pick.sheet, planes });
  }
  const others = [...(touching[0]?.planes.keys() ?? [])]
    .filter((plane) => plane !== first.plane && touching.every(({ planes }) => planes.has(plane)))
    .sort((a, b) => a - b);
  return [
    { plane: first.plane, from: first, papers: null, places: null },
    ...others.map((plane) => {
      const here = touching.map(({ sheet, planes }) => ({ sheet, papers: planes.get(plane)! }));
      // On each plane, the pick's own sheet point where that plane's paper is joined there, else the first face's.
      const papers = here.map(({ sheet, papers: at }) => at.find((paper) => sameSheet(paper.sheet, sheet)) ?? at[0]!);
      const places = here.map(({ papers: at }) => at.map((paper) => paper.sheet));
      return { plane, from: stampedOn(map, first, plane, papers[0]!), papers, places };
    }),
  ];
}

/**
 * The picks so far as they would have been made on `open`'s plane, read in
 * its index: each the same place, on that plane's paper (its sheet point
 * there; a Divide-line mark only where that is the mark's own point).
 */
function picksOn(map: FoldPlacedMap, open: FoldPlacedOpenPlane, index: FoldPickIndex, picks: readonly FoldPick[]): FoldPick[] {
  return picks.map((pick, k) => {
    const paper = open.papers?.[k];
    if (!paper || pick.kind !== 'point' || !pick.placed) return pick;
    const same = sameSheet(paper.sheet, pick.sheet);
    return {
      ...pick,
      sheet: paper.sheet,
      mark: same ? pick.mark : null,
      scene: sheetToScene(index.scene, paper.sheet) ?? pick.scene,
      placed: stampedOn(map, pick.placed, open.plane, paper),
    };
  });
}

/** Two targets this near in the pane's frame are as near the pointer as each other: the first pick's plane keeps it. */
const SAME_DISTANCE = 1e-9;

/** How far from the pointer a click's target is drawn on `pane`: none for a point placed where the pointer is (a free one). */
function targetDistance(index: FoldPickIndex, pane: FoldPaneId, at: Point, pick: FoldPick): number {
  if (pick.kind === 'free' || (pick.kind === 'point' && pick.provenance === 'free')) return 0;
  const folded = pane === 'folded';
  if (pick.kind === 'point') {
    const drawn = folded ? (index.spread?.sheet(pick.sheet) ?? pick.scene) : toPoint(pick.sheet);
    return drawn ? Math.hypot(drawn.x - at.x, drawn.y - at.y) : Infinity;
  }
  const [a, b] = folded ? (index.spread?.segment(pick.sheet, pick.scene) ?? pick.scene) : [toPoint(pick.sheet[0]), toPoint(pick.sheet[1])];
  return distanceToSegment(at.x, at.y, a, b);
}

/**
 * A click while several planes are open (`foldPlacedOpenPlanes`): what
 * `resolve` finds in each plane's index, the target drawn nearest the
 * pointer taken — the first pick's plane's on a tie, and its hit when no
 * plane has a target there. A point of another plane at an earlier pick's
 * place — under any of the sheet points its paper has there — would be that
 * pick again: it is not offered.
 */
function openPlanesHit(
  picking: FoldPlacedPicking,
  pane: FoldPaneId,
  at: Point,
  picks: readonly FoldPick[],
  open: readonly FoldPlacedOpenPlane[],
  resolve: (index: FoldPickIndex) => FoldHit | null
): FoldHit | null {
  let best: { hit: FoldHit; index: FoldPickIndex; open: FoldPlacedOpenPlane; distance: number } | null = null;
  let own: { hit: FoldHit; index: FoldPickIndex; open: FoldPlacedOpenPlane } | null = null;
  for (const each of open) {
    const index = picking.index(each.plane, each.from);
    const hit = index ? resolve(index) : null;
    if (!index || !hit) continue;
    if (each.papers === null) own = { hit, index, open: each };
    const pick = hit.pick;
    if (!pick || (pick.kind === 'segment' && picking.refuses?.(each.plane, pick) === true)) continue;
    if (pick.kind === 'point' && each.places?.some((sheets) => sheets.some((sheet) => sameSheet(sheet, pick.sheet)))) continue;
    const distance = targetDistance(index, pane, at, pick);
    if (!best || distance < best.distance - SAME_DISTANCE) best = { hit, index, open: each, distance };
  }
  const chosen = best ?? own;
  if (!chosen) return null;
  const { hit, index, open: on } = chosen;
  const refused = hit.pick?.kind === 'segment' && picking.refuses?.(on.plane, hit.pick) === true;
  const placed = foldPlacedHit(picking.map, index, on.plane, refused ? { ...hit, pick: null } : hit, at);
  return on.papers && placed.pick ? { ...placed, retaken: picksOn(picking.map, on, index, picks) } : placed;
}

/**
 * What a click at `at` on `pane` takes on a 3D state: what `resolve` finds
 * in a plane's index — the first pick's plane, or the paper's under the
 * point (just off the paper, within `reach`) — a line the engine refuses
 * taken away (it never lights), and its pick carrying where it was made.
 * With `opens` (a line still being located after its first click), on
 * every plane open after the picks so far (`foldPlacedOpenPlanes`).
 */
export function foldPlacedHitTest(
  picking: FoldPlacedPicking,
  pane: FoldPaneId,
  at: Point,
  picks: readonly FoldPick[],
  reach: number,
  resolve: (index: FoldPickIndex) => FoldHit | null,
  opens = false
): FoldHit | null {
  const open = opens ? foldPlacedOpenPlanes(picking.map, picks) : null;
  if (open && open.length > 1) return openPlanesHit(picking, pane, at, picks, open, resolve);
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
