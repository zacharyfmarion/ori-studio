/**
 * The 3D paper core's spatial budgets against the Fold campaigns' scenes,
 * and what its material build and the skins fallback cost on them
 * (`implementation-plans/fold-3d-folds.md`, Phase 2: "A 3D scene of a deep
 * stack measured in wasm against the core's budgets"; Risks, "The shared
 * core's budgets").
 *
 * A measurement, not a check of this app: it runs only with
 * SPATIAL_BUDGETS_RECORDS naming the records
 * `crates/oristudio-fold/tests/spatial_measurements.rs` made — a native
 * run's file (`ORI_SPATIAL_MEASURE_OUT` or `ORI_SPATIAL_FACE_CAP_OUT`, one
 * JSON object a line) or a wasm run's captured output (its `MEASURE `
 * lines). Each record is a state's render model, the counts the Rust
 * harness wrote down from the core's rule, and the answer they predict. For
 * each, this:
 *
 * - holds the counts to the core's own code: `prepareSpatialMaterial`
 *   throws the predicted error or admits the model; when it admits it, its
 *   distinct ordered pairs, its triangles per face, `spatialDrawWork`'s
 *   relations and draws, and `spatialVisibility`'s face-by-face expansion
 *   on its planes are the counts, and so is `folded3dMeshExtent`'s skins
 *   vertex count;
 * - times the material build (`prepareSpatialMaterial`, then
 *   `spatialMaterialMesh` on a zero spread, as `spatialBaseMesh` builds it
 *   twice), or how long it takes to refuse, the mask itself on what it
 *   admits (`spatialVisibility` on its planes, as `prepareSpatialMaterial`
 *   calls it), the GPU's draw and ink plans on its mesh (`spatialDrawLayout`,
 *   `prepareSpatialDrawPlan`, `prepareSpatialInkPlan`, as
 *   `FoldedMeshSource.create` builds them) and the mask copy it makes of
 *   them (`spatialMaskCopy`: its masks, its indices, and the masks of more
 *   than one run its cap leaves to draw run by run), and the skins mesh
 *   (`folded3dMesh`), the fastest of three each; and counts the draw calls
 *   one frame of those plans issues from a mesh with that copy, at the eye on
 *   each side of the first plane (`renderSpatialMesh` against a recording
 *   mesh renderer).
 * - With SPATIAL_BUDGETS_TIMING set, also times the vector scene
 *   (`spatialPaperScene`, which cards, the Diagram, export and the no-GPU
 *   path draw) at one camera, and the spatial spread solve (D17, the wasm
 *   `solve_spatial_spread` the spread service runs), on what it admits.
 *
 * With SPATIAL_BUDGETS_NATIVE naming the native file as well, every record of
 * the first is matched to the native one of the same state: the same render
 * model and counts, so the wasm scene is the native one. SPATIAL_BUDGETS_OUT
 * names a file for the rows; otherwise they go to stderr.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { spatialPlaneSide, spatialVisibility, type Point3 } from '@oristudio/layer-spread';
import { cameraUniforms, type CameraUniforms } from '@treemaker/origami-simulator';
import type { OristudioCpFolded3dRenderModel } from '../engine/oristudioCpTypes';
import {
  prepareSpatialMaterial,
  spatialMaterialMesh,
  type SpatialMaterial,
  type SpatialSpreadSolution,
} from './folded3dMaterial';
import { folded3dMesh, folded3dMeshExtent, type Folded3dMesh } from './folded3dMesh';
import { modelRadius } from './folded3dModelReader';
import { spatialPaperScene } from './folded3dSpatialScene';
import { DEFAULT_PAPER_STYLE } from '../lib/paper/paperStyle';
import { spatialDrawLayout } from './spatialDrawLayout';
import { prepareSpatialDrawPlan, spatialDrawSchedule } from './spatialDrawPlan';
import { spatialDrawWork } from './spatialDrawWork';
import { recordSpatialFrame } from './spatialFrameCalls.testSupport';
import { prepareSpatialInkPlan } from './spatialInkPlan';
import { spatialMaskCopy, type SpatialMaskCopy } from './spatialMaskCopy';

const RECORDS = process.env.SPATIAL_BUDGETS_RECORDS;
const NATIVE = process.env.SPATIAL_BUDGETS_NATIVE;
const OUT = process.env.SPATIAL_BUDGETS_OUT;
const TIMING = process.env.SPATIAL_BUDGETS_TIMING;

interface Counts {
  faces: number;
  positions: number;
  cells: number;
  deepest: number;
  pairs: number;
  pair_visits: number;
  mask_work: number;
  relations: number;
  triangles: number;
  draws: number;
  face_relations: number;
  face_draws: number;
  skin_vertices: number;
}

interface MeasureRecord {
  /** The random 3D campaign, the flat digest sample read in 3D, its deepest
   * states with one flap raised, or the face-cap timing's states. */
  campaign: '3d' | 'flat' | 'raised' | 'face cap';
  label: string;
  how: string;
  counts: Counts;
  verdict: string;
  render: OristudioCpFolded3dRenderModel;
}

