import '../../layer-spread/captureWorker.testSupport';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { projectViewPoint, toViewSpace } from '@treemaker/origami-simulator';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONNECTED_SPREAD } from '../../cp-workspace/folded/layerSpreadSettings';
import { precreaseAt, sequenceOf, step } from '../../fold/document/foldSequence.fixtures';
import {
  isLockedStep,
  SQUARE_PAPER,
  type FoldSequenceDocument,
} from '../../fold/document/foldSequenceDocument';
import { readFoldSequences } from '../../fold/document/foldSequenceFile';
import { createFoldEngineCalls } from '../../fold/engine/foldEngineCalls';
import { createFoldEngineCompoundCalls } from '../../fold/engine/foldEngineCompoundCalls';
import { createFoldEngineIoCalls } from '../../fold/engine/foldEngineIoCalls';
import { createFoldEngineMotionCalls } from '../../fold/engine/foldEngineMotionCalls';
import type { FoldStill } from '../../fold/engine/foldEngineMotionWire';
import {
  isPlacedFoldScene,
  type FoldPlacedScene,
  type FoldScene,
  type FoldStateScene,
} from '../../fold/engine/foldEngineWire';
import type { FoldVideoPose } from '../../fold/video/foldVideo';
import { prepareConnected } from '../../layer-spread/prepareConnected';
import { parseNativeProjectFile } from '../../lib/nativeProjectFile';
import type { FoldedFigureCamera } from '../../paper3d/folded3dCamera';
import { connectedFlatPicture, type CapturedPicture } from '../capture/captureFolded';
import { CAPTURE_PX_PER_UNIT } from '../capture/captureGeometry';
import {
  DEFAULT_DIAGRAM_STYLE,
  type DiagramCpRender,
  type DiagramFlatRender,
  type DiagramScenePicture,
} from '../document/diagramDocument';
import { cpStep } from '../document/diagramSteps.fixtures';
import { foldStateDiagramCamera } from '../fold/foldStep3dCamera';
import { foldStep3dPicture } from '../fold/foldStep3dPicture';
import {
  foldScenePattern,
  foldStepCapturedPicture,
  PATTERN_PER_SHEET_UNIT,
  type FoldStepPictureInput,
} from '../fold/foldStepPicture';
import { storedScene } from '../pictures/storedScene';
import { diagramVideoPose } from './diagramVideoPose';

/**
 * A video has the paper where the picture of a step has it: the resting paper
 * of each state of the example projects, seen from the pose of a picture of it
 * as a video sees it, against what the picture stores. From the real engine,
 * and skipped where its bridge is not built.
 */
