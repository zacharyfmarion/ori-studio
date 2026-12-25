import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The fold lines' events (`implementation-plans/diagram-fold-lines-between-steps.md`)
 * say how lines came, what was switched where, and what became of them, with
 * how many bucketed: never a line, a step, nor the count itself.
 */

const runtime = vi.hoisted(() => ({ track: vi.fn() }));

vi.mock('../runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../runtime')>();
  return { ...actual, track: runtime.track };
});

const {
  trackDiagramFoldLinesAsked,
  trackDiagramFoldLinesDrawn,
  trackDiagramFoldLinesEdited,
  trackDiagramFoldLinesSwitched,
} = await import('../trackFoldLines');

beforeEach(() => {
  runtime.track.mockClear();
});

describe('the fold lines’ events', () => {
  it('say how lines were drawn, and how many, bucketed', () => {
    trackDiagramFoldLinesDrawn('import', 399);
    trackDiagramFoldLinesDrawn('pattern_editor', 2);
    expect(runtime.track.mock.calls).toEqual([
      ['diagram fold lines drawn', { via: 'import', count_bucket: '<=500' }],
      ['diagram fold lines drawn', { via: 'pattern_editor', count_bucket: '<=5' }],
    ]);
  });

  it('say what they were switched to, and where', () => {
    trackDiagramFoldLinesSwitched('on', 'card');
    trackDiagramFoldLinesSwitched('off', 'diagram');
    expect(runtime.track.mock.calls).toEqual([
      ['diagram fold lines switched', { to: 'on', via: 'card' }],
      ['diagram fold lines switched', { to: 'off', via: 'diagram' }],
    ]);
  });

  it('say what the author answered, asked whether to draw them at all', () => {
    trackDiagramFoldLinesAsked('no');
    expect(runtime.track).toHaveBeenCalledExactlyOnceWith('diagram fold lines asked', {
      answer: 'no',
    });
  });

  it('say whether an edit changed or deleted them, and how many, bucketed', () => {
    trackDiagramFoldLinesEdited('deleted', 7);
    expect(runtime.track).toHaveBeenCalledExactlyOnceWith('diagram fold lines edited', {
      edit: 'deleted',
      count_bucket: '<=10',
    });
  });
});
