// @vitest-environment jsdom
import type { DockviewApi, SerializedDockview } from 'dockview';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WORKSPACE_IDS, workspaceForPanelId } from '../workspaces/workspaces';
import {
  LAYOUT_VERSION,
  applyDefaultLayout,
  reconcileSidePanes,
  refuseDropsIntoHeaderlessGroups,
  registerActivePanelSink,
  sidePanesFor,
  useLayoutStore,
} from './layoutStore';
import { subscribeSidePaneRequests } from './sidePaneRequests';

interface MockPanel {
  id: string;
  title: string | undefined;
  group: MockGroup;
  api: { setActive: ReturnType<typeof vi.fn>; setTitle: ReturnType<typeof vi.fn> };
}

interface MockGroup {
  id: string;
  /** The real API's shape: `group.header.hidden`, set by `addGroup({ hideHeader })`. */
  header: { hidden: boolean };
}

interface MockDropEvent {
  group: MockGroup | undefined;
  position: string;
  preventDefault: ReturnType<typeof vi.fn>;
}

type MockDockviewApi = DockviewApi & {
  groupMap: Map<string, MockGroup>;
  panelMap: Map<string, MockPanel>;
  addGroup: ReturnType<typeof vi.fn>;
  addPanel: ReturnType<typeof vi.fn>;
  clear: ReturnType<typeof vi.fn>;
  fromJSON: ReturnType<typeof vi.fn>;
  getPanel: ReturnType<typeof vi.fn>;
  removePanel: ReturnType<typeof vi.fn>;
  toJSON: ReturnType<typeof vi.fn>;
  /** Fire what dockview would as a drag crosses a group, and as it drops. */
  dragOver: (event: MockDropEvent) => void;
  drop: (event: MockDropEvent) => void;
};

const initialLayoutState = useLayoutStore.getInitialState();

/** A serialized group, in the shape dockview's grid leaves carry. */
interface SerializedGroup {
  id: string;
  views: string[];
  hideHeader?: boolean;
}

function dockviewLayout(
  label = 'branch',
  panelIds: string[] = [],
  groups: SerializedGroup[] = []
): SerializedDockview {
  const allPanelIds = [...panelIds, ...groups.flatMap((group) => group.views)];
  return {
    grid: {
      root: {
        type: label,
        data: groups.map((group) => ({ type: 'leaf', data: group })),
      },
    },
    panels: Object.fromEntries(allPanelIds.map((id) => [id, { id }])),
  } as unknown as SerializedDockview;
}