const WASM = resolve('src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const FIXTURES = resolve('../../tests/fixtures/fold-examples');
/** Pictures are kept to a hundredth of a px, and the paper in single precision. */
const PX = 0.011;
const SHEET_PX = PATTERN_PER_SHEET_UNIT * CAPTURE_PX_PER_UNIT;

interface State<Scene extends FoldStateScene = FoldStateScene> {
  name: string;
  still: FoldStill;
  /** What a picture of it after its step is made from. */
  input: FoldStepPictureInput & { shown: Scene };
}

function landed<T extends { status: string }>(outcome: T): Extract<T, { status: 'ok' }> {
  if (outcome.status !== 'ok') throw new Error(JSON.stringify(outcome));
  return outcome as Extract<T, { status: 'ok' }>;
}

function exampleOf(name: string): FoldSequenceDocument {
  const project = parseNativeProjectFile(readFileSync(resolve(FIXTURES, name), 'utf8'));
  return readFoldSequences(project.workspace.foldSequences)[0]!.document;
}

/** The sheet of a sequence, and what each of its steps folds it to. */
async function statesOf(name: string, { paper, steps }: FoldSequenceDocument): Promise<State[]> {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const raw = new wasm.FoldEngine();
  const calls = {
    ...createFoldEngineCalls(raw),
    ...createFoldEngineCompoundCalls(raw),
    ...createFoldEngineIoCalls(raw),
    ...createFoldEngineMotionCalls(raw, () => []),
  };
  const states = new Map([[null as string | null, landed(calls.sheet(paper))]]);
  for (const node of steps) {
    if (isLockedStep(node)) throw new Error(`${name}: ${node.id} is locked`);
    const { state } = states.get(node.parent)!;
    states.set(node.id, landed(calls.step(state, node.op, node.choices)));
  }
  return [...states].map(([id, { state, summary }]) => {
    const shown = calls.scene(state);
    const own = { scene: shown, step: summary.step, sheet: summary.sheet };
    return {
      name: `${name}, ${id ?? 'its sheet'}`,
      still: calls.still(state),
      input: { shown, own, moment: 'after', action: null },
    };
  });
}

/** The states of the examples: the flat ones, and those in 3D. */
async function exampleStates() {
  const flat: State<FoldScene>[] = [];
  const placed: State<FoldPlacedScene>[] = [];
  for (const name of [
    'petal-fold.osf',
    'rabbit-ear-precreased.osf',
    'chain-fish-base-outside-reverse.osf',
    'raise-flap-3d.osf',
    'squash-on-standing-paper.osf',
  ]) {
    for (const state of await statesOf(name, exampleOf(name))) {
      const { input } = state;
      const { shown } = input;
      if (isPlacedFoldScene(shown)) placed.push({ ...state, input: { ...input, shown } });
      else flat.push({ ...state, input: { ...input, shown } });
    }
  }
  return { flat, placed };
}

type Place = readonly [number, number];

/** Where a video draws each corner of some paper, in the px of the picture its pose is of. */
function drawnOn(picture: DiagramScenePicture, { paper }: FoldStill, pose: FoldVideoPose): Place[] {
  const radius = pose.radius ?? 1;
  const camera = {
    center: [...pose.origin] as [number, number, number],
    rotation: pose.rotation,
    scale: 1,
    width: 0,
    height: 0,
    depthRange: 2 * radius,
    camDist: 3.2 * radius,
  };
  const { minX, minY, maxX } = storedScene(picture)!.bounds;
  const { left, right, top } = pose.box;
  const px = (maxX - minX) / (right - left);
  return Array.from({ length: paper.places.length / 3 }, (_, at): Place => {
    const [x, y, z] = paper.places.subarray(3 * at, 3 * at + 3);
    const [across, down] = projectViewPoint(toViewSpace(x!, y!, z!, camera), camera);
    return [minX + (across - left) * px, minY + (down + top) * px];
  });
}

/** How far a place is from the nearest edge of the paper's panels, their corners drawn there. */
function offEdges([x, y]: Place, { ring, ring_start }: FoldStill['paper'], corners: Place[]) {
  let least = Infinity;
  for (let panel = 0; panel + 1 < ring_start.length; panel += 1) {
    const [first, end] = [ring_start[panel]!, ring_start[panel + 1]!];
    for (let at = first; at < end; at += 1) {
      const [ax, ay] = corners[ring[at]!]!;
      const [bx, by] = corners[ring[at + 1 < end ? at + 1 : first]!]!;
      const [dx, dy] = [bx - ax, by - ay];
      const along = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy);
      const t = Math.min(1, Math.max(0, along));
      least = Math.min(least, Math.hypot(ax + t * dx - x, ay + t * dy - y));
    }
  }
  return least;
}

/** The picture's sides are the paper's, and its lines run along the edges of the paper's panels. */
function expectOnPicture(
  { name, still }: State,
  picture: DiagramScenePicture,
  pose: FoldVideoPose
): void {
  const corners = drawnOn(picture, still, pose);
  const { bounds, items } = storedScene(picture)!;
  const [across, down] = [corners.map(([x]) => x), corners.map(([, y]) => y)];
  const off = [
    Math.min(...across) - bounds.minX,
    Math.max(...across) - bounds.maxX,
    Math.min(...down) - bounds.minY,
    Math.max(...down) - bounds.maxY,
    ...items.flatMap((item) =>
      item.kind === 'line' ? [item.a, item.b].map((end) => offEdges(end, still.paper, corners)) : []
    ),
  ];
  expect(off.length, name).toBeGreaterThan(4);
  expect(Math.max(...off.map(Math.abs)), name).toBeLessThan(PX);
}

