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
 *   ordered pairs, its triangles per face, and `spatialVisibility`'s
 *   relations and draws on its planes are the counts, and so is
 *   `folded3dMeshExtent`'s skins vertex count;
 * - times the material build (`prepareSpatialMaterial`, then
 *   `spatialMaterialMesh` on a zero spread, as `spatialBaseMesh` builds it
 *   twice), or how long it takes to refuse, the mask itself on what it
 *   admits (`spatialVisibility` on its planes, as `prepareSpatialMaterial`
 *   calls it), and the skins mesh (`folded3dMesh`), the fastest of three each.
 *
 * With SPATIAL_BUDGETS_NATIVE naming the native file as well, every record of
 * the first is matched to the native one of the same state: the same render
 * model and counts, so the wasm scene is the native one. SPATIAL_BUDGETS_OUT
 * names a file for the rows; otherwise they go to stderr.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { spatialVisibility } from '@oristudio/layer-spread';
import type { OristudioCpFolded3dRenderModel } from '../engine/oristudioCpTypes';
import {
  prepareSpatialMaterial,
  spatialMaterialMesh,
  type SpatialMaterial,
  type SpatialSpreadSolution,
} from './folded3dMaterial';
import { folded3dMesh, folded3dMeshExtent } from './folded3dMesh';

const RECORDS = process.env.SPATIAL_BUDGETS_RECORDS;
const NATIVE = process.env.SPATIAL_BUDGETS_NATIVE;
const OUT = process.env.SPATIAL_BUDGETS_OUT;

interface Counts {
  faces: number;
  positions: number;
  cells: number;
  deepest: number;
  pairs: number;
  mask_work: number;
  relations: number;
  triangles: number;
  draws: number;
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
      const json = at >= 0 ? line.slice(at + 'MEASURE '.length) : line.startsWith('{') ? line : null;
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
function prepared(model: OristudioCpFolded3dRenderModel): { verdict: string; material: SpatialMaterial | null } {
  try {
    return { verdict: 'admitted', material: prepareSpatialMaterial(model) };
  } catch (error) {
    return { verdict: error instanceof Error ? error.message : String(error), material: null };
  }
}

/** The counts the core's own code reaches on an admitted model. */
function observed(model: OristudioCpFolded3dRenderModel, material: SpatialMaterial): Partial<Counts> {
  const faces = material.input.faces;
  const perFace = faces.map(() => 0);
  material.input.triangle_faces.forEach((f) => perFace[f]++);
  // The same call `prepareSpatialMaterial` makes, and its counts face by face
  // (`spatialDrawWork` sums them a display layer at a time).
  const visibility = spatialVisibility(faces.length, material.planes, [0, 0, 0]);
  let relations = 0,
    draws = 0;
  visibility.above.forEach((blockers, f) =>
    blockers.forEach((b) => {
      draws += perFace[f]! + perFace[b]!;
      relations++;
    })
  );
  return {
    faces: model.face_count,
    positions: material.source.positions.length,
    pairs: material.planes.reduce((sum, plane) => sum + plane.orders.length, 0),
    triangles: material.input.triangles.length,
    relations,
    draws,
    skin_vertices: folded3dMeshExtent(model).vertexCount,
  };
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
      const g = numericGap((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]);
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
  it('counts as the Rust harness does, and costs what it costs', () => {
    const records = readRecords(RECORDS!);
    expect(records.length).toBeGreaterThan(0);
    const rows: string[] = [
      'campaign\tlabel\tfaces\tpairs\tmask_work\trelations\tdraws\tskin_vertices\tverdict\tmaterial_ms\tmask_ms\tmesh_ms\tskins\tskins_ms',
    ];
    let checked = 0;
    for (const record of records) {
      const { render, counts } = record;
      const material = fastest(() => prepared(render));
      expect(material.value.verdict, record.label).toBe(record.verdict);
      let meshMs = NaN,
        maskMs = NaN;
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
        meshMs = fastest(() => {
          spatialMaterialMesh(render, built, solution, 0);
          return spatialMaterialMesh(render, built, solution, 1);
        }).ms;
        checked++;
      } else {
        expect(folded3dMeshExtent(render).vertexCount, record.label).toBe(counts.skin_vertices);
      }
      const skins = fastest(() => folded3dMesh(render));
      rows.push(
        [
          record.campaign,
          record.label,
          counts.faces,
          counts.pairs,
          counts.mask_work,
          counts.relations,
          counts.draws,
          counts.skin_vertices,
          record.verdict,
          fmt(material.ms),
          Number.isNaN(maskMs) ? '-' : fmt(maskMs),
          Number.isNaN(meshMs) ? '-' : fmt(meshMs),
          skins.value.kind,
          fmt(skins.ms),
        ].join('\t')
      );
    }
    rows.push(`# ${records.length} records, ${checked} admitted and counted against the core's own code`);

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
