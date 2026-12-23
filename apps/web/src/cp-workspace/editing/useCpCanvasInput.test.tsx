import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OristudioCpCommandPreview } from '../../engine/oristudioCpTypes';
import { emptyOristudioCpSelection } from '../../lib/creasePatternViewport';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { ToolCommit } from '../tools/types';
import {
  crease,
  MOUNTAIN,
  patternOpen,
  preview,
  toolInHand,
  VALLEY,
  type Hand,
} from './canvasInput.testSupport';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const A = { x: -100, y: -50 };
const B = { x: 50, y: 25 };
const CANDIDATE = crease(A, B, 'Red1');

let hand: Hand;
const releaseCanvasObjects = vi.fn();
const commitWebSide = vi.fn();

beforeEach(() => {
  localStorage.clear();
  releaseCanvasObjects.mockClear();
  commitWebSide.mockClear();
  hand = toolInHand({}, { releaseCanvasObjects, commitWebSide });
});

afterEach(() => {
  hand.letGo();
  localStorage.clear();
});

const commit = (committed: ToolCommit) =>
  act(async () => hand.input.canvas.onToolCommit?.(committed));
const moveTo = (...points: (typeof A)[]) =>
  act(async () => hand.input.canvas.onToolPreviewInput?.(points, []));
const answer = (given: Partial<OristudioCpCommandPreview>) =>
  vi.mocked(hand.editor.previewCommand).mockResolvedValue(preview(given));
const select = (...lines: number[]) =>
  act(() => hand.editor.setState({ selection: { ...emptyOristudioCpSelection(), lines } }));
const click = (id: number, shift = false) =>
  act(async () => hand.input.canvas.onSelect?.({ kind: 'line', id }, shift));

describe('a commit', () => {
  it('runs on the pattern of the editor it is under, and the tool starts over', async () => {
    const edit = useWorkspaceStore.getState();
    await hand.pick('PerpendicularDraw');
    act(() => hand.input.canvas.onToolPickProgress?.(1));
    expect(hand.tool.toolState.stepIndex).toBe(1);
    await commit({ points: [A, B] });
    expect(hand.editor.runCommand).toHaveBeenCalledExactlyOnceWith(
      'PerpendicularDraw',
      expect.objectContaining({ points: [A, B], line_color: 'Red1' })
    );
    expect(hand.tool.toolState.stepIndex).toBe(0);
    expect(hand.tool.activeCommand?.operationId).toBe('PerpendicularDraw');
    expect(useWorkspaceStore.getState()).toBe(edit);
  });

  it('with nothing in it does nothing', async () => {
    await hand.pick('DrawCreaseFree');
    await commit({ points: [] });
    expect(hand.editor.runCommand).not.toHaveBeenCalled();
  });

  it('of a box replaces the selection, and with Shift adds to it', async () => {
    await hand.pick('CreaseSelect');
    await commit({ points: [A, B] });
    await commit({ points: [A, B], additive: true });
    const replaces = vi
      .mocked(hand.editor.runCommand)
      .mock.calls.map(([, payload]) => payload?.replace_selection);
    expect(replaces).toEqual([true, false]);
  });

  it('that makes no crease goes to the screen, not to the kernel', async () => {
    await hand.pick('VertexPin');
    await moveTo(A);
    await commit({ points: [A] });
    expect(commitWebSide).toHaveBeenCalledExactlyOnceWith('VertexPin', [A]);
    expect(hand.editor.runCommand).not.toHaveBeenCalled();
    expect(hand.editor.previewCommand).not.toHaveBeenCalled();
  });
});

describe('a preview', () => {
  it('shows what the kernel answers, or why it has no answer', async () => {
    await hand.pick('PerpendicularDraw');
    answer({ segments: [CANDIDATE], points: [B] });
    await moveTo(A);
    expect(hand.input.canvas.toolCommandPreviewSegments).toHaveLength(1);
    expect(hand.input.canvas.toolCommandPreviewPoints).toEqual([B]);
    expect(hand.input.window.unavailable).toBeNull();
    answer({ unavailable: 'no-such-crease' });
    await moveTo(B);
    expect(hand.input.canvas.toolCommandPreviewSegments).toEqual([]);
    expect(hand.input.window.unavailable).toBe('no-such-crease');
  });

  it('ignores an answer the pointer has left behind', async () => {
    await hand.pick('PerpendicularDraw');
    let answerFirst!: (given: OristudioCpCommandPreview) => void;
    vi.mocked(hand.editor.previewCommand).mockReturnValueOnce(
      new Promise((resolve) => (answerFirst = resolve))
    );
    await moveTo(A);
    answer({ points: [B] });
    await moveTo(B);
    await act(async () => answerFirst(preview({ points: [A] })));
    expect(hand.input.canvas.toolCommandPreviewPoints).toEqual([B]);
  });

  it('does not follow the tool to another pattern', async () => {
    await hand.pick('PerpendicularDraw');
    answer({ segments: [CANDIDATE] });
    await moveTo(A);
    expect(hand.input.canvas.toolCommandPreviewSegments).toHaveLength(1);
    act(() => hand.editor.setState({ document: patternOpen(2) }));
    expect(hand.tool.activeCommand?.operationId).toBe('PerpendicularDraw');
    expect(hand.input.canvas.toolCommandPreviewSegments).toEqual([]);
  });
});

