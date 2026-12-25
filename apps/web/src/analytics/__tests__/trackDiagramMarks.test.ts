import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The events for several selected marks at once
 * (`implementation-plans/diagram-annotate-multi-select.md`) say how they were
 * selected, what was done to them, where, and how many it took, bucketed:
 * never which marks, nor the count itself.
 */

const runtime = vi.hoisted(() => ({ track: vi.fn() }));

vi.mock('../runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../runtime')>();
  return { ...actual, track: runtime.track };
});

const { trackDiagramMarksActedOn, trackDiagramMarksSelected } = await import('../trackDiagram');

beforeEach(() => {
  runtime.track.mockClear();
});

describe('trackDiagramMarksSelected', () => {
  it('sends how several marks were selected and how many, bucketed', () => {
    trackDiagramMarksSelected('box', 4);
    expect(runtime.track).toHaveBeenCalledExactlyOnceWith('diagram marks selected', {
      via: 'box',
      count_bucket: '<=5',
    });
    trackDiagramMarksSelected('all', 73);
    expect(runtime.track).toHaveBeenLastCalledWith('diagram marks selected', {
      via: 'all',
      count_bucket: '>50',
    });
  });
});

describe('trackDiagramMarksActedOn', () => {
  it('sends the verb, how many marks it took, bucketed, and where it was done', () => {
    trackDiagramMarksActedOn('delete', 2, 'keys');
    expect(runtime.track).toHaveBeenCalledExactlyOnceWith('diagram marks acted on', {
      action: 'delete',
      count_bucket: '<=2',
      via: 'keys',
    });
    trackDiagramMarksActedOn('style', 12, 'pane');
    expect(runtime.track).toHaveBeenLastCalledWith('diagram marks acted on', {
      action: 'style',
      count_bucket: '<=20',
      via: 'pane',
    });
  });
});
