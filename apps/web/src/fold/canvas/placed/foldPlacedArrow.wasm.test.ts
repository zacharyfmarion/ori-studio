import { describe, expect, it } from 'vitest';
import { arcSamplePoints, foldArrowArc } from '../../../lib/stepDiagram/stepDiagramGeometry';
import type { FoldPlainOp } from '../../document/foldSequenceDocument';
import { isPlacedFoldScene } from '../../engine/foldEngineWire';
import { convexHull, type Point } from '../../../lib/geometry';
import { foldPickIndex } from '../foldPicking';
import { foldPlacedPlaneArrow, foldPosedArrow, foldReportTurn, foldSeenDirection, foldShownAction } from './foldPlacedArrow';
import { foldPlacedModelProjector } from './foldPlacedMap';
import {
  RAISE,
  SQUARE,
  STANDING_POINT,
  TABLE_POINT,
  available,
  landed,
  lookingFrom,
  near,
  picking,
  planeOfPoint,
  raised,
} from './foldPlacedPicks.fixtures';

/**
 * The fold's arrow on a 3D picture (`implementation-plans/fold-3d-folds.md`,
 * Phase 2, "the fold's arrow on 3D states"; `foldPlacedArrow.ts`), over the
 * real bridge on the fixture's state (the right half of a square raised to
 * 90° about x = ½):
 *
 * - a full fold on the table, seen in perspective, has the flat arrow of its
 *   plane picture, drawn on that plane where the picture draws it, its head
 *   read on the side the eye saw;
 * - a fold short of flat, on its posed result, follows its grip from where it
 *   lay to where the result draws that paper.
 *
 * Skipped when the bridge has not been built; CI builds it first.
 */

/** A valley on the table half of the fixture's state: its left quarter over, along x = ¼. */
const TABLE_VALLEY: FoldPlainOp = {
  kind: 'valley',
  line: { via: 'free', through: [[0.25, 0], [0.25, 1]] },
  moving: [0.1, 0.5],
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
  on: [0.1, 0.5],
};

const point = ([x, y]: readonly [number, number]): Point => ({ x, y });

