import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { countMarksSelected } from './countMarksSelected';
import { EVERY_KIND } from './everyKind.fixtures';

const tracked = vi.hoisted(() => ({ trackDiagramMarksSelected: vi.fn() }));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  ...tracked,
}));

const state = () => useWorkspaceStore.getState();

beforeEach(() => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  tracked.trackDiagramMarksSelected.mockClear();
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="3" viewBox="0 0 4 3"/>';
  state().addDiagramPictures([
    { id: 'asset-1', kind: 'svg', svg, widthPx: 4, heightPx: 3, bytes: svg.length },
  ]);
  state().openDiagramStep(state().diagramSelectedStepId!, 'annotate');
  state().editDiagramAnnotations(state().diagramSelectedStepId!, 'Add', () => EVERY_KIND);
});

describe('countMarksSelected', () => {
  it('counts a set once, as it is made: not each mark added to it, nor one selected alone', () => {
    const toggle = (id: string) =>
      countMarksSelected('canvas', () => state().toggleDiagramAnnotation(id));
    toggle('label');
    expect(tracked.trackDiagramMarksSelected).not.toHaveBeenCalled();
    toggle('circle');
    toggle('star');
    expect(tracked.trackDiagramMarksSelected.mock.calls).toEqual([['canvas', 2]]);
    // Down to one and up again is another set.
    toggle('star');
    toggle('circle');
    toggle('circle');
    expect(tracked.trackDiagramMarksSelected).toHaveBeenCalledTimes(2);
  });

  it('counts every mark of the set one gesture makes, by the way it was made', () => {
    countMarksSelected('all', () => state().selectAllDiagramAnnotations());
    expect(tracked.trackDiagramMarksSelected.mock.calls).toEqual([['all', EVERY_KIND.length]]);
    countMarksSelected('box', () => state().selectDiagramAnnotations(['label', 'star']));
    expect(tracked.trackDiagramMarksSelected).toHaveBeenCalledTimes(1);
  });
});
