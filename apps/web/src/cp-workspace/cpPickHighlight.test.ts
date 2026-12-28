import { describe, expect, it } from 'vitest';
import type { CpGeometryTransport } from '../engine/oristudioCpGeometry';
import { HINT_MOUNTAIN, HINT_NONE } from '../lib/foldAngle';
import { cpGeometryStrokesToScene } from './adapters/cpGeometryToScene';
import type { CpLineAppearance } from './adapters/cpLineStyle';
import { cpSelectedWithPicks, createCpPickHighlight, type CpPickBuild } from './cpPickHighlight';
import type { CpRenderer } from './renderer/CpRenderer';
import type { InstanceRun, Rgba, StrokeGeometry } from './renderer/types';

// Paint layers (Cyan3 under the rest), aux lines hidden, and hinted creases.
const LINES = 40;
const endpoints = new Float64Array(LINES * 4);
const attr = new Int32Array(LINES * 5);
for (let i = 0; i < LINES; i++) {
  endpoints.set([i / 3, i % 5, i / 3 + 1.5, (i % 5) + 2 / 7], i * 4);
  attr[i * 5] = i % 4;
  attr[i * 5 + 4] = i % 7 === 0 ? HINT_MOUNTAIN : HINT_NONE;
}
const transport = { segEndpoints: endpoints, segAttr: attr } as unknown as CpGeometryTransport;
const appearanceFor = (name: string): CpLineAppearance => ({
  color: [name.length / 10, name.charCodeAt(0) / 255, 0.5, 1],
  dashSlot: name === 'Blue2' ? 1 : 0,
  layer: name === 'Cyan3' ? 0 : 1,
  ...(name === 'Cyan3' ? { widthMul: 0.5, hidden: true } : {}),
});
const SELECTED = new Set([2, 3]);
const style = { color: [0.9, 0.1, 0.2, 1] as Rgba, widthMul: 2.5 };

/** What the canvas's own builder does: the selection with the picks on top. */
const build: CpPickBuild = (picked) => {
  const scene = cpGeometryStrokesToScene(transport, appearanceFor, [[4, 2]], {
    ...style,
    selected: cpSelectedWithPicks(SELECTED, picked),
  });
  return {
    strokes: scene.strokes,
    repick: (next) => scene.reselect(cpSelectedWithPicks(SELECTED, next)),
  };
};

const FIELDS = [
  ['a', 2],
  ['b', 2],
  ['color', 4],
  ['widthMul', 1],
  ['dashSlot', 1],
] as const;

/** A renderer that keeps what a GPU would hold, as `cpMovePreview.test.ts`'s does. */
function recordingRenderer() {
  const calls: string[] = [];
  let held: Record<string, Float32Array> = {};
  const renderer = {
    setStrokes(next: StrokeGeometry) {
      calls.push('setStrokes');
      held = Object.fromEntries(
        FIELDS.map(([key]) => [key, (next[key] ?? new Float32Array()).slice()])
      );
    },
    updateStrokes(next: StrokeGeometry, runs: readonly InstanceRun[]) {
      calls.push('updateStrokes');
      for (const [key, size] of FIELDS) {
        const from = next[key] ?? new Float32Array();
        for (const { first, count } of runs) {
          held[key].set(from.subarray(first * size, (first + count) * size), first * size);
        }
      }
    },
  };
  return { renderer: renderer as unknown as CpRenderer, calls, held: () => held };
}

const asHeld = (strokes: StrokeGeometry) =>
  Object.fromEntries(FIELDS.map(([key]) => [key, strokes[key] ?? new Float32Array()]));

describe('createCpPickHighlight', () => {
  it('builds once and restyles each later change to exactly what a build uploads', () => {
    const { renderer, calls, held } = recordingRenderer();
    const highlight = createCpPickHighlight(renderer);
    let builds = 0;
    const counted: CpPickBuild = (picked) => {
      builds++;
      return build(picked);
    };
    // Hidden aux lines (4, 8) and selected ones (2, 3) among the picks, and
    // picks that come and go; none of them hinted (1, 8, 15, ...).
    const changes = [[], [5], [5, 6], [4, 3], [], [12, 20, 24], [2]];
    for (const picked of changes) {
      highlight.show(picked, counted);
      expect(held()).toEqual(asHeld(build(picked).strokes));
    }
    expect(builds).toBe(1);
    expect(calls.filter((call) => call === 'setStrokes')).toHaveLength(1);
  });

  it('builds whole for a hinted crease, a new builder or a highlight that ended', () => {
    const { renderer, calls } = recordingRenderer();
    const highlight = createCpPickHighlight(renderer);
    const whole = () => calls.filter((call) => call === 'setStrokes').length;
    highlight.show([5], build);
    highlight.show([6], build);
    expect(whole()).toBe(1);
    // Crease 8 carries a hint, whose overlay a pick takes away.
    highlight.show([8], build);
    expect(whole()).toBe(2);
    const rebuilt: CpPickBuild = (picked) => build(picked);
    highlight.show([8], rebuilt);
    expect(whole()).toBe(3);
    highlight.end();
    highlight.show([8], rebuilt);
    expect(whole()).toBe(4);
  });

  it('draws the selection alone when nothing is picked', () => {
    expect(cpSelectedWithPicks(SELECTED, [])).toBe(SELECTED);
    expect(cpSelectedWithPicks(SELECTED, undefined)).toBe(SELECTED);
    expect([...cpSelectedWithPicks(SELECTED, [7, 2])].sort()).toEqual([2, 3, 7]);
  });
});
