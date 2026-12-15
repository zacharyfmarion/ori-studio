/**
 * What the 3D picks' tests drive them with: the real bridge, the fixture's
 * state (`tests/fixtures/fold-examples/raise-flap-3d.osf`: the right half of
 * a square raised to 90° about x = ½, its front facing −x, toward the half on
 * the table), the camera the 3D layer draws it with at an orbit, and each
 * plane's index as a 3D state's picking holds them.
 *
 * Test-only: it reads the built bridge off disk. `available` is false when
 * the bridge has not been built; CI builds it first.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cameraUniforms, transposeMat3 } from '@treemaker/origami-simulator';
import type {
  FoldOp,
  FoldPaper,
  FoldPaperSide,
  FoldPlainOp,
  FoldPrecreaseOp,
  SheetPoint,
} from '../../document/foldSequenceDocument';
import { createFoldEngineCalls, type FoldEngineCalls } from '../../engine/foldEngineCalls';
import {
  createFoldEnginePlaneCalls,
  type FoldEnginePlaneCalls,
} from '../../engine/foldEnginePlaneCalls';
import {
  isPlacedFoldScene,
  type FoldEngineOutcome,
  type FoldPlacedScene,
} from '../../engine/foldEngineWire';
import type { FoldSessionWorker } from '../../session/foldSession';
import type { FoldPickIndex } from '../foldPicking';
import {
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
import { foldPlacedMap, type FoldPlacedDrawn, type FoldPlacedMap } from './foldPlacedMap';
import { foldMeshPivot, foldPlacedMesh, type FoldPlacedMesh } from './foldPlacedMesh';
import { foldPlacedPlaneIndex, type FoldPlacedPicking } from './foldPlacedPicking';
import { foldDefaultView, foldRaisedHinge } from './foldPlacedViews';
import type { FoldPlacedSettled } from './useFoldPlacedPane';

const WASM = resolve(
  process.cwd(),
  'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm'
);
export const available = existsSync(WASM);

export const SQUARE: FoldPaper = { shape: { kind: 'square' }, startSide: 'front' };
/** The fixture's first step. */
export const RAISE: FoldPlainOp = {
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0.5, 0],
      [0.5, 1],
    ],
  },
  moving: [0.75, 0.5],
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
  angle: 90,
  on: [0.75, 0.5],
};
/** A crease across the whole sheet at y = ½, made before the raise: across the standing half it is joined along the hinge both sides. */
export const PRECREASE_ACROSS: FoldPrecreaseOp = {
  kind: 'precrease',
  direction: 'valley',
  line: {
    via: 'free',
    through: [
      [0, 0.5],
      [1, 0.5],
    ],
  },
  moving: [0.5, 0.6],
  seed: { scope: 'all' },
};

export interface Engine {
  calls: FoldEngineCalls;
  plane: FoldEnginePlaneCalls;
}

