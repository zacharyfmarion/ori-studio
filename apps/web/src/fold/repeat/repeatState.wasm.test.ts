import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FoldOp } from '../document/foldSequenceDocument';
import { createFoldEngineCalls } from '../engine/foldEngineCalls';
import { withFlatScenes } from '../engine/foldFlatScenes.fixtures';
import type { FoldScene } from '../engine/foldEngineWire';
import { poseOnTable, turnsOver } from './repeatPose';
import {
  creasesOf,
  flatRepeatState,
  modelMap,
  orderPairs,
  repeatStateOf,
  sheetRing,
} from './repeatState';

const WASM = resolve(
  process.cwd(),
  'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm'
);

async function engine() {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  return withFlatScenes(createFoldEngineCalls(new wasm.FoldEngine()));
}

/** Folded in a turned and rotated view, so the view's own −0s and rounding are in every model map: a book fold, a corner, a pinch. */
const STEPS: FoldOp[] = [
  { kind: 'turn', axis: 'vertical' },
  { kind: 'rotate', rotate: { direction: 'ccw', amount: 'degrees', degrees: 37 } },
  {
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
  },
  {
    kind: 'valley',
    line: {
      via: 'free',
      through: [
        [0, 0.8],
        [0.2, 1],
      ],
    },
    moving: [0.05, 0.95],
    seed: { scope: 'all' },
  },
  {
    kind: 'precrease',
    direction: 'mountain',
    line: {
      via: 'free',
      through: [
        [0.2, 0],
        [0.2, 1],
      ],
    },
    moving: [0.1, 0.5],
    seed: { scope: 'all' },
    extent: {
      kind: 'segment',
      from: { kind: 'point', at: [0.2, 0.3] },
      to: { kind: 'point', at: [0.2, 0.5] },
    },
  },
];

async function folded(): Promise<FoldScene[]> {
  const e = await engine();
  const sheet = e.sheet({ shape: { kind: 'square' }, startSide: 'front' });
  if (sheet.status !== 'ok') throw new Error(JSON.stringify(sheet));
  const scenes = [e.scene(sheet.state)];
  let state = sheet.state;
  for (const op of STEPS) {
    const landed = e.step(state, op);
    if (landed.status !== 'ok') throw new Error(JSON.stringify(landed));
    state = landed.state;
    scenes.push(e.scene(state));
  }
  return scenes;
}

describe.skipIf(!existsSync(WASM))('the flat reader', () => {
  it('reads a flat scene as Repeat always has: its rings, its model maps to the bit, its order and its creases', async () => {
    const scenes = await folded();
    // The pinch, through both layers of the book: a crease mark on each.
    expect(scenes.at(-1)!.crease_marks?.length).toBe(2);
    for (const scene of scenes) {
      const state = flatRepeatState(scene);
      expect(state.faces).toHaveLength(scene.faces.length);
      for (const [i, face] of state.faces.entries()) {
        expect(face.id).toBe(scene.lineage[i]!.id);
        expect(face.ring).toEqual(sheetRing(scene, i));
        const map = modelMap(scene, i);
        // Every entry the model map's own, zero signs included.
        poseOnTable(face.pose)!.forEach((value, k) =>
          expect(Object.is(value, map[k]), `face ${i} entry ${k}`).toBe(true)
        );
        expect(face.pose[10]).toBe(turnsOver(map) ? -1 : 1);
        expect([face.plane, face.inPlane]).toEqual([0, map]);
      }
      expect(state.planes).toEqual([
        { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], up: [0, 0, 1] },
      ]);
      const order = state.order();
      expect(order.by).toBe('seen');
      expect([...order.pairs]).toEqual([...orderPairs(scene)]);
      expect(state.creases.map((c) => [c.a, c.b, c.value, c.madeAt, c.border])).toEqual([
        ...scene.creases.map((c) => [
          c.from,
          c.to,
          `${c.kind}:${c.letter}`,
          c.made_at,
          c.kind === 'border',
        ]),
        ...(scene.crease_marks ?? []).map((c) => [
          c.from,
          c.to,
          `flat:${c.letter}`,
          c.made_at,
          false,
        ]),
      ]);
      expect([state.root, state.view, state.viewTransform]).toEqual([
        null,
        scene.view,
        scene.view_transform,
      ]);
      expect(creasesOf(scene)).toEqual(state.creases);
    }
  });

  it('reads a scene once asked, and takes a state read already as it is', async () => {
    const [, , , book] = await folded();
    const state = repeatStateOf(book!);
    expect(repeatStateOf(state)).toBe(state);
    expect(creasesOf(state)).toBe(state.creases);
    // The order is read once, then kept.
    expect(state.order()).toBe(state.order());
  });
});
