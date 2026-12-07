import { describe, expect, it } from 'vitest';
import { folded3dMesh } from '../../../paper3d/folded3dMesh';
import type { FoldPlainOp, SheetPoint } from '../../document/foldSequenceDocument';
import { resolveFoldPick, type FoldPickIndex } from '../foldPicking';
import { FOLD_FRONT_VIEW, type FoldOrbitAngles } from './foldPlacedCamera';
import { foldPlacedMap, type FoldPlacedMap } from './foldPlacedMap';
import type { FoldPlacedMesh } from './foldPlacedMesh';
import { foldPlacedHitTest } from './foldPlacedPicking';
import {
  RADII,
  RAISE,
  STANDING_POINT,
  TABLE_POINT,
  available,
  lookingFrom,
  near,
  picking,
  planeOfPoint,
  raised,
  type Raised,
} from './foldPlacedPicks.fixtures';

/**
 * The placed map on the skins fallback (`implementation-plans/fold-3d-folds.md`,
 * Phase 2, "Picks on the skins fallback"; `foldPlacedPictureQueries.ts`): the
 * picture a state the material path refuses draws, read through the skins the
 * eye sees. It draws the same paper at rest as the material mesh, so a map of
 * it must read the picture as the material map reads the same frame: where a
 * sheet point is drawn, the paper under a pixel (the layer seen there, as the
 * GPU's skins show it), what nearer paper covers, and the picks made on it.
 *
 * The fixture's states take the material path; the skins mesh is built for
 * them by hand, as `foldPlacedMesh` builds it for a state the core refuses.
 * Skipped when the bridge has not been built; CI builds it first.
 */

/** The state's skins mesh, as the fallback would draw it. */
function skinsOf(r: Raised): FoldPlacedMesh {
  const { render, aux_lines: aux } = r.scene.spatial;
  const skins = folded3dMesh(render, aux);
  if (skins.kind !== 'mesh') throw new Error('no skins mesh');
  // The camera frames the mesh's radius: the same for both pictures of one state.
  expect(skins.mesh.radius).toBeCloseTo(r.built.mesh.radius, 9);
  return { ...r.built, mesh: skins.mesh, kind: 'skins' };
}

/** The skins map of the frame the material map is built at. */
function skinsMapAt(r: Raised, skins: FoldPlacedMesh, angles: FoldOrbitAngles): FoldPlacedMap {
  const map = foldPlacedMap(r.scene.spatial, skins, { ...r.drawnAt(angles), mesh: skins.mesh });
  if (!map) throw new Error('no skins map');
  return map;
}

/** Sheet points over the square, off its creases at x = ½ and y = ½. */
const GRID: SheetPoint[] = [0.05, 0.15, 0.25, 0.35, 0.42, 0.58, 0.65, 0.75, 0.85, 0.95].flatMap(
  (x) => [0.05, 0.2, 0.35, 0.42, 0.58, 0.65, 0.8, 0.95].map((y): SheetPoint => [x, y])
);

const VIEWS = (r: Raised): FoldOrbitAngles[] => [
  r.defaultView,
  FOLD_FRONT_VIEW,
  lookingFrom([1, 0, 0.3]),
  lookingFrom([-0.4, -1, 0.5]),
];

