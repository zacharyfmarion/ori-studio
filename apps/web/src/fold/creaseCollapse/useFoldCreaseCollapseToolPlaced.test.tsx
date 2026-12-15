import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FoldScene } from '../engine/foldEngineWire';
import type { FoldSessionSurface } from '../session/useFoldSession';
import { foldTools, useFoldTools } from '../tools/foldToolState';
import { bookScene, rollScene } from './creaseCollapse.fixtures';
import {
  useFoldCreaseCollapseTool,
  type FoldCollapsePlacedView,
  type FoldCreaseCollapseTool,
} from './useFoldCreaseCollapseTool';

/**
 * A Collapse folded short of flat previews in 3D
 * (`implementation-plans/fold-collapse-fold-angles.md`): the crease pattern
 * goes on setting creases, read through the step on screen's paper, and the
 * folded pane reads the plane under the pointer once the picture settles
 * (D8) — over the real bridge in `creaseCollapsePlaced.wasm.test.ts` and
 * the canvas's flow in `collapseToolFlow.wasm.test.tsx`. Here, before it
 * settles: no map, so no plane to read.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('../../analytics', () => ({ trackFoldRefused: vi.fn() }));
/** The step on screen: the square folded like a book, the right half over the left. */
const parent = bookScene();
vi.mock('../session/useFoldSession', () => ({ useFoldStateQuery: () => parent }));
// Nothing is answered: what the panes find is the tool's own.
const session = {
  cursor: { state: { generation: 1, id: 1 } },
  withState: vi.fn(() => new Promise(() => {})),
} as unknown as FoldSessionSurface;

const RADII = { point: 0.02, line: 0.02 };
/** The 3D pane before its frame settles: no map yet, and no picture read. */
const UNSETTLED: FoldCollapsePlacedView = { map: null, scene: null };

let found: FoldCreaseCollapseTool | null = null;
function Probe({
  shown,
  placed,
}: {
  shown: FoldScene | null;
  placed: FoldCollapsePlacedView | null;
}) {
  const tools = useFoldTools((state) => state);
  const collapse = useFoldCreaseCollapseTool(session, tools, shown, placed);
  useEffect(() => {
    found = collapse;
  });
  return null;
}

let root: Root;
const render = (shown: FoldScene | null, placed: FoldCollapsePlacedView | null) => {
  act(() => root.render(<Probe shown={shown} placed={placed} />));
  return found!;
};

describe('Collapse on a 3D preview', () => {
  beforeEach(() => {
    found = null;
    foldTools().selectTool('collapse');
    root = createRoot(document.createElement('div'));
  });

  afterEach(() => {
    act(() => root.unmount());
    foldTools().selectTool('valley');
  });

  it('reads the paper shown on both panes while it lands flat', () => {
    const collapse = render(parent, null);
    expect(collapse.placed).toBeNull();
    expect(collapse.index!.shown).toBe(parent);
    // The book's fold where the folded pane draws it: its edge, at x = 1/2.
    const hit = collapse.hitTest('folded', { x: 0.5, y: 0.5 }, RADII, false);
    expect(hit.collapse?.piece).toBe(0);
  });

  it('goes on setting creases on the crease pattern, read through the step’s own paper, and reads no plane on the folded pane before one is under the pointer', () => {
    // The last flat picture may still be up while the 3D one is put on the pane: it is not read.
    const collapse = render(rollScene(), UNSETTLED);
    expect(collapse.placed).toBe(UNSETTLED);
    expect(collapse.index!.shown).toBe(parent);
    const crease = collapse.hitTest('crease-pattern', { x: 0.5, y: 0.5 }, RADII, false);
    expect(crease.pick).not.toBeNull();
    expect(crease.collapse?.piece).toBe(0);
    expect(collapse.hitTest('folded', { x: 0.5, y: 0.5 }, RADII, false)).toEqual({
      pane: 'folded',
      at: { x: 0.5, y: 0.5 },
      pick: null,
    });
    // Nothing on the 3D pane's picture yet: its pieces are read once a plane's are in.
    expect(render(null, UNSETTLED).index!.shown).toBe(parent);
  });

  it('places no end of a new line on a 3D preview’s folded pane: lines are drawn on flat paper', () => {
    foldTools().setCollapseMode('new');
    const collapse = render(null, UNSETTLED);
    expect(collapse.hitTest('crease-pattern', { x: 0.25, y: 0.5 }, RADII, true).pick).toMatchObject(
      { kind: 'free', sheet: [0.25, 0.5] }
    );
    expect(collapse.hitTest('folded', { x: 0.25, y: 0.5 }, RADII, true).pick).toBeNull();
    foldTools().setCollapseMode('existing');
  });

  it('holds still the paper under the Hold still pin on the crease pattern before the picture settles, no piece lit to say which', () => {
    foldTools().setCollapsePinning(true);
    const collapse = render(null, UNSETTLED);
    expect(collapse.hitTest('crease-pattern', { x: 0.25, y: 0.5 }, RADII, false)).toEqual({
      pane: 'crease-pattern',
      at: { x: 0.25, y: 0.5 },
      pick: null,
      collapseHold: { sheet: [0.25, 0.5], piece: null },
    });
    // Off the paper, nothing; on the folded pane, no plane to read yet.
    expect(
      collapse.hitTest('crease-pattern', { x: 1.5, y: 0.5 }, RADII, false).collapseHold
    ).toBeUndefined();
    expect(
      collapse.hitTest('folded', { x: 0.25, y: 0.5 }, RADII, false).collapseHold
    ).toBeUndefined();
    expect(collapse.held).toBeNull();
    expect(collapse.heldPlaced).toBeNull();
  });
});
