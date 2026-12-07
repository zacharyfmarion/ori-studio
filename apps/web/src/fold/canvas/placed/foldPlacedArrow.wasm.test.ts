import { describe, expect, it } from 'vitest';
import { arcSamplePoints, foldArrowArc } from '../../../lib/stepDiagram/stepDiagramGeometry';
import type { FoldPlainOp } from '../../document/foldSequenceDocument';
import { isPlacedFoldScene } from '../../engine/foldEngineWire';
import { convexHull, type Point } from '../../../lib/geometry';
import { foldPickIndex } from '../foldPicking';
import {
  foldPlacedPlaneArrow,
  foldPosedPlace,
  foldSeenDirection,
  foldShownAction,
} from './foldPlacedArrow';
import { foldPlacedModelProjector, foldPlanePoint } from './foldPlacedMap';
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
 * - a fold short of flat, on its posed result, has the same arrow on its
 *   plane, placed where the result draws the paper that stayed — in full
 *   view at the default view, which looks along the hinge just raised.
 *
 * Skipped when the bridge has not been built; CI builds it first.
 */

/** A valley on the table half of the fixture's state: its left quarter over, along x = ¼. */
const TABLE_VALLEY: FoldPlainOp = {
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0.25, 0],
      [0.25, 1],
    ],
  },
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
    for (const angles of [
      r.defaultView,
      lookingFrom([-0.6, -0.8, 0.9]),
      lookingFrom([0.2, 0.4, 1]),
    ]) {
      const map = r.mapAt(angles);
      const tablePlane = planeOfPoint(map, TABLE_POINT);
      expect(spatial.plane).toBe(tablePlane);
      const index = picking(r, map).index(tablePlane)!;
      const arrow = foldPlacedPlaneArrow(action, index, spatial.seen)!;
      expect(arrow).not.toBeNull();
      // The plane's own arc, bulging away from the middle of its paper, through three of its points.
      const paper = convexHull(index.subfaces.flatMap((cell) => cell.polygon));
      const centre: [number, number] = [
        paper.reduce((s, p) => s + p.x, 0) / paper.length,
        paper.reduce((s, p) => s + p.y, 0) / paper.length,
      ];
      const at = inPlane(grip.at);
      const image = inPlane(grip.image);
      const planeArc = foldArrowArc([at.x, at.y], [image.x, image.y], centre)!;
      const [start, , end] = arcSamplePoints(arrow.out!);
      const expected = arcSamplePoints(planeArc).map(([x, y]) =>
        map.fromPlane(spatial.frame, { x, y })!
      );
      expect(near(point(start), expected[0]!, 1e-9)).toBe(true);
      expect(near(point(end), expected[2]!, 1e-9)).toBe(true);
      // The plane arc's middle is drawn on it (perspective moves it along the circle, never off it).
      const mid = expected[1]!;
      expect(Math.hypot(mid.x - arrow.out!.center[0], mid.y - arrow.out!.center[1])).toBeCloseTo(
        arrow.out!.radius,
        9
      );
      // It lies on the plane: its ends are the grip and its image there, read back through the line of sight.
      const back = map.toPlane(spatial.frame, point(start))!;
      expect(near(back, at, 1e-9)).toBe(true);
      expect(near(map.toPlane(spatial.frame, point(end))!, image, 1e-9)).toBe(true);
      // The paper it is inked over is that plane's as the pane draws it.
      expect(arrow.outline.length).toBeGreaterThanOrEqual(4);
      expect(arrow.direction).toBe(action.direction);
    }
  });

  it('draws a fold whose picture is seen turned over where its grip and image lie on the plane', async () => {
    // The bottom half folded up over the top, then the right half raised: on the table the folded-up layer shows
    // its back. A fold named by a point of that layer is pictured from its front, which faces away from the plane's up.
    const foldUp: FoldPlainOp = {
      ...TABLE_VALLEY,
      line: {
        via: 'free',
        through: [
          [0, 0.5],
          [1, 0.5],
        ],
      },
      moving: [0.5, 0.25],
    };
    delete (foldUp as { on?: unknown }).on;
    const raiseBoth: FoldPlainOp = {
      ...RAISE,
      line: {
        via: 'free',
        through: [
          [0.5, 0.5],
          [0.5, 1],
        ],
      },
      moving: [0.75, 0.75],
      on: [0.75, 0.75],
    };
    const r = await raised([foldUp], raiseBoth);
    const quarter: FoldPlainOp = {
      ...TABLE_VALLEY,
      line: {
        via: 'free',
        through: [
          [0.25, 0.5],
          [0.25, 1],
        ],
      },
      moving: [0.1, 0.75],
      on: [0.1, 0.3],
    };
    const action = foldShownAction(landed(r.e.calls.action(r.state, quarter)));
    const spatial = action.spatial!;
    expect(spatial.flipped).toBe(true);
    const grip = action.grip!;
    const map = r.mapAt(r.defaultView);
    expect(spatial.plane).toBe(planeOfPoint(map, [0.2, 0.7]));
    const arrow = foldPlacedPlaneArrow(
      action,
      picking(r, map).index(spatial.plane)!,
      spatial.seen
    )!;
    const [start, , end] = arcSamplePoints(arrow.out!);
    // Read back on the plane, its ends are the picture's grip and image turned back over: [x, y] is the plane's [−x, y].
    expect(
      near(map.toPlane(spatial.frame, point(start))!, { x: -grip.at.x, y: grip.at.y }, 1e-9)
    ).toBe(true);
    expect(
      near(map.toPlane(spatial.frame, point(end))!, { x: -grip.image.x, y: grip.image.y }, 1e-9)
    ).toBe(true);
    // So the grip lies on the paper that moves, left of x = ¼, and its image on the paper that stays.
    expect(map.paperAt(point(start))!.sheet[0]).toBeLessThan(0.25);
    expect(map.paperAt(point(end))!.sheet[0]).toBeGreaterThan(0.25);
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
    expect(foldPlacedPlaneArrow(action, index, other)?.direction).toBe(
      foldSeenDirection(action, other)
    );
    const standing = picking(r, map).index(planeOfPoint(map, STANDING_POINT))!;
    expect(foldPlacedPlaneArrow(action, standing, seen)).toBeNull();
    // A flat state's picture has no plane: this arrow is the flat layer's.
    const { spatial: _spatial, ...flat } = action;
    expect(foldPlacedPlaneArrow(flat, index, seen)).toBeNull();
  });

  it('draws a fold short of flat on its posed result: its plane’s arrow, where the result draws that plane', async () => {
    // The fixture's raise is that fold, made on the flat sheet: the posed result is its state.
    const r = await raised();
    const sheet = landed(r.e.calls.sheet(SQUARE)).state;
    const flatScene = r.e.calls.scene(sheet);
    if (isPlacedFoldScene(flatScene)) throw new Error('a 3D sheet');
    const index = foldPickIndex(flatScene, r.e.calls.landmarks(sheet, []), []);
    const action = foldShownAction(landed(r.e.calls.action(sheet, RAISE)));
    // On flat paper the picture is the flat state's, in its scene frame.
    expect(action.spatial).toBeUndefined();
    const grip = action.grip!;
    // The default view looks along the raised hinge: the arrow on the table is still in full view there.
    for (const angles of [r.defaultView, lookingFrom([-0.5, -1, 0.6])]) {
      const map = r.mapAt(angles);
      const project = foldPlacedModelProjector(r.drawnAt(angles), r.built);
      const arrow = foldPlacedPlaneArrow(
        action,
        index,
        null,
        foldPosedPlace(action, index, project)
      )!;
      expect(arrow).not.toBeNull();
      const [start, , end] = arcSamplePoints(arrow.out!);
      // From the grip where it lay on the table, to where a full fold would put it on the paper that stayed.
      const at = index.toModel(grip.at);
      const image = index.toModel(grip.image);
      expect(near(point(start), project([at.x, at.y, 0])!, 1e-9)).toBe(true);
      expect(near(point(end), project([image.x, image.y, 0])!, 1e-9)).toBe(true);
      // That paper stayed: the posed result draws its sheet point there (the sheet is unfolded, sheet point = model point).
      expect(near(point(end), map.sheet([image.x, image.y])!, 1e-5)).toBe(true);
      // Drawn long enough to read: a fair share of the sheet's width as the picture draws it.
      const width = Math.hypot(
        map.sheet([0.6, 0.5])!.x - map.sheet([1, 0.5])!.x,
        map.sheet([0.6, 0.5])!.y - map.sheet([1, 0.5])!.y
      );
      expect(Math.hypot(end[0] - start[0], end[1] - start[1])).toBeGreaterThan(width);
      expect(arrow.direction).toBe(action.direction);
    }
  });

  it.each([
    ['rotated', { kind: 'rotate', rotate: { amount: 'eighth', direction: 'cw' } } as const],
    ['turned over', { kind: 'turn', axis: 'vertical' } as const],
  ])(
    'draws a fold short of flat on a %s sheet where the result draws it: the scene frame read back to the model',
    async (_, view) => {
      // The view turns the scene frame the picture is drawn in away from the model frame the result is posed in.
      const r = await raised([view]);
      const sheet = landed(r.e.calls.step(landed(r.e.calls.sheet(SQUARE)).state, view)).state;
      const flatScene = r.e.calls.scene(sheet);
      if (isPlacedFoldScene(flatScene)) throw new Error('a 3D sheet');
      const index = foldPickIndex(flatScene, r.e.calls.landmarks(sheet, []), []);
      const action = foldShownAction(landed(r.e.calls.action(sheet, RAISE)));
      const grip = action.grip!;
      // Its sheet points: on the half that moves, and where a full fold puts it on the half that stayed.
      const at = index.toModel(grip.at);
      const image = index.toModel(grip.image);
      expect(near(at, grip.at, 1e-3)).toBe(false);
      expect(at.x).toBeGreaterThan(0.5);
      expect(image.x).toBeLessThan(0.5);
      for (const angles of [r.defaultView, lookingFrom([-0.5, -1, 0.6])]) {
        const map = r.mapAt(angles);
        const project = foldPlacedModelProjector(r.drawnAt(angles), r.built);
        const arrow = foldPlacedPlaneArrow(
          action,
          index,
          null,
          foldPosedPlace(action, index, project)
        )!;
        const [, , end] = arcSamplePoints(arrow.out!);
        // It ends on the paper that stayed, where the posed result draws that sheet point.
        expect(near(point(end), map.sheet([image.x, image.y])!, 1e-5)).toBe(true);
      }
    }
  );

  it('draws a fold short of flat made on a 3D state on its plane, where its posed result draws the paper that stayed', async () => {
    // The table's left quarter raised to 90° beside the standing half: the posed result is that state.
    const partial: FoldPlainOp = { ...TABLE_VALLEY, angle: 90 };
    const r = await raised([RAISE], partial);
    const parent = landed(r.e.calls.step(landed(r.e.calls.sheet(SQUARE)).state, RAISE)).state;
    const action = foldShownAction(landed(r.e.calls.action(parent, partial)));
    const spatial = action.spatial!;
    const grip = action.grip!;
    // The plane's index on the state the tools pick on, as the canvas holds it.
    const before = await raised();
    const index = picking(before, before.mapAt(before.defaultView)).index(spatial.plane)!;
    const inPlane = (p: Point): [number, number] => [spatial.flipped ? -p.x : p.x, p.y];
    for (const angles of [r.defaultView, lookingFrom([-0.6, -0.8, 0.9])]) {
      const project = foldPlacedModelProjector(r.drawnAt(angles), r.built);
      const arrow = foldPlacedPlaneArrow(
        action,
        index,
        spatial.seen,
        foldPosedPlace(action, index, project)
      )!;
      expect(arrow).not.toBeNull();
      const [start, , end] = arcSamplePoints(arrow.out!);
      expect(
        near(point(start), project(foldPlanePoint(spatial.frame, inPlane(grip.at)))!, 1e-9)
      ).toBe(true);
      const image = foldPlanePoint(spatial.frame, inPlane(grip.image));
      expect(near(point(end), project(image)!, 1e-9)).toBe(true);
      // The image lies on table paper that stayed: the posed result draws its sheet point (the model point there) at the arrow's end.
      expect(near(point(end), r.mapAt(angles).sheet([image[0], image[1]])!, 1e-5)).toBe(true);
    }
  });
});
