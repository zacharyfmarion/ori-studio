import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PreviewDialogFrame } from '../components/ui/PreviewDialog';
import { TooltipProvider } from '../components/ui/Tooltip';
import { createDiagram } from '../diagram/document/diagramDocument';
import type { FoldVideoStudio } from '../fold/video/foldVideo';
import type { FoldVideoServices } from '../fold/video/foldVideoServices';
import { FakeFoldClock } from '../lib/foldMotion/foldTransport.fixtures';
import { DEFAULT_DOCUMENT_PAPER_STYLE } from '../lib/paper/documentPaperStyle';
import { useFoldExportUiStore } from '../store/foldExportUiStore';
import { useWorkspaceStore } from '../store/workspaceStore';
import { byRole } from '../test/roleQueries';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const services = vi.hoisted(() => ({
  foldVideoServices: vi.fn(),
  diagramVideoServices: vi.fn(),
}));
vi.mock('../fold/video/foldVideoServices', () => services);
vi.mock('../diagram/video/diagramVideoServices', () => services);

const { DiagramVideoExportPage, FoldExportWithDiagram } = await import('./FoldExportWithDiagram');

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
  useWorkspaceStore.setState({
    workspaceTitle: 'Untitled project',
    foldSequences: [],
    foldLoadId: 3,
    diagram: { ...createDiagram(), title: 'Paper boat' },
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  useFoldExportUiStore.setState({ request: null });
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const render = (content: ReactNode) =>
  act(async () => root.render(<TooltipProvider>{content}</TooltipProvider>));
const renderDiagramVideo = () =>
  render(
    <PreviewDialogFrame title="Export diagram" icon={null} returnFocus={null}>
      <DiagramVideoExportPage active close={() => undefined} />
    </PreviewDialogFrame>
  );

describe('the video', () => {
  it('in Fold’s window is of the sequence on screen, and named after it', async () => {
    useFoldExportUiStore.getState().open({ returnFocus: null, loadId: 3 });
    await render(<FoldExportWithDiagram />);
    expect(services.foldVideoServices).toHaveBeenCalled();
    expect(services.diagramVideoServices).not.toHaveBeenCalled();
    expect(byRole(host, 'dialog', 'Export sequence').textContent).toContain('Untitled-project.mp4');
  });

  it('in the Diagram’s window is of the diagram, and named after it', async () => {
    await renderDiagramVideo();
    expect(services.diagramVideoServices).toHaveBeenCalled();
    expect(services.foldVideoServices).not.toHaveBeenCalled();
    expect(host.textContent).toContain('Paper-boat.mp4');
  });

  it('of a diagram without a title is named as its other exports are', async () => {
    useWorkspaceStore.setState({ diagram: { ...createDiagram(), title: ' ' } });
    await renderDiagramVideo();
    expect(host.textContent).toContain('Diagram.mp4');
  });
});
