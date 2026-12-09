import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FoldSwivelEdgeAnalysis } from '../../engine/foldEngineSquashWire';
import type { FoldSessionSurface } from '../../session/useFoldSession';
import { FOLD_TOOL_INITIAL, type FoldToolState } from '../../tools/foldToolState';
import {
  swivelReachView,
  type FoldSwivelLanding,
  type FoldSwivelReachView,
} from '../../tools/vertex/swivelReach';
import { flatSquareLandmarks, flatSquareScene } from '../foldCanvas.fixtures';
import { foldPickIndex, type FoldHit, type FoldPick, type FoldSegmentPick } from '../foldPicking';
import type { FoldCanvasInks } from '../useFoldCanvasInks';
import { useFoldSwivelMarks, type FoldSwivelMarks } from './useFoldSwivelMarks';
import { useFoldSwivelReach } from './useFoldSwivelReach';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const index = foldPickIndex(flatSquareScene(), flatSquareLandmarks(), []);
const INK = [0.2, 0.5, 0.9, 1] as const;
const inks: FoldCanvasInks = {
  accent: [...INK],
  danger: [...INK],
  overlay: { accent: [...INK], mark: [...INK], outline: [...INK], selection: [...INK] },
  ground: 'black',
};

/** A swivel the engine described: its vertex, where its edge lands, a piece that turns. */
const analysis = (d: number): FoldSwivelEdgeAnalysis => ({
  pivot: [0.5, 0.5],
  vertex: [0.5, 0.5],
  meet: [0, 0],
  edge: [
    [0, 0],
    [0, 1],
  ],
  edge_faces: [0],
  foot: [0, 0.5],
  target: { n: [0, 1], d },
  rotation: 0.5,
  landed: [
    [
      [0, d],
      [1, d],
    ],
  ],
  creases: [
    {
      ray: 'foot',
      direction: [-1, 0],
      from: [0.5, 0.5],
      to: [0, 0.5],
      letter: 'valley',
      ridge: false,
    },
  ],
  ridges: [[-1, 0]],
  ridge: 0,
  layers: [0],
  regions: [
    {
      wedge: 'turn',
      polygon: [
        [0, 0.5],
        [0.5, 0.5],
        [0, 1],
      ],
    },
  ],
});

const landing = (line: number, target: number, d = 0.5): FoldSwivelLanding => ({
  line,
  target,
  directions: [true, false],
  op: {
    kind: 'swivel',
    via: 'edge',
    fold: [0.5, 0.5],
    edge: [0, 0.5],
    target: { via: 'crease', at: [0.5, d] },
    direction: 'valley',
    lineOntoLine: true,
  },
  answer: { analysis: { kind: 'swivel-by-edge', ...analysis(d) }, emergents: [true], orders: null },
});

const segment = (edge: number): FoldSegmentPick =>
  index.creasePattern.segments.find((each) => each.edge === edge)!;
const hit = (pick: FoldPick | null): FoldHit => ({
  pane: 'crease-pattern',
  at: { x: 0, y: 0 },
  pick,
});

let host: HTMLDivElement;
let root: Root;
let seen: FoldSwivelMarks | null;

function Harness({
  tools,
  reach,
}: {
  tools: Pick<FoldToolState, 'tool' | 'picks'>;
  reach: FoldSwivelReachView | null;
}) {
  const marks = useFoldSwivelMarks(index, tools, reach, inks);
  useEffect(() => {
    seen = marks;
  });
  return null;
}

