import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { OristudioCpDocumentState } from '../../engine/oristudioCpTypes';
import { createStarterOristudioCpDocument } from '../../lib/oristudioCpStarterDocument';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { TooltipProvider } from '../ui/Tooltip';
import { CreasePatternPanel } from './CreasePatternPanel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// FloatingToolbar's autoUpdate attaches one, and jsdom has none.
class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
vi.stubGlobal('ResizeObserver', ResizeObserverStub);

const saved = createStarterOristudioCpDocument();
const DOCUMENT = {
  handle: 4,
  loadSerial: 1,
  document: { ...saved, metadata: { 'oriedita:ori:canvasModel': { lineColor: 'BLUE_2' } } },
  geometry: null,
  summary: null,
  source: { format: 'cp', filename: 'Untitled.cp', path: null },
} as unknown as OristudioCpDocumentState;

let root: Root;
let container: HTMLDivElement;

const open = (oristudioCpDocument: OristudioCpDocumentState) =>
  act(() => useWorkspaceStore.setState({ oristudioCpDocument }));
const lineType = (name: string) =>
  container.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
const drawing = () =>
  ['Mountain', 'Valley', 'Edge'].filter(
    (name) => lineType(name).getAttribute('aria-pressed') === 'true'
  );

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  useWorkspaceStore.setState({ activePanelId: 'crease-pattern' });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});

it('draws in the line type its file was saved with until another is picked, whichever engine holds it', () => {
  open(DOCUMENT);
  act(() =>
    root.render(
      <TooltipProvider>
        <CreasePatternPanel />
      </TooltipProvider>
    )
  );
  expect(drawing()).toEqual(['Valley']);
  act(() => lineType('Edge').click());
  expect(drawing()).toEqual(['Edge']);
  // The one that replaces a crashed engine gives the pattern a handle of its own.
  open({ ...DOCUMENT, handle: 0 });
  expect(drawing()).toEqual(['Edge']);
  open({ ...DOCUMENT, loadSerial: 2 });
  expect(drawing()).toEqual(['Valley']);
});
