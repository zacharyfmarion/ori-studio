/**
 * What the 3D paper core's queries and screen index cost at the face cap
 * (`implementation-plans/fold-3d-folds.md`, "The 3D paper core", order of
 * work step 4): the index build, one pick, one visibility query and a
 * thousand landmarks' visibility, the fastest of three each, beside today's
 * unindexed `pickSpatialMesh` for one pick.
 *
 * A measurement, not a check of this app: it runs only with
 * SPATIAL_QUERIES_RECORDS naming the records
 * `crates/oristudio-fold/tests/spatial_measurements.rs` writes for the face
 * cap (`ORI_SPATIAL_FACE_CAP_OUT`, natively, one JSON object a line) — the
 * 4,096-face grid state with a flap of every layer raised, and the folds made
 * on it. SPATIAL_QUERIES_OUT names a file for the rows; otherwise they go to
 * stderr.
 *
 * Each state is timed as the core admits it. A state the core refuses (every
 * face-cap state, at the visibility-mask budget, until the mask scales with
 * display layers) is timed as well with each face its own display layer: the
 * same faces, triangles, planes and cell stacks, whose mask then costs its
 * ordered pairs. Those rows say so.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Point } from '@oristudio/layer-spread';
import type { OristudioCpFolded3dRenderModel } from '../engine/oristudioCpTypes';
import { DEFAULT_FOLDED_3D_CAMERA } from './folded3dCamera';
import {
  prepareSpatialMaterial,
  spatialMaterialMesh,
  type SpatialMaterial,
} from './folded3dMaterial';
import { folded3dSceneCamera } from './folded3dScene';
import { pickSpatialMesh, projectSpatialMesh } from './folded3dSpatialScene';
import { spatialScreenIndex, type SheetPoint } from './spatialScreenIndex';

const RECORDS = process.env.SPATIAL_QUERIES_RECORDS;
const OUT = process.env.SPATIAL_QUERIES_OUT;
/** The window's edge the camera frames, in CSS px. */
const FRAME = 1024;

interface MeasureRecord {
  campaign: string;
  label: string;
  verdict: string;
  render: OristudioCpFolded3dRenderModel;
}

function readRecords(path: string): MeasureRecord[] {
  return readFileSync(path, 'utf8')
    .split('\n')
    .flatMap((line) => {
      const at = line.indexOf('MEASURE {');
      const json =
        at >= 0 ? line.slice(at + 'MEASURE '.length) : line.startsWith('{') ? line : null;
      return json ? [JSON.parse(json) as MeasureRecord] : [];
    });
}

/** The fastest of three runs of `f`, in milliseconds, and its last result. */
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

/** The same model with every face its own display layer: no 0° crease joins two. */
function singleFaceLayers(model: OristudioCpFolded3dRenderModel): OristudioCpFolded3dRenderModel {
  const material = model.material!;
  return {
    ...model,
    material: {
      ...material,
      fold_degrees: material.fold_degrees.map((d) => (d != null && Math.abs(d) < 1e-7 ? null : d)),
    },
  };
}

function admitted(model: OristudioCpFolded3dRenderModel): {
  material: SpatialMaterial | null;
  verdict: string;
} {
  try {
    return { material: prepareSpatialMaterial(model), verdict: 'admitted' };
  } catch (error) {
    return { material: null, verdict: error instanceof Error ? error.message : String(error) };
  }
}

function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const fmt = (ms: number) =>
  ms < 0.1 ? `${(ms * 1000).toFixed(1)}µs` : ms < 10 ? `${ms.toFixed(2)}ms` : `${ms.toFixed(1)}ms`;

interface Run {
  label: string;
  layers: string;
  model: OristudioCpFolded3dRenderModel;
  material: SpatialMaterial;
}