function createDockviewApi(layout: SerializedDockview = dockviewLayout()) {
  const groups = new Map<string, MockGroup>();
  const panels = new Map<string, MockPanel>();
  let groupSequence = 0;
  // Dockview activates a panel as it is added, and `setActive()` moves it. The
  // real one reports the result as `api.activePanel`; modelled here because
  // reconciling against it is the point of the no-op-switch test below.
  let activePanelId: string | null = null;
  const overlayListeners: Array<(event: MockDropEvent) => void> = [];
  const dropListeners: Array<(event: MockDropEvent) => void> = [];

  function addPanel(options: {
    id: string;
    title?: string;
    inactive?: boolean;
    position?: { referenceGroup?: string | MockGroup; referencePanel?: string };
  }): MockPanel {
    const referenceGroup = options.position?.referenceGroup;
    const group =
      typeof referenceGroup === 'string'
        ? (groups.get(referenceGroup) ?? { id: referenceGroup, header: { hidden: false } })
        : (referenceGroup ?? { id: `${options.id}-group`, header: { hidden: false } });
    // A panel positioned against another *panel* lands in a new group of its
    // own, and that group is a column in the dock — registering it is what lets
    // a test see the column go when the panel is removed.
    groups.set(group.id, group);
    const panel: MockPanel = {
      id: options.id,
      title: options.title,
      group,
      api: {
        setActive: vi.fn(() => {
          activePanelId = options.id;
        }),
        setTitle: vi.fn((title: string) => {
          panel.title = title;
        }),
      },
    };
    panels.set(options.id, panel);
    // Dockview activates an added panel unless told not to — which is how a tab
    // joins a group behind its lead.
    if (!options.inactive) activePanelId = options.id;
    return panel;
  }

  const api = {
    groupMap: groups,
    panelMap: panels,
    get activePanel() {
      return activePanelId === null ? undefined : panels.get(activePanelId);
    },
    addGroup: vi.fn((options?: { id?: string; hideHeader?: boolean }) => {
      const id = options?.id ?? `group-${++groupSequence}`;
      const group: MockGroup = { id, header: { hidden: options?.hideHeader === true } };
      groups.set(id, group);
      return group;
    }),
    addPanel: vi.fn(addPanel),
    clear: vi.fn(() => {
      panels.clear();
      activePanelId = null;
    }),
    // Enough of a restore to matter: the real `fromJSON` replaces the layout with
    // whatever panel set was serialized, and that set is exactly what reconciling
    // afterwards has to answer for.
    //
    // Groups come back with their serialized ids and header state when the
    // layout carries leaves (`dockviewLayout`'s third argument); a panel the grid
    // does not place lands in a group of its own, as before.
    fromJSON: vi.fn((serialized: SerializedDockview) => {
      panels.clear();
      groups.clear();
      activePanelId = null;
      const placed = new Set<string>();
      const leaves =
        (serialized.grid.root as { data?: Array<{ data: SerializedGroup }> }).data ?? [];
      for (const leaf of leaves) {
        const group = api.addGroup({ id: leaf.data.id, hideHeader: leaf.data.hideHeader });
        for (const id of leaf.data.views) {
          addPanel({ id, position: { referenceGroup: group } });
          placed.add(id);
        }
      }
      for (const id of Object.keys(serialized.panels ?? {})) {
        if (!placed.has(id)) addPanel({ id });
      }
    }),
    getPanel: vi.fn((id: string) => panels.get(id) ?? null),
    // Dockview's own default is `removeEmptyGroup: true` (verified in
    // dockview-core's `DockviewComponent.removePanel`), which is the whole point
    // here: the emptied group goes with the panel, so the dock stops allocating
    // the column rather than holding an invisible one.
    removePanel: vi.fn((panel: MockPanel) => {
      panels.delete(panel.id);
      if (activePanelId === panel.id) activePanelId = null;
      const stillInGroup = [...panels.values()].some(
        (candidate) => candidate.group.id === panel.group.id
      );
      if (!stillInGroup) groups.delete(panel.group.id);
    }),
    toJSON: vi.fn(() => layout),
    onWillShowOverlay: vi.fn((listener: (event: MockDropEvent) => void) => {
      overlayListeners.push(listener);
    }),
    onWillDrop: vi.fn((listener: (event: MockDropEvent) => void) => {
      dropListeners.push(listener);
    }),
    dragOver: (event: MockDropEvent) => {
      for (const listener of overlayListeners) listener(event);
    },
    drop: (event: MockDropEvent) => {
      for (const listener of dropListeners) listener(event);
    },
  };
  return api as unknown as MockDockviewApi;
}

