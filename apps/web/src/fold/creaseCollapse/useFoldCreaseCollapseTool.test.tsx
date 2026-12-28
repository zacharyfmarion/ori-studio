import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SheetPoint } from '../document/foldSequenceDocument';
import type { FoldCollapseFinding } from '../engine/foldEngineIoWire';
import type { FoldScene } from '../engine/foldEngineWire';
import type { FoldSessionSurface } from '../session/useFoldSession';
import { createFoldTools, type FoldToolState } from '../tools/foldToolState';
import type { FoldCollapsePieceIndex } from './creaseCollapsePieces';
import type { FoldCollapsePick } from './creaseCollapsePicks';
import {
  useFoldCreaseCollapseMarks,
  type FoldCreaseCollapseMarks,
} from './useFoldCreaseCollapseMarks';
import { CREASE_COLLAPSE_DELAY_MS, useFoldCreaseCollapseTool } from './useFoldCreaseCollapseTool';

/**
 * Collapse's marks are drawn into the folded pane's picture, which the 3D
 * pane keeps by identity while it renders (`useFoldPlacedPane`): marks
 * rebuilt on every render looped the Fold canvas ("Too many re-renders") the
 * moment a crease was set.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('../../analytics', () => ({ trackFoldRefused: vi.fn() }));
const scene = { faces: [] } as unknown as FoldScene;
vi.mock('../session/useFoldSession', () => ({ useFoldStateQuery: () => scene }));
const index = {
  pieces: [
    {
      sheet: [
        [0, 0],
        [0.5, 0.5],
      ],
    },
  ],
  images: [],
  imagesOf: [[]],
  creasePattern: null,
  folded: null,
} as unknown as FoldCollapsePieceIndex;
vi.mock('./creaseCollapsePieces', () => ({
  collapsePieceIndex: () => index,
  collapsePieceAt: () => null,
}));

const pick: FoldCollapsePick = {
  a: [0, 0],
  b: [0.5, 0.5],
  to: 'valley',
  was: 'open',
  letter: 'valley',
};
/** The vertex Edit's foldability check marks, as the bridge sends it: without its sentence. */
const marksMaekawa = {
  id: 'CheckCamv-1',
  kind: 'CheckCamv',
  severity: 'error',
  point: { x: 0.5, y: 0.5 },
  rule: 'Maekawa',
  violation_color: 'Equal',
};
const notFlat = {
  status: 'refused',
  refusal: {
    code: 'collapse_not_flat_at_vertex',
    rule: 'maekawa',
    point: [0.5, 0.5],
    findings: [marksMaekawa],
  },
};
const session = {
  cursor: { state: { generation: 1, id: 1 } },
  withState: vi.fn(() => Promise.resolve({ status: 'answered', value: notFlat })),
} as unknown as FoldSessionSurface;

const renders: {
  marks: FoldCreaseCollapseMarks;
  findings: readonly FoldCollapseFinding[];
  marked: readonly SheetPoint[];
}[] = [];

function Probe({ tools }: { tools: FoldToolState }) {
  const collapse = useFoldCreaseCollapseTool(session, tools, scene);
  const marks = useFoldCreaseCollapseMarks(collapse, scene, null);
  useEffect(() => {
    renders.push({ marks, findings: collapse?.findings ?? [], marked: collapse?.marked ?? [] });
  });
  return null;
}

let host: HTMLDivElement;
let root: Root;
let tools: FoldToolState;

const render = () => act(() => root.render(<Probe tools={tools} />));

describe('useFoldCreaseCollapseTool', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    renders.length = 0;
    const store = createFoldTools();
    store.selectTool('collapse');
    store.setCollapsePicks([pick]);
    tools = store.store.getState();
    host = document.createElement('div');
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
  });

  it('keeps its marks between renders while the creases set wait for an answer', () => {
    render();
    render();
    const [before, after] = renders.slice(-2);
    expect(after!.marks.pending).not.toBeNull();
    expect(after!.marks).toBe(before!.marks);
  });

  it('keeps its marks between renders once the creases set are refused', async () => {
    render();
    await act(() => vi.advanceTimersByTimeAsync(CREASE_COLLAPSE_DELAY_MS));
    render();
    const [before, after] = renders.slice(-2);
    // The vertex as Edit's check marks it, and no dot beside it.
    expect(after!.findings).toEqual([marksMaekawa]);
    expect(after!.findings).toBe(before!.findings);
    expect(after!.marked).toEqual([]);
    expect(after!.marked).toBe(before!.marked);
    expect(after!.marks).toBe(before!.marks);
  });
});