const render = async (
  tools: Pick<FoldToolState, 'tool' | 'picks'>,
  reach: FoldSwivelReachView | null
) => {
  await act(async () => root.render(<Harness tools={tools} reach={reach} />));
};
const hover = async (pick: FoldPick | null) => {
  await act(async () => seen?.onHover(hit(pick)));
};

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  seen = null;
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('a swivel’s marks before its fold is previewed', () => {
  // The left edge (3) lands on the bottom edge (0) and on the top one (2).
  const reach = swivelReachView({ landings: [landing(3, 0, 0), landing(3, 2, 1)] });

  it('lights the lines the line that moves lands on, on both panes, and previews the swivel under the pointer', async () => {
    // Before the line that moves, nothing is offered.
    await render({ tool: 'swivel', picks: [] }, reach);
    expect(seen?.offered).toBeNull();
    await render({ tool: 'swivel', picks: [segment(3)] }, reach);
    expect(seen?.offered?.['crease-pattern'].map((line) => line.edge).sort()).toEqual([0, 2]);
    expect(seen?.offered?.folded.map((line) => line.edge).sort()).toEqual([0, 2]);
    // The whole swivel under the pointer: in the pens, its paper lit, its vertex and landing marked.
    await hover(segment(0));
    expect(seen?.hovered).toMatchObject({ line: 3, target: 0 });
    expect(seen?.pending?.folded).toEqual([
      {
        line: [
          { x: 0.5, y: 0.5 },
          { x: 0, y: 0.5 },
        ],
        letter: 'valley',
      },
    ]);
    expect(seen?.tint?.count).toBe(3);
    expect(seen?.marks?.dots).toHaveLength(1);
    expect(seen?.marks?.strokes[0]).toMatchObject({ a: { x: 0, y: 0 }, b: { x: 1, y: 0 } });
    await hover(segment(2));
    expect(seen?.hovered).toMatchObject({ line: 3, target: 2 });
    expect(seen?.marks?.strokes[0]).toMatchObject({ a: { x: 0, y: 1 }, b: { x: 1, y: 1 } });
    // A line not offered draws nothing.
    await hover(segment(1));
    expect(seen?.hovered).toBeNull();
    expect(seen?.pending).toBeNull();
  });

  it('offers nothing once the target is clicked, or for another tool', async () => {
    // Its fold previewed: the tool's own preview draws it, and nothing is offered.
    await render({ tool: 'swivel', picks: [segment(3), segment(2)] }, reach);
    expect(seen?.offered).toBeNull();
    expect(seen?.pending).toBeNull();
    await render({ ...FOLD_TOOL_INITIAL, tool: 'rabbit-ear', picks: [segment(3)] }, reach);
    expect(seen?.offered).toBeNull();
  });
});

describe('a swivel’s reach', () => {
  it('is asked once for the line that moves on a state, the worker answering for every other line', async () => {
    const swivelReach = vi.fn(async () => ({ landings: [landing(1, 0, 0)] }));
    const session = {
      withCursor: vi.fn(async (call: (engine: unknown, at: number) => Promise<unknown>) => ({
        status: 'answered',
        value: await call({ swivelReach }, 7),
      })),
    } as unknown as FoldSessionSurface;
    let reach: FoldSwivelReachView | null = null;
    function Asker({
      tools,
    }: {
      tools: Pick<
        FoldToolState,
        'tool' | 'swivelInput' | 'swivelTarget' | 'picks' | 'vertexDirection'
      >;
    }) {
      const answer = useFoldSwivelReach(session, '1:7', index, tools, true);
      useEffect(() => {
        reach = answer;
      });
      return null;
    }
    const tools = {
      tool: 'swivel' as const,
      swivelInput: 'line' as const,
      swivelTarget: 'crease' as const,
      vertexDirection: 'valley' as const,
    };
    await act(async () => root.render(<Asker tools={{ ...tools, picks: [] }} />));
    expect(reach).toBeNull();
    await act(async () => root.render(<Asker tools={{ ...tools, picks: [segment(1)] }} />));
    for (let k = 0; k < 3; k += 1) await act(async () => {});
    expect(reach).toMatchObject({ status: 'ready' });
    expect([...(reach as FoldSwivelReachView | null)!.lines]).toEqual([1]);
    // The target clicked asks nothing again.
    await act(async () =>
      root.render(<Asker tools={{ ...tools, picks: [segment(1), segment(0)] }} />)
    );
    for (let k = 0; k < 3; k += 1) await act(async () => {});
    expect(swivelReach).toHaveBeenCalledTimes(1);
    const [state, ask] = swivelReach.mock.calls[0] as unknown as [
      number,
      { line: { id: number }; targets: unknown[] },
    ];
    expect(state).toBe(7);
    expect(ask.line.id).toBe(1);
    // The square's three other raw edges.
    expect(ask.targets).toHaveLength(3);
    // A target named by two points: asked once both are in, of the line through them.
    const byPoints = { ...tools, swivelTarget: 'points' as const };
    await act(async () => root.render(<Asker tools={{ ...byPoints, picks: [segment(1)] }} />));
    expect(reach).toBeNull();
    const point = (x: number, y: number): FoldPick => ({
      kind: 'point',
      provenance: 'vertex',
      sheet: [x, y],
      mark: null,
      scene: { x, y },
    });
    await act(async () =>
      root.render(<Asker tools={{ ...byPoints, picks: [segment(1), point(0, 0), point(1, 1)] }} />)
    );
    for (let k = 0; k < 3; k += 1) await act(async () => {});
    expect(swivelReach).toHaveBeenCalledTimes(2);
    const [, through] = swivelReach.mock.calls[1] as unknown as [
      number,
      { targets: { through?: unknown }[] },
    ];
    expect(through.targets).toEqual([
      {
        id: -1,
        through: [
          [0, 0],
          [1, 1],
        ],
      },
    ]);
    // By its valley and mountain, nothing is asked.
    await act(async () =>
      root.render(
        <Asker tools={{ ...tools, swivelInput: 'valley-mountain', picks: [segment(1)] }} />
      )
    );
    expect(reach).toBeNull();
  });
});