function sceneOf(captured: CapturedPicture | null): DiagramScenePicture {
  if (captured?.kind !== 'picture' || captured.picture.kind !== 'scene')
    throw new Error('not kept as a scene');
  return captured.picture;
}

function movedInPicture(picture: DiagramScenePicture): DiagramScenePicture {
  const scene = storedScene(picture)!;
  const { minX, minY, maxX, maxY } = scene.bounds;
  const bounds = { minX: minX + 12, minY: minY - 7, maxX: maxX + 12, maxY: maxY - 7 };
  return { ...picture, sceneJson: JSON.stringify({ ...scene, bounds }) };
}

/** The pose of a step with that picture of that state. */
const poseOf = (render: DiagramCpRender, picture: DiagramScenePicture, { input }: State) =>
  diagramVideoPose(cpStep('step', render, picture), {}, { scene: input.shown })!;

const FLAT: DiagramFlatRender = { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 };
/** From down in front and to the side, and nearer. */
const ASLANT = { yaw: 0.7, pitch: -0.6, zoom: 1.3 };

describe.skipIf(!existsSync(WASM))('the pose of a step in a video', () => {
  it('has every corner of flat paper where the picture has it, from either side and turned', async () => {
    const { flat } = await exampleStates();
    for (const state of flat) {
      const { name, still, input } = state;
      const { sheet } = still.paper;
      for (const render of [
        FLAT,
        { ...FLAT, rotationDeg: 90 },
        { ...FLAT, rotationDeg: 337.5 },
        { ...FLAT, side: 'back' },
        { ...FLAT, side: 'back', rotationDeg: 22.5 },
      ] satisfies DiagramFlatRender[]) {
        const picture = sceneOf(foldStepCapturedPicture(input, render));
        // Every corner by its place on the sheet, from the middle of it, and then where the picture has it.
        const { points } = JSON.parse(picture.paperFaces!) as { points: number[][] };
        const stored = (u: number, v: number) =>
          points.find(
            ([x, y]) =>
              Math.hypot(
                x! - (u - 0.5) * PATTERN_PER_SHEET_UNIT,
                y! + (v - 0.5) * PATTERN_PER_SHEET_UNIT
              ) < PX
          )!;
        const off = drawnOn(picture, still, poseOf(render, picture, state)).map(([x, y], at) => {
          const [, , atX, atY] = stored(sheet[2 * at]!, sheet[2 * at + 1]!);
          return Math.hypot(atX! - x, atY! - y);
        });
        expect(off.length, name).toBeGreaterThan(3);
        expect(Math.max(...off), name).toBeLessThan(PX);
      }
    }
  });

  it('has 3D paper where the picture has it, from any side and however near', async () => {
    const { placed } = await exampleStates();
    expect(placed.length).toBeGreaterThan(5);
    for (const state of placed) {
      const { shown } = state.input;
      const home = foldStateDiagramCamera(shown);
      for (const [side, camera] of [
        ['front', home],
        ['back', foldStateDiagramCamera(shown, 'default', 'back')],
        ['front', foldStateDiagramCamera(shown, 'top')],
        ['front', { ...home, ...ASLANT }],
      ] as const) {
        const render = { mode: 'folded-3d', side, camera } as const;
        const { picture } = await foldStep3dPicture(state.input, render, DEFAULT_DIAGRAM_STYLE);
        const stored = sceneOf(picture.captured);
        const pose = poseOf(render, stored, state);
        expectOnPicture(state, stored, pose);
        // Spreading its layers moves the whole model in its picture, and not in the video.
        const { box } = poseOf(render, movedInPicture(stored), state);
        for (const edge of ['left', 'right', 'bottom', 'top'] as const)
          expect(box[edge], state.name).toBeCloseTo(pose.box[edge], 9);
      }
    }
  });

  it('has flat paper drawn in perspective where the picture has it', async () => {
    const { flat } = await exampleStates();
    const camera: FoldedFigureCamera = { ...ASLANT };
    const presentation = { kind: 'perspective', camera, orderSide: 'front' } as const;
    const spread = { ...DEFAULT_CONNECTED_SPREAD, amount: 0 };
    for (const state of flat) {
      for (const [side, rotationDeg] of [
        ['front', 0],
        ['back', 22.5],
      ] as const) {
        const render = { ...FLAT, side, rotationDeg, spread, presentation };
        const pattern = foldScenePattern(state.input.shown, side);
        const solve = prepareConnected(pattern).promise;
        const drawn = await connectedFlatPicture(pattern, rotationDeg, spread, solve, presentation);
        if (drawn.kind !== 'spread') throw drawn.cause;
        const picture = sceneOf(drawn.captured);
        expectOnPicture(state, picture, poseOf(render, picture, state));
      }
    }
  });

  it('has a sheet that is not folded yet where its crease pattern is, turned over or not', async () => {
    const { flat } = await exampleStates();
    const unfolded = flat.filter(({ input }) =>
      input.shown.subfaces.every(({ faces_top_to_bottom }) => faces_top_to_bottom.length === 1)
    );
    const creased = unfolded.filter(({ input }) => input.shown.faces.length > 1);
    expect(creased.length).toBeGreaterThan(0);
    for (const state of creased) {
      for (const render of [
        { mode: 'crease-pattern', rotationDeg: 0 },
        { mode: 'crease-pattern', rotationDeg: 112.5 },
        { mode: 'crease-pattern', rotationDeg: 22.5, side: 'back', flipCreases: true },
      ] satisfies DiagramCpRender[]) {
        const picture = sceneOf(foldStepCapturedPicture(state.input, render));
        expectOnPicture(state, picture, poseOf(render, picture, state));
      }
    }
  });

  it.each(['front', 'back'] as const)(
    'has it there also where Fold has it turned, begun with its %s up',
    async (startSide) => {
      const turned = sequenceOf(
        [
          step('creased', null, precreaseAt(0.25)),
          step('over', 'creased', { kind: 'turn', axis: 'horizontal' }),
          step('round', 'over', {
            kind: 'rotate',
            rotate: { amount: 'degrees', degrees: 37, direction: 'ccw' },
          }),
        ],
        { ...SQUARE_PAPER, startSide }
      );
      for (const state of await statesOf('turned', turned)) {
        const { sheet } = state.still.paper;
        for (const render of [
          { mode: 'crease-pattern', rotationDeg: 0 },
          { mode: 'crease-pattern', rotationDeg: 22.5, side: 'back', flipCreases: true },
        ] satisfies DiagramCpRender[]) {
          const picture = sceneOf(foldStepCapturedPicture(state.input, render));
          const [turn, across] = [render.rotationDeg * (Math.PI / 180), render.side ? -1 : 1];
          const off = drawnOn(picture, state.still, poseOf(render, picture, state)).map(
            ([x, y], at) => {
              // From the middle of the sheet, mirrored for its back and then turned clockwise.
              const right = across * (sheet[2 * at]! - 0.5) * SHEET_PX;
              const down = (0.5 - sheet[2 * at + 1]!) * SHEET_PX;
              return Math.hypot(
                right * Math.cos(turn) - down * Math.sin(turn) - x,
                right * Math.sin(turn) + down * Math.cos(turn) - y
              );
            }
          );
          expect(off.length).toBeGreaterThan(3);
          expect(Math.max(...off), state.name).toBeLessThan(PX);
        }
      }
    }
  );
});