describe('layout store', () => {
  beforeEach(() => {
    localStorage.clear();
    useLayoutStore.setState(initialLayoutState, true);
    // Module-level seam, so it outlives `setState` and has to be cleared by hand.
    registerActivePanelSink(() => {});
    vi.restoreAllMocks();
  });

  it('builds the design workspace as one headerless panel', () => {
    // Every design pane moved inside it, into a dock owned by the active design
    // tab. What is left at this level does not vary with anything — which is what
    // removed the tear-down-and-rebuild that ran on every tab switch.
    const api = createDockviewApi();

    applyDefaultLayout(api);

    expect(api.addPanel).toHaveBeenCalledTimes(1);
    expect(api.addPanel.mock.calls.map(([options]) => options.id)).toEqual(['design-workspace']);
    expect(api.addGroup).toHaveBeenCalledWith({ direction: 'right', hideHeader: true });
    expect(api.panelMap.get('design-workspace')?.group.header.hidden).toBe(true);
    // The panes a design used to contribute at this level are gone from it.
    expect(api.getPanel('inspector')).toBeNull();
    expect(api.getPanel('bp-editor')).toBeNull();
  });

  it('builds focused edit and simulate workspace defaults', () => {
    const editApi = createDockviewApi();
    const simulateApi = createDockviewApi();

    applyDefaultLayout(editApi, 'edit');
    applyDefaultLayout(simulateApi, 'simulate');

    expect(editApi.addPanel.mock.calls.map(([options]) => options.id)).toEqual([
      'crease-pattern',
      'cp-view-controls',
      'cp-properties',
    ]);
    expect(editApi.addGroup).toHaveBeenCalledWith({ direction: 'right', hideHeader: true });
    expect(editApi.panelMap.get('crease-pattern')?.group.header.hidden).toBe(true);
    expect(editApi.addPanel.mock.calls[1][0]).toMatchObject({
      id: 'cp-view-controls',
      title: 'View',
      position: { referencePanel: 'crease-pattern', direction: 'right' },
      initialWidth: 260,
    });
    // Properties is a tab of the View pane's group, added behind it: one column,
    // the View pane on top, the canvas active.
    const viewGroup = editApi.panelMap.get('cp-view-controls')?.group;
    expect(editApi.addPanel.mock.calls[2][0]).toMatchObject({
      id: 'cp-properties',
      title: 'Properties',
      position: { referenceGroup: viewGroup },
      inactive: true,
    });
    expect(editApi.panelMap.get('cp-properties')?.group).toBe(viewGroup);
    expect(editApi.activePanel?.id).toBe('crease-pattern');
    expect(simulateApi.addPanel.mock.calls.map(([options]) => options.id)).toEqual([
      'simulator',
      'simulator-view-controls',
    ]);
    expect(simulateApi.addGroup).toHaveBeenCalledWith({ direction: 'right', hideHeader: true });
    expect(simulateApi.panelMap.get('simulator')?.group.header.hidden).toBe(true);
    // Options pane, mirroring the Edit workspace's view pane.
    expect(simulateApi.addPanel.mock.calls[1][0]).toMatchObject({
      id: 'simulator-view-controls',
      position: { referencePanel: 'simulator', direction: 'right' },
      initialWidth: 260,
    });
  });

  it('builds the references workspace on the simulate shape', () => {
    // Its settings are a View pane beside the panel, the way the Edit and
    // Simulate workspaces dock theirs; the panel itself is headerless.
    const api = createDockviewApi();

    applyDefaultLayout(api, 'references');

    expect(api.addPanel.mock.calls.map(([options]) => options.id)).toEqual([
      'references',
      'references-view-controls',
    ]);
    expect(api.addGroup).toHaveBeenCalledWith({ direction: 'right', hideHeader: true });
    expect(api.panelMap.get('references')?.group.header.hidden).toBe(true);
    expect(api.addPanel.mock.calls[1][0]).toMatchObject({
      id: 'references-view-controls',
      component: 'references-view-controls',
      position: { referencePanel: 'references', direction: 'right' },
      initialWidth: 260,
    });
    // The workspace's own panel stays the active one, not the pane added after it.
    expect(api.activePanel?.id).toBe('references');
  });

  it('builds the fold workspace on the diagram shape: Step beside it, Paper a tab behind Step', () => {
    const api = createDockviewApi();

    applyDefaultLayout(api, 'fold', false);

    expect(api.addPanel.mock.calls.map(([options]) => options.id)).toEqual([
      'fold',
      'fold-step',
      'fold-paper',
    ]);
    expect(api.panelMap.get('fold')?.group.header.hidden).toBe(true);
    expect(api.addPanel.mock.calls[1][0]).toMatchObject({
      id: 'fold-step',
      component: 'fold-step',
      title: 'Step',
      position: { referencePanel: 'fold', direction: 'right' },
      initialWidth: 280,
    });
    const stepGroup = api.panelMap.get('fold-step')?.group;
    expect(api.addPanel.mock.calls[2][0]).toMatchObject({
      id: 'fold-paper',
      component: 'fold-paper',
      title: 'Paper',
      position: { referenceGroup: stepGroup },
      inactive: true,
    });
    expect(api.activePanel?.id).toBe('fold');

    // Under a coarse pointer both panes are the drawer's, never docked.
    const touch = createDockviewApi();
    applyDefaultLayout(touch, 'fold', true);
    expect(touch.addPanel.mock.calls.map(([options]) => options.id)).toEqual(['fold']);
  });

  it('activates existing panels through the dockview api', () => {
    const api = createDockviewApi();
    applyDefaultLayout(api, 'edit');
    useLayoutStore.getState().setDockviewApi(api);
    useLayoutStore.setState({ activeWorkspace: 'edit' });

    useLayoutStore.getState().activatePanel('cp-view-controls');

    expect(api.panelMap.get('cp-view-controls')?.api.setActive).toHaveBeenCalledOnce();
  });

  it("finds a design pane in the active tab's own dock", () => {
    // Design panes moved one level down, so a caller naming `conditions` would
    // otherwise find nothing. Callers name a pane, not a dock — the lookup is
    // what has to know there are two.
    const workspaceApi = createDockviewApi();
    applyDefaultLayout(workspaceApi);
    const designApi = createDockviewApi();
    designApi.addPanel({ id: 'conditions', component: 'conditions', title: 'Conditions' });
    useLayoutStore.getState().setDockviewApi(workspaceApi);
    useLayoutStore.getState().setDesignPaneApi(designApi);

    useLayoutStore.getState().activatePanel('conditions');

    expect(designApi.panelMap.get('conditions')?.api.setActive).toHaveBeenCalledOnce();
  });

  it('switches workspaces when activating panels from another workspace', () => {
    const api = createDockviewApi();
    applyDefaultLayout(api);
    useLayoutStore.getState().setDockviewApi(api);

    useLayoutStore.getState().activatePanel('crease-pattern');

    expect(useLayoutStore.getState().activeWorkspace).toBe('edit');
    expect(api.clear).toHaveBeenCalledOnce();
    expect(api.addPanel.mock.calls.map(([options]) => options.id)).toEqual([
      'design-workspace',
      'crease-pattern',
      'cp-view-controls',
      'cp-properties',
    ]);
    // Once by the layout builder, once by the activation.
    expect(api.panelMap.get('crease-pattern')?.api.setActive).toHaveBeenCalledTimes(2);
  });

  it('reconciles the active panel when the workspace is already active', () => {
    // Regression: `activateWorkspace` returned early when the workspace was
    // already the active one, on the assumption that nothing could have drifted.
    // But `activePanelId` is a cache of what Dockview owns, fed only by
    // `onDidActivePanelChange` -- an event that reports *changes*. Anything that
    // writes the field behind Dockview's back (the file loaders did, to name the
    // pane before a dock exists) leaves a disagreement no event will ever
    // correct, because from Dockview's side nothing happened.
    //
    // A no-op switch is exactly the moment to re-read the dock instead.
    const reported: Array<string | null> = [];
    registerActivePanelSink((id) => reported.push(id));
    const api = createDockviewApi();
    applyDefaultLayout(api, 'edit');
    useLayoutStore.getState().setDockviewApi(api);
    useLayoutStore.setState({ activeWorkspace: 'edit' });

    useLayoutStore.getState().activateWorkspace('edit');

    expect(api.clear).not.toHaveBeenCalled();
    expect(reported).toEqual(['crease-pattern']);
  });

  it('saves and reloads versioned layouts from local storage', () => {
    const layout = dockviewLayout();
    const api = createDockviewApi(layout);
    useLayoutStore.getState().setDockviewApi(api);

    useLayoutStore.getState().saveLayout();

    expect(useLayoutStore.getState().loadLayout()).toEqual(layout);
    expect(localStorage.getItem('oristudio:layout:design')).toContain('branch');
  });

  it('rejects stale or malformed saved layouts', () => {
    // A stale version discards the saved layout and clears its keys.
    localStorage.setItem('oristudio:layout-version:design', '1');
    localStorage.setItem('oristudio:layout:design', '{"grid":true}');

    expect(useLayoutStore.getState().loadLayout()).toBeNull();
    expect(localStorage.getItem('oristudio:layout:design')).toBeNull();

    // A current version but malformed JSON falls back to null (no throw).
    localStorage.setItem('oristudio:layout-version:design', String(LAYOUT_VERSION));
    localStorage.setItem('oristudio:layout:design', '{broken');

    expect(useLayoutStore.getState().loadLayout()).toBeNull();
  });

  it('stores one layout per workspace, not one per pointer', () => {
    // This replaces "persists the same layout whatever the pointer is", which
    // asserted the serialized bytes were pointer-independent. That stopped being
    // true the moment the dock legitimately holds a different panel set on touch
    // — but the property it was really protecting still holds, and is stronger:
    // there is exactly one stored layout per workspace, and restoring it is
    // *total*. Whatever pointer captured it, either pointer can restore it and
    // end up with the arrangement it wants.
    //
    // A second, pointer-scoped bucket was the obvious alternative and is worse:
    // it cannot touch a dock that is already built, so the live flip needs
    // `reconcileSidePanes` regardless, and once that exists the extra key buys
    // nothing while doubling what `clearAllPersistedLayouts` has to know about.
    const capture = (coarse: boolean) => {
      const api = createDockviewApi(dockviewLayout(coarse ? 'touch' : 'desktop'));
      applyDefaultLayout(api, 'edit', coarse);
      useLayoutStore.getState().setDockviewApi(api);
      useLayoutStore.getState().saveLayout('edit');
      return localStorage.getItem('oristudio:layout:edit');
    };

    expect(capture(true)).toContain('touch');
    // One key, overwritten — not `oristudio:layout:edit:coarse` beside it.
    expect(capture(false)).toContain('desktop');
    expect(Object.keys(localStorage).filter((key) => key.startsWith('oristudio:layout:'))).toEqual([
      'oristudio:layout:edit',
    ]);
    expect(localStorage.getItem('oristudio:layout-version:edit')).toBe(String(LAYOUT_VERSION));

    // Restoring across the mismatch, in both directions. `fromJSON` is what the
    // real store calls; the mock cannot replay a serialized grid, so the panel
    // set each capture would have produced is built directly and reconciled.
    const restored = (captured: boolean, restoring: boolean) => {
      const api = createDockviewApi();
      applyDefaultLayout(api, 'edit', captured);
      reconcileSidePanes(api, 'edit', restoring);
      return [...api.panelMap.keys()];
    };

    expect(restored(true, false)).toEqual(['crease-pattern', 'cp-view-controls', 'cp-properties']);
    expect(restored(false, true)).toEqual(['crease-pattern']);
  });

  it('resets to the default layout and persists the replacement', () => {
    const api = createDockviewApi(dockviewLayout('reset'));
    useLayoutStore.getState().setDockviewApi(api);
    localStorage.setItem('oristudio:layout-version:design', '10');
    localStorage.setItem('oristudio:layout:design', '{"old":true}');

    useLayoutStore.getState().resetLayout();

    expect(api.clear).toHaveBeenCalledOnce();
    expect(api.addPanel).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('oristudio:layout:design')).toContain('reset');
  });
});

