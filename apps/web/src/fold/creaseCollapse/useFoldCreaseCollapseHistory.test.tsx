import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runToolHistory, toolHistoryAnswer } from '../../workspaces/toolHistory';
import { FOLD_TOOL_INITIAL, foldTools, type FoldTools } from '../tools/foldToolState';
import { useFoldCreaseCollapseHistory } from './useFoldCreaseCollapseHistory';

function Host({ tools }: { tools: FoldTools }) {
  useFoldCreaseCollapseHistory(tools);
  return null;
}

const PICK = { a: [0, 0.5], b: [1, 0.5], to: 'valley', was: 'open', letter: 'valley' } as const;
const USE = { throughAll: false, folded: true, creasePattern: false };

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  foldTools().store.setState(FOLD_TOOL_INITIAL, true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<Host tools={foldTools()} />));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  foldTools().store.setState(FOLD_TOOL_INITIAL, true);
});

describe('Collapse’s own Undo and Redo', () => {
  it('lets Redo reach the document again once the document’s Undo has stepped past Collapse’s first edit', () => {
    const tools = foldTools();
    act(() => {
      tools.selectTool('collapse');
      tools.editCollapse({ picks: [PICK], lines: [], use: USE });
    });
    // Collapse's click taken back: its own step, kept for Redo.
    expect(runToolHistory('fold', 'undo')).toBe(true);
    expect(tools.store.getState().collapsePicks).toEqual([]);
    expect(toolHistoryAnswer('fold', 'redo')).toBe('run');
    // Holding nothing and nothing to undo: the document steps back (a paper
    // style, say, the step on screen unchanged), and Collapse's Redo goes.
    expect(runToolHistory('fold', 'undo')).toBe(false);
    expect(tools.store.getState().collapseHistory.redo).toEqual([]);
    // So Redo puts back the document's change, not the click.
    expect(toolHistoryAnswer('fold', 'redo')).toBe('pass');
    expect(runToolHistory('fold', 'redo')).toBe(false);
    expect(tools.store.getState().collapsePicks).toEqual([]);
  });

  it('keeps its Redo while it takes the Undo itself', () => {
    const tools = foldTools();
    act(() => {
      tools.selectTool('collapse');
      tools.editCollapse({ picks: [PICK], lines: [], use: USE });
      tools.placeCollapseStart({ pane: 'folded', at: { x: 0.2, y: 0.2 } });
    });
    // The start first, then the click: both Collapse's.
    expect(runToolHistory('fold', 'undo')).toBe(true);
    expect(runToolHistory('fold', 'undo')).toBe(true);
    expect(tools.store.getState().collapseHistory.redo).toHaveLength(1);
    expect(runToolHistory('fold', 'redo')).toBe(true);
    expect(tools.store.getState().collapsePicks).toHaveLength(1);
  });
});