describe('a click', () => {
  it('on a crease selects it in this editor, and lets go of what lies on the canvas', async () => {
    await click(MOUNTAIN, true);
    expect(hand.editor.toggleLine).toHaveBeenCalledExactlyOnceWith(MOUNTAIN, true);
    expect(releaseCanvasObjects).toHaveBeenCalledOnce();
  });

  it('on nothing clears the selection, unless Shift is held', () => {
    vi.mocked(hand.editor.clearSelection).mockClear();
    act(() => hand.input.canvas.onSelect?.(null, true));
    expect(hand.editor.clearSelection).not.toHaveBeenCalled();
    act(() => hand.input.canvas.onSelect?.(null, false));
    expect(hand.editor.clearSelection).toHaveBeenCalledOnce();
  });

  it('with Box Deselect takes the crease out', async () => {
    await hand.pick('CreaseUnselect');
    await click(VALLEY);
    expect(hand.editor.unselectLine).toHaveBeenCalledExactlyOnceWith(VALLEY);
    expect(hand.editor.toggleLine).not.toHaveBeenCalled();
  });

  it('with a drawing tool selects nothing', async () => {
    await hand.pick('DrawCreaseFree');
    await click(MOUNTAIN);
    expect(hand.editor.toggleLine).not.toHaveBeenCalled();
  });
});

describe('a box with no tool’s command', () => {
  const box = { lines: [VALLEY], points: [], circles: [] };

  it('replaces the selection, and with Shift adds to it', () => {
    select(MOUNTAIN);
    act(() => hand.input.canvas.onBoxSelect?.(box, false));
    expect(hand.editor.setSelection).toHaveBeenLastCalledWith(
      expect.objectContaining({ lines: [VALLEY] })
    );
    act(() => hand.input.canvas.onBoxSelect?.(box, true));
    expect(hand.editor.setSelection).toHaveBeenLastCalledWith(
      expect.objectContaining({ lines: [MOUNTAIN, VALLEY] })
    );
  });
});

describe('Voronoi', () => {
  const place = () => act(async () => hand.input.canvas.onVoronoiSeedsChange?.([A, B]));

  it('is applied from its window, and then has no seeds', async () => {
    await hand.pick('VoronoiCreate');
    expect(hand.input.window).toMatchObject({ pendingPointCount: 0, onClearInput: undefined });
    await act(async () => hand.input.window.onApply?.());
    expect(hand.editor.runCommand).not.toHaveBeenCalled();
    await place();
    expect(hand.input.window.pendingPointCount).toBe(2);
    await act(async () => hand.input.window.onApply?.());
    expect(hand.editor.runCommand).toHaveBeenCalledExactlyOnceWith(
      'VoronoiCreate',
      expect.objectContaining({ points: [A, B] })
    );
    expect(hand.input.canvas.voronoiSeeds).toEqual([]);
  });

  it('keeps its seeds when it is refused', async () => {
    vi.mocked(hand.editor.runCommand).mockResolvedValue(false);
    await hand.pick('VoronoiCreate');
    await place();
    await act(async () => hand.input.window.onApply?.());
    expect(hand.input.canvas.voronoiSeeds).toEqual([A, B]);
  });

  it('can have its seeds cleared', async () => {
    await hand.pick('VoronoiCreate');
    await place();
    act(() => hand.input.window.onClearInput?.());
    expect(hand.input.canvas.voronoiSeeds).toEqual([]);
    expect(hand.tool.activeCommand?.operationId).toBe('VoronoiCreate');
  });
});

