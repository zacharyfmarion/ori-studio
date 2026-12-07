import { describe, expect, it } from 'vitest';
import { cameraUniforms } from '@treemaker/origami-simulator';
import { spatialBaseMesh, spatialSource } from '../../../cp-workspace/folded/folded3dSpread';
import { FOLDED_3D_FACE_ATTR_STRIDE } from '../../../engine/oristudioCpTypes';
import { pickSpatialMesh } from '../../../paper3d/folded3dSpatialScene';
import type { FoldPaperSide, SheetPoint } from '../../document/foldSequenceDocument';
import { foldAlongLine, resolveAlongPick } from '../foldAlongLine';
import { foldPaneOverlay, type FoldOverlayInks } from '../foldPaneOverlays';
import {
  resolveFoldPick,
  type FoldFreePick,
  type FoldHit,
  type FoldPick,
  type FoldPickIndex,
  type FoldSegmentPick,
} from '../foldPicking';
import { axiomLineOfPicks, buildFoldStep, frontRelativeLetter } from '../../tools/foldStepBuilder';
import { axiomRootsWithSections } from '../../engine/foldEngineRoots';
import { FOLD_EVERY_LAYER } from '../../tools/foldToolState';
import { lineSectionProbe, topFlapSeed } from '../../tools/topFlapSeed';
import {
  FOLD_FRONT_VIEW,
  applyMat3,
  foldHomeOrient,
  foldHomeRotation,
  foldOrbitView,
  foldPlacedCamera,
  type FoldOrbitAngles,
} from './foldPlacedCamera';
import { foldPlacedMap, foldPlacedPixels } from './foldPlacedMap';
import { foldMeshPivot, foldPlacedMesh } from './foldPlacedMesh';
import {
  foldPlacedHeldLines,
  foldPlacedLocatedLine,
  foldPlacedRefusedFills,
} from './foldPlacedOverlays';
import {
  foldPlacedHit,
  foldPlacedHitIndex,
  foldPlacedHitTest,
  foldPlacedPlaneAt,
} from './foldPlacedPicking';
import {
  foldJudgeLine,
  foldJudgedLines,
  foldPlacedLineKey,
  type FoldLineJudgeAsks,
} from './foldPlacedRefusedLines';
import { foldPosedMesh } from './foldPlacedSpread';
import {
  FRAME,
  PANNED,
  PRECREASE_ACROSS,
  RADII,
  RAISE,
  SQUARE,
  STANDING_POINT,
  TABLE_POINT,
  available,
  engine,
  landed,
  lookingFrom,
  near,
  picking,
  placedScene,
  planeOfPoint,
  raised,
  type Raised,
} from './foldPlacedPicks.fixtures';

/**
 * Picks on the 3D model over the real bridge (`implementation-plans/fold-3d-folds.md`,
 * "Folding a 3D model", "The 3D paper core" step 6), on the fixture's state:
 * the right half of a square raised to 90° about x = ½ (its front faces −x,
 * toward the half on the table). The placed map keeps the flat map's
 * contract on the picture, pan and zoom never move a point of it, a plane's
 * targets are its own and only those no nearer paper covers, the first pick
 * fixes the plane, and a Valley picked on the standing half lands with the
 * letter as the eye saw it.
 *
 * Skipped when the bridge has not been built; CI builds it first.
 */
const INKS: FoldOverlayInks = {
  accent: [0, 0, 1, 1],
  mark: [0, 1, 0, 1],
  outline: [1, 1, 1, 1],
  selection: [1, 1, 0, 1],
};

/** A click on the folded pane at a drawn point, as the canvas takes it on a 3D state. */
function clickAt(
  picks: ReturnType<typeof picking>,
  pointer: { x: number; y: number },
  earlier: readonly FoldPick[],
  rule: Parameters<typeof resolveFoldPick>[4]
): FoldHit | null {
  return foldPlacedHitTest(picks, 'folded', pointer, earlier, RADII.point, (index) => {
    const pick = resolveFoldPick(index, 'folded', pointer, RADII, rule);
    return { pane: 'folded', at: pointer, pick };
  });
}

/** The engine's answers a line's judge asks, from the bridge in process. */
function judgeAsks(r: Raised): FoldLineJudgeAsks {
  return {
    section: async (on, line, side, seen) => {
      const answer = r.e.plane.planeCrossSection(r.state, on, line, side, seen);
      return { section: answer.status === 'ok' ? answer.section : null };
    },
    analyse: async (op, choices) => r.e.calls.analyse(r.state, op, choices),
  };
}

