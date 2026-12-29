/**
 * The crease pattern kernel's fold of a sheet, matched to a simulation of the same
 * sheet: each from the real thing, so what the two take for up, left and front agree.
 */
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  cameraUniforms,
  OrigamiModel,
  prepareFoldModel,
  type FoldedOrder,
} from '@treemaker/origami-simulator';
import { sheetArtifactsFromFold } from '../cp-workspace/sheets/cpSheetArtifacts';
import {
  type CpWasm,
  FIXTURES,
  loadCp,
  loadCpWasm,
  loadFile,
  wasmAvailable,
} from '../cp-workspace/sheets/sheetsWasmTestSupport';
import { CpSheetIndex } from '../engine/oristudioCpSheetIndex';
import type {
  OristudioCpFoldedFigureResult,
  OristudioCpFoldedPaperScene,
} from '../engine/oristudioCpTypes';
import type { FoldDocument } from '../engine/types';
import { layerOrderSceneRelations } from '../layer-order/engine/layerOrderSceneRelations';
import { foldArtifactsSimulating } from '../lib/creasePatternImport';
import { buildSegmentSimulationFold, wholeFoldSegment } from '../lib/creasePatternSegmentation';
import { foldedOrderOf, type SheetFoldedOrder } from './foldedOrderMatch';
import { pullHitInFrame } from './pickQuery';
import { createSimulatorSession, foldScaledForSolver } from './simulatorSession';

const WIDTH = 400;

/**
 * A strip, y down, that folds flat: both its ends over its middle, and so over each
 * other, and a corner of one in. No half of it is like the other, across or down, so a
 * sheet read mirrored puts triangles on other faces.
 */
const STRIP = [
  '1 0 0 110 0',
  '1 110 0 240 0',
  '1 240 0 400 0',
  '1 400 0 400 140',
  '1 400 140 400 200',
  '1 400 200 340 200',
  '1 340 200 240 200',
  '1 240 200 110 200',
  '1 110 200 0 200',
  '1 0 200 0 0',
  '3 110 0 110 200',
  '3 240 0 240 200',
  '3 400 140 340 200',
];

type Place = readonly [number, number];

/** The fold's face that has all of these corners of the sheet, or -1. */
function faceWith(scene: OristudioCpFoldedPaperScene, corners: readonly Place[]): number {
  return scene.faces.findIndex(({ points }) =>
    corners.every(([x, y]) =>
      points.some((point) => {
        const at = scene.sheet_points[point]!;
        return Math.hypot(at.x - x, at.y - y) < 1e-6;
      })
    )
  );
}

function orderOf(scene: OristudioCpFoldedPaperScene): SheetFoldedOrder {
  const [xs, ys] = [scene.sheet_points.map(({ x }) => x), scene.sheet_points.map(({ y }) => y)];
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  const [width, height] = [Math.max(...xs) - left, Math.max(...ys) - top];
  return {
    faces: scene.faces.map(({ points, front_up }) => ({
      ring: points.map((point): Place => {
        const { x, y } = scene.sheet_points[point]!;
        return [x - left - width / 2, y - top - height / 2];
      }),
      frontUp: front_up,
    })),
    width,
    height,
    pairs: layerOrderSceneRelations(scene),
  };
}

/** A crease pattern's one sheet, as the simulator is handed it and as the solver holds it. */
interface Sheet {
  document: number;
  lines: number[];
  fold: FoldDocument;
  flat: Float32Array;
  triangles: Uint32Array;
}

/** A sheet in a pose, to be asked which paper is in front at a place of an 800 px frame. */
async function posedAt({ fold, triangles }: Sheet, foldPercent: number) {
  const session = createSimulatorSession();
  const { token, faceGroups } = session.load(fold, { solver: { foldPercent } });
  const settled = await session.settle(20_000, { token });
  session.dispose();
  const positions = new Float32Array(settled!.positions!);
  /** The triangle there, or null off the paper. */
  return (yaw: number, pitch: number, x: number, y: number, foldedOrder?: FoldedOrder) => {
    const camera = cameraUniforms({ yaw, pitch, zoom: 1 }, [0, 0, 0], 1, 800, 800);
    const drawn = { indices: triangles, faceGroups: new Int32Array(faceGroups), foldedOrder };
    const press = { x, y, cssWidth: 800, cssHeight: 800 };
    return pullHitInFrame(positions, drawn, camera, true, press)?.triangle ?? null;
  };
}

