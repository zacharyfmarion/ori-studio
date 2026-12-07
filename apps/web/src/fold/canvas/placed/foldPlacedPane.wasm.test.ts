import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  cameraUniforms,
  projectViewPoint,
  toViewSpace,
  type CameraUniforms,
} from '@treemaker/origami-simulator';
import { shaderScreenPoint } from '@treemaker/origami-simulator/testing';
import { DEFAULT_PAPER_STYLE } from '../../../lib/paper/paperStyle';
import { PAPER_STYLE_POLICIES, resolvePaperStyle } from '../../../lib/paper/paperStyleResolve';
import { folded3dWindowRenderSettings } from '../../../paper3d/folded3dWindow';
import { prepareSpatialMaterial } from '../../../paper3d/folded3dMaterial';
import { toSimBasis } from '../../../paper3d/folded3dMesh';
import type { FoldPaper, FoldPlainOp } from '../../document/foldSequenceDocument';
import { createFoldEngineCalls, type FoldEngineCalls } from '../../engine/foldEngineCalls';
import {
  isPlacedFoldScene,
  type FoldEngineOutcome,
  type FoldPlacedScene,
} from '../../engine/foldEngineWire';
import { foldedDisplayOffset } from '../foldPaneScenes';
import {
  FOLD_FRONT_VIEW,
  applyMat3,
  dot,
  foldHomeOrient,
  foldHomeRotation,
  foldOrbitView,
  foldPlacedCamera,
  kernelToModel,
  type FoldPaneFrame,
  type Vec3,
} from './foldPlacedCamera';
import { foldMeshPivot, foldPlacedMesh } from './foldPlacedMesh';
import { foldDefaultView, foldEyeDirection, foldRaisedHinge } from './foldPlacedViews';

/**
 * The folded pane's 3D layer on real 3D states, over the real bridge
 * (`implementation-plans/fold-3d-folds.md`, "The pane turns 3D", D16): the
 * switch from the flat painter to the 3D paper core keeps geometry and
 * colours. At the front view every vertex of the held face is drawn where
 * the flat painter drew it, under the shader's own projection; tests pin
 * vertices, not pixels. The default view is the mockup's
 * (`implementation-plans/fold-3d-hold-still.md`, L9): in front of the held
 * face standing upright, a little to the side and above (or below) it, where
 * the face of the flap just raised shows.
 *
 * Skipped when the bridge has not been built (a fresh worktree before
 * `build:wasm`); CI builds it before the web tests run.
 */
const ROOT = process.cwd();
const WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const available = existsSync(WASM);

const SQUARE: FoldPaper = { shape: { kind: 'square' }, startSide: 'front' };
const BOOK: FoldPlainOp = {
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
};
/** The fixture's steps (`tests/fixtures/fold-examples/raise-flap-3d.osf`). */
const RAISE: FoldPlainOp = { ...BOOK, angle: 90, on: [0.75, 0.5] };
const CORNER: FoldPlainOp = {
  ...BOOK,
  line: {
    via: 'free',
    through: [
      [0, 0.25],
      [0.25, 0],
    ],
  },
  moving: [0.05, 0.05],
  angle: 90,
  on: [0.05, 0.05],
};
/** The book's left half raised instead. */
const LEFT: FoldPlainOp = { ...BOOK, moving: [0.25, 0.5], angle: 90, on: [0.25, 0.5] };
/** "Fold the bottom edge up", short of flat: the bottom half raised on the horizontal midline, a flap at the front. */
const BOTTOM_UP: FoldPlainOp = {
  ...BOOK,
  line: {
    via: 'free',
    through: [
      [0, 0.5],
      [1, 0.5],
    ],
  },
  moving: [0.5, 0.25],
  angle: 84,
  on: [0.5, 0.25],
};
/** The top half raised instead: a flap at the back. */
const TOP_UP: FoldPlainOp = { ...BOTTOM_UP, moving: [0.5, 0.75], on: [0.5, 0.75] };
/** On the standing right half, its outer eighth folded toward the base: the mockup's edge strip. */
const STRIP: FoldPlainOp = {
  ...BOOK,
  line: {
    via: 'free',
    through: [
      [0.875, 0],
      [0.875, 1],
    ],
  },
  moving: [0.95, 0.5],
  angle: 90,
  on: [0.95, 0.5],
};