/** One state's row: every timing, and the picks held to `pickSpatialMesh`. */
function measure({ label, layers, model, material }: Run): string {
  const mesh = spatialMaterialMesh(
    model,
    material,
    {
      version: 'spatial-vector-v1',
      status: 'Solved',
      constraint_residual: 0,
      mean_gap: 0,
      max_order_violation: 0,
      displacements: material.source.positions.map(() => [0, 0, 0]),
    },
    0
  );
  const sheet: SheetPoint[] = model.material!.sheet;
  const camera = folded3dSceneCamera(DEFAULT_FOLDED_3D_CAMERA, mesh, FRAME);
  const project = fastest(() => projectSpatialMesh(mesh, camera));
  const build = fastest(() => spatialScreenIndex(mesh, camera, sheet));
  const index = build.value;
  const next = random(7);
  const points: Point[] = Array.from({ length: 1000 }, () => [next() * FRAME, next() * FRAME]);
  // On paper: the middle of face 0 as drawn.
  const first = model.material!.faces[0]!;
  const middle = [0, 1].map(
    (axis) => first.reduce((s, v) => s + sheet[v]![axis]!, 0) / first.length
  ) as [number, number];
  const at = index.drawn(0, middle)!.point;
  const pick = fastest(() => index.pick(at));
  const unindexed = fastest(() => pickSpatialMesh(mesh, camera, at));
  expect(pick.value?.face).toBe(unindexed.value?.face);
  const picks = fastest(() => points.map((p) => index.pick(p)));
  for (const [i, p] of points.slice(0, 100).entries()) {
    const got = picks.value[i]!;
    expect(
      got && { face: got.face, triangle: got.triangle, weights: got.weights, depth: got.depth }
    ).toEqual(pickSpatialMesh(mesh, camera, p));
  }
  // A landmark per face corner, spread evenly over the faces.
  const faces = model.material!.faces;
  const landmarks: [number, SheetPoint][] = [];
  for (let k = 0; landmarks.length < 1000; k++) {
    const face = Math.floor((k * faces.length) / 1000) % faces.length;
    const ring = faces[face]!;
    landmarks.push([face, sheet[ring[k % ring.length]!]!]);
  }
  const seen = ([face, point]: [number, SheetPoint]) => {
    const placed = index.drawn(face, point);
    return placed !== null && index.visible(placed);
  };
  const one = fastest(() => seen(landmarks[0]!));
  const all = fastest(() => landmarks.map(seen));
  return [
    label,
    layers,
    model.face_count,
    mesh.topology.faceIndices.length / 3,
    fmt(project.ms),
    fmt(build.ms),
    fmt(pick.ms),
    fmt(unindexed.ms),
    fmt(picks.ms),
    fmt(one.ms),
    fmt(all.ms),
    `${all.value.filter(Boolean).length} of ${landmarks.length}`,
  ].join('\t');
}

describe.skipIf(!RECORDS)('the 3D paper core’s queries at the face cap', () => {
  it('costs what it costs, and picks what pickSpatialMesh picks', () => {
    const records = readRecords(RECORDS!);
    expect(records.length).toBeGreaterThan(0);
    const rows = [
      'label\tlayers\tfaces\ttriangles\tproject\tbuild\tpick\tpick (unindexed)\t1,000 picks\tvisible\t1,000 landmarks\tlandmarks visible',
    ];
    const runs: Run[] = [];
    for (const { label, render } of records) {
      const real = admitted(render);
      if (real.material) {
        runs.push({
          label,
          layers: 'as the core joins them',
          model: render,
          material: real.material,
        });
        continue;
      }
      rows.push(`# ${label}: refused (${real.verdict}); timed with single-face layers`);
      const split = singleFaceLayers(render);
      const material = admitted(split).material;
      if (material) runs.push({ label, layers: 'single faces', model: split, material });
      else rows.push(`# ${label}: refused with single-face layers too`);
    }
    expect(runs.length).toBeGreaterThan(0);
    // Once untimed, so the first row is not the one that compiles the code.
    measure(runs[0]!);
    for (const run of runs) rows.push(measure(run));
    const text = `${rows.join('\n')}\n`;
    if (OUT) writeFileSync(OUT, text);
    else process.stderr.write(text);
  }, 600_000);
});