/** The records of a native file or a wasm run's output. */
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

/** What `prepareSpatialMaterial` answers: the model admitted, or its error. */
function prepared(model: OristudioCpFolded3dRenderModel): {
  verdict: string;
  material: SpatialMaterial | null;
} {
  try {
    return { verdict: 'admitted', material: prepareSpatialMaterial(model) };
  } catch (error) {
    return { verdict: error instanceof Error ? error.message : String(error), material: null };
  }
}

/** The counts the core's own code reaches on an admitted model. */
function observed(
  model: OristudioCpFolded3dRenderModel,
  material: SpatialMaterial
): Partial<Counts> {
  const faces = material.input.faces;
  const perFace = faces.map(() => 0);
  material.input.triangle_faces.forEach((f) => perFace[f]++);
  // The mask `prepareSpatialMaterial` checks, written out face by face: the
  // per-face plans' work, which the Rust harness keeps for comparison.
  const visibility = spatialVisibility(faces.length, material.planes, [0, 0, 0]);
  let faceRelations = 0,
    faceDraws = 0;
  visibility.above.forEach((blockers, f) =>
    blockers.forEach((b) => {
      faceDraws += perFace[f]! + perFace[b]!;
      faceRelations++;
    })
  );
  const work = spatialDrawWork(
    material.source.faces,
    material.planes,
    material.input.triangle_faces
  );
  return {
    faces: model.face_count,
    positions: material.source.positions.length,
    pairs: material.planes.reduce((sum, plane) => sum + plane.orders.length, 0),
    triangles: material.input.triangles.length,
    relations: work.relations,
    draws: work.draws,
    face_relations: faceRelations,
    face_draws: faceDraws,
    skin_vertices: folded3dMeshExtent(model).vertexCount,
  };
}

/** The draw calls one frame of the GPU plans issues (`MeshRenderer.render`
 * calls) from a mesh with the mask copy whose runs are `maskRuns`, at `camera`. */
function frameCalls(
  plan: ReturnType<typeof prepareSpatialDrawPlan>,
  ink: ReturnType<typeof prepareSpatialInkPlan>,
  order: NonNullable<Folded3dMesh['spatial']>,
  camera: CameraUniforms,
  maskRuns: SpatialMaskCopy['runs']
): number {
  return recordSpatialFrame(plan, ink, order, camera, maskRuns).calls;
}

/** Two cameras on either side of the first plane, for `frameCalls`. */
function sideCameras(mesh: Folded3dMesh, radius: number): CameraUniforms[] {
  const plane = mesh.spatial!.planes[0]!;
  const found = new Map<string, CameraUniforms>();
  for (let yaw = 0; yaw < 6.3 && found.size < 2; yaw += 0.7)
    for (const pitch of [-1.2, -0.6, 0.6, 1.2]) {
      const camera = cameraUniforms({ yaw, pitch, zoom: 1 }, [0, 0, 0], radius, 800, 800);
      const eye = camera.center.map(
        (v, i) => v + camera.camDist * camera.rotation[6 + i]!
      ) as Point3;
      found.set(spatialPlaneSide(plane, eye), found.get(spatialPlaneSide(plane, eye)) ?? camera);
    }
  return [...found.values()];
}

