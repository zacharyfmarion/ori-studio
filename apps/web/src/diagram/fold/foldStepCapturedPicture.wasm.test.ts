import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isLockedStep } from '../../fold/document/foldSequenceDocument';
import { readFoldSequences } from '../../fold/document/foldSequenceFile';
import { createFoldEngineCalls } from '../../fold/engine/foldEngineCalls';
import { createFoldEngineCompoundCalls } from '../../fold/engine/foldEngineCompoundCalls';
import { createFoldEngineIoCalls } from '../../fold/engine/foldEngineIoCalls';
import { flatSceneOf, type FoldActionGeometry } from '../../fold/engine/foldEngineWire';
import { parseNativeProjectFile } from '../../lib/nativeProjectFile';
import type { DiagramCpRender } from '../document/diagramDocument';
import { foldStepMarkAction } from './foldStepMarkPlan';
import {
  foldStepCapturedPicture,
  foldStepPicture,
  type FoldStepPictureInput,
} from './foldStepPicture';

/**
 * A Fold step's picture without its marks — what a Pose slider's preview
 * draws as it moves — is the very picture the step's capture lays its marks
 * on: the same for every pose a preview draws, on the example projects'
 * steps replayed through the real engine, before and after each, flat and
 * 3D. Skipped when the bridge has not been built.
 */
const WASM = resolve(
  process.cwd(),
  'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm'
);
const FIXTURES = resolve(process.cwd(), '../../tests/fixtures/fold-examples');
const available = existsSync(WASM);

async function engine() {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const raw = new wasm.FoldEngine();
  return {
    ...createFoldEngineCalls(raw),
    ...createFoldEngineCompoundCalls(raw),
    ...createFoldEngineIoCalls(raw),
  };
}
type Engine = Awaited<ReturnType<typeof engine>>;

function landed<T extends { status: string }>(outcome: T): Extract<T, { status: 'ok' }> {
  if (outcome.status !== 'ok') throw new Error(JSON.stringify(outcome));
  return outcome as Extract<T, { status: 'ok' }>;
}

/**
 * Every step of an example project replayed from its parent with its stored
 * choices, as the Diagram reads it to picture: before it, with its fold placed
 * where both states are flat, and after it.
 */
function picturedSteps(calls: Engine, name: string): FoldStepPictureInput[] {
  const project = parseNativeProjectFile(readFileSync(resolve(FIXTURES, name), 'utf8'));
  const [held] = readFoldSequences(project.workspace.foldSequences);
  const sheet = landed(calls.sheet(held!.document.paper));
  const states = new Map<string, number>();
  return held!.document.steps.flatMap((node) => {
    if (isLockedStep(node)) throw new Error(`${name}: ${node.id} is locked`);
    const before = node.parent ? states.get(node.parent)! : sheet.state;
    const parent = calls.scene(before);
    const child = landed(calls.step(before, node.op, node.choices));
    states.set(node.id, child.state);
    const scene = calls.scene(child.state);
    const own = { scene, step: child.summary.step, sheet: child.summary.sheet };
    const [parentFlat, childFlat] = [flatSceneOf(parent), flatSceneOf(scene)];
    const acted = calls.stepAction(child.state);
    const action =
      parentFlat && childFlat && acted.status === 'ok'
        ? foldStepMarkAction(acted.action as FoldActionGeometry | null, {
            op: node.op,
            parent: parentFlat,
            child: childFlat,
          })
        : null;
    return [
      { shown: parent, own, moment: 'before', action },
      { shown: scene, own, moment: 'after', action: null },
    ] satisfies FoldStepPictureInput[];
  });
}

const FLAT = { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 } as const;
const PATTERN = { mode: 'crease-pattern', rotationDeg: 0 } as const;

/** Every pose a preview draws a picture in: a crease pattern's and a flat fold's, turned, from the back, spread. */
const RENDERS: readonly (readonly [string, DiagramCpRender])[] = [
  ['crease pattern', PATTERN],
  ['crease pattern turned', { ...PATTERN, rotationDeg: 90 }],
  ['crease pattern on the back', { ...PATTERN, side: 'back' }],
  [
    'crease pattern flipped, turned',
    { ...PATTERN, side: 'back', flipCreases: true, rotationDeg: 315 },
  ],
  ['flat fold', FLAT],
  ['flat fold from the back', { ...FLAT, side: 'back' }],
  ['flat fold turned', { ...FLAT, rotationDeg: 90 }],
  ['flat fold turned back a little', { ...FLAT, rotationDeg: 315 }],
  [
    'flat fold spread by depth',
    { ...FLAT, spread: { kind: 'depth', amount: 0.2, toward: 'down' } },
  ],
  [
    'flat fold spread by affine, turned',
    {
      ...FLAT,
      rotationDeg: 270,
      spread: { kind: 'affine', amount: 0.2, keep: 'top', skew: 1, axisDeg: 30 },
    },
  ],
];

const EXAMPLES = [
  'petal-fold.osf',
  'chain-fish-base-outside-reverse.osf',
  'squash-on-standing-paper.osf',
  'raise-flap-3d.osf',
];

describe.skipIf(!available)('a Fold step’s picture without its marks, from the real engine', () => {
  it('is the picture its capture lays the marks on, in every pose a preview draws', async () => {
    const calls = await engine();
    const inputs = EXAMPLES.flatMap((name) => picturedSteps(calls, name));
    let withMarks = 0;
    let spatial = 0;
    for (const input of inputs) {
      for (const [pose, render] of RENDERS) {
        const alone = foldStepCapturedPicture(input, render);
        if (render.mode === 'folded-flat' && !flatSceneOf(input.shown)) {
          // A 3D state is never drawn flat: the capture refuses it, and a preview draws nothing.
          expect(() => foldStepPicture(input, render), pose).toThrow(
            'A 3D Fold state is not shown flat'
          );
          expect(alone, pose).toBeNull();
          spatial += 1;
          continue;
        }
        const captured = foldStepPicture(input, render);
        expect(alone, pose).toEqual(captured.captured);
        if (captured.marks.length > 0) withMarks += 1;
      }
    }
    // Not vacuous: flat folds whose capture laid marks on the very picture, and 3D states.
    expect(withMarks).toBeGreaterThan(20);
    expect(spatial).toBeGreaterThan(0);
  });
});
