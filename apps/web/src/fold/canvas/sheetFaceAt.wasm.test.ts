/**
 * `sheetFaceAt` against the scan of every face it replaced, on the real
 * bridge's scenes: every state of every Fold example project
 * (`tests/fixtures/fold-examples`), flat and 3D, each plane of a 3D state
 * read as the flat scene its pick index reads (`foldPlaneScene`). Asked at
 * every crease-pattern point the pick index keeps, the scene's sheet points
 * and creases, and 10,000 points over and around the sheet.
 *
 * Skipped when the bridge has not been built; CI builds it first.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cameraUniforms } from '@treemaker/origami-simulator';
import { parseNativeProjectFile } from '../../lib/nativeProjectFile';
import type { SheetPoint } from '../document/foldSequenceDocument';
import { createFoldReplayer } from '../document/foldReplay';
import { readFoldSequences } from '../document/foldSequenceFile';
import { createFoldEngineCalls } from '../engine/foldEngineCalls';
import { createFoldEnginePlaneCalls } from '../engine/foldEnginePlaneCalls';
import { createFoldEnginePort, type FoldEngineSource } from '../engine/foldEnginePort';
import { isPlacedFoldScene, type FoldLandmarks, type FoldScene } from '../engine/foldEngineWire';
import { foldPickIndex, sheetFaceAt } from './foldPicking';
import {
  foldHomeOrient,
  foldHomeRotation,
  foldOrbitView,
  foldPlacedCamera,
} from './placed/foldPlacedCamera';
import { foldPlacedMap } from './placed/foldPlacedMap';
import { foldMeshPivot, foldPlacedMesh } from './placed/foldPlacedMesh';
import { FRAME } from './placed/foldPlacedPicks.fixtures';
import { foldPlaneScene } from './placed/foldPlaneScene';
import { sheetFaceByScan, sheetProbes } from './sheetFaceAt.fixtures';

const ROOT = process.cwd();
const WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const EXAMPLES = resolve(ROOT, '../../tests/fixtures/fold-examples');
const available = existsSync(WASM) && existsSync(EXAMPLES);

/** Points over and around the sheet, per scene. */
const RANDOM_POINTS = 10_000;

async function engine() {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const fold = new wasm.FoldEngine();
  return {
    calls: createFoldEngineCalls(fold),
    plane: createFoldEnginePlaneCalls(fold),
    version: wasm.fold_engine_version(),
  };
}

/** The crease-pattern points the pick index keeps (what a 3D plane's index filters), and the landmarks' own. */
function creasePatternPoints(scene: FoldScene, landmarks: FoldLandmarks | null): SheetPoint[] {
  const sources = (landmarks?.points ?? []).flatMap((point) =>
    point.sources.map((source) => source.sheet)
  );
  return [
    ...foldPickIndex(scene, landmarks, []).creasePattern.points.map((point) => point.sheet),
    ...sources,
  ];
}

/** Where `sheetFaceAt` and the scan part on `scene`, as `at → lookup / scan`. */
function partings(scene: FoldScene, extra: readonly SheetPoint[], seed: number): string[] {
  const parted: string[] = [];
  for (const at of sheetProbes(scene, RANDOM_POINTS, extra, seed)) {
    const found = sheetFaceAt(scene, at);
    const scanned = sheetFaceByScan(scene, at);
    if (found !== scanned) parted.push(`${at[0]}, ${at[1]} → ${found} / ${scanned}`);
  }
  return parted;
}

describe.skipIf(!available)('sheetFaceAt on the example projects', () => {
  it('finds the face the scan of every face finds, on every flat state and every plane of every 3D state', async () => {
    const { calls, plane: planeCalls, version } = await engine();
    const source: FoldEngineSource = {
      generation: () => 0,
      sheet: async (paper) => calls.sheet(paper),
      step: async (state, op, choices) => calls.step(state, op, choices),
      release: async () => undefined,
    };
    let flat = 0;
    let planes = 0;
    for (const name of readdirSync(EXAMPLES)
      .filter((file) => file.endsWith('.osf'))
      .sort()) {
      const project = parseNativeProjectFile(readFileSync(resolve(EXAMPLES, name), 'utf8'));
      for (const { document } of readFoldSequences(project.workspace.foldSequences)) {
        const replayed = await createFoldReplayer(createFoldEnginePort(source, version)).run({
          loadId: 1,
          sequence: document,
        });
        if (!replayed) throw new Error(`${name}: the replay was superseded`);
        const states = [replayed.sheet, ...replayed.steps.values()].flatMap((node) =>
          node.state ? [node.state.id] : []
        );
        for (const state of states) {
          const scene = calls.scene(state);
          if (!isPlacedFoldScene(scene)) {
            expect(
              partings(scene, creasePatternPoints(scene, calls.landmarks(state, [])), state),
              `${name} state ${state}`
            ).toEqual([]);
            flat += 1;
            continue;
          }
          // Each plane as its pick index reads it, from the side the eye sees it at an orbit.
          const built = foldPlacedMesh(scene.spatial);
          if (!built) throw new Error(`${name} state ${state}: no mesh`);
          const home = foldHomeRotation(scene.view);
          const pivot = foldMeshPivot(built, home);
          const request = foldPlacedCamera(
            FRAME,
            pivot,
            foldOrbitView({ yaw: 0.6, pitch: -0.7, roll: 0 }, foldHomeOrient(home, built.kernel))
          );
          const camera = cameraUniforms(
            request.view,
            [0, 0, 0],
            built.mesh.radius,
            request.width,
            request.height,
            request.principal
          );
          const map = foldPlacedMap(scene.spatial, built, {
            camera,
            pivot,
            turn: 0,
            mesh: built.mesh,
          });
          if (!map) throw new Error(`${name} state ${state}: no map`);
          for (let plane = 0; plane < map.planes; plane += 1) {
            const [face] = map.planeFaces(plane);
            if (face === undefined) continue;
            const seen = map.seen(face);
            const landmarks = planeCalls.planeLandmarks(
              state,
              map.inside(face, map.faceRing(face)[0]!),
              seen,
              []
            );
            const planeScene = foldPlaneScene(scene, map.kernel, {
              plane,
              frame: landmarks.frame,
              seesUp: map.seesUp(plane),
              seen: map.seen,
            });
            expect(
              partings(planeScene, creasePatternPoints(planeScene, landmarks), state * 31 + plane),
              `${name} state ${state} plane ${plane}`
            ).toEqual([]);
            planes += 1;
          }
        }
      }
    }
    // Every example replayed: 90 flat states and the raised flap's 5 planes when written.
    expect(flat).toBeGreaterThan(80);
    expect(planes).toBeGreaterThan(3);
  }, 120_000);
});
