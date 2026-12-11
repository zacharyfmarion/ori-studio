/**
 * The 3D view carry on real folds (`spatialPoseCarry.ts`), over the built
 * bridges:
 *
 * - A crease pattern folded in 3D holding one face, then each other face:
 *   the same model, moved rigidly. Carried from the one to the other, all
 *   the paper is kept, and the carried camera draws each vertex where the
 *   source's drew it.
 * - Two consecutive 3D states of a Fold sequence
 *   (`tests/fixtures/fold-examples/raise-flap-3d.osf`: the right half raised
 *   to 90°, then a corner raised beside it). Fold's table holds the paper the
 *   corner fold leaves where it was, so the carry turns nothing and the view
 *   is copied as it is.
 * - Fold's own turns of a 3D state, read as the Diagram's cards between its
 *   steps: a state's top view, carried across a turn, is the turned state's
 *   top view from the front, and from the back across a turn-over. From the
 *   back a rotation card is read as its reader sees it, turning the picture
 *   the card's way as seen from below: no longer Fold's own next state, whose
 *   back view turns the other way, but the back view of Fold's turn the
 *   other way.
 *
 * Skipped when a bridge has not been built; CI builds them first.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  IDENTITY_MAT3,
  multiplyMat3,
  transposeMat3,
  viewRotationFor,
  type Mat3,
} from '@treemaker/origami-simulator';
import { beforeAll, describe, expect, it } from 'vitest';
import { resolveFoldRoute } from '../../cp-workspace/folded/foldRoute';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpFold3dFoldResult,
  OristudioCpFolded3dRenderModel,
} from '../../engine/oristudioCpTypes';
import { initCpWasm } from '../../engine/oristudioCpTestSupport';
import { createFoldReplayer, type FoldNodeReplay } from '../../fold/document/foldReplay';
import { sequenceOf, step } from '../../fold/document/foldSequence.fixtures';
import {
  foldTurnKind,
  type FoldModelTurnOp,
  type FoldPlainOp,
  type FoldSequenceDocument,
  type FoldTurn3d,
} from '../../fold/document/foldSequenceDocument';
import { readFoldSequences } from '../../fold/document/foldSequenceFile';
import { createFoldEngineCalls, type FoldEngineCalls } from '../../fold/engine/foldEngineCalls';
import {
  createFoldEnginePort,
  type FoldEngineSource,
  type FoldEngineStateHandle,
} from '../../fold/engine/foldEnginePort';
import { isPlacedFoldScene, type FoldPlacedScene } from '../../fold/engine/foldEngineWire';
import {
  document_snapshot,
  folded_figure_fold_3d,
  free_document,
  free_folded_figure,
  load_fold,
} from '../../generated/oristudio-cp-wasm/oristudio_cp_wasm';
import { parseNativeProjectFile } from '../../lib/nativeProjectFile';
import { withTurnDirection } from '../../lib/steps/turn';
import {
  DEFAULT_FOLDED_3D_CAMERA,
  antipodalCamera,
  type FoldedFigureCamera,
} from '../../paper3d/folded3dCamera';
import { normalize, rotationAbout, type Vec3 } from '../../paper3d/roomCamera';
import { rotationApart } from '../../paper3d/rotationFit';
import { foldStateDiagramCamera } from '../fold/foldStep3dCamera';
import {
  carriedSpatialCamera,
  sameSpatialView,
  spatialPaperMapOf,
  spatialPaperRotation,
  type SpatialPaperMap,
} from './spatialPoseCarry';
import { drawn } from './spatialScreen.testSupport';
import { carriedStepView } from './stepViewCarry';

const ROOT = process.cwd();
const CP_WASM = resolve(ROOT, 'src/generated/oristudio-cp-wasm/oristudio_cp_wasm_bg.wasm');
const FOLD_WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const BOX = resolve(ROOT, '../../tests/fixtures/fold-angle-3d/box_90.fold');
const RAISE_FLAP = resolve(ROOT, '../../tests/fixtures/fold-examples/raise-flap-3d.osf');
const available = [CP_WASM, FOLD_WASM, BOX, RAISE_FLAP].every((path) => existsSync(path));

type Model = OristudioCpFolded3dRenderModel;

/** Cameras a step might show: the default, turned, tilted by an orientation, and from the back. */
const CAMERAS: FoldedFigureCamera[] = [
  DEFAULT_FOLDED_3D_CAMERA,
  { yaw: 0.7, pitch: -0.4, zoom: 1.3 },
  { yaw: -2.2, pitch: 1.1, zoom: 0.8, orient: rotationAbout(normalize([1, 2, 3])!, 1.1) },
  antipodalCamera({ yaw: 0.3, pitch: 0.5, zoom: 1, orient: rotationAbout([0, 0, 1], -0.6) }),
];