/** The layer-spread wasm's spread solve, loaded on first use. */
let solveSpread: ((input: unknown) => SpatialSpreadSolution) | null = null;
async function spreadSolver() {
  if (!solveSpread) {
    const wasm =
      await import('../generated/oristudio-layer-spread-wasm/oristudio_layer_spread_wasm');
    wasm.initSync({
      module: readFileSync(
        resolve('src/generated/oristudio-layer-spread-wasm/oristudio_layer_spread_wasm_bg.wasm')
      ),
    });
    solveSpread = (input) => wasm.solve_spatial_spread(input) as SpatialSpreadSolution;
  }
  return solveSpread;
}

/** The widest gap between two values' numbers when they have one shape (the
 * same keys, lengths and non-numbers); null when they do not. */
function numericGap(a: unknown, b: unknown): number | null {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b);
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return null;
    let gap = 0;
    for (let i = 0; i < a.length; i++) {
      const g = numericGap(a[i], b[i]);
      if (g === null) return null;
      gap = Math.max(gap, g);
    }
    return gap;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const keys = Object.keys(a);
    if (keys.length !== Object.keys(b).length) return null;
    let gap = 0;
    for (const key of keys) {
      const g = numericGap(
        (a as Record<string, unknown>)[key],
        (b as Record<string, unknown>)[key]
      );
      if (g === null) return null;
      gap = Math.max(gap, g);
    }
    return gap;
  }
  return a === b ? 0 : null;
}

const ZERO = (material: SpatialMaterial): SpatialSpreadSolution => ({
  version: 'spatial-vector-v1',
  status: 'Solved',
  constraint_residual: 0,
  mean_gap: 0,
  max_order_violation: 0,
  displacements: material.source.positions.map(() => [0, 0, 0]),
});

const fmt = (ms: number) => (ms < 10 ? ms.toFixed(2) : ms.toFixed(1));

