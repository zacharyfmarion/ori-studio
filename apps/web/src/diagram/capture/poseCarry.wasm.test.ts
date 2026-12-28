/**
 * The pose carry on real folds (`poseCarry.ts`): Oriedita's bird base folded
 * by the kernel, front and rear pass, and captured as a step's picture is.
 *
 * - The kernel's rear pass is its front mirrored left to right, face by face:
 *   what turning a carried pose over onto the other side relies on.
 * - The same crease pattern with its lines listed in reverse is the same
 *   model, but the kernel numbers its faces otherwise, so face 1, the face a
 *   fold holds still, is other paper. Carried from the step before, the step
 *   comes out exactly as that step was posed.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { initCpWasm } from '../../engine/oristudioCpTestSupport';
import type {
  OristudioCpFoldedFigureResult,
  OristudioCpFoldedPaperScene,
} from '../../engine/oristudioCpTypes';
import {
  folded_figure_fold,
  folded_figure_paper_scene,
  folded_figure_set_model,
  free_document,
  free_folded_figure,
  load_cp,
} from '../../generated/oristudio-cp-wasm/oristudio_cp_wasm';
import type { FoldedPicture } from '../../lib/creaseExportFold';
import { readPaperFaces } from '../document/paperFacesFile';
import { flatPicture } from './captureFolded';
import { carriedFlatPose, foldOfScene, pageOfPaperFaces, type PaperMap } from './poseCarry';

const ORIEDITA_TEST_RESOURCES = resolve(
  process.cwd(),
  '../../third_party/oriedita/oriedita-data/src/test/resources'
);

type Side = 'front' | 'back';
const scenes = new Map<string, OristudioCpFoldedPaperScene>();

/** The bird base's crease pattern, its lines in the file's order or reversed. */
function birdBase(order: 'as-saved' | 'reversed'): string {
  const lines = readFileSync(resolve(ORIEDITA_TEST_RESOURCES, 'birdbase.cp'), 'utf8')
    .trim()
    .split('\n');
  return `${(order === 'reversed' ? [...lines].reverse() : lines).join('\n')}\n`;
}

/** The kernel's paper scene of a crease pattern folded from face 1, on a side. */
function foldScene(text: string, side: Side): OristudioCpFoldedPaperScene {
  const document = load_cp(text, 'birdbase');
  try {
    const result = folded_figure_fold(
      document,
      1,
      'Order5',
      undefined,
      0
    ) as OristudioCpFoldedFigureResult;
    try {
      if (side === 'back')
        folded_figure_set_model(result.handle, { ...result.snapshot.model, state: 'Back1' });
      const scene = folded_figure_paper_scene(result.handle) as OristudioCpFoldedPaperScene | null;
      if (!scene) throw new Error('the kernel folded no paper scene');
      return scene;
    } finally {
      free_folded_figure(result.handle);
    }
  } finally {
    free_document(document);
  }
}

/** A step's picture as captured on a side at a turn, read back as the page the next step is carried from. */
function capturedPage(scene: OristudioCpFoldedPaperScene, rotationDeg: number): PaperMap {
  const read: FoldedPicture = { snapshot: null as unknown as FoldedPicture['snapshot'], scene };
  const captured = flatPicture(read, rotationDeg);
  if (captured.kind !== 'picture' || captured.picture.kind !== 'scene')
    throw new Error('no scene picture');
  const faces = readPaperFaces(captured.picture.paperFaces);
  if (!faces || typeof faces === 'symbol') throw new Error('no faces on the paper');
  return pageOfPaperFaces(faces.faces)!;
}

beforeAll(async () => {
  await initCpWasm();
  for (const order of ['as-saved', 'reversed'] as const) {
    for (const side of ['front', 'back'] as const)
      scenes.set(`${order}-${side}`, foldScene(birdBase(order), side));
  }
});

const sceneOf = (order: 'as-saved' | 'reversed', side: Side) => scenes.get(`${order}-${side}`)!;

describe('the pose carry on the kernel’s folds', () => {
  it('reads the rear pass as the front mirrored left to right, face by face', () => {
    const front = foldOfScene(sceneOf('as-saved', 'front'))!;
    const back = foldOfScene(sceneOf('as-saved', 'back'))!;
    expect(back.faces).toHaveLength(front.faces.length);
    let compared = 0;
    front.faces.forEach((face, index) => {
      const other = back.faces[index]!;
      if (!face.map || !other.map) return;
      const size = (m: NonNullable<typeof face.map>) =>
        Math.sqrt(Math.abs(m[0][0] * m[1][1] - m[0][1] * m[1][0]));
      const [f, b] = [size(face.map), size(other.map)];
      // back = mirror · front: the first row's signs flip, the second row's stay.
      expect(other.map[0][0] / b).toBeCloseTo(-face.map[0][0] / f, 6);
      expect(other.map[0][1] / b).toBeCloseTo(-face.map[0][1] / f, 6);
      expect(other.map[1][0] / b).toBeCloseTo(face.map[1][0] / f, 6);
      expect(other.map[1][1] / b).toBeCloseTo(face.map[1][1] / f, 6);
      compared += 1;
    });
    expect(compared).toBeGreaterThan(10);
  });

  it('holds other paper still when the same pattern lists its lines in another order', () => {
    // Without a carry, the reordered pattern's picture at the step before's pose is another view of the model.
    const before = capturedPage(sceneOf('as-saved', 'front'), 37);
    const unCarried = carriedFlatPose(
      { page: before, turns: [] },
      foldOfScene(sceneOf('reversed', 'front'))!,
      'front'
    );
    expect(unCarried).not.toMatchObject({ side: 'front', rotationDeg: 37 });
  });

  it.each([
    ['front', 37],
    ['back', 112.5],
  ] as const)(
    'carries a step posed on its %s at %s° onto the reordered pattern, which then draws the same page',
    (side, turn) => {
      const before = capturedPage(sceneOf('as-saved', side), turn);
      const carried = carriedFlatPose(
        { page: before, turns: [] },
        foldOfScene(sceneOf('reversed', 'front'))!,
        'front'
      );
      expect(carried.status).toBe('carried');
      if (carried.status !== 'carried') return;
      expect(carried.kept).toBe(1);
      // Captured as carried, and carried back onto the first fold: the step before's own pose, every face kept.
      const after = capturedPage(sceneOf('reversed', carried.side), carried.rotationDeg);
      expect(
        carriedFlatPose(
          { page: after, turns: [] },
          foldOfScene(sceneOf('as-saved', 'front'))!,
          'front'
        )
      ).toEqual({
        status: 'carried',
        side,
        rotationDeg: turn,
        kept: 1,
      });
    }
  );
});