export async function engine(): Promise<Engine> {
  const wasm = await import('../../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const fold = new wasm.FoldEngine();
  return { calls: createFoldEngineCalls(fold), plane: createFoldEnginePlaneCalls(fold) };
}

export function landed<T>(outcome: FoldEngineOutcome<T>): T {
  if (outcome.status !== 'ok') throw new Error(`refused: ${JSON.stringify(outcome)}`);
  return outcome;
}

export function placedScene(calls: FoldEngineCalls, state: number): FoldPlacedScene {
  const scene = calls.scene(state);
  if (!isPlacedFoldScene(scene)) throw new Error('a flat scene');
  return scene;
}

export const FRAME: FoldPaneFrame = {
  view: { origin: [180, 520], ex: [430, 0], ey: [0, -430] },
  viewport: { width: 900, height: 640, dpr: 2 },
};
/** The same 2D camera panned and zoomed. */
export const PANNED: FoldPaneFrame = {
  view: { origin: [260, 470], ex: [610, 0], ey: [0, -610] },
  viewport: { width: 900, height: 640, dpr: 2 },
};

/** The frame the 3D pane would settle on for `scene` at an orbit: what its `onSettled` hands the picks. */
export function foldSettledAt(
  scene: FoldPlacedScene,
  angles: FoldOrbitAngles,
  frame: FoldPaneFrame = FRAME
): FoldPlacedSettled {
  const built = foldPlacedMesh(scene.spatial);
  if (!built || built.kind !== 'material') throw new Error('no material mesh');
  const home = foldHomeRotation(scene.view);
  const pivot = foldMeshPivot(built, home);
  const request = foldPlacedCamera(
    frame,
    pivot,
    foldOrbitView(angles, foldHomeOrient(home, built.kernel))
  );
  const camera = cameraUniforms(
    request.view,
    [0, 0, 0],
    built.mesh.radius,
    request.width,
    request.height,
    request.principal
  );
  return {
    camera,
    pivot,
    turn: Math.atan2(frame.view.ex[1], frame.view.ex[0]),
    mesh: built.mesh,
    scene,
    built,
  };
}

/** The orbit that looks at the model from `eye` (display frame), the picture's up kept as near +z as it can. */
export function lookingFrom(eye: Vec3): FoldOrbitAngles {
  const to = normalize(eye)!;
  const axis = normalize(cross([0, 0, 1], to));
  const rotation = axis
    ? rotationAbout(axis, Math.acos(Math.min(1, Math.max(-1, to[2]))))
    : rotationAbout([1, 0, 0], 0);
  return foldOrbitAnglesOf(transposeMat3(rotation));
}

export interface Raised {
  e: Engine;
  state: number;
  scene: FoldPlacedScene;
  built: FoldPlacedMesh;
  drawnAt: (angles: FoldOrbitAngles, frame?: FoldPaneFrame) => FoldPlacedDrawn;
  mapAt: (angles: FoldOrbitAngles, frame?: FoldPaneFrame) => FoldPlacedMap;
  defaultView: FoldOrbitAngles;
}

/** The fixture's state, after `before` (steps made on the sheet first) and the raise. */
export async function raised(
  before: readonly FoldOp[] = [],
  raise: FoldPlainOp = RAISE
): Promise<Raised> {
  const e = await engine();
  let state = landed(e.calls.sheet(SQUARE)).state;
  for (const op of before) state = landed(e.calls.step(state, op)).state;
  const step = landed(e.calls.step(state, raise));
  const scene = placedScene(e.calls, step.state);
  const built = foldPlacedMesh(scene.spatial);
  if (!built || built.kind !== 'material') throw new Error('no material mesh');
  const home = foldHomeRotation(scene.view);
  const pivot = foldMeshPivot(built, home);
  const orient = foldHomeOrient(home, built.kernel);
  const drawnAt = (angles: FoldOrbitAngles, frame: FoldPaneFrame = FRAME): FoldPlacedDrawn => {
    const request = foldPlacedCamera(frame, pivot, foldOrbitView(angles, orient));
    const camera = cameraUniforms(
      request.view,
      [0, 0, 0],
      built.mesh.radius,
      request.width,
      request.height,
      request.principal
    );
    return {
      camera,
      pivot,
      turn: Math.atan2(frame.view.ex[1], frame.view.ex[0]),
      mesh: built.mesh,
    };
  };
  const mapAt = (angles: FoldOrbitAngles, frame?: FoldPaneFrame) =>
    foldPlacedMap(scene.spatial, built, drawnAt(angles, frame))!;
  const defaultView = foldDefaultView(foldRaisedHinge(scene.spatial, home, step.spatial ?? null));
  return { e, state: step.state, scene, built, drawnAt, mapAt, defaultView };
}

/** The plane of the half on the table and of the standing half, by the faces holding a point of each. */
export const TABLE_POINT: SheetPoint = [0.25, 0.5];
export const STANDING_POINT: SheetPoint = [0.75, 0.5];

export function planeOfPoint(map: FoldPlacedMap, point: SheetPoint): number {
  const [face] = map.facesAt(point);
  if (face === undefined) throw new Error(`no face at ${point}`);
  return map.planeOf(face);
}

/**
 * Every plane's index, built straight from the bridge's landmarks (the hook's
 * own asking is `useFoldPlacedPicking`'s test): from the side the eye sees
 * each, or a pick's.
 */
export function picking(r: Raised, map: FoldPlacedMap): FoldPlacedPicking {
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
      const seesUp = from
        ? map.facesUp(map.facesAt(from.on).find((f) => map.planeOf(f) === plane)!) ===
          (from.seen === 'front')
        : undefined;
      const index = foldPlacedPlaneIndex(r.scene, map, plane, landmarks, [], seesUp);
      indices.set(key, index);
      return index;
    },
  };
}

/**
 * The calls a state query makes of the worker, answered by the bridge in
 * process: what the hooks' tests hand the session's `query`.
 */
export function bridgeWorker(e: Engine): FoldSessionWorker {
  const worker: Partial<FoldSessionWorker> = {
    planeLandmarks: async (state, on, seen, marks) =>
      e.plane.planeLandmarks(state, on, seen, marks),
    planeCrossSection: async (state, on, line, side, seen) =>
      e.plane.planeCrossSection(state, on, line, side, seen),
    analyse: async (state, op, choices) => e.calls.analyse(state, op, choices),
  };
  return worker as FoldSessionWorker;
}

export const RADII = { point: 0.04, line: 0.03 };
export const near = (a: { x: number; y: number }, b: { x: number; y: number }, epsilon: number) =>
  Math.hypot(a.x - b.x, a.y - b.y) <= epsilon;
