import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDiagram } from '../diagram/document/diagramDocument';
import type { FoldVideoStudio } from '../fold/video/foldVideo';
import type { FoldVideoServices } from '../fold/video/foldVideoServices';
import { useFoldVideoUiStore } from '../fold/video/foldVideoUiStore';
import { FakeFoldClock } from '../lib/foldMotion/foldTransport.fixtures';
import { DEFAULT_DOCUMENT_PAPER_STYLE } from '../lib/paper/documentPaperStyle';
import { useWorkspaceStore } from '../store/workspaceStore';
import { byRole, queryByRole } from '../test/roleQueries';
import { TooltipProvider } from '../components/ui/Tooltip';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const services = vi.hoisted(() => ({
  foldVideoServices: vi.fn(),
  diagramVideoServices: vi.fn(),
}));
vi.mock('../fold/video/foldVideoServices', () => services);
vi.mock('../diagram/video/diagramVideoServices', () => services);

const { FoldVideoExportWithDiagram } = await import('./FoldVideoExportWithDiagram');

/** One step, read at once, and no pictures of it. */
const standIns = (): FoldVideoServices => ({
  startStudio: () => ({
    studio: { canRecord: async () => true, draw: async () => null } as unknown as FoldVideoStudio,
    end: () => undefined,
  }),
  read: async ({ onOpen, onStep }) => {
    onOpen({
      script: { steps: [{ number: 1, folds: [] }] },
      style: DEFAULT_DOCUMENT_PAPER_STYLE,
      shown: 0,
      posed: true,
      draws: true,
    });
    onStep(0, { folds: [], cut: null });
  },
  readDrawings: async ({ onStep }) => onStep(0, false),
  fileService: () => {
    throw new Error('Nothing is saved here.');
  },
  clock: new FakeFoldClock(),
});

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  for (const made of Object.values(services)) made.mockReset().mockImplementation(standIns);
  useFoldVideoUiStore.setState({ request: null });
  useWorkspaceStore.setState({
    workspaceTitle: 'Untitled project',
    foldSequences: [],
    foldLoadId: 3,
    diagram: { ...createDiagram(), title: 'Paper boat' },
    diagramLoadId: 4,
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function open(source: 'fold' | 'diagram', loadId: number): Promise<void> {
  act(() => useFoldVideoUiStore.getState().open(null, loadId, source));
  const request = useFoldVideoUiStore.getState().request!;
  await act(async () =>
    root.render(
      <TooltipProvider>
        <FoldVideoExportWithDiagram request={request} />
      </TooltipProvider>
    )
  );
}
const isOpen = () => queryByRole(document, 'dialog', 'Export video') !== null;

describe('the video’s window', () => {
  it('reads and names the sequence it is of, and goes with it', async () => {
    await open('fold', 3);
    expect(services.foldVideoServices).toHaveBeenCalled();
    expect(services.diagramVideoServices).not.toHaveBeenCalled();
    expect(host.textContent).toContain('Untitled-project.mp4');
    act(() => useWorkspaceStore.setState({ diagramLoadId: 5 }));
    expect(isOpen()).toBe(true);
    act(() => useWorkspaceStore.setState({ foldLoadId: 5 }));
    expect(isOpen()).toBe(false);
    expect(useFoldVideoUiStore.getState().request).toBeNull();
  });

  it.each([{ diagramLoadId: 5 }, { diagram: null }])(
    'reads and names the diagram it is of, and goes with it: %o',
    async (gone) => {
      await open('diagram', 4);
      expect(services.diagramVideoServices).toHaveBeenCalled();
      expect(services.foldVideoServices).not.toHaveBeenCalled();
      expect(host.textContent).toContain('Paper-boat.mp4');
      act(() => useWorkspaceStore.setState({ foldLoadId: 5 }));
      expect(isOpen()).toBe(true);
      act(() => useWorkspaceStore.setState(gone));
      expect(isOpen()).toBe(false);
      expect(useFoldVideoUiStore.getState().request).toBeNull();
    }
  );

  it('names a video of a diagram without a title as its other exports do', async () => {
    useWorkspaceStore.setState({ diagram: { ...createDiagram(), title: ' ' } });
    await open('diagram', 4);
    expect(byRole(document, 'dialog', 'Export video').textContent).toContain('Diagram.mp4');
  });
});