describe.skipIf(!wasmAvailable)('the kernel’s fold of a sheet, on a simulation of it', () => {
  let wasm: CpWasm;
  let strip: Sheet;

  beforeAll(async () => {
    wasm = await loadCpWasm();
    strip = sheetOf(loadCp(wasm, ...STRIP));
  });

  function sheetOf(document: number): Sheet {
    const lines = [...new CpSheetIndex(wasm.sheet_index(document)).lines(0)];
    const { fold: drawn } = sheetArtifactsFromFold(
      JSON.parse(wasm.export_fold_lines(document, lines)) as FoldDocument,
      0
    );
    const fold = buildSegmentSimulationFold(
      foldArtifactsSimulating(drawn, drawn),
      wholeFoldSegment(drawn, 0)
    );
    const { originalPositions, prepared } = new OrigamiModel(
      prepareFoldModel(foldScaledForSolver(fold), { triangulate: true })
    );
    return { document, lines, fold, flat: originalPositions, triangles: prepared.indices };
  }

  /** A sheet folded flat, seen from the front of its face `held`. */
  function foldedFlat({ document, lines }: Sheet, held: number): OristudioCpFoldedPaperScene {
    const { handle } = wasm.folded_figure_fold_selected(
      document,
      lines,
      held + 1,
      'Order5',
      null,
      0
    ) as OristudioCpFoldedFigureResult;
    const scene = wasm.folded_figure_paper_scene(handle) as OristudioCpFoldedPaperScene;
    wasm.free_folded_figure(handle);
    return scene;
  }

  /** The fold's face that a triangle of the solver's strip is cut from. */
  function faceCut(scene: OristudioCpFoldedPaperScene, triangle: number): number {
    const corners = Array.from(
      strip.triangles.subarray(triangle * 3, triangle * 3 + 3),
      (vertex): Place => {
        const [x, , z] = strip.fold.vertices_coords[vertex]!;
        return [x!, -z!];
      }
    );
    return faceWith(scene, corners);
  }

  it('gives every triangle the face that lies on the same corners', () => {
    const scene = foldedFlat(strip, 0);
    const { faces } = foldedOrderOf(orderOf(scene), strip);
    expect([...faces]).toEqual(Array.from(faces, (_, triangle) => faceCut(scene, triangle)));
    expect(new Set(faces)).toEqual(new Set(scene.faces.keys()));
  });

  it('lays on top the end the kernel laid there, whichever face the fold was held by', async () => {
    // All but shut, where the ends pass through each other.
    const inFront = await posedAt(strip, 96);
    /** The faces on top left and right of where the ends cross, from straight above. */
    const onTop = (scene: OristudioCpFoldedPaperScene, order?: FoldedOrder) =>
      [400, 480].map((x) => faceCut(scene, inFront(0, 0, x, 400, order)!));

    const any = foldedFlat(strip, 0);
    const [left, right] = [faceWith(any, [[0, 0]]), faceWith(any, [[WIDTH, 0]])];
    expect(onTop(any)).toEqual([right, left]);
    for (const held of any.faces.keys()) {
      const scene = foldedFlat(strip, held);
      const stack = scene.subfaces
        .map(({ faces_top_to_bottom: faces }) => faces)
        .find((faces) => faces.includes(left) && faces.includes(right))!;
      // The simulation shows the middle's front, which the fold may be seen from behind.
      const middle = faceWith(scene, [
        [110, 0],
        [240, 0],
      ]);
      const top = scene.faces[middle]!.front_up ? stack[0] : stack.at(-1);
      const order = foldedOrderOf(orderOf(scene), strip);
      expect(onTop(scene, order), `held by face ${held}`).toEqual([top, top]);
    }
  }, 30_000);

  it('changes nothing of a fold that is still open', async () => {
    const reverse = sheetOf(loadFile(wasm, join(FIXTURES, 'beloch/inside-reverse.fold')));
    const order = foldedOrderOf(orderOf(foldedFlat(reverse, 0)), reverse);
    const inFront = await posedAt(reverse, 40);
    // From here a fifth of the paper in front will end up under what is behind it now.
    const seen = (foldedOrder?: FoldedOrder) =>
      Array.from({ length: 40 * 40 }, (_, i) =>
        inFront(
          (2 * Math.PI) / 3,
          -1.2,
          (i % 40) * 20 + 10,
          Math.floor(i / 40) * 20 + 10,
          foldedOrder
        )
      );
    expect(seen().filter((triangle) => triangle !== null).length).toBeGreaterThan(100);
    expect(seen(order)).toEqual(seen());
  }, 30_000);
});