function paperOf(model: Model): SpatialPaperMap {
  const paper = spatialPaperMapOf(model);
  if (!paper) throw new Error('the kernel kept no material');
  return paper;
}

/** The pattern folded in 3D over all its creases, holding `face` still. */
function foldedHolding(document: number, lineIds: number[], face: number): Model {
  const result = folded_figure_fold_3d(
    document,
    lineIds,
    face,
    null,
    0
  ) as OristudioCpFold3dFoldResult;
  if (result.status !== 'placed') throw new Error(`refused: ${JSON.stringify(result.refusal)}`);
  free_folded_figure(result.handle);
  return result.render;
}

/** `box_90` folded in 3D holding each of its faces in turn, face 1 first. */
function boxHeldByEachFace(): Model[] {
  const document = load_fold(readFileSync(BOX, 'utf8'), 'box_90');
  try {
    const snapshot = document_snapshot(document) as OristudioCpDocumentSnapshot;
    const route = resolveFoldRoute(
      snapshot,
      snapshot.crease_pattern.line_segments.map((_, index) => index + 1)
    );
    if (route.kind !== 'spatial') throw new Error('box_90 folds in 3D');
    const first = foldedHolding(document, route.lineIds, 1);
    const others = Array.from({ length: first.face_count - 1 }, (_, index) =>
      foldedHolding(document, route.lineIds, index + 2)
    );
    return [first, ...others];
  } finally {
    free_document(document);
  }
}

/** `model`'s positions in `like`'s vertex order, each vertex found by where it lies on the paper. */
function positionsLike(model: Model, like: Model): Vec3[] {
  const key = ([x, y]: readonly [number, number]) => `${x.toFixed(6)},${y.toFixed(6)}`;
  const at = new Map(model.material!.sheet.map((point, index) => [key(point), index]));
  return like.material!.sheet.map((point) => {
    const index = at.get(key(point));
    if (index === undefined) throw new Error(`no vertex at ${key(point)}`);
    return model.material!.positions[index];
  });
}

// ---------------------------------------------------------------------------
// Fold

const RAISE_ID = 'fstep-raise-flap-3d-1';
const CORNER_ID = 'fstep-raise-flap-3d-4';

/** The book fold's right half raised to stand at 90°, read on the half it raises. */
const RAISE: FoldPlainOp = {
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

/** A 3D turn of all three parts: a state seen from a home no 2D turn reaches. */
const TILT: FoldTurn3d = { frontBack: 54.685359, leftRight: 38.583072, spin: 47.976247 };

/** Fold's turns of a 3D state that the Diagram draws as cards (`foldTurnKind`). */
const TURNS: FoldModelTurnOp[] = [
  { kind: 'turn', axis: 'vertical' },
  { kind: 'turn', axis: 'horizontal' },
  { kind: 'rotate', rotate: { amount: 'quarter', direction: 'cw' } },
  { kind: 'rotate', rotate: { amount: 'degrees', degrees: 30, direction: 'ccw' } },
  { kind: 'rotate-3d', turn: { frontBack: 0, leftRight: 180, spin: 0 } },
  { kind: 'rotate-3d', turn: { frontBack: 180, leftRight: 0, spin: 0 } },
  { kind: 'rotate-3d', turn: { frontBack: 0, leftRight: 0, spin: 33.25 } },
];

/** A turn of {@link TURNS} that rotates the model on the table, the other way; null for a turn-over. */
function otherWay(op: FoldModelTurnOp): FoldModelTurnOp | null {
  if (op.kind === 'rotate') {
    const direction = op.rotate.direction === 'cw' ? 'ccw' : 'cw';
    return { kind: 'rotate', rotate: withTurnDirection(op.rotate, direction) };
  }
  if (op.kind === 'rotate-3d' && op.turn.spin !== 0) {
    return { kind: 'rotate-3d', turn: { ...op.turn, spin: -op.turn.spin } };
  }
  return null;
}

/** The sim basis a camera turns (`toSimBasis`), and a rotation of the kernel's frame in it. */
const SIM: Mat3 = [1, 0, 0, 0, 0, 1, 0, -1, 0];
const inSim = (rotation: Mat3): Mat3 =>
  multiplyMat3(SIM, multiplyMat3(rotation, transposeMat3(SIM)));

async function foldEngine(): Promise<{ calls: FoldEngineCalls; version: number }> {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(FOLD_WASM) });
  return {
    calls: createFoldEngineCalls(new wasm.FoldEngine()),
    version: wasm.fold_engine_version(),
  };
}