describe.skipIf(!available)('the fold’s arrow on a 3D picture', () => {
  it('draws a full fold’s arrow on its plane: the plane picture’s arc, carried through the projection, at every orbit', async () => {
    const r = await raised();
    const action = foldShownAction(landed(r.e.calls.action(r.state, TABLE_VALLEY)));
    expect(action.spatial).toBeDefined();
    const spatial = action.spatial!;
    const grip = action.grip!;
    const inPlane = (p: Point): Point => ({ x: spatial.flipped ? -p.x : p.x, y: p.y });
    for (const angles of [r.defaultView, lookingFrom([-0.6, -0.8, 0.9]), lookingFrom([0.2, 0.4, 1])]) {
      const map = r.mapAt(angles);
      const tablePlane = planeOfPoint(map, TABLE_POINT);
      expect(spatial.plane).toBe(tablePlane);
      const index = picking(r, map).index(tablePlane)!;
      const arrow = foldPlacedPlaneArrow(action, index, spatial.seen)!;
      expect(arrow).not.toBeNull();
      // The plane's own arc, bulging away from the middle of its paper, through three of its points.
      const paper = convexHull(index.subfaces.flatMap((cell) => cell.polygon));
      const centre: [number, number] = [paper.reduce((s, p) => s + p.x, 0) / paper.length, paper.reduce((s, p) => s + p.y, 0) / paper.length];
      const at = inPlane(grip.at);
      const image = inPlane(grip.image);
      const planeArc = foldArrowArc([at.x, at.y], [image.x, image.y], centre)!;
      const [start, , end] = arcSamplePoints(arrow.out);
      const expected = arcSamplePoints(planeArc).map(([x, y]) => map.fromPlane(spatial.frame, { x, y })!);
      expect(near(point(start), expected[0]!, 1e-9)).toBe(true);
      expect(near(point(end), expected[2]!, 1e-9)).toBe(true);
      // The plane arc's middle is drawn on it (perspective moves it along the circle, never off it).
      const mid = expected[1]!;
      expect(Math.hypot(mid.x - arrow.out.center[0], mid.y - arrow.out.center[1])).toBeCloseTo(arrow.out.radius, 9);
      // It lies on the plane: its ends are the grip and its image there, read back through the line of sight.
      const back = map.toPlane(spatial.frame, point(start))!;
      expect(near(back, at, 1e-9)).toBe(true);
      expect(near(map.toPlane(spatial.frame, point(end))!, image, 1e-9)).toBe(true);
      // The paper it is inked over is that plane's as the pane draws it.
      expect(arrow.outline.length).toBeGreaterThanOrEqual(4);
      expect(arrow.direction).toBe(action.direction);
    }
  });

  it('reads the arrow’s head on the side the eye saw, and draws none for another plane’s index', async () => {
    const r = await raised();
    const action = foldShownAction(landed(r.e.calls.action(r.state, TABLE_VALLEY)));
    const seen = action.spatial!.seen;
    const other = seen === 'front' ? 'back' : 'front';
    expect(foldSeenDirection(action, seen)).toBe(action.direction);
    expect(foldSeenDirection(action, other)).not.toBe(action.direction);
    expect(foldSeenDirection(action, null)).toBe(action.direction);
    const map = r.mapAt(r.defaultView);
    const index = picking(r, map).index(planeOfPoint(map, TABLE_POINT))!;
    expect(foldPlacedPlaneArrow(action, index, other)?.direction).toBe(foldSeenDirection(action, other));
    const standing = picking(r, map).index(planeOfPoint(map, STANDING_POINT))!;
    expect(foldPlacedPlaneArrow(action, standing, seen)).toBeNull();
    // A flat state's picture has no plane: this arrow is the flat layer's.
    const { spatial: _spatial, ...flat } = action;
    expect(foldPlacedPlaneArrow(flat, index, seen)).toBeNull();
  });

  it('follows a fold short of flat on its posed result: from where the grip lay to where the result draws that paper', async () => {
    // The fixture's raise is that fold, made on the flat sheet: the posed result is its state.
    const r = await raised();
    const sheet = landed(r.e.calls.sheet(SQUARE)).state;
    const flatScene = r.e.calls.scene(sheet);
    if (isPlacedFoldScene(flatScene)) throw new Error('a 3D sheet');
    const index = foldPickIndex(flatScene, r.e.calls.landmarks(sheet, []), []);
    const action = foldShownAction(landed(r.e.calls.action(sheet, RAISE)));
    // On flat paper the picture is the flat state's, in its scene frame.
    expect(action.spatial).toBeUndefined();
    const step = landed(r.e.calls.step(sheet, RAISE));
    const report = step.spatial!;
    const turn = foldReportTurn(report)!;
    expect(turn).toBeCloseTo(90, 6);
    for (const angles of [r.defaultView, lookingFrom([-0.5, -1, 0.6])]) {
      const drawn = r.drawnAt(angles);
      const project = foldPlacedModelProjector(drawn, r.built);
      const arrow = foldPosedArrow({ action, index, report, turn, project, direction: action.direction })!;
      expect(arrow).not.toBeNull();
      const [start, , end] = arcSamplePoints(arrow.out);
      const grip = index.toModel(action.grip!.at);
      // It starts where the grip lay on the table, in space...
      expect(near(point(start), project([grip.x, grip.y, 0])!, 1e-9)).toBe(true);
      // ...and ends where the posed result draws the grip's paper (the sheet is unfolded: its sheet point is the model point).
      expect(near(point(end), r.mapAt(angles).sheet([grip.x, grip.y])!, 1e-5)).toBe(true);
    }
    // Turned half as far, it ends elsewhere, nearer where it started.
    const drawn = r.drawnAt(lookingFrom([-0.5, -1, 0.6]));
    const project = foldPlacedModelProjector(drawn, r.built);
    const half = foldPosedArrow({ action, index, report, turn: turn / 2, project, direction: action.direction })!;
    const whole = foldPosedArrow({ action, index, report, turn, project, direction: action.direction })!;
    const length = (arc: typeof whole.out) => {
      const [a, , b] = arcSamplePoints(arc);
      return Math.hypot(b[0] - a[0], b[1] - a[1]);
    };
    expect(length(half.out)).toBeLessThan(length(whole.out));
    // Not turned at all, no arc to draw.
    expect(foldPosedArrow({ action, index, report, turn: 0, project, direction: action.direction })).toBeNull();
  });
});
