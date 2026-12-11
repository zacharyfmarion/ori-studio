import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Copy view from's Apply says which entry it copied from, how the step is
 * shown, and that a card lay between only when one did — never the view.
 */

const runtime = vi.hoisted(() => ({ track: vi.fn() }));

vi.mock('../runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../runtime')>();
  return { ...actual, track: runtime.track };
});

const { trackDiagramViewCopied } = await import('../trackDiagram');

beforeEach(() => {
  runtime.track.mockClear();
});

describe('trackDiagramViewCopied', () => {
  it('sends the entry and the render, and no across_turn with no card between', () => {
    trackDiagramViewCopied({ from: 'previous', render: 'folded_3d', acrossTurn: false });
    expect(runtime.track).toHaveBeenCalledWith('diagram view copied', {
      from: 'previous',
      render: 'folded_3d',
    });
  });

  it('marks a copy across a turn or rotate symbol', () => {
    trackDiagramViewCopied({ from: 'step', render: 'folded_flat', acrossTurn: true });
    expect(runtime.track).toHaveBeenLastCalledWith('diagram view copied', {
      from: 'step',
      render: 'folded_flat',
      across_turn: true,
    });
  });
});