function sourceOf(calls: FoldEngineCalls): FoldEngineSource {
  return {
    generation: () => 0,
    sheet: async (paper) => calls.sheet(paper),
    step: async (state, op, choices) => calls.step(state, op, choices),
    release: async (states) => calls.release(states),
  };
}

/** Every step of `document` replayed as a loaded sequence is: each step's 3D scene, by its id. */
async function placedScenes(
  document: FoldSequenceDocument
): Promise<(id: string) => FoldPlacedScene> {
  const { calls, version } = await foldEngine();
  const done = await createFoldReplayer(createFoldEnginePort(sourceOf(calls), version)).run({
    loadId: 1,
    sequence: document,
  });
  if (!done) throw new Error('replay did not finish');
  return (id) => {
    const node: FoldNodeReplay<FoldEngineStateHandle> | undefined = done.steps.get(id);
    if (node?.status !== 'ok' || !node.state)
      throw new Error(`${id} did not land: ${JSON.stringify(node?.refusal)}`);
    const scene = calls.scene(node.state.id);
    if (!isPlacedFoldScene(scene)) throw new Error(`${id} is not 3D`);
    return scene;
  };
}

function raiseFlap(): FoldSequenceDocument {
  const project = parseNativeProjectFile(readFileSync(RAISE_FLAP, 'utf8'));
  const [sequence] = readFoldSequences(project.workspace.foldSequences);
  if (!sequence) throw new Error('no sequence');
  return sequence.document;
}