describe('a fold angle that waits for an answer', () => {
  const nothing = () => {
    expect(hand.input.proposal.option).toBeNull();
    expect(hand.input.canvas.toolReplacedLineIds).toEqual([]);
    expect(hand.input.canvas.toolCommandPreviewSegments).toEqual([]);
  };
  const ask = (verb: () => boolean) => {
    let did = false;
    act(() => void (did = verb()));
    return did;
  };

  const solveUndecided = async () => {
    answer({
      segments: [CANDIDATE],
      propagation_creases: [{ line_id: VALLEY, degrees: 90 }],
    });
    await hand.pick('PropagateFoldAngles');
    await commit({ points: [A] });
  };
  const solveThree = async (count = 2) => {
    answer({ segments: [CANDIDATE], candidate_count: count, candidate_is_current: true });
    await hand.pick('VertexSolveFoldAngles');
    await commit({ lineIds: [1, 2, 3] });
  };

  it('says there is nothing to answer when there is not', () => {
    const { step, accept, turnDown } = hand.input.proposal;
    expect([ask(() => step(1)), ask(accept), ask(turnDown)]).toEqual([false, false, false]);
  });

  it('stands in for the creases it would change, and runs nothing', async () => {
    await solveUndecided();
    expect(hand.input.proposal.option).not.toBeNull();
    expect(hand.input.canvas.toolReplacedLineIds).toEqual([VALLEY]);
    expect(hand.input.canvas.toolCommandPreviewSegments).toHaveLength(1);
    expect(hand.editor.runCommand).not.toHaveBeenCalled();
  });

  it('can be turned down', async () => {
    await solveUndecided();
    expect(ask(() => hand.input.proposal.turnDown())).toBe(true);
    nothing();
    await solveThree();
    expect(hand.input.canvas.toolReplacedLineIds).toEqual([1, 2, 3]);
    expect(ask(() => hand.input.proposal.turnDown())).toBe(true);
    nothing();
    expect(hand.editor.runCommand).not.toHaveBeenCalled();
  });

  it('can be accepted', async () => {
    await solveUndecided();
    await act(async () => expect(hand.input.proposal.accept()).toBe(true));
    expect(hand.editor.runCommand).toHaveBeenLastCalledWith(
      'PropagateFoldAngles',
      expect.objectContaining({ points: [A] })
    );
    await solveThree();
    await act(async () => expect(hand.input.proposal.accept()).toBe(true));
    expect(hand.editor.runCommand).toHaveBeenLastCalledWith(
      'VertexSolveFoldAngles',
      expect.objectContaining({ line_ids: [1, 2, 3], candidate_index: 0 })
    );
  });

  it('can be stepped through when there are several', async () => {
    await solveThree(1);
    expect(ask(() => hand.input.proposal.step(1))).toBe(false);
    await solveThree(2);
    await act(async () => expect(hand.input.proposal.step(1)).toBe(true));
    expect(hand.input.proposal.option?.index).toBe(1);
  });

  it('goes when the other tool is taken up', async () => {
    await solveUndecided();
    await hand.pick('VertexSolveFoldAngles');
    nothing();
  });

  it('never opens once turned down, though it answers that nothing was open', async () => {
    let solved!: (given: OristudioCpCommandPreview) => void;
    await hand.pick('VertexSolveFoldAngles');
    vi.mocked(hand.editor.previewCommand).mockReturnValueOnce(
      new Promise((resolve) => (solved = resolve))
    );
    await commit({ lineIds: [1, 2, 3] });
    expect(ask(() => hand.input.proposal.turnDown())).toBe(false);
    await act(async () => solved(preview({ candidate_count: 2, candidate_is_current: true })));
    nothing();
  });

  it('is asked for the selection by Apply', async () => {
    answer({ propagation_creases: [{ line_id: VALLEY, degrees: 90 }], segments: [CANDIDATE] });
    await hand.pick('PropagateFoldAngles');
    select(VALLEY);
    await act(async () => hand.input.window.onApply?.());
    expect(hand.editor.previewCommand).toHaveBeenLastCalledWith(
      'PropagateFoldAngles',
      expect.objectContaining({ line_ids: [VALLEY] })
    );
    expect(hand.input.proposal.option).not.toBeNull();
  });
});

it('a move of the pointer hands the canvas the same tool and the same commit', async () => {
  await hand.pick('PerpendicularDraw');
  await moveTo(A);
  const before = hand.input.canvas;
  answer({ points: [B] });
  await moveTo(B);
  const after = hand.input.canvas;
  expect(after).not.toBe(before);
  expect(after.activeToolStepKinds).toBe(before.activeToolStepKinds);
  expect(after.onToolCommit).toBe(before.onToolCommit);
  expect(after.onToolPreviewInput).toBe(before.onToolPreviewInput);
  expect(after.resolveDrawPoint).toBe(before.resolveDrawPoint);
});
