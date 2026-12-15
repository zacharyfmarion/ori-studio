import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useWorkspaceStore } from '../../store/workspaceStore';
import { useSettingsStore } from '../../store/settingsStore';
import { emptyOristudioCpSelection } from '../../lib/creasePatternViewport';
import { createStarterOristudioCpDocument } from '../../lib/oristudioCpStarterDocument';
import { cpActionByOperation } from '../../lib/oristudioCpActions';
import type {
  OristudioCpCommandPayload,
  OristudioCpDocumentState,
} from '../../engine/oristudioCpTypes';
import type { CreasePatternWebglCanvasProps } from '../../cp-workspace/CreasePatternWebglCanvas';
import { TooltipProvider } from '../ui/Tooltip';
import { CreasePatternPanel } from './CreasePatternPanel';

/**
 * Erase boxes, through the panel, while the View pane hides aux lines. The
 * kernel finds what a box holds, so the panel has to tell it to leave aux lines
 * alone, and two handlers carry a box there: the Eraser tool's commit and a
 * right-drag in any tool. A click needs no such word; the canvas never picks a
 * hidden aux line for one (`CreasePatternWebglCanvas.press.test.tsx`).
 *
 * The canvas is stubbed, as in `regionToolCommit.test.tsx`: jsdom has no WebGL,
 * and what is under test is what the panel sends.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
vi.stubGlobal('ResizeObserver', ResizeObserverStub);

const canvasProbe: { props: CreasePatternWebglCanvasProps | null } = { props: null };

vi.mock('../../cp-workspace/CreasePatternWebglCanvas', () => ({
  CreasePatternWebglCanvas: (props: CreasePatternWebglCanvasProps) => {
    canvasProbe.props = props;
    return <div data-testid="canvas-stub" />;
  },
}));

const DOCUMENT = {
  handle: 4,
  loadSerial: 1,
  document: createStarterOristudioCpDocument(),
  geometry: null,
  summary: null,
  source: { format: 'cp', filename: 'Untitled.cp', path: null },
} as unknown as OristudioCpDocumentState;

const CORNERS = [
  { x: 0.1, y: 0.2 },
  { x: 0.1, y: 0.5 },
  { x: 0.7, y: 0.5 },
  { x: 0.7, y: 0.2 },
];

let root: Root | null = null;
let container: HTMLDivElement | null = null;
let executed: Array<{ operation: string; payload: OristudioCpCommandPayload }> = [];

async function mountWithEraser(): Promise<void> {
  executed = [];
  canvasProbe.props = null;
  useWorkspaceStore.setState({
    activePanelId: 'crease-pattern',
    oristudioCpDocument: DOCUMENT,
    oristudioCpAnnotations: [],
    oristudioCpSelection: emptyOristudioCpSelection(),
    oristudioCpActiveToolId: cpActionByOperation('LineSegmentDelete')?.id,
    executeOristudioCpCommand: vi.fn(
      async (operation: string, payload: OristudioCpCommandPayload = {}) => {
        executed.push({ operation, payload });
        return true;
      }
    ),
    previewOristudioCpCommand: vi.fn(async () => null),
  });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root?.render(
      <TooltipProvider>
        <CreasePatternPanel />
      </TooltipProvider>
    )
  );
  await act(async () => {});
}

/** Both boxes, as the canvas hands them over: the Eraser tool's, then a right-drag. */
async function eraseBothBoxes(): Promise<void> {
  expect(canvasProbe.props).not.toBeNull();
  await act(async () => canvasProbe.props?.onToolCommit?.({ points: CORNERS }));
  await act(async () => canvasProbe.props?.onEraseBox(CORNERS));
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  useSettingsStore.setState({ cpAuxLinesVisible: true });
});

describe('erase boxes and hidden aux lines', () => {
  it('ask the kernel to leave aux lines alone while they are hidden', async () => {
    useSettingsStore.setState({ cpAuxLinesVisible: false });
    await mountWithEraser();
    await eraseBothBoxes();
    expect(executed.map(({ operation }) => operation)).toEqual([
      'LineSegmentDelete',
      'LineSegmentDelete',
    ]);
    expect(executed.map(({ payload }) => payload.skip_auxiliary)).toEqual([true, true]);
  });

  it('leave the kernel its usual eraser while aux lines show', async () => {
    await mountWithEraser();
    await eraseBothBoxes();
    expect(executed).toHaveLength(2);
    expect(executed.every(({ payload }) => !('skip_auxiliary' in payload))).toBe(true);
  });
});