describe.skipIf(!RECORDS)('the 3D paper core on the Fold campaigns’ scenes', () => {
  it('counts as the Rust harness does, and costs what it costs', async () => {
    const records = readRecords(RECORDS!);
    expect(records.length).toBeGreaterThan(0);
    const rows: string[] = [
      [
        'campaign',
        'label',
        'faces',
        'pairs',
        'pair_visits',
        'mask_work',
        'relations',
        'draws',
        'face_relations',
        'face_draws',
        'skin_vertices',
        'verdict',
        'material_ms',
        'mask_ms',
        'mesh_ms',
        'draw_plan_ms',
        'ink_plan_ms',
        'mask_copy_ms',
        'mask_copy (masks/indices/past cap)',
        'frame_calls',
        'scene_ms',
        'spread_ms',
        'spread',
        'skins',
        'skins_ms',
      ].join('\t'),
    ];
    let checked = 0;
    for (const record of records) {
      const { render, counts } = record;
      const material = fastest(() => prepared(render));
      expect(material.value.verdict, record.label).toBe(record.verdict);
      let meshMs = NaN,
        maskMs = NaN,
        drawMs = NaN,
        inkMs = NaN,
        copyMs = NaN,
        sceneMs = NaN,
        spreadMs = NaN,
        copied = '-',
        calls = '-',
        spread = '-';
      if (material.value.material) {
        const built = material.value.material;
        maskMs = fastest(() =>
          spatialVisibility(built.input.faces.length, built.planes, [0, 0, 0])
        ).ms;
        const seen = observed(render, built);
        expect(seen, record.label).toEqual({
          faces: counts.faces,
          positions: counts.positions,
          pairs: counts.pairs,
          triangles: counts.triangles,
          relations: counts.relations,
          draws: counts.draws,
          face_relations: counts.face_relations,
          face_draws: counts.face_draws,
          skin_vertices: counts.skin_vertices,
        });
        // Each face's triangles are its ring less two.
        const perFace = built.input.faces.map(() => 0);
        built.input.triangle_faces.forEach((f) => perFace[f]++);
        expect(
          perFace.every((n, f) => n === built.input.faces[f]!.length - 2),
          record.label
        ).toBe(true);
        const solution = ZERO(built);
        const timedMesh = fastest(() => {
          spatialMaterialMesh(render, built, solution, 0);
          return spatialMaterialMesh(render, built, solution, 1);
        });
        meshMs = timedMesh.ms;
        const mesh = timedMesh.value;
        // The plans as `FoldedMeshSource.create` builds them: the layout,
        // one schedule, the draw plan, then the ink plan from that schedule.
        const plans = fastest(() => {
          const laid = spatialDrawLayout(mesh.spatial!, mesh.topology.faceIndices);
          const schedule = spatialDrawSchedule(laid.order.ranges.length, laid.order.planes);
          return { laid, schedule, plan: prepareSpatialDrawPlan(laid.order, schedule) };
        });
        drawMs = plans.ms;
        const { laid, schedule, plan } = plans.value;
        const ink = fastest(() =>
          prepareSpatialInkPlan(laid.order, plan, mesh.topology.edgeIndices, schedule)
        );
        inkMs = ink.ms;
        // The mask copy `FoldedMeshSource.create` makes of the plans, and the
        // masks its cap leaves to draw run by run (an uncapped copy's less its).
        const copy = fastest(() => spatialMaskCopy(laid.faceIndices, plan, ink.value));
        copyMs = copy.ms;
        const pastCap =
          spatialMaskCopy(laid.faceIndices, plan, ink.value, Infinity).runs.size -
          copy.value.runs.size;
        copied = `${copy.value.runs.size}/${copy.value.indices.length}/${pastCap}`;
        const radius = modelRadius(render);
        const cameras = sideCameras(mesh, radius);
        calls = cameras
          .map((camera) => frameCalls(plan, ink.value, laid.order, camera, copy.value.runs))
          .join('/');
        if (TIMING) {
          sceneMs = fastest(() => spatialPaperScene(mesh, cameras[0]!, DEFAULT_PAPER_STYLE)).ms;
          const solve = await spreadSolver();
          try {
            const solved = fastest(() => solve(built.input));
            spreadMs = solved.ms;
            spread = `${solved.value.status} reach ${solved.value.reach}`;
          } catch (error) {
            spread = `error: ${error instanceof Error ? error.message : String(error)}`;
          }
        }
        checked++;
      } else {
        expect(folded3dMeshExtent(render).vertexCount, record.label).toBe(counts.skin_vertices);
      }
      const skins = fastest(() => folded3dMesh(render));
      const ms = (v: number) => (Number.isNaN(v) ? '-' : fmt(v));
      rows.push(
        [
          record.campaign,
          record.label,
          counts.faces,
          counts.pairs,
          counts.pair_visits,
          counts.mask_work,
          counts.relations,
          counts.draws,
          counts.face_relations,
          counts.face_draws,
          counts.skin_vertices,
          record.verdict,
          fmt(material.ms),
          ms(maskMs),
          ms(meshMs),
          ms(drawMs),
          ms(inkMs),
          ms(copyMs),
          copied,
          calls,
          ms(sceneMs),
          ms(spreadMs),
          spread,
          skins.value.kind,
          fmt(skins.ms),
        ].join('\t')
      );
    }
    rows.push(
      `# ${records.length} records, ${checked} admitted and counted against the core's own code`
    );

    if (NATIVE) {
      // Reported, not asserted: native and wasm differ in the last bits, so
      // a campaign may go another way in one of them (plan, "Determinism").
      const native = new Map(readRecords(NATIVE).map((r) => [`${r.campaign} ${r.label}`, r]));
      const tally = { same: 0, close: 0, other: [] as string[], missing: [] as string[] };
      let widest = 0;
      for (const record of records) {
        const at = `${record.campaign} ${record.label}`;
        const twin = native.get(at);
        if (!twin) tally.missing.push(at);
        else if (JSON.stringify(record.render) === JSON.stringify(twin.render)) tally.same++;
        else {
          const gap = numericGap(record.render, twin.render);
          if (gap !== null && JSON.stringify(record.counts) === JSON.stringify(twin.counts)) {
            tally.close++;
            widest = Math.max(widest, gap);
          } else tally.other.push(at);
        }
      }
      rows.push(
        `# against the native run: ${tally.same} the same render model; ${tally.close} the same ` +
          `shape and counts, numbers apart by at most ${widest.toExponential(2)}; ${tally.other.length} ` +
          `another (${tally.other.slice(0, 8).join('; ')}); ${tally.missing.length} not in it ` +
          `(${tally.missing.slice(0, 8).join('; ')})`
      );
    }

    const text = `${rows.join('\n')}\n`;
    if (OUT) writeFileSync(OUT, text);
    else process.stderr.write(text);
  }, 600_000);
});