describe.skipIf(!available)('picks on the 3D model (the fixture’s raised half)', () => {
  it('keeps the spread map’s contract on the picture: a sheet point drawn, and the paper under it read back', async () => {
    const r = await raised();
    for (const angles of [FOLD_FRONT_VIEW, r.defaultView]) {
      const map = r.mapAt(angles);
      // Fold's planes are the render model's: the engine's plane of a face is the plane it draws it in.
      for (const point of [TABLE_POINT, STANDING_POINT]) {
        const face = map.facesAt(point)[0]!;
        expect(map.planeOf(face)).toBe(
          r.scene.spatial.render.face_attr[face * FOLDED_3D_FACE_ATTR_STRIDE]
        );
        const landmarks = r.e.plane.planeLandmarks(r.state, point, 'front', []);
        expect(landmarks.plane).toBe(map.planeOf(face));
      }
      // Sheet points on paper the eye sees: drawn, and read back as themselves on their own plane.
      for (const point of [TABLE_POINT, [0.1, 0.9], [0.4, 0.2]] as SheetPoint[]) {
        const drawn = map.sheet(point)!;
        expect(drawn).not.toBeNull();
        const under = map.under(drawn)!;
        expect(under.sheet[0]).toBeCloseTo(point[0], 6);
        expect(under.sheet[1]).toBeCloseTo(point[1], 6);
        expect(map.planeOf(under.face)).toBe(planeOfPoint(map, TABLE_POINT));
        expect(map.visible(point)).toBe(true);
      }
      // A segment is drawn between its ends' places.
      const [a, b] = map.segment(
        [
          [0, 0],
          [0, 1],
        ],
        [
          { x: 9, y: 9 },
          { x: 9, y: 9 },
        ]
      );
      expect(near(a, map.sheet([0, 0])!, 1e-12) && near(b, map.sheet([0, 1])!, 1e-12)).toBe(true);
      // Off the sheet, nothing.
      expect(map.sheet([2, 2])).toBeNull();
      expect(map.under({ x: 40, y: 40 })).toBeNull();
    }
    // At the front view the held half lies where the flat scene has it: the pane's frame is the scene frame.
    const front = r.mapAt(FOLD_FRONT_VIEW);
    const at = front.sheet(TABLE_POINT)!;
    expect(at.x).toBeCloseTo(0.25, 9);
    expect(at.y).toBeCloseTo(0.5, 9);
  });

  it('picks the paper where the layers’ spread draws it, and places sheet points there: the mesh as drawn, not at rest', async () => {
    const r = await raised();
    const { render, aux_lines: aux } = r.scene.spatial;
    const source = spatialSource(render).source.positions;
    // Every vertex moved the same way, most of the mesh's radius: the spread paper covers points the paper at rest does not.
    const solved = (shift: number) =>
      spatialBaseMesh(render, aux, {
        version: 'spatial-vector-v1',
        status: 'Solved',
        constraint_residual: 0,
        mean_gap: 0.1,
        max_order_violation: 0,
        displacements: source.map(() => [shift, 0, 0]),
      });
    const unit = solved(1).displacement!;
    const spread = solved((0.6 * r.built.mesh.radius) / Math.hypot(unit[0]!, unit[1]!, unit[2]!));
    const posed = foldPosedMesh(spread, 1);
    const atRest = r.drawnAt(r.defaultView);
    const drawn = { ...atRest, mesh: posed };
    const map = foldPlacedMap(r.scene.spatial, r.built, drawn)!;
    const pixels = foldPlacedPixels(drawn);
    // A pixel only the spread paper covers: the map finds the face drawn there.
    let only: { px: [number, number]; face: number } | null = null;
    for (let y = 5; y < drawn.camera.height && !only; y += 10) {
      for (let x = 5; x < drawn.camera.width && !only; x += 10) {
        const hit = pickSpatialMesh(posed, drawn.camera, [x, y]);
        if (hit && !pickSpatialMesh(r.built.mesh, drawn.camera, [x, y]))
          only = { px: [x, y], face: hit.face };
      }
    }
    expect(only).not.toBeNull();
    expect(map.paperAt(pixels.toPane(only!.px))?.face).toBe(only!.face);
    // A sheet point is drawn where the spread paper has it, away from its place at rest, and read back as itself.
    const at = map.sheet(TABLE_POINT)!;
    expect(near(at, r.mapAt(r.defaultView).sheet(TABLE_POINT)!, 0.05)).toBe(false);
    const under = map.under(at)!;
    expect(under.sheet[0]).toBeCloseTo(TABLE_POINT[0], 6);
    expect(under.sheet[1]).toBeCloseTo(TABLE_POINT[1], 6);
  });

  it('is built at the orbit only: pan and zoom put every point of the picture in the same place', async () => {
    const r = await raised();
    const a = r.mapAt(r.defaultView, FRAME);
    const b = r.mapAt(r.defaultView, PANNED);
    for (const point of [
      TABLE_POINT,
      STANDING_POINT,
      [0.9, 0.1],
      [0.6, 0.95],
      [0.05, 0.5],
    ] as SheetPoint[]) {
      const p = a.sheet(point);
      const q = b.sheet(point);
      expect(p && q && near(p, q, 1e-9)).toBe(true);
      const under = b.under(p!);
      expect(under && a.under(p!)?.face === under.face).toBe(true);
    }
    // The drawn frame's pixels and the pane's frame are each other's inverse.
    const pixels = foldPlacedPixels(r.drawnAt(r.defaultView, PANNED));
    const back = pixels.toPane(pixels.toDrawn({ x: 0.3, y: -0.7 }));
    expect(near(back, { x: 0.3, y: -0.7 }, 1e-12)).toBe(true);
  });

  it('reads the side of the paper the eye sees, and hides paper nearer paper covers', async () => {
    const r = await raised();
    const inFront = r.mapAt(r.defaultView);
    const standing = inFront.facesAt(STANDING_POINT)[0]!;
    // The default view looks at the face the flap showed before it was raised: its front.
    expect(inFront.seen(standing)).toBe('front');
    // From beyond the standing half, low: its back, and the table behind it hidden.
    const behind = r.mapAt(lookingFrom([1, 0, 0.3]));
    expect(behind.seen(standing)).toBe('back');
    expect(behind.visible([0.02, 0.5])).toBe(false);
    expect(behind.visible([0.48, 0.5])).toBe(false);
    expect(behind.visible([0.9, 0.5])).toBe(true);
    // The held half seen from in front is all there.
    expect(inFront.visible([0.02, 0.5])).toBe(true);
  });

  it('offers a plane’s own landmarks, only those no nearer paper covers', async () => {
    const r = await raised();
    const tablePlane = planeOfPoint(r.mapAt(r.defaultView), TABLE_POINT);
    const standingPlane = planeOfPoint(r.mapAt(r.defaultView), STANDING_POINT);
    const sheets = (index: FoldPickIndex) =>
      index.folded.points.map((point) => point.sheet.join(','));
    // From in front of the held half, its far corners are targets; from beyond the standing half they are behind it.
    const above = picking(r, r.mapAt(r.defaultView)).index(tablePlane)!;
    expect(sheets(above)).toEqual(expect.arrayContaining(['0,0', '0,1']));
    const behind = picking(r, r.mapAt(lookingFrom([1, 0, 0.3]))).index(tablePlane)!;
    expect(sheets(behind)).not.toContain('0,0');
    expect(sheets(behind)).not.toContain('0,1');
    // A plane's targets are its own: the standing half's never name the table's corners.
    const standing = picking(r, r.mapAt(r.defaultView)).index(standingPlane)!;
    expect(sheets(standing).every((sheet) => Number(sheet.split(',')[0]) >= 0.5 - 1e-9)).toBe(true);
    expect(sheets(standing)).toEqual(expect.arrayContaining(['1,0', '1,1']));
    // Each target is where the picture draws its sheet point (the mesh is float32: a hinge's point drawn
    // through the other plane's face lands within its rounding), a line's middle included.
    const map = r.mapAt(r.defaultView);
    for (const point of standing.folded.points) {
      expect(near(point.at, standing.spread!.sheet(point.sheet)!, 1e-12)).toBe(true);
      expect(near(point.at, map.sheet(point.sheet)!, 1e-5)).toBe(true);
    }
    // The crease pattern's points are the plane's paper's.
    expect(standing.creasePattern.points.every((point) => point.sheet[0] >= 0.5 - 1e-9)).toBe(true);
  });

  it('picks the frontmost paper, and the first pick fixes the plane: only its targets after it', async () => {
    const r = await raised();
    const map = r.mapAt(r.defaultView);
    const picks = picking(r, map);
    const standingPlane = planeOfPoint(map, STANDING_POINT);
    const tablePlane = planeOfPoint(map, TABLE_POINT);
    // The standing half's top corner: the paper under it is the standing half's, and a click snaps to the corner.
    const pointer = map.sheet([0.985, 0.985])!;
    const found = foldPlacedHitIndex(picks, 'folded', pointer, [])!;
    expect(found.plane).toBe(standingPlane);
    const pick = resolveFoldPick(found.index, 'folded', pointer, RADII, {
      snap: 'point',
      edges: false,
      free: false,
    })!;
    expect(pick).toMatchObject({ kind: 'point', provenance: 'vertex', sheet: [1, 1] });
    const hit = foldPlacedHit(
      map,
      found.index,
      found.plane,
      { pane: 'folded', at: pointer, pick },
      pointer
    );
    expect(hit.pick?.placed).toMatchObject({ plane: standingPlane, seen: 'front' });
    // `on` is strictly inside the face under the pointer.
    const on = hit.pick!.placed!.on;
    expect(map.facesAt(on).length).toBe(1);
    expect(map.planeOf(map.facesAt(on)[0]!)).toBe(standingPlane);
    // The hit is read in the plane's frame: the paper under the pointer there.
    expect(hit.at).toEqual(found.index.spread!.under(pointer)!.scene);
    // A table corner under the pointer before a pick is the table's; after the first pick, the standing plane holds.
    const tableCorner = map.sheet([0, 0])!;
    expect(foldPlacedHitIndex(picks, 'folded', tableCorner, [])?.plane).toBe(tablePlane);
    const fixed = foldPlacedHitIndex(picks, 'folded', tableCorner, [hit.pick!])!;
    expect(fixed.plane).toBe(standingPlane);
    expect(
      resolveFoldPick(fixed.index, 'folded', tableCorner, RADII, {
        snap: 'point',
        edges: false,
        free: false,
      })
    ).toBeNull();
    // On the crease-pattern pane, the plane is the one of the face under the point.
    expect(foldPlacedHitIndex(picks, 'crease-pattern', { x: 0.8, y: 0.3 }, [])?.plane).toBe(
      standingPlane
    );
    expect(foldPlacedHitIndex(picks, 'crease-pattern', { x: 0.2, y: 0.3 }, [])?.plane).toBe(
      tablePlane
    );
  });

  it('drops a point anywhere on the frontmost face with Alt, and nowhere off the fixed plane', async () => {
    const r = await raised();
    const map = r.mapAt(r.defaultView);
    const picks = picking(r, map);
    const pointer = map.sheet([0.81, 0.37])!;
    const found = foldPlacedHitIndex(picks, 'folded', pointer, [])!;
    const free = resolveFoldPick(found.index, 'folded', pointer, RADII, {
      snap: 'point',
      edges: false,
      free: true,
    });
    expect(free?.kind).toBe('point');
    if (free?.kind !== 'point') return;
    expect(free.provenance).toBe('free');
    expect(free.sheet[0]).toBeCloseTo(0.81, 6);
    expect(free.sheet[1]).toBeCloseTo(0.37, 6);
    // With the standing plane fixed, Alt over the table takes nothing.
    const first = foldPlacedHit(
      map,
      found.index,
      found.plane,
      { pane: 'folded', at: pointer, pick: free },
      pointer
    ).pick!;
    const table = map.sheet([0.2, 0.5])!;
    const fixed = foldPlacedHitIndex(picks, 'folded', table, [first])!;
    expect(
      resolveFoldPick(fixed.index, 'folded', table, RADII, {
        snap: 'point',
        edges: false,
        free: true,
      })
    ).toBeNull();
  });

  it('lands a Valley picked on the standing half with the letter as the eye saw it, from either side', async () => {
    const r = await raised();
    const views: [FoldOrbitAngles, FoldPaperSide][] = [
      [r.defaultView, 'front'],
      [lookingFrom([1, 0, 0.6]), 'back'],
    ];
    for (const [angles, side] of views) {
      const map = r.mapAt(angles);
      const picks = picking(r, map);
      // A free line across the standing half at three quarters of the sheet, clicked on the picture.
      const ends = (
        [
          [0.75, 0.02],
          [0.75, 0.98],
        ] as SheetPoint[]
      ).map((sheet) => {
        const pointer = map.sheet(sheet)!;
        const found = foldPlacedHitIndex(picks, 'folded', pointer, [])!;
        const pick = resolveFoldPick(found.index, 'folded', pointer, RADII, {
          snap: 'free',
          edges: false,
          free: false,
        })!;
        return foldPlacedHit(
          map,
          found.index,
          found.plane,
          { pane: 'folded', at: pointer, pick },
          pointer
        ).pick!;
      });
      const [first] = ends;
      expect(first!.placed?.seen).toBe(side);
      const index = picks.index(first!.placed!.plane, first!.placed)!;
      const built = buildFoldStep(
        {
          kind: 'valley',
          precreaseDirection: 'valley',
          lineMode: 'free',
          picks: ends as FoldPick[],
          candidate: null,
          swapped: false,
          seed: FOLD_EVERY_LAYER,
        },
        index
      );
      expect(built.status).toBe('built');
      if (built.status !== 'built' || built.op.kind !== 'valley') return;
      expect(built.op.on).toEqual(first!.placed!.on);
      // The moving side is the quarter beyond the line: the smaller part.
      expect(built.op.moving?.[0]).toBeGreaterThan(0.75);
      const folded = landed(r.e.calls.step(r.state, built.op));
      const scene = placedScene(r.e.calls, folded.state);
      // The quarter that moved lies on the side of the standing half the eye was on.
      const render = scene.spatial.render;
      const after = foldPlacedMap(
        scene.spatial,
        foldPlacedMesh(scene.spatial)!,
        (() => {
          const built3d = foldPlacedMesh(scene.spatial)!;
          const home = foldHomeRotation(scene.view);
          const pivot = foldMeshPivot(built3d, home);
          const request = foldPlacedCamera(
            FRAME,
            pivot,
            foldOrbitView(angles, foldHomeOrient(home, built3d.kernel))
          );
          return {
            camera: cameraUniforms(
              request.view,
              [0, 0, 0],
              built3d.mesh.radius,
              request.width,
              request.height,
              request.principal
            ),
            pivot,
            turn: 0,
            mesh: built3d.mesh,
          };
        })()
      )!;
      // Where the folded quarter now covers the half that stayed, the eye sees the quarter: it came toward the eye.
      const moved = [0.95, 0.5] as SheetPoint;
      const stayed = [0.55, 0.5] as SheetPoint;
      expect(render.plane_count).toBe(2);
      expect(after.visible(moved)).toBe(true);
      expect(after.visible(stayed)).toBe(false);
      // Stored on the paper's front: seen from the back, a Valley as seen is a Mountain on the front.
      expect(built.op.kind).toBe(side === 'front' ? 'valley' : 'mountain');
    }
  });

  it('takes the top flap of the picked plane as the eye saw it, read off the plane’s section, and lands it', async () => {
    const r = await raised();
    for (const [angles, side] of [
      [r.defaultView, 'front'],
      [lookingFrom([1, 0, 0.6]), 'back'],
    ] as [FoldOrbitAngles, FoldPaperSide][]) {
      const map = r.mapAt(angles);
      const picks = picking(r, map);
      const ends = (
        [
          [0.75, 0.02],
          [0.75, 0.98],
        ] as SheetPoint[]
      ).map((sheet) => {
        const pointer = map.sheet(sheet)!;
        const found = foldPlacedHitIndex(picks, 'folded', pointer, [])!;
        const pick = resolveFoldPick(found.index, 'folded', pointer, RADII, {
          snap: 'free',
          edges: false,
          free: false,
        })!;
        return foldPlacedHit(
          map,
          found.index,
          found.plane,
          { pane: 'folded', at: pointer, pick },
          pointer
        ).pick!;
      });
      const placed = ends[0]!.placed!;
      expect(placed.seen).toBe(side);
      const index = picks.index(placed.plane, placed)!;
      const tools = {
        tool: 'valley' as const,
        lineMode: 'free' as const,
        picks: ends,
        swapped: false,
        override: null,
      };
      const probe = lineSectionProbe(tools, index, null)!;
      expect(probe).not.toBeNull();
      const sectioned = r.e.plane.planeCrossSection(
        r.state,
        placed.on,
        probe.line,
        probe.side,
        placed.seen
      );
      expect(sectioned.status).toBe('ok');
      if (sectioned.status !== 'ok') return;
      const seed = topFlapSeed(sectioned.section);
      const built = buildFoldStep(
        {
          kind: 'valley',
          precreaseDirection: 'valley',
          lineMode: 'free',
          picks: ends,
          candidate: null,
          swapped: false,
          seed,
        },
        index
      );
      if (built.status !== 'built' || built.op.kind !== frontRelativeLetter('valley', side))
        throw new Error('not built as seen');
      // One layer stands at the line: its top flap is every flap there, so every layer.
      expect(sectioned.section.flaps.length).toBe(1);
      expect(seed.scope).toBe('all');
      expect(landed(r.e.calls.step(r.state, built.op)).state).toBeGreaterThan(0);
    }
  });

  it('asks an axiom’s roots of the picked plane, in its frame, and lands the root it gives', async () => {
    const r = await raised();
    const map = r.mapAt(r.defaultView);
    const picks = picking(r, map);
    // Point onto point on the standing half: its top edge's middle onto the hinge's.
    const clicked = (
      [
        [1, 0.5],
        [0.5, 0.5],
      ] as SheetPoint[]
    ).map((sheet) => {
      const pointer = map.sheet(sheet)!;
      const found = foldPlacedHitIndex(picks, 'folded', pointer, [])!;
      const pick = resolveFoldPick(found.index, 'folded', pointer, RADII, {
        snap: 'point',
        edges: false,
        free: false,
      })!;
      return foldPlacedHit(
        map,
        found.index,
        found.plane,
        { pane: 'folded', at: pointer, pick },
        pointer
      ).pick!;
    });
    expect(clicked.map((pick) => pick.kind === 'point' && pick.sheet)).toEqual([
      [1, 0.5],
      [0.5, 0.5],
    ]);
    const placed = clicked[0]!.placed!;
    const line = axiomLineOfPicks('axiom-2', clicked)!;
    const calls = { ...r.e.calls, ...r.e.plane };
    const roots = axiomRootsWithSections(calls, r.state, line, null, placed.on);
    expect(roots.sections).toEqual([]);
    if (roots.candidates.status !== 'ok') throw new Error('refused');
    const [candidate] = roots.candidates.candidates;
    // The fold line is the standing half's crease at three quarters: in the plane's frame, where the picks' scene points are.
    const index = picks.index(placed.plane, placed)!;
    const built = buildFoldStep(
      {
        kind: 'valley',
        precreaseDirection: 'valley',
        lineMode: 'axiom-2',
        picks: clicked,
        candidate: candidate!,
        swapped: false,
        seed: FOLD_EVERY_LAYER,
      },
      index
    );
    if (built.status !== 'built') throw new Error(built.status);
    expect(built.choices?.root).toEqual(candidate!.line);
    expect(built.op).toMatchObject({ kind: 'valley', on: placed.on });
    expect(landed(r.e.calls.step(r.state, built.op, built.choices)).state).toBeGreaterThan(0);
    // The flat call refuses a 3D state: only the plane's answers.
    expect(r.e.calls.axiomCandidates(r.state, line)).toMatchObject({
      status: 'refused',
      refusal: { code: 'placed_parent' },
    });
  });

  it('refuses a line across the standing half joined along its whole edge, and draws the located line on the picture', async () => {
    const r = await raised();
    const map = r.mapAt(r.defaultView);
    const picks = picking(r, map);
    const ends = (
      [
        [0.52, 0.5],
        [0.98, 0.5],
      ] as SheetPoint[]
    ).map((sheet) => {
      const pointer = map.sheet(sheet)!;
      const found = foldPlacedHitIndex(picks, 'folded', pointer, [])!;
      const pick = resolveFoldPick(found.index, 'folded', pointer, RADII, {
        snap: 'free',
        edges: false,
        free: false,
      })!;
      return foldPlacedHit(
        map,
        found.index,
        found.plane,
        { pane: 'folded', at: pointer, pick },
        pointer
      ).pick!;
    });
    const index = picks.index(ends[0]!.placed!.plane, ends[0]!.placed)!;
    const built = buildFoldStep(
      {
        kind: 'valley',
        precreaseDirection: 'valley',
        lineMode: 'free',
        picks: ends,
        candidate: null,
        swapped: false,
        seed: FOLD_EVERY_LAYER,
      },
      index
    );
    if (built.status !== 'built') throw new Error('not built');
    const refused = r.e.calls.step(r.state, built.op);
    expect(refused).toMatchObject({ status: 'refused', refusal: { code: 'fold_paper_held' } });
    // The located line runs across the standing half's paper, drawn where the picture has its ends.
    const line = foldPlacedLocatedLine(index, built.sceneLine)!;
    expect(line).not.toBeNull();
    const across = [map.sheet([0.5, 0.5])!, map.sheet([1, 0.5])!];
    const matches = (p: { x: number; y: number }) => across.some((q) => near(p, q, 1e-6));
    expect(matches(line[0]) && matches(line[1])).toBe(true);
  });

  it('places the picks and the crease pattern’s echo on the picture, and the folded pane’s echo on the crease pattern', async () => {
    const r = await raised();
    const map = r.mapAt(r.defaultView);
    const inks: FoldOverlayInks = {
      accent: [0, 0, 1, 1],
      mark: [0, 1, 0, 1],
      outline: [1, 1, 1, 1],
      selection: [1, 1, 0, 1],
    };
    const echo: FoldPick = {
      kind: 'point',
      provenance: 'vertex',
      sheet: [1, 1],
      mark: null,
      scene: null,
    };
    const folded = foldPaneOverlay({
      pane: 'folded',
      scene: null,
      picks: [],
      hovered: null,
      freeFrom: null,
      marks: [],
      inks,
      spread: map,
      echo,
    });
    const at = map.sheet([1, 1])!;
    expect(folded.points?.count).toBe(1);
    expect(folded.points!.center[0]).toBeCloseTo(at.x, 5);
    expect(folded.points!.center[1]).toBeCloseTo(at.y, 5);
    const creases = foldPaneOverlay({
      pane: 'crease-pattern',
      scene: null,
      picks: [],
      hovered: null,
      freeFrom: null,
      marks: [],
      inks,
      echo,
    });
    expect([creases.points!.center[0], creases.points!.center[1]]).toEqual([1, 1]);
    // A refused line is inked as refused.
    const refused = foldPaneOverlay({
      pane: 'folded',
      scene: null,
      picks: [],
      hovered: null,
      freeFrom: null,
      marks: [],
      inks,
      spread: map,
      located: [[at, { x: at.x + 0.1, y: at.y }]],
      locatedInk: [1, 0, 0, 1],
    });
    expect(Array.from(refused.strokes!.color.subarray(0, 4))).toEqual([1, 0, 0, 1]);
  });

  it('finds the faces holding a sheet point through its grid on a precreased sheet, as a pass over every face does', async () => {
    const e = await engine();
    let state = landed(e.calls.sheet(SQUARE)).state;
    const precrease = (through: [SheetPoint, SheetPoint], moving: SheetPoint) => {
      state = landed(
        e.calls.step(state, {
          kind: 'precrease',
          direction: 'valley',
          line: { via: 'free', through },
          moving,
          seed: { scope: 'all' },
        })
      ).state;
    };
    for (const x of [0.125, 0.25, 0.375, 0.625, 0.75, 0.875])
      precrease(
        [
          [x, 0],
          [x, 1],
        ],
        [x + 0.01, 0.5]
      );
    for (const y of [0.25, 0.5, 0.75])
      precrease(
        [
          [0, y],
          [1, y],
        ],
        [0.5, y + 0.01]
      );
    state = landed(e.calls.step(state, { ...RAISE, moving: [0.8, 0.6], on: [0.8, 0.6] })).state;
    const scene = placedScene(e.calls, state);
    const built = foldPlacedMesh(scene.spatial)!;
    const home = foldHomeRotation(scene.view);
    const pivot = foldMeshPivot(built, home);
    const request = foldPlacedCamera(
      FRAME,
      pivot,
      foldOrbitView(FOLD_FRONT_VIEW, foldHomeOrient(home, built.kernel))
    );
    const camera = cameraUniforms(
      request.view,
      [0, 0, 0],
      built.mesh.radius,
      request.width,
      request.height,
      request.principal
    );
    const map = foldPlacedMap(scene.spatial, built, { camera, pivot, turn: 0, mesh: built.mesh })!;
    const faces = scene.spatial.render.face_count;
    expect(faces).toBeGreaterThanOrEqual(16);
    const inside = (ring: readonly SheetPoint[], [x, y]: SheetPoint) => {
      let sign = 0;
      for (let k = 0; k < ring.length; k += 1) {
        const [ax, ay] = ring[k]!;
        const [bx, by] = ring[(k + 1) % ring.length]!;
        const cross = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / Math.hypot(bx - ax, by - ay);
        if (Math.abs(cross) <= 1e-7) continue;
        if (sign === 0) sign = Math.sign(cross);
        else if (Math.sign(cross) !== sign) return false;
      }
      return true;
    };
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const points: SheetPoint[] = [
      [0, 0],
      [1, 1],
      [0.5, 0.5],
      [0.125, 0.25],
      [1.2, 0.5],
    ];
    for (let k = 0; k < 200; k += 1) points.push([random(), random()]);
    for (const point of points) {
      const brute = Array.from({ length: faces }, (_, face) => face).filter((face) =>
        inside(map.faceRing(face), point)
      );
      expect(map.facesAt(point)).toEqual(brute);
    }
  });

  it('turns the home camera with the step’s view: a turned-over state still reads its sides as seen', async () => {
    const r = await raised();
    const turned = landed(r.e.calls.step(r.state, { kind: 'turn', axis: 'vertical' }));
    const scene = placedScene(r.e.calls, turned.state);
    const built = foldPlacedMesh(scene.spatial)!;
    const home = foldHomeRotation(scene.view);
    const pivot = foldMeshPivot(built, home);
    const request = foldPlacedCamera(
      FRAME,
      pivot,
      foldOrbitView(FOLD_FRONT_VIEW, foldHomeOrient(home, built.kernel))
    );
    const camera = cameraUniforms(
      request.view,
      [0, 0, 0],
      built.mesh.radius,
      request.width,
      request.height,
      request.principal
    );
    const map = foldPlacedMap(scene.spatial, built, { camera, pivot, turn: 0, mesh: built.mesh })!;
    // Turned over, the held half shows its back to the eye, and its sheet points still lie on it.
    const table = map.facesAt(TABLE_POINT)[0]!;
    expect(map.seen(table)).toBe('back');
    const drawn = map.sheet(TABLE_POINT)!;
    const display = applyMat3(home, [0.25, 0.5, 0]);
    expect(drawn.x).toBeCloseTo(display[0], 9);
    expect(drawn.y).toBeCloseTo(display[1], 9);
    expect(map.under(drawn)?.sheet[0]).toBeCloseTo(0.25, 6);
  });

  it('draws a free line’s end clicked off the paper under the pointer, and the line being drawn to it', async () => {
    const r = await raised();
    const map = r.mapAt(r.defaultView);
    const picks = picking(r, map);
    const from = map.sheet([0.75, 0.3])!;
    const first = clickAt(picks, from, [], { snap: 'free', edges: false, free: false })!
      .pick as FoldFreePick;
    expect(first.placed).toBeDefined();
    // Beyond the standing half's top corner, off the paper.
    const corner = map.sheet([1, 1])!;
    const middle = map.sheet(STANDING_POINT)!;
    const off = {
      x: corner.x + (corner.x - middle.x) * 0.3,
      y: corner.y + (corner.y - middle.y) * 0.3,
    };
    expect(map.paperAt(off)).toBeNull();
    const hovered = clickAt(picks, off, [first], { snap: 'free', edges: false, free: false })!;
    expect(hovered.pick).toMatchObject({ kind: 'free', sheet: null });
    const index = picks.index(first.placed!.plane, first.placed)!;
    const overlay = foldPaneOverlay({
      pane: 'folded',
      scene: null,
      picks: [first],
      hovered,
      freeFrom: first,
      marks: [],
      inks: INKS,
      spread: index.spread,
    });
    // The hover's ring, drawn last, is under the pointer.
    const dots = overlay.points!;
    const k = dots.count - 1;
    expect(near({ x: dots.center[k * 2]!, y: dots.center[k * 2 + 1]! }, off, 1e-6)).toBe(true);
    // The line being drawn, drawn last, runs from the first end to the pointer.
    const strokes = overlay.strokes!;
    const s = strokes.count - 1;
    expect(near({ x: strokes.a[s * 2]!, y: strokes.a[s * 2 + 1]! }, from, 1e-6)).toBe(true);
    expect(near({ x: strokes.b[s * 2]!, y: strokes.b[s * 2 + 1]! }, off, 1e-6)).toBe(true);
  });

  it('draws a partial precrease’s line and its points on the picture, and takes a point along it there', async () => {
    const r = await raised([PRECREASE_ACROSS], { ...RAISE, moving: [0.75, 0.6], on: [0.75, 0.6] });
    const map = r.mapAt(r.defaultView);
    const picks = picking(r, map);
    // A free line across the standing half, slanting across its crease at y = ½.
    const line = (y: number): SheetPoint => [0.6 + (0.3 * (y - 0.1)) / 0.7, y];
    const first = clickAt(picks, map.sheet(line(0.1))!, [], {
      snap: 'free',
      edges: false,
      free: false,
    })!.pick!;
    const second = clickAt(picks, map.sheet(line(0.8))!, [first], {
      snap: 'free',
      edges: false,
      free: false,
    })!.pick!;
    const index = picks.index(first.placed!.plane, first.placed)!;
    const built = buildFoldStep(
      {
        kind: 'precrease',
        precreaseDirection: 'valley',
        lineMode: 'free',
        picks: [first, second],
        candidate: null,
        swapped: false,
        seed: FOLD_EVERY_LAYER,
      },
      index
    );
    if (built.status !== 'built') throw new Error('not built');
    const along = foldAlongLine(index, built.sceneLine, 'folded');
    // Its stretch across the standing half, drawn where the picture draws the line where it meets the paper's edges.
    expect(along.pieces.length).toBe(1);
    const ends = [map.sheet(line(0))!, map.sheet(line(1))!];
    for (const end of along.pieces[0]!)
      expect(ends.some((each) => near(end, each, 1e-5))).toBe(true);
    // Every point of it a click snaps to is drawn where the picture draws its sheet point, the crease's crossing among them.
    for (const target of along.targets)
      expect(near(target.at, map.sheet(target.sheet)!, 1e-5)).toBe(true);
    const crossing = along.targets.find(
      (target) => target.provenance === 'crossing' && Math.abs(target.sheet[1] - 0.5) < 1e-6
    )!;
    expect(crossing.sheet[0]).toBeCloseTo(line(0.5)[0], 6);
    // A click there takes it, named by its sheet point and read in the plane's frame.
    const pick = resolveAlongPick(index, along, crossing.at, RADII, false)!;
    expect(pick).toMatchObject({ provenance: 'crossing' });
    expect(pick.sheet[0]).toBeCloseTo(line(0.5)[0], 6);
    expect(near(pick.scene!, index.spread!.under(crossing.at)!.scene, 1e-5)).toBe(true);
    // With Alt, the point of the line under the pointer as it is.
    const free = resolveAlongPick(index, along, map.sheet(line(0.3))!, RADII, true)!;
    expect(free.sheet[0]).toBeCloseTo(line(0.3)[0], 5);
    expect(free.sheet[1]).toBeCloseTo(0.3, 5);
  });

  it('never offers, in Existing crease mode, a crease across the standing half joined along its whole edge, and offers the hinge', async () => {
    const r = await raised([PRECREASE_ACROSS], { ...RAISE, moving: [0.75, 0.6], on: [0.75, 0.6] });
    const map = r.mapAt(r.defaultView);
    const picks = picking(r, map);
    const standing = planeOfPoint(map, STANDING_POINT);
    const index = picks.index(standing)!;
    const lines = foldJudgedLines(index);
    const across = lines.find(
      ({ sheet: [a, b] }) =>
        Math.abs(a[1] - 0.5) < 1e-9 &&
        Math.abs(b[1] - 0.5) < 1e-9 &&
        Math.min(a[0], b[0]) >= 0.5 - 1e-9
    )!;
    const hinge = lines.find(
      ({ sheet: [a, b], segment }) =>
        segment !== 'raw_edge' && Math.abs(a[0] - 0.5) < 1e-9 && Math.abs(b[0] - 0.5) < 1e-9
    )!;
    expect(across).toBeDefined();
    expect(hinge).toBeDefined();
    const judge = (line: FoldSegmentPick) =>
      foldJudgeLine({
        line,
        index,
        map,
        plane: standing,
        tool: 'valley',
        seed: { scope: 'top' },
        asks: judgeAsks(r),
      });
    expect(await judge(across)).toBe(true);
    expect(await judge(hinge)).toBe(false);
    // The engine refuses the fold along it either way: both its halves are held.
    const stamped = foldPlacedHit(
      map,
      index,
      standing,
      { pane: 'folded', at: map.sheet([0.8, 0.5])!, pick: across },
      map.sheet([0.8, 0.5])!
    ).pick!;
    for (const swapped of [false, true]) {
      const built = buildFoldStep(
        {
          kind: 'valley',
          precreaseDirection: 'valley',
          lineMode: 'crease',
          picks: [stamped],
          candidate: null,
          swapped,
          seed: FOLD_EVERY_LAYER,
        },
        index
      );
      if (built.status !== 'built') throw new Error('not built');
      expect(r.e.calls.step(r.state, built.op, built.choices)).toMatchObject({
        status: 'refused',
        refusal: { code: 'fold_paper_held' },
      });
    }
    // A line the engine refuses never lights: a click on it takes nothing. One it offers is taken.
    const rule = { snap: 'crease-required' as const, edges: false, free: false };
    const onAcross = map.sheet([0.8, 0.5])!;
    expect(clickAt(picks, onAcross, [], rule)?.pick).toMatchObject({ kind: 'segment' });
    const judged = {
      ...picks,
      refuses: (plane: number, line: FoldSegmentPick) =>
        plane === standing && foldPlacedLineKey(line) === foldPlacedLineKey(across),
    };
    expect(clickAt(judged, onAcross, [], rule)?.pick ?? null).toBeNull();
    // From the crease-pattern pane too: the same crease by its sheet ends.
    const onSheet = { x: 0.8, y: 0.5 };
    const fromCp = foldPlacedHitTest(
      judged,
      'crease-pattern',
      onSheet,
      [],
      RADII.point,
      (each) => ({
        pane: 'crease-pattern',
        at: onSheet,
        pick: resolveFoldPick(each, 'crease-pattern', onSheet, RADII, rule),
      })
    );
    expect(fromCp?.pick ?? null).toBeNull();
    const onHinge = map.sheet([0.5, 0.8])!;
    expect(clickAt(judged, onHinge, [], rule)?.pick).toMatchObject({ kind: 'segment' });
  });

  it('marks the crease that holds a refused fold’s paper on both panes, and inks the faces it names on the picture', async () => {
    const r = await raised();
    const map = r.mapAt(r.defaultView);
    const picks = picking(r, map);
    const first = clickAt(picks, map.sheet([0.52, 0.5])!, [], {
      snap: 'free',
      edges: false,
      free: false,
    })!.pick!;
    const second = clickAt(picks, map.sheet([0.98, 0.5])!, [first], {
      snap: 'free',
      edges: false,
      free: false,
    })!.pick!;
    const index = picks.index(first.placed!.plane, first.placed)!;
    const built = buildFoldStep(
      {
        kind: 'valley',
        precreaseDirection: 'valley',
        lineMode: 'free',
        picks: [first, second],
        candidate: null,
        swapped: false,
        seed: FOLD_EVERY_LAYER,
      },
      index
    );
    if (built.status !== 'built') throw new Error('not built');
    const refused = r.e.calls.step(r.state, built.op);
    if (refused.status !== 'refused') throw new Error('landed');
    expect(refused.refusal.code).toBe('fold_paper_held');
    // The crease named is the hinge: on the crease pattern along x = ½, on the picture where it draws the hinge's ends.
    const held = foldPlacedHeldLines(r.scene, refused.edges, index.spread);
    expect(held.creasePattern.length).toBe(refused.edges!.length);
    expect(held.folded.length).toBe(held.creasePattern.length);
    held.creasePattern.forEach(([a, b], k) => {
      expect([a.x, b.x]).toEqual([0.5, 0.5]);
      const [p, q] = held.folded[k]!;
      expect(near(p, map.sheet([a.x, a.y])!, 1e-9) && near(q, map.sheet([b.x, b.y])!, 1e-9)).toBe(
        true
      );
    });
    // Drawn on each pane in the ink given, over the paper.
    const red: [number, number, number, number] = [1, 0, 0, 1];
    for (const [pane, lines] of [
      ['crease-pattern', held.creasePattern],
      ['folded', held.folded],
    ] as const) {
      const overlay = foldPaneOverlay({
        pane,
        scene: null,
        picks: [],
        hovered: null,
        freeFrom: null,
        marks: [],
        inks: INKS,
        spread: index.spread,
        held: { lines, ink: red },
      });
      expect(overlay.strokes?.count).toBe(lines.length);
      expect(Array.from(overlay.strokes!.color.subarray(0, 4))).toEqual(red);
    }
    // The faces it names, inked on the picture by the render model's face index.
    const fills = foldPlacedRefusedFills(r.scene, refused.faces, red)!;
    expect(fills).toHaveLength(1);
    expect(fills[0]!.faces.map((face) => r.scene.spatial.face_ids[face]).sort()).toEqual(
      refused.faces.filter((id) => r.scene.spatial.face_ids.includes(id)).sort()
    );
    expect(fills[0]!.faces.length).toBeGreaterThan(0);
  });

  it('offers no line or middle that nearer paper covers: from behind the standing half, the held half’s far edge is no target', async () => {
    const r = await raised();
    const farEdge = ({ sheet: [a, b] }: FoldSegmentPick) =>
      Math.abs(a[0]) < 1e-9 && Math.abs(b[0]) < 1e-9;
    const above = r.mapAt(r.defaultView);
    expect(
      picking(r, above).index(planeOfPoint(above, TABLE_POINT))!.folded.segments.some(farEdge)
    ).toBe(true);
    const behind = r.mapAt(lookingFrom([1, 0, 0.3]));
    const table = planeOfPoint(behind, TABLE_POINT);
    const index = picking(r, behind).index(table)!;
    expect(index.folded.segments.some(farEdge)).toBe(false);
    // Every line's middle offered is one the eye sees.
    const middles = index.folded.points.filter((point) => point.provenance === 'midpoint');
    for (const point of middles) expect(behind.visibleIn(table, point.sheet)).toBe(true);
  });

  it('snaps to a target on the paper’s outline from just off the paper before the first pick, and takes no free end there', async () => {
    const r = await raised();
    const map = r.mapAt(r.defaultView);
    const picks = picking(r, map);
    const standing = planeOfPoint(map, STANDING_POINT);
    // The standing half's top outer corner: the default view, from above level, shows it open; its bottom
    // outer corner is a sliver there, which the lookup's eight probes around the pointer can all miss.
    const corner = map.sheet([1, 1])!;
    const middle = map.sheet(STANDING_POINT)!;
    const away = Math.hypot(corner.x - middle.x, corner.y - middle.y);
    const off = {
      x: corner.x + ((corner.x - middle.x) / away) * RADII.point * 0.5,
      y: corner.y + ((corner.y - middle.y) / away) * RADII.point * 0.5,
    };
    expect(map.paperAt(off)).toBeNull();
    expect(foldPlacedPlaneAt(map, 'folded', off, [])).toBeNull();
    expect(foldPlacedPlaneAt(map, 'folded', off, [], RADII.point)).toBe(standing);
    const hit = clickAt(picks, off, [], { snap: 'point', edges: false, free: false })!;
    expect(hit.pick).toMatchObject({ kind: 'point', sheet: [1, 1], placed: { plane: standing } });
    // A free line's first end there would name no paper, so no plane for the fold: it takes nothing.
    expect(
      clickAt(picks, off, [], { snap: 'free', edges: false, free: false })?.pick ?? null
    ).toBeNull();
  });
});
