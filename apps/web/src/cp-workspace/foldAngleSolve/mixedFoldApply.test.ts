import { readFileSync } from "node:fs";
import { beforeAll, expect, it } from "vitest";
import { initCpWasm } from "../../engine/oristudioCpTestSupport";
import type {
  OristudioCpCommandPreview,
  OristudioCpDocumentSnapshot,
} from "../../engine/oristudioCpTypes";
import {
  document_snapshot,
  execute_cp_command,
  export_fold,
  free_document,
  load_fold,
  preview_cp_command,
} from "../../generated/oristudio-cp-wasm/oristudio_cp_wasm";
import { creaseFoldAngle } from "../../lib/foldAngle";

beforeAll(initCpWasm);

function damagedWaterbomb() {
  const fold = JSON.parse(
    readFileSync(
      new URL(
        "../../../../../tests/fixtures/fold-angle/valid-waterbomb-vertex.fold",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  for (const field of ["edges_vertices", "edges_assignment", "edges_foldAngle"])
    fold[field].splice(1, 1);
  fold.edges_assignment[0] = "U";
  fold.edges_foldAngle[0] = 0;
  return fold;
}

it("previews both edits, then writes the selected angles through the WASM and FOLD interfaces", () => {
  const fold = damagedWaterbomb();
  const handle = load_fold(JSON.stringify(fold), "waterbomb");
  const snapshot = () =>
    document_snapshot(handle) as OristudioCpDocumentSnapshot;
  const command = "VertexAddCreaseAdjustFold";
  const picks = {
    points: [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ],
  };
  try {
    const before = snapshot();
    let restored = false;
    for (let index = 0; index < 3; index++) {
      const payload = { ...picks, candidate_index: index };
      const preview = preview_cp_command(
        handle,
        command,
        payload,
      ) as OristudioCpCommandPreview;
      expect(preview.candidate_count).toBe(3);
      expect(preview.mixed_fold).toMatchObject({
        adjusted_line_id: 1,
        previous_degrees: null,
      });
      expect(snapshot()).toEqual(before);
      const [adjusted, added] = preview.segments;
      if (Math.abs((creaseFoldAngle(added) ?? 0) + 24.53833) > 1e-4) continue;
      expect(creaseFoldAngle(adjusted)).toBeCloseTo(90);
      execute_cp_command(handle, command, payload);
      for (const segment of [adjusted, added])
        expect(snapshot().crease_pattern.line_segments).toContainEqual(segment);
      const roundTrip = load_fold(export_fold(handle), "round trip");
      try {
        const angles = (
          document_snapshot(roundTrip) as OristudioCpDocumentSnapshot
        ).crease_pattern.line_segments.map(creaseFoldAngle);
        expect(angles).toContain(creaseFoldAngle(added));
        expect(angles).toContain(creaseFoldAngle(adjusted));
      } finally {
        free_document(roundTrip);
      }
      restored = true;
      break;
    }
    expect(restored).toBe(true);
  } finally {
    free_document(handle);
  }
});

it("clips the new crease at the first crossing and splits the crease it hits", () => {
  const fold = damagedWaterbomb();
  const from = fold.vertices_coords.length;
  fold.vertices_coords.push([175, 300], [225, 300]);
  fold.edges_vertices.push([from, from + 1]);
  fold.edges_assignment.push("M");
  fold.edges_foldAngle.push(-42);
  const handle = load_fold(JSON.stringify(fold), "waterbomb with a crossing");
  const operation = "VertexAddCreaseAdjustFold";
  const points = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
  ];
  try {
    for (let candidate_index = 0; candidate_index < 3; candidate_index++) {
      const payload = { points, candidate_index };
      const reply = preview_cp_command(
        handle,
        operation,
        payload,
      ) as OristudioCpCommandPreview;
      const added = reply.segments[1];
      if (Math.abs((creaseFoldAngle(added) ?? 0) + 24.53833) > 1e-4) continue;
      expect(added.b.x).toBeCloseTo(0);
      expect(Math.abs(added.b.y)).toBeCloseTo(100);
      execute_cp_command(handle, operation, payload);
      const lines = (document_snapshot(handle) as OristudioCpDocumentSnapshot)
        .crease_pattern.line_segments;
      expect(lines).toContainEqual(added);
      const halves = lines.filter((line) => creaseFoldAngle(line) === -42);
      expect(halves).toHaveLength(2);
      for (const half of halves)
        expect([half.a, half.b]).toContainEqual(added.b);
      return;
    }
    throw new Error("The missing waterbomb ray was not recovered");
  } finally {
    free_document(handle);
  }
});
