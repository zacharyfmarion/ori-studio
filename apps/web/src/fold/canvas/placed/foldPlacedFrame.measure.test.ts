/**
 * What one frame of the folded pane's 3D state costs near the face cap
 * (`implementation-plans/fold-3d-folds.md`, Phase 2: "frame rate measured
 * near 4,096 faces, with the GPU calls per frame and the ink's face-order
 * cost"), as far as Node can say it: per state and per orbit camera,
 *
 * - the GPU calls one frame of the core's plans issues from a mesh with its
 *   mask copy, and the triangles and creases they draw (`recordSpatialFrame`),
 *   with the mask triangles the core's own count puts on a frame
 *   (`spatialDrawWork`: the fill's and the ink's masks, where the ink's cost
 *   follows face order across planes);
 * - the mask copy itself (`spatialMaskCopy`): the masks it holds, its
 *   indices, and the masks of more than one run its cap leaves to draw run
 *   by run;
 * - the main-thread work the pane does on an orbit frame of the GPU path
 *   (the camera request, its `CameraUniforms`), and the CPU-side walk of the
 *   plans the worker does before the GPU runs (`renderSpatialMesh` against a
 *   recording renderer);
 * - an orbit frame of the no-GPU path: the core's vector scene at the
 *   camera, carried into user space (`foldPlacedCpuScene`);
 * - the one-off costs around a frame: the rest mesh, the plans with the
 *   mask copy (as `FoldedMeshSource.create` makes them at a mesh load),
 *   posing a spread, and Face this paper's pick on the material and the
 *   skins mesh.
 *
 * GPU time itself is not here: it needs a GPU (the browser measurement in
 * the PR). Opt-in: FOLD_FRAME_RECORDS names records of
 * `crates/oristudio-fold/tests/spatial_measurements.rs` (a native run's file,
 * one JSON object a line, or a wasm run's `MEASURE` lines); FOLD_FRAME_OUT
 * names a file for the rows, else stderr. Each timing is the fastest of
 * three.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { multiplyMat3, transposeMat3, viewRotation } from '@treemaker/origami-simulator';
import { describe, expect, it } from 'vitest';
import type { OristudioCpFolded3dRenderModel } from '../../../engine/oristudioCpTypes';
import { DEFAULT_PAPER_STYLE } from '../../../lib/paper/paperStyle';
import {
  prepareSpatialMaterial,
  spatialMaterialMesh,
  spatialRestMesh,
  type SpatialMaterial,
} from '../../../paper3d/folded3dMaterial';
import { folded3dMesh } from '../../../paper3d/folded3dMesh';
import { modelCentroid } from '../../../paper3d/folded3dModelReader';
import { pickSkinsMesh } from '../../../paper3d/folded3dSkinsPick';
import { pickSpatialMesh } from '../../../paper3d/folded3dSpatialScene';
import { spatialDrawLayout } from '../../../paper3d/spatialDrawLayout';
import { prepareSpatialDrawPlan, spatialDrawSchedule } from '../../../paper3d/spatialDrawPlan';
import { spatialDrawWork } from '../../../paper3d/spatialDrawWork';
import { recordSpatialFrame } from '../../../paper3d/spatialFrameCalls.testSupport';
import { prepareSpatialInkPlan } from '../../../paper3d/spatialInkPlan';
import { spatialMaskCopy } from '../../../paper3d/spatialMaskCopy';
import { FOLD_USER_PER_UNIT } from '../foldCanvasGeometry';
import {
  foldHomeOrient,
  foldHomeRotation,
  foldKernelFrame,
  foldOrbitAnglesOf,
  foldOrbitView,
  foldPlacedCamera,
  foldPlacedCameraUniforms,
  foldPlacedPivot,
} from './foldPlacedCamera';
import { foldPlacedCpuScene } from './foldPlacedCpuScene';
import { foldPosedMesh } from './foldPlacedSpread';

const RECORDS = process.env.FOLD_FRAME_RECORDS;
const OUT = process.env.FOLD_FRAME_OUT;

interface Record {
  campaign: string;
  label: string;
  render: OristudioCpFolded3dRenderModel;
}

function readRecords(path: string): Record[] {
  return readFileSync(path, 'utf8')
    .split('\n')
    .flatMap((line) => {
      const at = line.indexOf('MEASURE {');
      const json =
        at >= 0 ? line.slice(at + 'MEASURE '.length) : line.startsWith('{') ? line : null;
      return json ? [JSON.parse(json) as Record] : [];
    });
}

function fastest<T>(f: () => T): { ms: number; value: T } {
  let ms = Infinity;
  let value: T | undefined;
  for (let run = 0; run < 3; run++) {
    const start = performance.now();
    value = f();
    ms = Math.min(ms, performance.now() - start);
  }
  return { ms, value: value as T };
}

/** A 1600 × 1000 device px pane at a 2D zoom that fits the sheet, as the folded pane draws a model. */
const VIEWPORT = { width: 1600, height: 1000, dpr: 2 };
const FRAME = {
  view: {
    origin: [500, 900] as [number, number],
    ex: [600, 0] as [number, number],
    ey: [0, -600] as [number, number],
  },
  userView: {
    origin: [500, 900] as [number, number],
    ex: [600 / FOLD_USER_PER_UNIT, 0] as [number, number],
    ey: [0, 600 / FOLD_USER_PER_UNIT] as [number, number],
  },
  viewport: VIEWPORT,
};
/**
 * Eight orbits round the model, from a shallow tilt to steep. They were set as
 * angles of the table look (yaw i·π/4, pitch −0.65 or −1.1, turning from
 * `viewRotation(0, 0)`); kept here as the rotations of the display frame those
 * angles drew, read back as the angles that draw them now, so rows measured
 * before the held face stood up (`implementation-plans/fold-3d-hold-still.md`,
 * "Facing you") compare with rows measured after.
 */
