import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A mark drawn in Annotate says which mark and how it was put down, and a line
 * the Line tool drew how it was located — by name, never where it is.
 */

const runtime = vi.hoisted(() => ({ track: vi.fn() }));

vi.mock('../runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../runtime')>();
  return { ...actual, track: runtime.track };
});

const { trackDiagramAnnotationAdded } = await import('../trackDiagram');

beforeEach(() => {
  runtime.track.mockClear();
});

describe('trackDiagramAnnotationAdded', () => {
  it('sends how the Line tool located its line, beside what it lies along', () => {
    trackDiagramAnnotationAdded('valley_line', 'snapped', { covers: 'none', lineMode: 'axiom_2' });
    expect(runtime.track).toHaveBeenCalledWith('diagram annotation added', {
      mark: 'valley_line',
      snap: 'snapped',
      covers_line: 'none',
      line_mode: 'axiom_2',
    });
  });

  it('sends no line mode for a mark no Line tool drew', () => {
    trackDiagramAnnotationAdded('circle', 'off');
    expect(runtime.track).toHaveBeenLastCalledWith('diagram annotation added', {
      mark: 'circle',
      snap: 'off',
    });
  });
});