async function engine(): Promise<FoldEngineCalls> {
  const wasm = await import('../../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  return createFoldEngineCalls(new wasm.FoldEngine());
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

const frame: FoldPaneFrame = {
  view: { origin: [180, 520], ex: [430, 0], ey: [0, -430] },
  viewport: { width: 900, height: 640, dpr: 2 },
};
const paneDevice = (x: number, y: number): [number, number] => [
  frame.view.origin[0] + x * frame.view.ex[0] + y * frame.view.ey[0],
  frame.view.origin[1] + x * frame.view.ex[1] + y * frame.view.ey[1],
];

describe.skipIf(!available)('the 3D layer on real 3D states', () => {
  it('draws the held face at the front view where the flat painter drew it (D16)', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE)).state;
    const raised = landed(calls.step(sheet, RAISE));
    const corner = landed(calls.step(raised.state, CORNER));
    for (const state of [raised.state, corner.state]) {
      const scene = placedScene(calls, state);
      const built = foldPlacedMesh(scene.spatial);
      expect(built?.kind).toBe('material');
      if (!built) return;
      const home = foldHomeRotation(scene.view);
      const pivot = foldMeshPivot(built, home);
      // A raised flap lifts the centroid out of the held face's plane: the zoom correction is at work.
      expect(pivot.display[2]).toBeGreaterThan(0.01);
      // The flat sheet's offset and this state's: the same view, so the same place.
      const offset = foldedDisplayOffset(scene, [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]);
      expect(offset).toEqual({ x: 0, y: 0 });
      const request = foldPlacedCamera(
        frame,
        pivot,
        foldOrbitView(FOLD_FRONT_VIEW, foldHomeOrient(home, built.kernel))
      );
      const camera: CameraUniforms = cameraUniforms(
        request.view,
        [0, 0, 0],
        built.mesh.radius,
        request.width,
        request.height,
        request.principal
      );
      const material = prepareSpatialMaterial(scene.spatial.render).source;
      let held = 0;
      material.positions.forEach((k, v) => {
        const model = kernelToModel(built.kernel, k as unknown as Vec3);
        if (Math.abs(model[2]) > 1e-9) return;
        held += 1;
        const sim = toSimBasis([
          k[0]! - built.centroid[0],
          k[1]! - built.centroid[1],
          k[2]! - built.centroid[2],
        ]);
        // The flat sheet draws its sheet point here; the paper that stayed has not moved.
        const sheetPoint = kernelToModel(built.kernel, [
          material.sheet[v]![0],
          material.sheet[v]![1],
          0,
        ]);
        const [ex, ey] = paneDevice(sheetPoint[0], sheetPoint[1]);
        const cpu = projectViewPoint(toViewSpace(sim[0], sim[1], sim[2], camera), camera);
        expect(cpu[0]).toBeCloseTo(ex, 6);
        expect(cpu[1]).toBeCloseTo(ey, 6);
        // And the shader's float32 projection, as the GPU draws it (perspective depth, D15).
        const gpu = shaderScreenPoint(sim, camera, { perspectiveDepth: true });
        expect(Math.abs(gpu.x - ex)).toBeLessThan(5e-3);
        expect(Math.abs(gpu.y - ey)).toBeLessThan(5e-3);
      });
      expect(held).toBeGreaterThanOrEqual(4);
    }
  });

  it('lights the paper in the flat painter’s colours: the same style, read for 3D with its light (D14)', () => {
    const flat = resolvePaperStyle(DEFAULT_PAPER_STYLE, PAPER_STYLE_POLICIES.fold, {
      dpr: 1,
      background: [0, 0, 0],
      backgroundAlpha: 0,
      faceAlpha: 1,
      colorMode: 'paper',
      strainClip: 0,
    });
    const placed = folded3dWindowRenderSettings({
      style: DEFAULT_PAPER_STYLE,
      displayStyle: 'Paper5',
      devicePixelRatio: 1,
    });
    expect(placed.frontColor).toEqual(flat.frontColor);
    expect(placed.backColor).toEqual(flat.backColor);
  });

  it('sees the flap just raised from 30° to the side its lifted face looks, 20° above level, the held face upright', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE)).state;
    const raised = landed(calls.step(sheet, RAISE));
    const scene = placedScene(calls, raised.state);
    const home = foldHomeRotation(scene.view);
    const hinge = foldRaisedHinge(scene.spatial, home, raised.spatial ?? null);
    expect(hinge).not.toBeNull();
    if (!hinge) return;
    // The book's crease runs along y; the face that faced you now faces the half that stayed (−x).
    expect(Math.abs(hinge.axis[1])).toBeCloseTo(1, 9);
    expect(hinge.seen[0]).toBeCloseTo(-1, 9);
    // The mockup's camera for a flap on the right: 30° to the left of straight on, 20° above level.
    const view = foldDefaultView(hinge);
    expect(view.yaw).toBeCloseTo((-30 * Math.PI) / 180, 9);
    expect(view.pitch).toBeCloseTo((-70 * Math.PI) / 180, 9);
    expect(view.roll).toBe(0);
    const eye = foldEyeDirection(view);
    expect(eye[1]).toBeCloseTo(Math.sin((20 * Math.PI) / 180), 9);
    expect(eye[0]).toBeLessThan(0);
    expect(eye[2]).toBeGreaterThan(0);
    // Without the step's report, the scene alone names the same hinge and side.
    expect(foldRaisedHinge(scene.spatial, home, null)).toEqual(hinge);
    // A flap raised on the left is seen from 30° to the right.
    const leftScene = placedScene(calls, landed(calls.step(sheet, LEFT)).state);
    const left = foldDefaultView(
      foldRaisedHinge(leftScene.spatial, foldHomeRotation(leftScene.view), null)
    );
    expect(left.yaw).toBeCloseTo((30 * Math.PI) / 180, 9);
    expect(left.pitch).toBeCloseTo((-70 * Math.PI) / 180, 9);
    // Turned over, the flap stands behind the held face, its back facing where it came from (model +x):
    // the eye turns that way, as it does for any flap, still from above.
    const turned = landed(calls.step(raised.state, { kind: 'turn', axis: 'vertical' }));
    const back = placedScene(calls, turned.state);
    const backHome = foldHomeRotation(back.view);
    expect(back.view.flipped).toBe(true);
    const backHinge = foldRaisedHinge(back.spatial, backHome, null);
    expect(backHinge).not.toBeNull();
    const flapBack = applyMat3(backHome, [1, 0, 0]);
    backHinge!.seen.forEach((value, i) => expect(value).toBeCloseTo(flapBack[i]!, 9));
    const backView = foldDefaultView(backHinge);
    expect(Math.sign(foldEyeDirection(backView)[0])).toBe(Math.sign(flapBack[0]));
    expect(backView.pitch).toBeCloseTo((-70 * Math.PI) / 180, 9);
    expect(backView.roll).toBe(0);
  });

  it('sees a flap raised from the bottom edge from 20° above and one raised from the top edge from 20° below, straight in front', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE)).state;
    const raised = landed(calls.step(sheet, BOTTOM_UP));
    const scene = placedScene(calls, raised.state);
    const home = foldHomeRotation(scene.view);
    const hinge = foldRaisedHinge(scene.spatial, home, raised.spatial ?? null);
    expect(hinge).not.toBeNull();
    if (!hinge) return;
    // The crease runs along x; the face that faced you now looks up, at the half that stayed (+y).
    expect(Math.abs(hinge.axis[0])).toBeCloseTo(1, 9);
    expect(hinge.seen[1]).toBeCloseTo(Math.sin((84 * Math.PI) / 180), 9);
    const view = foldDefaultView(hinge);
    expect(view.yaw).toBe(0);
    expect(view.pitch).toBeCloseTo((-70 * Math.PI) / 180, 9);
    expect(view.roll).toBe(0);
    // The eye is above level and looks at the face the flap lifted, not at its back.
    const eye = foldEyeDirection(view);
    expect(eye[1]).toBeCloseTo(Math.sin((20 * Math.PI) / 180), 9);
    expect(
      eye[0] * hinge.seen[0] + eye[1] * hinge.seen[1] + eye[2] * hinge.seen[2]
    ).toBeGreaterThan(0.4);
    // The top half raised looks down with its lifted face: seen from below level.
    const top = placedScene(calls, landed(calls.step(sheet, TOP_UP)).state);
    const topHinge = foldRaisedHinge(top.spatial, foldHomeRotation(top.view), null);
    expect(topHinge!.seen[1]).toBeCloseTo(-Math.sin((84 * Math.PI) / 180), 9);
    const below = foldDefaultView(topHinge);
    expect(below.yaw).toBe(0);
    expect(below.pitch).toBeCloseTo((-110 * Math.PI) / 180, 9);
    const under = foldEyeDirection(below);
    expect(under[1]).toBeCloseTo(-Math.sin((20 * Math.PI) / 180), 9);
    expect(
      under[0] * topHinge!.seen[0] + under[1] * topHinge!.seen[1] + under[2] * topHinge!.seen[2]
    ).toBeGreaterThan(0.4);
  });

  it('sees a strip raised from a standing flap by the same rule: its lifted face’s side and height', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE)).state;
    const raised = landed(calls.step(sheet, RAISE));
    // The mockup's edge strip: the outer eighth of the standing right half, folded toward the base.
    const strip = landed(calls.step(raised.state, STRIP));
    const scene = placedScene(calls, strip.state);
    const home = foldHomeRotation(scene.view);
    const hinge = foldRaisedHinge(scene.spatial, home, strip.spatial ?? null);
    expect(hinge).not.toBeNull();
    // The strip's hinge stands upright on the standing half; its lifted face looks away from you (−z).
    expect(Math.abs(hinge!.axis[1])).toBeCloseTo(1, 9);
    expect(Math.abs(hinge!.seen[0])).toBeLessThan(1e-6);
    expect(hinge!.seen[2]).toBeCloseTo(-1, 9);
    // Neither left nor right, nor down: straight in front, 20° above level. L9 reads only the lifted face's
    // left and right, up and down, so a face that looks away from you is seen from its back.
    const view = foldDefaultView(hinge);
    expect(view.yaw).toBe(0);
    expect(view.pitch).toBeCloseTo((-70 * Math.PI) / 180, 9);
    expect(view.roll).toBe(0);
    expect(dot(foldEyeDirection(view), hinge!.seen)).toBeLessThan(0);
  });
});
