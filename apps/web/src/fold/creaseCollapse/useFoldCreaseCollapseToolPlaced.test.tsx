import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FoldScene } from '../engine/foldEngineWire';
import type { FoldSessionSurface } from '../session/useFoldSession';
import { foldTools, useFoldTools } from '../tools/foldToolState';
import { bookScene, rollScene } from './creaseCollapse.fixtures';
import {
  useFoldCreaseCollapseTool,
  type FoldCreaseCollapseTool,
} from './useFoldCreaseCollapseTool';

/**
 * A Collapse folded short of flat previews in 3D
 * (`implementation-plans/fold-collapse-fold-angles.md`): the folded pane
 * shows the plane's paper, which Collapse's pieces are not read on, and the
 * crease pattern goes on setting creases.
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

let found: FoldCreaseCollapseTool | null = null;
function Probe({ shown, placed }: { shown: FoldScene | null; placed: boolean }) {
  const tools = useFoldTools((state) => state);
  const collapse = useFoldCreaseCollapseTool(session, tools, shown, placed);
  useEffect(() => {
    found = collapse;
  });
  return null;
}

let root: Root;
const render = (shown: FoldScene | null, placed: boolean) => {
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
    const collapse = render(parent, false);
    expect(collapse.foldedIndexed).toBe(true);
    expect(collapse.index!.shown).toBe(parent);
    // The book's fold where the folded pane draws it: its edge, at x = 1/2.
    const hit = collapse.hitTest('folded', { x: 0.5, y: 0.5 }, RADII, false);
    expect(hit.collapse?.piece).toBe(0);
  });

  it('goes on setting creases on the crease pattern, read through the step’s own paper, and picks nothing on the folded pane', () => {
    // The last flat picture may still be up while the 3D one is put on the pane: it is not read.
    const collapse = render(rollScene(), true);
    expect(collapse.foldedIndexed).toBe(false);
    expect(collapse.index!.shown).toBe(parent);
    const crease = collapse.hitTest('crease-pattern', { x: 0.5, y: 0.5 }, RADII, false);
    expect(crease.pick).not.toBeNull();
    expect(crease.collapse?.piece).toBe(0);
    expect(collapse.hitTest('folded', { x: 0.5, y: 0.5 }, RADII, false)).toEqual({
      pane: 'folded',
      at: { x: 0.5, y: 0.5 },
      pick: null,
    });
    // Nothing on the 3D pane's picture yet: the plane's paper is another stage's (D8).
    expect(render(null, true).index!.shown).toBe(parent);
  });

  it('holds still the paper under the Hold still pin on the crease pattern, no piece lit to say which', () => {
    foldTools().setCollapsePinning(true);
    const collapse = render(null, true);
    expect(collapse.hitTest('crease-pattern', { x: 0.25, y: 0.5 }, RADII, false)).toEqual({
      pane: 'crease-pattern',
      at: { x: 0.25, y: 0.5 },
      pick: null,
      collapseHold: { sheet: [0.25, 0.5], piece: null },
    });
    // Off the paper, nothing; on the folded pane, nothing.
    expect(
      collapse.hitTest('crease-pattern', { x: 1.5, y: 0.5 }, RADII, false).collapseHold
    ).toBeUndefined();
    expect(
      collapse.hitTest('folded', { x: 0.25, y: 0.5 }, RADII, false).collapseHold
    ).toBeUndefined();
    expect(collapse.held).toBeNull();
  });
});