describe.skipIf(!available)('the 3D view carry on real folds', () => {
  beforeAll(async () => {
    await initCpWasm();
  });

  it('carries a view between one pattern held by two faces: all the paper kept, each vertex drawn where it was', () => {
    const [first, ...others] = boxHeldByEachFace();
    expect(others.length).toBeGreaterThan(5);
    const from = paperOf(first);
    let turned = 0;
    for (const model of others) {
      const carried = spatialPaperRotation(from, paperOf(model));
      if (carried.status !== 'carried') throw new Error(`not carried: ${carried.why}`);
      expect(carried.kept).toBe(1);
      if (rotationApart(carried.rotation, IDENTITY_MAT3) > 0.1) turned += 1;
      const shared = positionsLike(model, first);
      for (const camera of CAMERAS) {
        const copy = carriedSpatialCamera(camera, camera, carried.rotation, []);
        for (const perspective of [true, false]) {
          const before = drawn(first, camera, first.material!.positions, perspective);
          const after = drawn(model, copy, shared, perspective);
          before.forEach(([x, y], index) => {
            expect(Math.hypot(after[index][0] - x, after[index][1] - y)).toBeLessThan(1e-6);
          });
        }
      }
    }
    // Holding another face stands the box another way up: most holds turn it.
    expect(turned).toBeGreaterThan(others.length / 2);
  });

  it('copies a view between consecutive 3D states as it is: Fold’s table keeps the paper that stayed', async () => {
    const sceneOf = await placedScenes(raiseFlap());
    const raised = sceneOf(RAISE_ID);
    const corner = sceneOf(CORNER_ID);
    const carried = spatialPaperRotation(
      paperOf(raised.spatial.render),
      paperOf(corner.spatial.render)
    );
    if (carried.status !== 'carried') throw new Error(`not carried: ${carried.why}`);
    // No turn at all, exactly; the corner raised beside the standing half is all that moved.
    expect(carried.rotation).toEqual(IDENTITY_MAT3);
    expect(carried.kept).toBeGreaterThan(0.95);
    expect(carried.kept).toBeLessThan(1);
    for (const view of ['default', 'top'] as const) {
      for (const side of ['front', 'back'] as const) {
        const source = foldStateDiagramCamera(raised, view, side);
        const target = { ...foldStateDiagramCamera(corner, 'default', 'front'), zoom: 1.6 };
        const { yaw, pitch, orient } = source;
        const copy = { yaw, pitch, zoom: 1.6, ...(orient ? { orient } : {}) };
        expect(carriedSpatialCamera(source, target, carried.rotation, [])).toEqual(copy);
        // The step's carry is the same copy, the target's render otherwise its own.
        const step = carriedStepView(
          {
            render: { mode: 'folded-3d', camera: source, side },
            model: { mode: 'folded-3d', spatial: paperOf(raised.spatial.render) },
          },
          {
            render: { mode: 'folded-3d', camera: target, side: 'front' },
            model: { mode: 'folded-3d', spatial: paperOf(corner.spatial.render) },
          },
          []
        );
        expect(step).toEqual({
          status: 'carried',
          render: { mode: 'folded-3d', camera: copy, side: 'front' },
          same: sameSpatialView(copy, target),
          kept: carried.kept,
        });
      }
    }
  });

  it('carries a state’s top view across each of Fold’s turns onto the turned state’s top view', async () => {
    const sceneOf = await placedScenes(
      sequenceOf([
        step('fstep-raised', null, RAISE),
        step('fstep-tilted', 'fstep-raised', { kind: 'rotate-3d', turn: TILT }),
        ...TURNS.flatMap((op, index) => {
          const other = otherWay(op);
          return ['raised', 'tilted'].flatMap((parent) => [
            step(`fstep-${parent}-${index}`, `fstep-${parent}`, op),
            ...(other
              ? [step(`fstep-${parent}-${index}-other-way`, `fstep-${parent}`, other)]
              : []),
          ]);
        }),
      ])
    );
    /** The paper `before` and `after` share, and its turn between them. */
    const paperTurn = (before: FoldPlacedScene, after: FoldPlacedScene) => {
      const carried = spatialPaperRotation(
        paperOf(before.spatial.render),
        paperOf(after.spatial.render)
      );
      if (carried.status !== 'carried') throw new Error(`not carried: ${carried.why}`);
      expect(carried.kept).toBe(1);
      return carried.rotation;
    };
    /** How a camera shows the paper of the state before it, turned by `rotation` since. */
    const showing = (camera: FoldedFigureCamera, rotation: Mat3) =>
      multiplyMat3(viewRotationFor(camera), inSim(rotation));
    let readOtherWay = 0;
    for (const parent of ['raised', 'tilted']) {
      const before = sceneOf(`fstep-${parent}`);
      TURNS.forEach((op, index) => {
        const after = sceneOf(`fstep-${parent}-${index}`);
        const rotation = paperTurn(before, after);
        const card = foldTurnKind(op);
        if (!card) throw new Error('a turn the Diagram draws as a card');
        for (const side of ['front', 'back'] as const) {
          const where = `${parent}, ${JSON.stringify(op)}, ${side}`;
          const turned = foldStateDiagramCamera(after, 'top', side);
          const camera = carriedSpatialCamera(
            foldStateDiagramCamera(before, 'top', side),
            turned,
            rotation,
            [card]
          );
          const other = otherWay(op);
          if (side === 'front' || !other) {
            expect(
              rotationApart(viewRotationFor(camera), viewRotationFor(turned)),
              where
            ).toBeLessThan(1e-9);
            continue;
          }
          // From the back, a rotation card turns the picture its own way as seen from below.
          // Fold's own next state, seen from the back, turns it the other way: the carry
          // now differs from it, and shows the paper as the back view of Fold's turn the
          // other way does.
          expect(
            rotationApart(viewRotationFor(camera), viewRotationFor(turned)),
            where
          ).toBeGreaterThan(0.1);
          const reversed = sceneOf(`fstep-${parent}-${index}-other-way`);
          expect(
            rotationApart(
              showing(camera, rotation),
              showing(foldStateDiagramCamera(reversed, 'top', 'back'), paperTurn(before, reversed))
            ),
            where
          ).toBeLessThan(1e-9);
          readOtherWay += 1;
        }
      });
    }
    // Each rotation, quarter, exact and spun in 3D, from both parents.
    expect(readOtherWay).toBe(6);
  });
});
