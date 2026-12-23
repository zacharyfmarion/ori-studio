import { act, StrictMode, useImperativeHandle } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyOristudioCpSelection } from '../../lib/creasePatternViewport';
import { cpActionByOperation } from '../../lib/oristudioCpActions';
import {
  MOUNTAIN,
  patternOpen,
  preview,
  toolInHand,
  VALLEY,
  type Hand,
} from './canvasInput.testSupport';
import type { CpEditingSession, CpSessionCanvasProps } from './useCpEditingSession';

/**
 * Escape on a screen that has to know whether it did anything, as a dialog that
 * closes on the one that did not. What each step does in Edit is
 * `cpToolSession.test.tsx`'s.
 */

let hand: Hand;
const session = () => hand.session;
const cancel = () => {
  let did: boolean | undefined;
  act(() => void (did = session().cancel()));
  return did;
};
const inHand = () => session().tool.toolState.activeOperationId;
const select = (lines: number[]) =>
  act(() => hand.editor.setState({ selection: { ...emptyOristudioCpSelection(), lines } }));

beforeEach(() => {
  hand = toolInHand();
  vi.mocked(hand.editor.clearSelection).mockImplementation(() =>
    hand.editor.setState({ selection: emptyOristudioCpSelection() })
  );
});
afterEach(() => hand.letGo());

describe('Escape says it did something', () => {
  it('once for the hand, the selection and the tool each, then no more', async () => {
    await hand.pick('DrawCreaseFree');
    select([MOUNTAIN]);
    act(() => session().togglePanTool());
    expect(session().input.canvas.panToolActive).toBe(true);

    expect(cancel()).toBe(true);
    expect(session().input.canvas.panToolActive).toBe(false);
    expect(hand.editor.clearSelection).not.toHaveBeenCalled();

    expect(cancel()).toBe(true);
    expect(hand.editor.getState().selection.lines).toEqual([]);
    expect(inHand()).toBe('DrawCreaseFree');

    expect(cancel()).toBe(true);
    expect(inHand()).toBe('CreaseSelect');

    expect(cancel()).toBe(false);
    expect(cancel()).toBe(false);
    expect(inHand()).toBe('CreaseSelect');
  });

  it('for the selection and nothing after it, with Box Select in hand', () => {
    select([MOUNTAIN, VALLEY]);
    expect(cancel()).toBe(true);
    expect(cancel()).toBe(false);
  });

  it('for a gesture half done, before the selection', async () => {
    await hand.pick('ParallelDraw');
    select([MOUNTAIN]);
    act(() => session().input.canvas.onToolPickProgress(1));
    expect(cancel()).toBe(true);
    expect(inHand()).toBe('CreaseSelect');
    expect(hand.editor.getState().selection.lines).toEqual([MOUNTAIN]);
  });

  it('for fold angles waiting for an answer, and keeps the tool', async () => {
    vi.mocked(hand.editor.previewCommand).mockResolvedValue(preview({ candidate_count: 2 }));
    await hand.pick('VertexSolveFoldAngles');
    await act(async () => session().input.canvas.onToolCommit({ lineIds: [MOUNTAIN, VALLEY, 1] }));
    expect(session().input.proposal.option).not.toBeNull();
    expect(cancel()).toBe(true);
    expect(session().input.proposal.option).toBeNull();
    expect(inHand()).toBe('VertexSolveFoldAngles');
  });

  it('never with nothing open', () => {
    act(() => hand.editor.setState({ document: null }));
    select([MOUNTAIN]);
    expect(cancel()).toBe(false);
    expect(hand.editor.clearSelection).not.toHaveBeenCalled();
  });
});

describe('Escape on the canvas', () => {
  it('is the canvas’s own, and answers for it', () => {
    expect(session().cancelOnCanvas()).toBe(false);
    const ref = session().input.canvas.cancelInputRef as { current: (() => boolean) | null };
    const drop = vi.fn(() => true);
    ref.current = drop;
    expect(session().cancelOnCanvas()).toBe(true);
    drop.mockReturnValue(false);
    expect(session().cancelOnCanvas()).toBe(false);
    expect(drop).toHaveBeenCalledTimes(2);
  });

  it('is asked for by another file and by nothing else, not even a screen drawn twice', () => {
    const drop = vi.fn(() => true);
    hand.letGo();
    const Canvas = ({ cancelInputRef }: Pick<CpSessionCanvasProps, 'cancelInputRef'>) => {
      useImperativeHandle(cancelInputRef, () => drop, []);
      return null;
    };
    const screen = ({ input }: CpEditingSession) => (
      <Canvas cancelInputRef={input.canvas.cancelInputRef} />
    );
    hand = toolInHand({}, {}, screen, StrictMode);
    act(() => hand.editor.setState({ document: { ...patternOpen() } }));
    expect(drop).not.toHaveBeenCalled();
    act(() => hand.editor.setState({ document: patternOpen(2) }));
    expect(drop).toHaveBeenCalledTimes(1);
  });
});

describe('a tool picked by a button or a key', () => {
  it('puts the hand away', async () => {
    act(() => session().togglePanTool());
    await act(async () => session().pickTool(cpActionByOperation('DrawCreaseFree')!));
    expect(session().panToolActive).toBe(false);
    expect(inHand()).toBe('DrawCreaseFree');
  });
});
