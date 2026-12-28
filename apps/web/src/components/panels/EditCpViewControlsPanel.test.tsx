import { act, type FC, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OristudioCpDocumentState } from '../../engine/oristudioCpTypes';
import { createStarterOristudioCpDocument } from '../../lib/oristudioCpStarterDocument';
import { useLayoutStore } from '../../store/layoutStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { WorkspaceViewDrawer } from '../WorkspaceViewDrawer';
import { panelComponents } from './PanelComponents';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  useLayoutStore.setState(useLayoutStore.getInitialState(), true);
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});

/** `part` with a pattern open in Edit. */
function show(part: ReactElement) {
  useLayoutStore.setState({ activeWorkspace: 'edit' });
  useWorkspaceStore.setState({
    oristudioCpDocument: {
      handle: 1,
      document: createStarterOristudioCpDocument(),
    } as OristudioCpDocumentState,
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(part));
}

const button = (name: string) =>
  document.querySelector<HTMLElement>(`button[aria-label="${name}"]`);

function expectEditsGridSwitch() {
  act(() => button('Grid')!.click());
  expect(useWorkspaceStore.getState().oristudioCpViewport.gridVisible).toBe(false);
}

/** The pane mounts away from the canvas, so neither place gets Edit's controller from the panel. */
describe("Edit's View pane", () => {
  it("changes Edit's view from the dock", () => {
    const Panel = panelComponents['cp-view-controls'] as FC;
    show(<Panel />);
    expectEditsGridSwitch();
  });

  it("changes Edit's view from the drawer, on touch", () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('pointer: coarse'),
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    show(<WorkspaceViewDrawer />);
    act(() => host.querySelector<HTMLElement>('button[aria-haspopup="dialog"]')!.click());
    expectEditsGridSwitch();
  });
});
