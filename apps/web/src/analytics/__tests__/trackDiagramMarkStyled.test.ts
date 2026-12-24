import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A mark's own option changed in the Layers pane (Revision 3) says the mark's
 * kind, which option and what it became, by name: never where the mark is.
 */

const runtime = vi.hoisted(() => ({ track: vi.fn() }));

vi.mock('../runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../runtime')>();
  return { ...actual, track: runtime.track };
});

const { trackDiagramMarkStyled } = await import('../trackDiagram');

beforeEach(() => {
  runtime.track.mockClear();
});

describe('trackDiagramMarkStyled', () => {
  it('sends the mark, the option and the value, and nothing else', () => {
    trackDiagramMarkStyled('divisions', 'short_dividers', 'on');
    expect(runtime.track).toHaveBeenCalledWith('diagram mark styled', {
      mark: 'divisions',
      option: 'short_dividers',
      value: 'on',
    });
    trackDiagramMarkStyled('divisions', 'short_dividers', 'off');
    expect(runtime.track).toHaveBeenLastCalledWith('diagram mark styled', {
      mark: 'divisions',
      option: 'short_dividers',
      value: 'off',
    });
  });

  it("says an arrow's constant head switched, by the arrow's kind", () => {
    trackDiagramMarkStyled('valley_arrow', 'constant_head', 'off');
    expect(runtime.track).toHaveBeenLastCalledWith('diagram mark styled', {
      mark: 'valley_arrow',
      option: 'constant_head',
      value: 'off',
    });
  });

  it("says a push arrow's shape changed", () => {
    trackDiagramMarkStyled('push_arrow', 'shape', 'fishtail');
    expect(runtime.track).toHaveBeenLastCalledWith('diagram mark styled', {
      mark: 'push_arrow',
      option: 'shape',
      value: 'fishtail',
    });
  });

  it("says how a fold arrow's stretches behind a flap are drawn", () => {
    trackDiagramMarkStyled('mountain_arrow', 'behind_look', 'hidden');
    expect(runtime.track).toHaveBeenLastCalledWith('diagram mark styled', {
      mark: 'mountain_arrow',
      option: 'behind_look',
      value: 'hidden',
    });
    trackDiagramMarkStyled('fold_unfold_arrow', 'behind_look', 'dotted');
    expect(runtime.track).toHaveBeenLastCalledWith('diagram mark styled', {
      mark: 'fold_unfold_arrow',
      option: 'behind_look',
      value: 'dotted',
    });
  });
});