const TABLE_FACE_ON = viewRotation(0, 0);
const ORBITS = Array.from({ length: 8 }, (_, i) =>
  foldOrbitAnglesOf(
    multiplyMat3(
      viewRotation((i * Math.PI) / 4, i % 2 === 0 ? -0.65 : -1.1),
      transposeMat3(TABLE_FACE_ON)
    )
  )
);

const ZERO = (material: SpatialMaterial) => ({
  version: 'spatial-vector-v1' as const,
  status: 'Solved',
  constraint_residual: 0,
  mean_gap: 0,
  max_order_violation: 0,
  displacements: material.source.positions.map(() => [0, 0, 0] as [number, number, number]),
});

const fmt = (ms: number) => (ms < 10 ? ms.toFixed(3) : ms.toFixed(1));
const range = (values: number[]) => `${fmt(Math.min(...values))}–${fmt(Math.max(...values))}`;
const span = (values: number[]) => `${Math.min(...values)}–${Math.max(...values)}`;

describe.skipIf(!RECORDS)('the folded pane’s 3D frame near the face cap', () => {
  it('costs what it costs', () => {
    const records = readRecords(RECORDS!);
    expect(records.length).toBeGreaterThan(0);
    const rows = [
      [
        'campaign',
        'label',
        'faces',
        'admitted',
        'rest_mesh_ms',
        'plans_ms',
        'mask_triangles (spatialDrawWork)',
        'mask_copy (masks/indices/past cap)',
        'gpu_calls',
        'triangles',
        'creases',
        'plan_walk_ms',
        'camera_ms',
        'cpu_scene_ms',
        'pose_ms',
        'pick_ms',
        'skins_pick_ms',
      ].join('\t'),
    ];
    for (const record of records) {
      const { render } = record;
      let material: SpatialMaterial | null;
      try {
        material = prepareSpatialMaterial(render);
      } catch {
        material = null;
      }
      const skins = folded3dMesh(render);
      const kernel = foldKernelFrame({
        model_to_kernel: [
          [1, 0, 0, 0],
          [0, -1, 0, 0],
          [0, 0, 1, 0],
        ],
      });
      const home = foldHomeRotation({ flipped: false, rotation: 0 });
      const orient = foldHomeOrient(home, kernel);
      if (!material) {
        rows.push(
          [
            record.campaign,
            record.label,
            render.face_count,
            'no',
            '-',
            '-',
            '-',
            '-',
            '-',
            '-',
            '-',
            '-',
            '-',
            '-',
            '-',
            '-',
            '-',
          ].join('\t')
        );
        continue;
      }
      const prepared = material;
      const rest = fastest(() => spatialRestMesh(render, prepared));
      const mesh = rest.value;
      const pivot = foldPlacedPivot(kernel, home, modelCentroid(render), mesh.radius);
      const plans = fastest(() => {
        const laid = spatialDrawLayout(mesh.spatial!, mesh.topology.faceIndices);
        const schedule = spatialDrawSchedule(laid.order.ranges.length, laid.order.planes);
        const plan = prepareSpatialDrawPlan(laid.order, schedule);
        const ink = prepareSpatialInkPlan(laid.order, plan, mesh.topology.edgeIndices, schedule);
        return { laid, plan, ink, copy: spatialMaskCopy(laid.faceIndices, plan, ink) };
      });
      const { laid, plan, ink, copy } = plans.value;
      // The masks the cap leaves to draw run by run: those an uncapped copy would hold and this one does not.
      const pastCap =
        spatialMaskCopy(laid.faceIndices, plan, ink, Infinity).runs.size - copy.runs.size;
      const work = spatialDrawWork(
        prepared.source.faces,
        prepared.planes,
        prepared.input.triangle_faces
      );
      const calls: number[] = [];
      const triangles: number[] = [];
      const creases: number[] = [];
      const walks: number[] = [];
      const cameras: number[] = [];
      const scenes: number[] = [];
      const picks: number[] = [];
      const skinPicks: number[] = [];
      for (const angles of ORBITS) {
        const timed = fastest(() =>
          foldPlacedCameraUniforms(
            foldPlacedCamera(FRAME, pivot, foldOrbitView(angles, orient)),
            mesh
          )
        );
        cameras.push(timed.ms);
        const camera = timed.value;
        const frame = fastest(() => recordSpatialFrame(plan, ink, laid.order, camera, copy.runs));
        walks.push(frame.ms);
        calls.push(frame.value.calls);
        triangles.push(Math.round(frame.value.triangles));
        creases.push(frame.value.segments);
        scenes.push(
          fastest(() =>
            foldPlacedCpuScene(mesh, render, camera, FRAME.userView, DEFAULT_PAPER_STYLE)
          ).ms
        );
        const middle: [number, number] = [
          camera.width / 2 + (camera.principal?.[0] ?? 0),
          camera.height / 2 + (camera.principal?.[1] ?? 0),
        ];
        picks.push(fastest(() => pickSpatialMesh(mesh, camera, middle)).ms);
        if (skins.kind === 'mesh')
          skinPicks.push(fastest(() => pickSkinsMesh(skins.mesh, camera, middle)).ms);
      }
      const spread = spatialMaterialMesh(render, prepared, ZERO(prepared), 0);
      spread.displacement = new Float32Array(spread.positions.length).fill(0.001);
      const pose = fastest(() => foldPosedMesh(spread, 0.5));
      rows.push(
        [
          record.campaign,
          record.label,
          render.face_count,
          'yes',
          fmt(rest.ms),
          fmt(plans.ms),
          work.draws,
          `${copy.runs.size}/${copy.indices.length}/${pastCap}`,
          span(calls),
          span(triangles),
          span(creases),
          range(walks),
          range(cameras),
          range(scenes),
          fmt(pose.ms),
          range(picks),
          skinPicks.length ? range(skinPicks) : '-',
        ].join('\t')
      );
    }
    const text = `${rows.join('\n')}\n`;
    if (OUT) writeFileSync(OUT, text);
    else process.stderr.write(text);
  }, 900_000);
});
