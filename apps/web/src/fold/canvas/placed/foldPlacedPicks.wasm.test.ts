import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cameraUniforms, transposeMat3 } from '@treemaker/origami-simulator';
import { FOLDED_3D_FACE_ATTR_STRIDE } from '../../../engine/oristudioCpTypes';
import type { FoldPaper, FoldPaperSide, FoldPlainOp, SheetPoint } from '../../document/foldSequenceDocument';
import { createFoldEngineCalls, type FoldEngineCalls } from '../../engine/foldEngineCalls';
import { createFoldEnginePlaneCalls, type FoldEnginePlaneCalls } from '../../engine/foldEnginePlaneCalls';
import { isPlacedFoldScene, type FoldEngineOutcome, type FoldPlacedScene } from '../../engine/foldEngineWire';
import { foldPaneOverlay, type FoldOverlayInks } from '../foldPaneOverlays';
import { resolveFoldPick, type FoldPick, type FoldPickIndex } from '../foldPicking';
import { axiomLineOfPicks, buildFoldStep, frontRelativeLetter } from '../../tools/foldStepBuilder';
import { axiomRootsWithSections } from '../../engine/foldEngineRoots';
import { FOLD_EVERY_LAYER } from '../../tools/foldToolState';
import { lineSectionProbe, topFlapSeed } from '../../tools/topFlapSeed';
import {
  FOLD_TOP_VIEW,
  applyMat3,
  cross,
  foldHomeOrient,
  foldHomeRotation,
  foldOrbitAnglesOf,
  foldOrbitView,
  foldPlacedCamera,
  normalize,
  rotationAbout,
  type FoldOrbitAngles,
  type FoldPaneFrame,
  type Vec3,
} from './foldPlacedCamera';
import { foldPlacedMap, foldPlacedPixels, type FoldPlacedDrawn, type FoldPlacedMap } from './foldPlacedMap';
import { foldMeshPivot, foldPlacedMesh } from './foldPlacedMesh';
import { foldPlacedLocatedLine } from './foldPlacedOverlays';
import { foldPlacedHit, foldPlacedHitIndex, foldPlacedPlaneIndex, type FoldPlacedPicking } from './foldPlacedPicking';
import { foldDefaultView, foldRaisedHinge } from './foldPlacedViews';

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
const WASM = resolve(process.cwd(), 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const available = existsSync(WASM);

const SQUARE: FoldPaper = { shape: { kind: 'square' }, startSide: 'front' };
/** The fixture's first step (`tests/fixtures/fold-examples/raise-flap-3d.osf`). */
const RAISE: FoldPlainOp = {
  kind: 'valley',
  line: { via: 'free', through: [[0.5, 0], [0.5, 1]] },
  moving: [0.75, 0.5],
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
  angle: 90,
  on: [0.75, 0.5],
};

interface Engine {
  calls: FoldEngineCalls;
  plane: FoldEnginePlaneCalls;
}

async function engine(): Promise<Engine> {
  const wasm = await import('../../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const fold = new wasm.FoldEngine();
  return { calls: createFoldEngineCalls(fold), plane: createFoldEnginePlaneCalls(fold) };
}

function landed<T>(outcome: FoldEngineOutcome<T>): T {
  if (outcome.status !== 'ok') throw new Error(`refused: ${JSON.stringify(outcome)}`);
  return outcome;
}

function placedScene(calls: FoldEngineCalls, state: number): FoldPlacedScene {
  const scene = calls.scene(state);
  if (!isPlacedFoldScene(scene)) throw new Error('a flat scene');
  return scene;
}

const FRAME: FoldPaneFrame = { view: { origin: [180, 520], ex: [430, 0], ey: [0, -430] }, viewport: { width: 900, height: 640, dpr: 2 } };
/** The same 2D camera panned and zoomed. */
const PANNED: FoldPaneFrame = { view: { origin: [260, 470], ex: [610, 0], ey: [0, -610] }, viewport: { width: 900, height: 640, dpr: 2 } };

/** The orbit that looks at the model from `eye` (display frame), the picture's up kept as near +z as it can. */
function lookingFrom(eye: Vec3): FoldOrbitAngles {
  const to = normalize(eye)!;
  const axis = normalize(cross([0, 0, 1], to));
  const rotation = axis ? rotationAbout(axis, Math.acos(Math.min(1, Math.max(-1, to[2])))) : rotationAbout([1, 0, 0], 0);
  return foldOrbitAnglesOf(transposeMat3(rotation));
}

interface Raised {
  e: Engine;
  state: number;
  scene: FoldPlacedScene;
  drawnAt: (angles: FoldOrbitAngles, frame?: FoldPaneFrame) => FoldPlacedDrawn;
  mapAt: (angles: FoldOrbitAngles, frame?: FoldPaneFrame) => FoldPlacedMap;
  defaultView: FoldOrbitAngles;
}

async function raised(): Promise<Raised> {
  const e = await engine();
  const sheet = landed(e.calls.sheet(SQUARE)).state;
  const step = landed(e.calls.step(sheet, RAISE));
  const scene = placedScene(e.calls, step.state);
  const built = foldPlacedMesh(scene.spatial);
  if (!built || built.kind !== 'material') throw new Error('no material mesh');
  const home = foldHomeRotation(scene.view);
  const pivot = foldMeshPivot(built, home);
  const orient = foldHomeOrient(home, built.kernel);
  const drawnAt = (angles: FoldOrbitAngles, frame: FoldPaneFrame = FRAME): FoldPlacedDrawn => {
    const request = foldPlacedCamera(frame, pivot, foldOrbitView(angles, orient));
    const camera = cameraUniforms(request.view, [0, 0, 0], built.mesh.radius, request.width, request.height, request.principal);
    return { camera, pivot, turn: Math.atan2(frame.view.ex[1], frame.view.ex[0]) };
  };
  const mapAt = (angles: FoldOrbitAngles, frame?: FoldPaneFrame) => foldPlacedMap(scene.spatial, built, drawnAt(angles, frame))!;
  const defaultView = foldDefaultView(foldRaisedHinge(scene.spatial, home, step.spatial ?? null));
  return { e, state: step.state, scene, drawnAt, mapAt, defaultView };
}

/** The plane of the half on the table and of the standing half, by the faces holding a point of each. */
const TABLE_POINT: SheetPoint = [0.25, 0.5];
const STANDING_POINT: SheetPoint = [0.75, 0.5];

function planeOfPoint(map: FoldPlacedMap, point: SheetPoint): number {
  const [face] = map.facesAt(point);
  if (face === undefined) throw new Error(`no face at ${point}`);
  return map.planeOf(face);
}

/** Every plane's index as a 3D state's picking holds them, from the side the eye sees each. */
function picking(r: Raised, map: FoldPlacedMap): FoldPlacedPicking {
  const indices = new Map<string, FoldPickIndex>();
  return {
    map,
    index: (plane, from) => {
      const key = from ? `${plane}|${from.seen}` : `${plane}`;
      const known = indices.get(key);
      if (known) return known;
      const [face] = map.planeFaces(plane);
      if (face === undefined) return null;
      const on = from?.on ?? map.inside(face, map.faceRing(face)[0]!);
      const seen: FoldPaperSide = from?.seen ?? map.seen(face);
      const landmarks = r.e.plane.planeLandmarks(r.state, on, seen, []);
      const seesUp = from ? map.facesUp(map.facesAt(from.on).find((f) => map.planeOf(f) === plane)!) === (from.seen === 'front') : undefined;
      const index = foldPlacedPlaneIndex(r.scene, map, plane, landmarks, [], seesUp);
      indices.set(key, index);
      return index;
    },
  };
}

const RADII = { point: 0.04, line: 0.03 };
const near = (a: { x: number; y: number }, b: { x: number; y: number }, epsilon: number) => Math.hypot(a.x - b.x, a.y - b.y) <= epsilon;

describe.skipIf(!available)('picks on the 3D model (the fixture’s raised half)', () => {
  it('keeps the spread map’s contract on the picture: a sheet point drawn, and the paper under it read back', async () => {
    const r = await raised();
    for (const angles of [FOLD_TOP_VIEW, r.defaultView]) {
      const map = r.mapAt(angles);
      // Fold's planes are the render model's: the engine's plane of a face is the plane it draws it in.
      for (const point of [TABLE_POINT, STANDING_POINT]) {
        const face = map.facesAt(point)[0]!;
        expect(map.planeOf(face)).toBe(r.scene.spatial.render.face_attr[face * FOLDED_3D_FACE_ATTR_STRIDE]);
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
      const [a, b] = map.segment([[0, 0], [0, 1]], [{ x: 9, y: 9 }, { x: 9, y: 9 }]);
      expect(near(a, map.sheet([0, 0])!, 1e-12) && near(b, map.sheet([0, 1])!, 1e-12)).toBe(true);
      // Off the sheet, nothing.
      expect(map.sheet([2, 2])).toBeNull();
      expect(map.under({ x: 40, y: 40 })).toBeNull();
    }
    // At the top view the table's paper lies where the flat scene has it: the pane's frame is the scene frame.
    const top = r.mapAt(FOLD_TOP_VIEW);
    const at = top.sheet(TABLE_POINT)!;
    expect(at.x).toBeCloseTo(0.25, 9);
    expect(at.y).toBeCloseTo(0.5, 9);
  });

  it('is built at the orbit only: pan and zoom put every point of the picture in the same place', async () => {
    const r = await raised();
    const a = r.mapAt(r.defaultView, FRAME);
    const b = r.mapAt(r.defaultView, PANNED);
    for (const point of [TABLE_POINT, STANDING_POINT, [0.9, 0.1], [0.6, 0.95], [0.05, 0.5]] as SheetPoint[]) {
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
    const fromTable = r.mapAt(r.defaultView);
    const standing = fromTable.facesAt(STANDING_POINT)[0]!;
    // The default view looks at the face the flap showed before it was raised: its front.
    expect(fromTable.seen(standing)).toBe('front');
    // From beyond the standing half, low: its back, and the table behind it hidden.
    const behind = r.mapAt(lookingFrom([1, 0, 0.3]));
    expect(behind.seen(standing)).toBe('back');
    expect(behind.visible([0.02, 0.5])).toBe(false);
    expect(behind.visible([0.48, 0.5])).toBe(false);
    expect(behind.visible([0.9, 0.5])).toBe(true);
    // The table seen from above is all there.
    expect(fromTable.visible([0.02, 0.5])).toBe(true);
  });

  it('offers a plane’s own landmarks, only those no nearer paper covers', async () => {
    const r = await raised();
    const tablePlane = planeOfPoint(r.mapAt(r.defaultView), TABLE_POINT);
    const standingPlane = planeOfPoint(r.mapAt(r.defaultView), STANDING_POINT);
    const sheets = (index: FoldPickIndex) => index.folded.points.map((point) => point.sheet.join(','));
    // From above the table, its far corners are targets; from beyond the standing half they are behind it.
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
    const pick = resolveFoldPick(found.index, 'folded', pointer, RADII, { snap: 'point', edges: false, free: false })!;
    expect(pick).toMatchObject({ kind: 'point', provenance: 'vertex', sheet: [1, 1] });
    const hit = foldPlacedHit(map, found.index, found.plane, { pane: 'folded', at: pointer, pick }, pointer);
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
    expect(resolveFoldPick(fixed.index, 'folded', tableCorner, RADII, { snap: 'point', edges: false, free: false })).toBeNull();
    // On the crease-pattern pane, the plane is the one of the face under the point.
    expect(foldPlacedHitIndex(picks, 'crease-pattern', { x: 0.8, y: 0.3 }, [])?.plane).toBe(standingPlane);
    expect(foldPlacedHitIndex(picks, 'crease-pattern', { x: 0.2, y: 0.3 }, [])?.plane).toBe(tablePlane);
  });

  it('drops a point anywhere on the frontmost face with Alt, and nowhere off the fixed plane', async () => {
    const r = await raised();
    const map = r.mapAt(r.defaultView);
    const picks = picking(r, map);
    const pointer = map.sheet([0.81, 0.37])!;
    const found = foldPlacedHitIndex(picks, 'folded', pointer, [])!;
    const free = resolveFoldPick(found.index, 'folded', pointer, RADII, { snap: 'point', edges: false, free: true });
    expect(free?.kind).toBe('point');
    if (free?.kind !== 'point') return;
    expect(free.provenance).toBe('free');
    expect(free.sheet[0]).toBeCloseTo(0.81, 6);
    expect(free.sheet[1]).toBeCloseTo(0.37, 6);
    // With the standing plane fixed, Alt over the table takes nothing.
    const first = foldPlacedHit(map, found.index, found.plane, { pane: 'folded', at: pointer, pick: free }, pointer).pick!;
    const table = map.sheet([0.2, 0.5])!;
    const fixed = foldPlacedHitIndex(picks, 'folded', table, [first])!;
    expect(resolveFoldPick(fixed.index, 'folded', table, RADII, { snap: 'point', edges: false, free: true })).toBeNull();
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
      const ends = ([[0.75, 0.02], [0.75, 0.98]] as SheetPoint[]).map((sheet) => {
        const pointer = map.sheet(sheet)!;
        const found = foldPlacedHitIndex(picks, 'folded', pointer, [])!;
        const pick = resolveFoldPick(found.index, 'folded', pointer, RADII, { snap: 'free', edges: false, free: false })!;
        return foldPlacedHit(map, found.index, found.plane, { pane: 'folded', at: pointer, pick }, pointer).pick!;
      });
      const [first] = ends;
      expect(first!.placed?.seen).toBe(side);
      const index = picks.index(first!.placed!.plane, first!.placed)!;
      const built = buildFoldStep(
        { kind: 'valley', precreaseDirection: 'valley', lineMode: 'free', picks: ends as FoldPick[], candidate: null, swapped: false, seed: FOLD_EVERY_LAYER },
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
      const after = foldPlacedMap(scene.spatial, foldPlacedMesh(scene.spatial)!, (() => {
        const built3d = foldPlacedMesh(scene.spatial)!;
        const home = foldHomeRotation(scene.view);
        const pivot = foldMeshPivot(built3d, home);
        const request = foldPlacedCamera(FRAME, pivot, foldOrbitView(angles, foldHomeOrient(home, built3d.kernel)));
        return { camera: cameraUniforms(request.view, [0, 0, 0], built3d.mesh.radius, request.width, request.height, request.principal), pivot, turn: 0 };
      })())!;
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
    for (const [angles, side] of [[r.defaultView, 'front'], [lookingFrom([1, 0, 0.6]), 'back']] as [FoldOrbitAngles, FoldPaperSide][]) {
      const map = r.mapAt(angles);
      const picks = picking(r, map);
      const ends = ([[0.75, 0.02], [0.75, 0.98]] as SheetPoint[]).map((sheet) => {
        const pointer = map.sheet(sheet)!;
        const found = foldPlacedHitIndex(picks, 'folded', pointer, [])!;
        const pick = resolveFoldPick(found.index, 'folded', pointer, RADII, { snap: 'free', edges: false, free: false })!;
        return foldPlacedHit(map, found.index, found.plane, { pane: 'folded', at: pointer, pick }, pointer).pick!;
      });
      const placed = ends[0]!.placed!;
      expect(placed.seen).toBe(side);
      const index = picks.index(placed.plane, placed)!;
      const tools = { tool: 'valley' as const, lineMode: 'free' as const, picks: ends, swapped: false, override: null };
      const probe = lineSectionProbe(tools, index, null)!;
      expect(probe).not.toBeNull();
      const sectioned = r.e.plane.planeCrossSection(r.state, placed.on, probe.line, probe.side, placed.seen);
      expect(sectioned.status).toBe('ok');
      if (sectioned.status !== 'ok') return;
      const seed = topFlapSeed(sectioned.section);
      const built = buildFoldStep({ kind: 'valley', precreaseDirection: 'valley', lineMode: 'free', picks: ends, candidate: null, swapped: false, seed }, index);
      if (built.status !== 'built' || built.op.kind !== frontRelativeLetter('valley', side)) throw new Error('not built as seen');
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
    const clicked = ([[1, 0.5], [0.5, 0.5]] as SheetPoint[]).map((sheet) => {
      const pointer = map.sheet(sheet)!;
      const found = foldPlacedHitIndex(picks, 'folded', pointer, [])!;
      const pick = resolveFoldPick(found.index, 'folded', pointer, RADII, { snap: 'point', edges: false, free: false })!;
      return foldPlacedHit(map, found.index, found.plane, { pane: 'folded', at: pointer, pick }, pointer).pick!;
    });
    expect(clicked.map((pick) => pick.kind === 'point' && pick.sheet)).toEqual([[1, 0.5], [0.5, 0.5]]);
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
      { kind: 'valley', precreaseDirection: 'valley', lineMode: 'axiom-2', picks: clicked, candidate: candidate!, swapped: false, seed: FOLD_EVERY_LAYER },
      index
    );
    if (built.status !== 'built') throw new Error(built.status);
    expect(built.choices?.root).toEqual(candidate!.line);
    expect(built.op).toMatchObject({ kind: 'valley', on: placed.on });
    expect(landed(r.e.calls.step(r.state, built.op, built.choices)).state).toBeGreaterThan(0);
    // The flat call refuses a 3D state: only the plane's answers.
    expect(r.e.calls.axiomCandidates(r.state, line)).toMatchObject({ status: 'refused', refusal: { code: 'placed_parent' } });
  });

  it('refuses a line across the standing half joined along its whole edge, and draws the located line on the picture', async () => {
    const r = await raised();
    const map = r.mapAt(r.defaultView);
    const picks = picking(r, map);
    const ends = ([[0.52, 0.5], [0.98, 0.5]] as SheetPoint[]).map((sheet) => {
      const pointer = map.sheet(sheet)!;
      const found = foldPlacedHitIndex(picks, 'folded', pointer, [])!;
      const pick = resolveFoldPick(found.index, 'folded', pointer, RADII, { snap: 'free', edges: false, free: false })!;
      return foldPlacedHit(map, found.index, found.plane, { pane: 'folded', at: pointer, pick }, pointer).pick!;
    });
    const index = picks.index(ends[0]!.placed!.plane, ends[0]!.placed)!;
    const built = buildFoldStep(
      { kind: 'valley', precreaseDirection: 'valley', lineMode: 'free', picks: ends, candidate: null, swapped: false, seed: FOLD_EVERY_LAYER },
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
    const inks: FoldOverlayInks = { accent: [0, 0, 1, 1], mark: [0, 1, 0, 1], outline: [1, 1, 1, 1], selection: [1, 1, 0, 1] };
    const echo: FoldPick = { kind: 'point', provenance: 'vertex', sheet: [1, 1], mark: null, scene: null };
    const folded = foldPaneOverlay({ pane: 'folded', scene: null, picks: [], hovered: null, freeFrom: null, marks: [], inks, spread: map, echo });
    const at = map.sheet([1, 1])!;
    expect(folded.points?.count).toBe(1);
    expect(folded.points!.center[0]).toBeCloseTo(at.x, 5);
    expect(folded.points!.center[1]).toBeCloseTo(at.y, 5);
    const creases = foldPaneOverlay({ pane: 'crease-pattern', scene: null, picks: [], hovered: null, freeFrom: null, marks: [], inks, echo });
    expect([creases.points!.center[0], creases.points!.center[1]]).toEqual([1, 1]);
    // A refused line is inked as refused.
    const refused = foldPaneOverlay({
      pane: 'folded', scene: null, picks: [], hovered: null, freeFrom: null, marks: [], inks, spread: map,
      located: [[at, { x: at.x + 0.1, y: at.y }]], locatedInk: [1, 0, 0, 1],
    });
    expect(Array.from(refused.strokes!.color.subarray(0, 4))).toEqual([1, 0, 0, 1]);
  });

  it('finds the faces holding a sheet point through its grid on a precreased sheet, as a pass over every face does', async () => {
    const e = await engine();
    let state = landed(e.calls.sheet(SQUARE)).state;
    const precrease = (through: [SheetPoint, SheetPoint], moving: SheetPoint) => {
      state = landed(e.calls.step(state, { kind: 'precrease', direction: 'valley', line: { via: 'free', through }, moving, seed: { scope: 'all' } })).state;
    };
    for (const x of [0.125, 0.25, 0.375, 0.625, 0.75, 0.875]) precrease([[x, 0], [x, 1]], [x + 0.01, 0.5]);
    for (const y of [0.25, 0.5, 0.75]) precrease([[0, y], [1, y]], [0.5, y + 0.01]);
    state = landed(e.calls.step(state, { ...RAISE, moving: [0.8, 0.6], on: [0.8, 0.6] })).state;
    const scene = placedScene(e.calls, state);
    const built = foldPlacedMesh(scene.spatial)!;
    const home = foldHomeRotation(scene.view);
    const pivot = foldMeshPivot(built, home);
    const request = foldPlacedCamera(FRAME, pivot, foldOrbitView(FOLD_TOP_VIEW, foldHomeOrient(home, built.kernel)));
    const camera = cameraUniforms(request.view, [0, 0, 0], built.mesh.radius, request.width, request.height, request.principal);
    const map = foldPlacedMap(scene.spatial, built, { camera, pivot, turn: 0 })!;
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
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const points: SheetPoint[] = [[0, 0], [1, 1], [0.5, 0.5], [0.125, 0.25], [1.2, 0.5]];
    for (let k = 0; k < 200; k += 1) points.push([random(), random()]);
    for (const point of points) {
      const brute = Array.from({ length: faces }, (_, face) => face).filter((face) => inside(map.faceRing(face), point));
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
    const request = foldPlacedCamera(FRAME, pivot, foldOrbitView(FOLD_TOP_VIEW, foldHomeOrient(home, built.kernel)));
    const camera = cameraUniforms(request.view, [0, 0, 0], built.mesh.radius, request.width, request.height, request.principal);
    const map = foldPlacedMap(scene.spatial, built, { camera, pivot, turn: 0 })!;
    // Turned over, the table half shows its back to the eye, and its sheet points still lie on it.
    const table = map.facesAt(TABLE_POINT)[0]!;
    expect(map.seen(table)).toBe('back');
    const drawn = map.sheet(TABLE_POINT)!;
    const display = applyMat3(home, [0.25, 0.5, 0]);
    expect(drawn.x).toBeCloseTo(display[0], 9);
    expect(drawn.y).toBeCloseTo(display[1], 9);
    expect(map.under(drawn)?.sheet[0]).toBeCloseTo(0.25, 6);
  });
});