/** The bottom half folded up over the top first: two layers on the table and on the standing half once it is raised. */
const FOLD_UP: FoldPlainOp = {
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0, 0.5],
      [1, 0.5],
    ],
  },
  moving: [0.5, 0.25],
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
};
/** The raise through both layers, its line by two sheet points of the top layer (the bottom's fold onto the same model points). */
const RAISE_BOTH: FoldPlainOp = {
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

describe.skipIf(!available)('the placed map on the skins fallback', () => {
  it('is built on the skins mesh, and draws every sheet point where the material map does', async () => {
    const r = await raised();
    const skins = skinsOf(r);
    for (const angles of VIEWS(r)) {
      const material = r.mapAt(angles);
      const map = skinsMapAt(r, skins, angles);
      expect(map.kind).toBe('skins');
      expect(material.kind).toBe('material');
      for (const point of GRID) {
        const a = material.sheet(point);
        const b = map.sheet(point);
        expect(b === null).toBe(a === null);
        if (a && b) expect(near(a, b, 1e-6)).toBe(true);
      }
      // A plane's frame is drawn where the material map draws it: the same camera, the same frames.
      const frame = r.e.plane.planeLandmarks(r.state, TABLE_POINT, 'front', []).frame;
      const at = { x: 0.3, y: 0.2 };
      expect(near(map.fromPlane(frame, at)!, material.fromPlane(frame, at)!, 1e-9)).toBe(true);
    }
  });

  it('reads the paper under a pixel, its side and what nearer paper covers as the material map does', async () => {
    const r = await raised();
    const skins = skinsOf(r);
    for (const angles of VIEWS(r)) {
      const material = r.mapAt(angles);
      const map = skinsMapAt(r, skins, angles);
      let compared = 0;
      for (const point of GRID) {
        // What nearer paper covers: the skins of other planes, by depth.
        expect(map.visible(point)).toBe(material.visible(point));
        const drawn = material.sheet(point);
        if (!drawn || !material.visible(point)) continue;
        const under = map.paperAt(drawn);
        const expected = material.paperAt(drawn)!;
        expect(under).not.toBeNull();
        expect(under!.face).toBe(expected.face);
        expect(under!.plane).toBe(expected.plane);
        expect(under!.seen).toBe(expected.seen);
        expect(under!.sheet[0]).toBeCloseTo(point[0], 6);
        expect(under!.sheet[1]).toBeCloseTo(point[1], 6);
        compared += 1;
      }
      expect(compared).toBeGreaterThan(10);
      // Off the paper, nothing.
      expect(map.paperAt({ x: 40, y: 40 })).toBeNull();
    }
  });

  it('takes the layer seen in a stack: the top as the eye sees it, from either side of the plane', async () => {
    const r = await raised([FOLD_UP], RAISE_BOTH);
    const skins = skinsOf(r);
    // On the table, sheet (0.2, 0.3) folded up lies on (0.2, 0.7): one place, two layers.
    const upper: SheetPoint = [0.2, 0.3];
    const lower: SheetPoint = [0.2, 0.7];
    // From in front of the held half and from behind it: a different layer on top.
    const layers = new Set<number>();
    for (const angles of [r.defaultView, lookingFrom([-0.3, 0.2, -1])]) {
      const material = r.mapAt(angles);
      const map = skinsMapAt(r, skins, angles);
      const drawn = material.sheet(lower)!;
      expect(near(material.sheet(upper)!, drawn, 1e-6)).toBe(true);
      const expected = material.paperAt(drawn)!;
      const under = map.paperAt(drawn)!;
      expect(under.face).toBe(expected.face);
      expect(under.seen).toBe(expected.seen);
      layers.add(under.face);
      // One of the two is covered there, the other not, as the material map reads them.
      for (const point of [upper, lower]) expect(map.visible(point)).toBe(material.visible(point));
      expect(map.visible(upper)).not.toBe(map.visible(lower));
    }
    expect(layers.size).toBe(2);
  });

  it('picks on it as on the material picture: the frontmost plane, a snapped corner, where it was made', async () => {
    const r = await raised();
    const skins = skinsOf(r);
    const rule = { snap: 'point', edges: false, free: false } as const;
    const click = (map: FoldPlacedMap, sheet: SheetPoint) => {
      const pointer = map.sheet(sheet)!;
      return foldPlacedHitTest(
        picking(r, map),
        'folded',
        pointer,
        [],
        RADII.point,
        (index: FoldPickIndex) => ({
          pane: 'folded',
          at: pointer,
          pick: resolveFoldPick(index, 'folded', pointer, RADII, rule),
        })
      );
    };
    for (const angles of [r.defaultView, lookingFrom([1, 0, 0.3])]) {
      const material = r.mapAt(angles);
      const map = skinsMapAt(r, skins, angles);
      for (const corner of [
        [0.985, 0.985],
        [0.015, 0.015],
        [0.985, 0.015],
      ] as SheetPoint[]) {
        const a = click(material, corner)?.pick ?? null;
        const b = click(map, corner)?.pick ?? null;
        // A corner nearer paper covers takes nothing on either.
        expect(b === null).toBe(a === null);
        if (!a) continue;
        // The same pick, its face named by a point strictly inside it (`on`) that only rounding tells apart.
        const { placed: aPlaced, ...aRest } = a!;
        const { placed: bPlaced, ...bRest } = b!;
        expect(bRest).toEqual(aRest);
        expect(bPlaced).toMatchObject({ plane: aPlaced!.plane, seen: aPlaced!.seen });
        expect(
          near(
            { x: bPlaced!.on[0], y: bPlaced!.on[1] },
            { x: aPlaced!.on[0], y: aPlaced!.on[1] },
            1e-9
          )
        ).toBe(true);
      }
      // The planes a click finds before the first pick are the same.
      expect(planeOfPoint(map, STANDING_POINT)).toBe(planeOfPoint(material, STANDING_POINT));
    }
  });
});