/**
 * On an iPad in portrait the docked View pane's 260px column, plus the tool
 * rail, leaves the canvas a sliver — and the pane's own controls ran off the
 * right edge. So on touch the pane is not docked, and `WorkspaceViewDrawer`
 * is how it is reached instead.
 */
describe('the View pane under a coarse pointer', () => {
  beforeEach(() => {
    localStorage.clear();
    useLayoutStore.setState(initialLayoutState, true);
    registerActivePanelSink(() => {});
    vi.restoreAllMocks();
  });

  it('leaves it out of the default edit, simulate and references layouts', () => {
    const editApi = createDockviewApi();
    const simulateApi = createDockviewApi();
    const referencesApi = createDockviewApi();

    applyDefaultLayout(editApi, 'edit', true);
    applyDefaultLayout(simulateApi, 'simulate', true);
    applyDefaultLayout(referencesApi, 'references', true);

    expect(editApi.addPanel.mock.calls.map(([options]) => options.id)).toEqual(['crease-pattern']);
    expect(simulateApi.addPanel.mock.calls.map(([options]) => options.id)).toEqual(['simulator']);
    expect(referencesApi.addPanel.mock.calls.map(([options]) => options.id)).toEqual([
      'references',
    ]);
    // Never mounted for a frame and then removed: the touch build simply does
    // not add it, so the pane's controls never run.
    expect(editApi.removePanel).not.toHaveBeenCalled();
    expect(simulateApi.removePanel).not.toHaveBeenCalled();
    expect(referencesApi.removePanel).not.toHaveBeenCalled();
  });

  it('gives the canvas the column back rather than hiding it', () => {
    // A restored desktop layout arrives with the pane docked. Removing it takes
    // the group with it (dockview's `removeEmptyGroup` default), which is what
    // makes this reclaim width instead of leaving an invisible column.
    const api = createDockviewApi();
    applyDefaultLayout(api, 'edit', false);
    const viewGroupId = api.panelMap.get('cp-view-controls')?.group.id;
    expect(viewGroupId).toBeDefined();
    expect(api.groupMap.has(viewGroupId as string)).toBe(true);

    reconcileSidePanes(api, 'edit', true);

    expect(api.getPanel('cp-view-controls')).toBeNull();
    expect(api.getPanel('cp-properties')).toBeNull();
    expect(api.groupMap.has(viewGroupId as string)).toBe(false);
    // The crease pattern keeps its own headerless group.
    expect([...api.panelMap.keys()]).toEqual(['crease-pattern']);
  });

  it('puts it back when the pointer becomes fine again', () => {
    // The failure that matters most: without this a convertible flipped out of
    // tablet mode is left with no View pane *and* no trigger, and nothing in the
    // app reopens a panel by id — `VIEW_PANEL_ACTIONS` does not name either View
    // pane and `FixedDockTab` hides the close button precisely because there is
    // no reopen path. The only escape would be View -> Reset Layout.
    const api = createDockviewApi();
    applyDefaultLayout(api, 'simulate', true);

    reconcileSidePanes(api, 'simulate', false);

    expect(api.addPanel.mock.calls.at(-1)?.[0]).toMatchObject({
      id: 'simulator-view-controls',
      component: 'simulator-view-controls',
      position: { referencePanel: 'simulator', direction: 'right' },
      initialWidth: 260,
    });
  });

  it('renames a restored pane to what the table calls it now', () => {
    // A restored layout carries the title the pane was saved with. The
    // Simulate and References panes were "View" until they were "Settings";
    // the repair is here, not a layout version bump.
    const api = createDockviewApi();
    applyDefaultLayout(api, 'simulate', false);
    const panel = api.panelMap.get('simulator-view-controls');
    expect(panel?.title).toBe('Settings');
    panel!.title = 'View';

    reconcileSidePanes(api, 'simulate', false);

    expect(panel?.api.setTitle).toHaveBeenCalledWith('Settings');
    expect(panel?.title).toBe('Settings');
    expect(
      api.addPanel.mock.calls.filter(([o]) => o.id === 'simulator-view-controls')
    ).toHaveLength(1);
  });

  it('is idempotent in both directions', () => {
    const api = createDockviewApi();
    applyDefaultLayout(api, 'edit', false);

    reconcileSidePanes(api, 'edit', true);
    reconcileSidePanes(api, 'edit', true);
    // Both panes, once each.
    expect(api.removePanel).toHaveBeenCalledTimes(2);

    reconcileSidePanes(api, 'edit', false);
    reconcileSidePanes(api, 'edit', false);
    expect(api.addPanel.mock.calls.filter(([o]) => o.id === 'cp-view-controls')).toHaveLength(2);
    expect(api.addPanel.mock.calls.filter(([o]) => o.id === 'cp-properties')).toHaveLength(2);
  });

  it('leaves the Design workspace alone', () => {
    // Design's panes live in the active tab's own dock and persist into the
    // `.osf`, so a pane-less layout written there would travel to other devices
    // and other users. Deliberately out of scope, in both directions.
    const api = createDockviewApi();
    applyDefaultLayout(api, 'design', true);

    reconcileSidePanes(api, 'design', true);
    reconcileSidePanes(api, 'design', false);

    expect(api.removePanel).not.toHaveBeenCalled();
    expect([...api.panelMap.keys()]).toEqual(['design-workspace']);
  });

  it('leaves the dock alone when there is nothing to dock beside', () => {
    // `addPanel` throws on a missing `referencePanel`, and reconciling runs
    // against layouts this module did not build.
    const api = createDockviewApi();

    expect(() => reconcileSidePanes(api, 'edit', false)).not.toThrow();
    expect(api.addPanel).not.toHaveBeenCalled();
  });

  it('repairs a persisted layout by tabbing Properties into the View group', () => {
    // A layout saved before the Properties pane existed restores exactly the
    // panel set it was given. Adding the missing pane keeps the user's sash
    // widths; a `LAYOUT_VERSION` bump would have thrown them away.
    const api = createDockviewApi();
    api.fromJSON(dockviewLayout('branch', ['crease-pattern', 'cp-view-controls']));
    const viewGroup = api.panelMap.get('cp-view-controls')?.group;

    reconcileSidePanes(api, 'edit', false);

    expect(api.removePanel).not.toHaveBeenCalled();
    expect(api.addPanel).toHaveBeenCalledOnce();
    expect(api.addPanel.mock.calls[0][0]).toMatchObject({
      id: 'cp-properties',
      position: { referenceGroup: viewGroup },
      inactive: true,
    });
    // The restored View pane carried whatever title it was saved with; the
    // reconcile gives it the current language's.
    expect(api.panelMap.get('cp-view-controls')?.api.setTitle).toHaveBeenCalledWith('View');
  });

  it('moves a side pane out of the headerless primary group', () => {
    // A layout persisted by a build that accepted the drop: the View pane sits
    // in the canvas's headerless group, active, covering the canvas with no tab
    // to bring it back. The repair re-adds it through the placement path, and
    // Properties then tabs into the *new* View group, not the headerless one.
    const api = createDockviewApi();
    api.fromJSON(
      dockviewLayout(
        'branch',
        [],
        [{ id: '1', views: ['crease-pattern', 'cp-view-controls'], hideHeader: true }]
      )
    );

    reconcileSidePanes(api, 'edit', false);

    expect(api.removePanel).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'cp-view-controls' })
    );
    expect(api.addPanel.mock.calls.slice(-2).map(([options]) => options.id)).toEqual([
      'cp-view-controls',
      'cp-properties',
    ]);
    const view = api.panelMap.get('cp-view-controls');
    expect(view?.group.id).not.toBe('1');
    expect(view?.group.header.hidden).toBe(false);
    expect(api.panelMap.get('cp-properties')?.group).toBe(view?.group);
    expect(api.panelMap.get('crease-pattern')?.group.id).toBe('1');
  });

  it('refuses a drop that would tab a panel into a headerless group', () => {
    // The centre drop on the canvas is the one that hides a pane; an edge drop
    // splits the group and the new group has a header, so it stays allowed, as
    // does any drop onto a group whose tabs can be seen.
    const api = createDockviewApi();
    applyDefaultLayout(api, 'edit', false);
    refuseDropsIntoHeaderlessGroups(api);
    const canvas = api.panelMap.get('crease-pattern')?.group;
    const side = api.panelMap.get('cp-view-controls')?.group;
    const event = (group: MockGroup | undefined, position: string): MockDropEvent => ({
      group,
      position,
      preventDefault: vi.fn(),
    });

    const hidden = event(canvas, 'center');
    api.dragOver(hidden);
    api.drop(hidden);
    expect(hidden.preventDefault).toHaveBeenCalledTimes(2);

    for (const allowed of [
      event(canvas, 'left'),
      event(side, 'center'),
      event(undefined, 'center'),
    ]) {
      api.dragOver(allowed);
      api.drop(allowed);
      expect(allowed.preventDefault).not.toHaveBeenCalled();
    }
  });

  it('asks the drawer for a listed pane the dock does not hold', () => {
    // Under a coarse pointer the side panes are not docked, and `activatePanel`
    // used to do nothing at all for them. View ▸ Properties on an iPad reaches
    // the sheet through this request instead.
    const api = createDockviewApi();
    applyDefaultLayout(api, 'edit', true);
    useLayoutStore.getState().setDockviewApi(api);
    useLayoutStore.setState({ activeWorkspace: 'edit' });
    const requests: string[] = [];
    const unsubscribe = subscribeSidePaneRequests((id) => requests.push(id));

    useLayoutStore.getState().activatePanel('cp-properties');
    useLayoutStore.getState().activatePanel('not-a-pane');
    unsubscribe();

    expect(requests).toEqual(['cp-properties']);
  });

  it('reconciles a layout restored by a workspace switch', () => {
    // The restore path is the one that strands people: `fromJSON` replaces the
    // whole layout with the serialized panel set, whatever pointer captured it.
    localStorage.setItem('oristudio:layout-version:edit', String(LAYOUT_VERSION));
    localStorage.setItem(
      'oristudio:layout:edit',
      JSON.stringify(dockviewLayout('branch', ['crease-pattern', 'cp-view-controls']))
    );
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({ matches: query.includes('coarse') }))
    );
    const api = createDockviewApi();
    applyDefaultLayout(api, 'design');
    useLayoutStore.getState().setDockviewApi(api);

    useLayoutStore.getState().activateWorkspace('edit');

    expect(api.fromJSON).toHaveBeenCalledOnce();
    expect([...api.panelMap.keys()]).toEqual(['crease-pattern']);
    vi.unstubAllGlobals();
  });

  it('keeps the pane table and the workspace lookup in agreement', () => {
    // Two directions, two modules: this one owns the `addPanel` options, and
    // `workspaces.ts` owns "which workspace does this panel id belong to". They
    // are written by hand and nothing else would notice them drifting.
    const mapped = WORKSPACE_IDS.flatMap((workspace) =>
      sidePanesFor(workspace).map((spec) => [workspace, spec.id, workspaceForPanelId(spec.id)])
    );

    expect(mapped).toEqual([
      ['edit', 'cp-view-controls', 'edit'],
      ['edit', 'cp-properties', 'edit'],
      ['simulate', 'simulator-view-controls', 'simulate'],
      ['references', 'references-view-controls', 'references'],
      // In the workspaces' own order: Fold before the Diagram.
      ['fold', 'fold-step', 'fold'],
      ['fold', 'fold-paper', 'fold'],
      ['diagram', 'diagram-step', 'diagram'],
      ['diagram', 'diagram-page', 'diagram'],
      ['diagram', 'diagram-layers', 'diagram'],
    ]);
  });

  it('repairs a references layout saved before the pane existed', () => {
    // The pane arrived without a `LAYOUT_VERSION` bump: a restored layout of
    // the lone panel is the shape a coarse pointer wants, and on a fine one the
    // reconcile adds the pane the way it does after any restore.
    const api = createDockviewApi();
    api.fromJSON(dockviewLayout('branch', ['references']));

    reconcileSidePanes(api, 'references', false);

    expect(api.addPanel).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'references-view-controls',
        position: { referencePanel: 'references', direction: 'right' },
      })
    );
    expect([...api.panelMap.keys()]).toEqual(['references', 'references-view-controls']);
  });

  it('gives a diagram layout saved before the Layers pane its tab, behind Step and Page', () => {
    // Layers arrived without a `LAYOUT_VERSION` bump: a layout saved with Step
    // and Page gains it on the reconcile that follows any restore, as the
    // selection's pane after the others, and Step stays on top.
    const api = createDockviewApi();
    api.fromJSON(
      dockviewLayout(
        'branch',
        [],
        [
          { id: '1', views: ['diagram'], hideHeader: true },
          { id: '2', views: ['diagram-step', 'diagram-page'] },
        ]
      )
    );
    api.getPanel('diagram-step')!.api.setActive();

    reconcileSidePanes(api, 'diagram', false);

    expect(api.addPanel).toHaveBeenLastCalledWith(
      expect.objectContaining({
        id: 'diagram-layers',
        title: 'Layers',
        position: { referenceGroup: api.groupMap.get('2') },
        inactive: true,
      })
    );
    expect([...api.panelMap.keys()]).toEqual([
      'diagram',
      'diagram-step',
      'diagram-page',
      'diagram-layers',
    ]);
    expect(api.activePanel?.id).toBe('diagram-step');
  });

  it('keeps the active editing context on the primary pane', () => {
    // `editingContext` maps both View panes to the same context as the pane they
    // sit beside, so losing one cannot change which context is active.
    const api = createDockviewApi();
    applyDefaultLayout(api, 'edit', true);
    useLayoutStore.getState().setDockviewApi(api);
    useLayoutStore.setState({ activeWorkspace: 'edit' });

    expect(useLayoutStore.getState().activePanelId()).toBe('crease-pattern');
  });
});
