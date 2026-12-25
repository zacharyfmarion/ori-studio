import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Copy view from's Apply says which entry it copied from, how the step is
 * shown, that a card lay between only when one did, that the step's spread
 * changed only when it did, and, on steps selected outside Pose, about how
 * many took the view — never the view, nor the spread, nor which steps.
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
    trackDiagramViewCopied({
      from: 'previous',
      render: 'folded_3d',
      acrossTurn: false,
      spreadChanged: false,
    });
    expect(runtime.track).toHaveBeenCalledWith('diagram view copied', {
      from: 'previous',
      render: 'folded_3d',
    });
  });

  it('marks a copy across a turn or rotate symbol', () => {
    trackDiagramViewCopied({
      from: 'step',
      render: 'folded_flat',
      acrossTurn: true,
      spreadChanged: false,
    });
    expect(runtime.track).toHaveBeenLastCalledWith('diagram view copied', {
      from: 'step',
      render: 'folded_flat',
      across_turn: true,
    });
  });

  it('marks a copy that gave the step another spread', () => {
    trackDiagramViewCopied({
      from: 'previous',
      render: 'folded_flat',
      acrossTurn: false,
      spreadChanged: true,
    });
    expect(runtime.track).toHaveBeenLastCalledWith('diagram view copied', {
      from: 'previous',
      render: 'folded_flat',
      spread_changed: true,
    });
  });

  it('counts the steps an Apply outside Pose gave the view, one or several, bucketed', () => {
    for (const [count, count_bucket] of [
      [17, '<=20'],
      [1, '<=1'],
    ] as const) {
      trackDiagramViewCopied({
        from: 'step',
        render: 'folded_flat',
        acrossTurn: false,
        spreadChanged: false,
        lightChanged: false,
        count,
      });
      expect(runtime.track).toHaveBeenLastCalledWith('diagram view copied', {
        from: 'step',
        render: 'folded_flat',
        count_bucket,
      });
    }
  });
});
