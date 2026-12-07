import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerArmedMode } from '../keyboard/shortcutRuntime';

/**
 * The real view-controls panes read the workspace store, which pulls in workers
 * and wasm. The subject here is the drawer around them, so they are replaced by
 * a body with one focusable field — enough to exercise the one thing the drawer
 * has to get right about focus (see the Escape tests below).
 */
vi.mock('./panels/CpViewControlsPanel', () => ({
  CpViewControlsPanel: () => <input aria-label="grid size" defaultValue="8" />,
}));
vi.mock('./panels/CpPropertiesPanel', () => ({
  CpPropertiesPanel: () => <p>cp properties</p>,
}));
vi.mock('./panels/SimulatorViewControlsPanel', () => ({
  SimulatorViewControlsPanel: () => <p>simulator view controls</p>,
}));
vi.mock('./panels/ReferencesViewControlsPanel', () => ({
  ReferencesViewControlsPanel: () => <p>references view controls</p>,
}));
vi.mock('./panels/DiagramStepPanel', () => ({ DiagramStepPanel: () => <p>diagram step</p> }));
vi.mock('./panels/DiagramPagePanel', () => ({ DiagramPagePanel: () => <p>diagram page</p> }));
vi.mock('./panels/DiagramLayersPanel', () => ({ DiagramLayersPanel: () => <p>diagram layers</p> }));
// Fold's panes are its code, loaded as they mount (`FoldGate`), and read its session and
// the paper style; their sections are what the drawer seats.
vi.mock('./fold/FoldGate', () => ({
  LazyFoldStepPanel: () => <section aria-label="Step">fold step</section>,
  LazyFoldPaperPanel: () => <section aria-label="Paper">fold paper</section>,
}));

const analytics = vi.hoisted(() => ({ track: vi.fn() }));

vi.mock('../analytics', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../analytics')>();
  return { ...actual, track: analytics.track };
});

import { useLayoutStore } from '../store/layoutStore';
import { requestSidePane } from '../store/sidePaneRequests';
import { useWorkspaceStore } from '../store/workspaceStore';
import { WorkspaceViewDrawer } from './WorkspaceViewDrawer';
import { topmostModalDialog } from '../keyboard/shortcutDispatcher';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const initialLayoutState = useLayoutStore.getInitialState();

let root: Root | null = null;
let container: HTMLDivElement | null = null;
let coarse = false;
const mediaListeners = new Set<() => void>();

function stubPointer(initial: boolean) {
  coarse = initial;
  mediaListeners.clear();
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      get matches() {
        return query.includes('pointer: coarse') ? coarse : false;
      },
      addEventListener: (_type: string, listener: () => void) => void mediaListeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) =>
        void mediaListeners.delete(listener),
    }))
  );
}

/** What a convertible flipping out of tablet mode looks like to the app. */
function flipPointer(next: boolean) {
  coarse = next;
  act(() => {
    for (const listener of [...mediaListeners]) listener();
  });
}

function render() {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => root?.render(<WorkspaceViewDrawer />));
}

const trigger = () => container?.querySelector<HTMLButtonElement>('.view-drawer__trigger');
/**
 * A pane that seats the pill itself (Simulate, References) offers a slot for
 * it; the pill lives there, not in the lane this component renders. Appended
 * to the body and removed with the container.
 */
function seatSlot(): HTMLDivElement {
  const slot = document.createElement('div');
  slot.className = 'test-slot';
  document.body.append(slot);
  act(() => useLayoutStore.setState({ viewDrawerSlot: slot }));
  return slot;
}
const seated = () => document.querySelector<HTMLButtonElement>('.test-slot .view-drawer__trigger');
/**
 * `document`, not `container`. The sheet is portaled out of the pill lane it
 * renders inside, which is `pointer-events: none` and a stacking context — see
 * the comment at the `SheetPortal` — into the sheet layer, or with none
 * registered, as here, `document.body`.
 */
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const sheet = () => document.querySelector<HTMLElement>('.view-drawer__sheet');
const tab = (label: string) =>
  [
    ...document.querySelectorAll<HTMLButtonElement>('.view-drawer__header [role="group"] button'),
  ].find((option) => option.textContent === label);

function press(element: Element | null | undefined) {
  act(() => element?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
}

function pointerDown(element: Element | null | undefined) {
  act(() =>
    element?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }))
  );
}

function pressEscape(target: EventTarget = window) {
  act(() => target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
}

beforeEach(() => {
  useLayoutStore.setState({ ...initialLayoutState, activeWorkspace: 'edit' }, true);
  analytics.track.mockClear();
  stubPointer(true);
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  document.querySelector('.test-slot')?.remove();
  root = null;
  container = null;
  mediaListeners.clear();
  vi.unstubAllGlobals();
  useLayoutStore.setState(initialLayoutState, true);
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});

describe('the workspace View drawer', () => {
  it('renders nothing under a fine pointer', () => {
    // The pane is docked there, and a second way to reach it would be two
    // affordances for one job.
    stubPointer(false);

    render();

    expect(container?.innerHTML).toBe('');
  });

  it('renders nothing in the Design workspace', () => {
    // Its panes live in the active tab's own dock, and there is no single "view
    // pane" among them. Deliberately out of scope.
    useLayoutStore.setState({ activeWorkspace: 'design' });

    render();

    expect(trigger()).toBeNull();
  });

  it('opens the pane from a floating trigger', () => {
    render();

    expect(trigger()?.getAttribute('aria-expanded')).toBe('false');
    expect(dialog()).toBeNull();

    press(trigger());

    expect(trigger()?.getAttribute('aria-expanded')).toBe('true');
    expect(dialog()?.getAttribute('aria-modal')).toBe('true');
    expect(dialog()?.getAttribute('aria-label')).toBe('View options');
    // The trigger names the thing it opened, which is the dialog it opened.
    expect(dialog()?.id).toBe(trigger()?.getAttribute('aria-controls'));
    expect(document.querySelector('input[aria-label="grid size"]')).not.toBeNull();
  });

  it('shows the workspace its own controls', () => {
    useLayoutStore.setState({ activeWorkspace: 'simulate' });
    seatSlot();
    render();

    // Named as its docked pane is — Settings, where Edit's is View.
    expect(seated()?.textContent).toBe('Settings');
    press(seated());

    expect(dialog()?.textContent).toContain('simulator view controls');
    expect(dialog()?.getAttribute('aria-label')).toBe('Settings');
    expect(document.querySelector('[aria-label="Close settings"]')).not.toBeNull();
  });

  it('puts the References pill in the slot its pane offers, and nowhere without one', () => {
    // References registers the top-right corner of its own view: the lane's
    // corner is that workspace's header, and the pill would sit over the title.
    // On the phone's list screen there is no view and no slot — and no pill,
    // since there is nothing yet for the settings to be about.
    useLayoutStore.setState({ activeWorkspace: 'references' });
    render();
    expect(container?.querySelector('.view-drawer__trigger')).toBeNull();

    const slot = document.createElement('div');
    document.body.append(slot);
    act(() => useLayoutStore.setState({ viewDrawerSlot: slot }));

    expect(container?.querySelector('.view-drawer__trigger')).toBeNull();
    expect(slot.querySelector('.view-drawer__trigger')?.textContent).toBe('Settings');
    // It is the same trigger: it opens the same sheet.
    press(slot.querySelector('.view-drawer__trigger'));
    expect(dialog()?.textContent).toContain('references view controls');

    act(() => useLayoutStore.setState({ viewDrawerSlot: null }));
    expect(document.querySelector('.view-drawer__trigger')).toBeNull();
    slot.remove();
  });

  it('keeps the lane for a pane that does not seat the pill itself', () => {
    // Edit has no slot of its own, and a slot left registered by another pane
    // is not its business: the pill stays in the lane.
    const stray = document.createElement('div');
    useLayoutStore.setState({ viewDrawerSlot: stray });
    render();

    expect(trigger()?.textContent).toBe('View');
    expect(stray.querySelector('.view-drawer__trigger')).toBeNull();
  });

  it('seats the Simulate pill in the toolbar slot its panel offers, as References does', () => {
    // The simulator's toolbar registers the slot; on the phone's list screen
    // there is no toolbar and no slot — and no pill, since there is no
    // simulation yet for the settings to be about.
    useLayoutStore.setState({ activeWorkspace: 'simulate' });
    render();
    expect(document.querySelector('.view-drawer__trigger')).toBeNull();

    const slot = seatSlot();
    expect(trigger()).toBeNull();
    expect(slot.querySelector('.view-drawer__trigger')?.textContent).toBe('Settings');

    act(() => useLayoutStore.setState({ viewDrawerSlot: null }));
    expect(document.querySelector('.view-drawer__trigger')).toBeNull();
  });

  it('reports that the drawer was opened', () => {
    // No menu action reaches the drawer, so the `handleMenuAction` chokepoint
    // cannot see it — and whether people find the controls again after the pane
    // stopped being docked is the question this change raises.
    useLayoutStore.setState({ activeWorkspace: 'simulate' });
    seatSlot();
    render();

    press(seated());

    expect(analytics.track).toHaveBeenCalledWith('view drawer opened', {
      workspace: 'simulate',
      pane: 'simulator-view-controls',
    });
  });

  it('offers the Edit workspace its two panes as tabs of one sheet', () => {
    // The Properties pane is docked as a tab of the View pane's group, and the
    // sheet mirrors that: one trigger, one dialog, a switch at the top. The
    // Simulate workspace has one pane and keeps its plain title (above).
    render();
    press(trigger());

    expect(tab('View')?.getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('input[aria-label="grid size"]')).not.toBeNull();
    expect(dialog()?.textContent).not.toContain('cp properties');

    press(tab('Properties'));

    expect(tab('Properties')?.getAttribute('aria-pressed')).toBe('true');
    expect(dialog()?.textContent).toContain('cp properties');
    expect(document.querySelector('input[aria-label="grid size"]')).toBeNull();
  });

  it('opens on a requested pane, including one raised with a workspace switch', () => {
    // `activatePanel('cp-properties')` — View ▸ Properties — has no docked
    // panel to activate under a coarse pointer, so it asks the drawer instead.
    // Raised from another workspace the request lands in the same commit as
    // the switch, whose force-close would otherwise shut the sheet it opened.
    useLayoutStore.setState({ activeWorkspace: 'simulate' });
    render();

    act(() => {
      useLayoutStore.setState({ activeWorkspace: 'edit' });
      requestSidePane('cp-properties');
    });

    expect(dialog()).not.toBeNull();
    expect(tab('Properties')?.getAttribute('aria-pressed')).toBe('true');
    expect(dialog()?.textContent).toContain('cp properties');
    expect(analytics.track).toHaveBeenCalledWith('view drawer opened', {
      workspace: 'edit',
      pane: 'cp-properties',
    });
  });

  it('counts one visit even if the trigger is activated again while open', () => {
    // There is no focus trap, so the trigger stays in the tab order behind the
    // backdrop and a keyboard can reach it. Firing `view drawer opened` a second
    // time for the same visit would inflate the one number this change added.
    render();

    press(trigger());
    press(trigger());

    expect(analytics.track).toHaveBeenCalledTimes(1);
    expect(dialog()).not.toBeNull();
  });

  it('closes on Escape and hands focus back to the trigger', () => {
    render();
    press(trigger());
    expect(document.activeElement).toBe(sheet());

    pressEscape();

    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it('leaves Escape to a field that is being edited', () => {
    // The pane is full of `NumberField`s whose own Escape reverts the half-typed
    // draft before blurring — a React bubble handler, which the drawer's capture
    // listener would otherwise beat. Committing a number the user was cancelling
    // *and* closing the sheet is two wrong answers to one key.
    render();
    press(trigger());
    const field = document.querySelector<HTMLInputElement>('input[aria-label="grid size"]');
    act(() => field?.focus());

    pressEscape(field as EventTarget);

    expect(dialog()).not.toBeNull();
  });

  it('leaves Escape to an open dropdown inside the sheet', () => {
    // The pane's `Select`s portal their open listbox outside the sheet, so a
    // listener scoped to the sheet would never see it — but the listbox holds
    // focus while open, so the key's target is inside it. Escape aimed at a
    // dropdown must close the dropdown, not the whole drawer.
    render();
    press(trigger());
    const wrapper = document.body.appendChild(document.createElement('div'));
    wrapper.setAttribute('data-radix-popper-content-wrapper', '');
    const option = wrapper.appendChild(document.createElement('div'));
    option.setAttribute('role', 'option');
    option.tabIndex = -1;
    act(() => option.focus());

    pressEscape(option);

    expect(dialog()).not.toBeNull();
    wrapper.remove();
  });

  it('leaves Escape to a mode armed in the workspace, which the runtime puts down first', () => {
    // The Diagram's anchor pick is armed from the Layers pane — inside this
    // sheet on an iPad. One Escape must put the pick down and leave the sheet
    // open; the runtime ends the mode, wherever the focus is (Revision 2).
    let armed = true;
    const unregister = registerArmedMode(() => armed);
    render();
    press(trigger());

    pressEscape();
    expect(dialog()).not.toBeNull();

    armed = false;
    pressEscape();
    expect(dialog()).toBeNull();
    unregister();
  });

  it('closes on Escape while a layer is open somewhere else', () => {
    // A tooltip is a popper layer too, and it holds no focus. Asking "is any
    // layer open" would leave the sheet's one keyboard exit dead for as long as
    // a label happened to be showing; asking where the key landed does not.
    render();
    press(trigger());
    const tooltip = document.body.appendChild(document.createElement('div'));
    tooltip.setAttribute('data-radix-popper-content-wrapper', '');

    pressEscape(sheet() as EventTarget);

    expect(dialog()).toBeNull();
    tooltip.remove();
  });

  it('opens in the sheet layer, under a dialog it opens, and leaves Escape to that dialog (rf6)', () => {
    // As App lays the document out: the sheet layer, then the modals. On a
    // phone, Replace from References… in the Settings sheet opened the
    // References browser under the sheet: the sheet came last in the document.
    const layer = document.body.appendChild(document.createElement('div'));
    const modals = document.body.appendChild(document.createElement('div'));
    act(() => useLayoutStore.setState({ sheetLayer: layer }));
    try {
      render();
      press(trigger());
      expect(layer.contains(dialog())).toBe(true);

      // The References browser, where App renders it: the dialog on top, so it holds focus and keys.
      const browser = modals.appendChild(document.createElement('div'));
      browser.setAttribute('role', 'dialog');
      browser.setAttribute('aria-modal', 'true');
      expect(topmostModalDialog()).toBe(browser);

      // Its Escape closes it, not the sheet under it.
      pressEscape(browser);
      expect(sheet()).not.toBeNull();

      browser.remove();
      pressEscape();
      expect(sheet()).toBeNull();
    } finally {
      layer.remove();
      modals.remove();
    }
  });

  it('closes on a backdrop press but not on a press inside the sheet', () => {
    render();
    press(trigger());

    press(sheet());
    expect(dialog()).not.toBeNull();

    press(dialog());
    expect(dialog()).toBeNull();
  });

  it('does not dismiss on pointerdown, so a backdrop tap cannot retarget behind it', () => {
    // Dismissing on `pointerdown` unmounts the backdrop inside the same commit,
    // and the browser retargets the rest of the gesture to whatever is newly
    // under the finger. Measured on an iPad: a backdrop tap over the tool rail
    // closed the drawer *and* switched the active tool to Eraser, leaving the
    // next canvas tap to delete a crease nobody aimed at. `click` fires only
    // after the press has resolved against this element, so there is nothing
    // left to retarget — this pins that.
    render();
    press(trigger());

    pointerDown(dialog());

    expect(dialog()).not.toBeNull();
  });

  it('closes itself when the pointer stops being coarse', () => {
    // Otherwise the trigger unmounts under an open dialog, leaving it holding
    // focus with nothing to hand it back to.
    render();
    press(trigger());

    flipPointer(false);

    expect(dialog()).toBeNull();
    expect(trigger()).toBeNull();
  });

  it('opens the Diagram’s sheet on Layers with a mark selected, as Edit’s opens on Properties', () => {
    seatSlot();
    useLayoutStore.setState({ activeWorkspace: 'diagram' });
    const store = useWorkspaceStore.getState;
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30" viewBox="0 0 40 30"/>';
    act(() => {
      store().addDiagramPictures([
        { id: 'asset-1', kind: 'svg', svg, widthPx: 40, heightPx: 30, bytes: svg.length },
      ]);
    });
    const stepId = store().diagramSelectedStepId!;
    act(() => {
      store().editDiagramAnnotations(stepId, 'Add annotation', () => [
        { id: 'a-1', kind: 'circle', from: [0.5, 0.5], to: [0.5, 0.5] },
      ]);
      store().openDiagramStep(stepId, 'annotate');
    });
    render();

    // Nothing selected: the pane last shown, the column's lead.
    press(seated());
    expect(tab('Step')?.getAttribute('aria-pressed')).toBe('true');
    expect(tab('Layers')).toBeDefined();
    press(tab('Page'));
    pressEscape();

    act(() => store().selectDiagramAnnotation('a-1'));
    press(seated());
    expect(tab('Layers')?.getAttribute('aria-pressed')).toBe('true');
    expect(dialog()?.textContent).toContain('diagram layers');
    expect(analytics.track).toHaveBeenLastCalledWith('view drawer opened', {
      workspace: 'diagram',
      pane: 'diagram-layers',
    });
  });

  it('seats the Fold pill in its pane’s slot, on a sheet with its Step and Paper panes', () => {
    // The Diagram's arrangement: the header offers the slot, and the sheet
    // opens on the column's lead with the paper a tab beside it.
    useLayoutStore.setState({ activeWorkspace: 'fold' });
    render();
    expect(container?.querySelector('.view-drawer__trigger')).toBeNull();

    seatSlot();
    expect(seated()?.textContent).toBe('Settings');
    press(seated());

    expect(tab('Step')?.getAttribute('aria-pressed')).toBe('true');
    expect(dialog()?.querySelector('section[aria-label="Step"]')).not.toBeNull();
    expect(analytics.track).toHaveBeenLastCalledWith('view drawer opened', {
      workspace: 'fold',
      pane: 'fold-step',
    });
    press(tab('Paper'));
    expect(dialog()?.querySelector('section[aria-label="Paper"]')).not.toBeNull();
  });

  it('steps aside while a pick it armed is made on the canvas under it, and comes back on Layers when it ends (18f)', () => {
    // On an iPad, Pick in the Layers pane left the sheet over the canvas: the
    // next tap landed on the sheet, not the face or point it was meant for.
    seatSlot();
    useLayoutStore.setState({ activeWorkspace: 'diagram' });
    const store = useWorkspaceStore.getState;
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30" viewBox="0 0 40 30"/>';
    act(() => {
      store().addDiagramPictures([
        { id: 'asset-1', kind: 'svg', svg, widthPx: 40, heightPx: 30, bytes: svg.length },
      ]);
    });
    const stepId = store().diagramSelectedStepId!;
    act(() => {
      store().editDiagramAnnotations(stepId, 'Add annotation', () => [
        { id: 'area', kind: 'zoom', from: [0.5, 0.5], to: [0.5, 0.5], radius: 0.1 },
      ]);
      store().openDiagramStep(stepId, 'annotate');
      store().selectDiagramAnnotation('area');
      // The Diagram is where the keys go: its panel is the active one.
      useWorkspaceStore.setState({ activePanelId: 'diagram' });
    });
    render();
    press(seated());
    expect(tab('Layers')?.getAttribute('aria-pressed')).toBe('true');
    analytics.track.mockClear();

    // Pick: the sheet goes, so the canvas takes the next tap.
    act(() => store().setDiagramAnchorPick({ stepId, target: 'area' }));
    expect(dialog()).toBeNull();
    // Anchored, or put down: it comes back where it was — not a new visit.
    act(() => store().setDiagramAnchorPick(null));
    expect(dialog()).not.toBeNull();
    expect(tab('Layers')?.getAttribute('aria-pressed')).toBe('true');
    expect(analytics.track).not.toHaveBeenCalled();

    // A sheet opened with a pick already armed stays open: Escape goes to the pick, then to it.
    pressEscape();
    act(() => store().setDiagramAnchorPick({ stepId, target: 'area' }));
    press(seated());
    expect(dialog()).not.toBeNull();
    act(() => store().setDiagramAnchorPick(null));
    expect(dialog()).not.toBeNull();

    // Put aside, then the workspace changes: it does not come back there.
    pressEscape();
    press(seated());
    act(() => store().setDiagramAnchorPick({ stepId, target: 'area' }));
    expect(dialog()).toBeNull();
    act(() => useLayoutStore.setState({ activeWorkspace: 'simulate' }));
    act(() => store().setDiagramAnchorPick(null));
    expect(dialog()).toBeNull();
  });

  it('stays away when a pick it stepped aside for ends because the user went elsewhere (review of 18f)', () => {
    // Pose, the step list, the next step or another mark each put the pick down too; the sheet coming back then
    // covered the new view unasked (on Layers, "Open a step in Annotate to see its layers" over the step list).
    seatSlot();
    useLayoutStore.setState({ activeWorkspace: 'diagram' });
    const store = useWorkspaceStore.getState;
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30" viewBox="0 0 40 30"/>';
    act(() => {
      store().addDiagramPictures([
        { id: 'asset-1', kind: 'svg', svg, widthPx: 40, heightPx: 30, bytes: svg.length },
        { id: 'asset-2', kind: 'svg', svg, widthPx: 40, heightPx: 30, bytes: svg.length },
      ]);
    });
    const [stepId, nextId] = store().diagram!.steps.map((step) => step.id);
    act(() => {
      store().editDiagramAnnotations(stepId!, 'Add annotation', () => [
        { id: 'area', kind: 'zoom', from: [0.5, 0.5], to: [0.5, 0.5], radius: 0.1 },
        { id: 'other', kind: 'zoom', from: [0.2, 0.2], to: [0.2, 0.2], radius: 0.1 },
      ]);
      useWorkspaceStore.setState({ activePanelId: 'diagram' });
    });
    render();
    /** The area selected on its step in Annotate, the sheet opened over it, and Pick pressed there: the sheet steps aside. */
    const armed = () => {
      act(() => {
        store().openDiagramStep(stepId!, 'annotate');
        store().selectDiagramAnnotation('area');
      });
      press(seated());
      expect(dialog()).not.toBeNull();
      act(() => store().setDiagramAnchorPick({ stepId: stepId!, target: 'area' }));
      expect(dialog()).toBeNull();
    };

    armed();
    act(() => store().openDiagramStep(stepId!, 'pose'));
    expect(store().diagramAnchorPick).toBeNull();
    expect(dialog(), 'left for Pose').toBeNull();

    armed();
    act(() => store().closeDiagramStep());
    expect(dialog(), 'back to the step list').toBeNull();

    armed();
    act(() => store().selectDiagramStep(nextId!));
    expect(dialog(), 'on to the next step').toBeNull();

    armed();
    act(() => store().selectDiagramAnnotation('other'));
    expect(dialog(), 'another mark selected').toBeNull();

    // Ended where it was made, it comes back; and opened by hand meanwhile, then closed, it stays closed.
    armed();
    act(() => store().setDiagramAnchorPick(null));
    expect(dialog(), 'anchored or put down').not.toBeNull();
    act(() => store().setDiagramAnchorPick({ stepId: stepId!, target: 'area' }));
    expect(dialog()).toBeNull();
    press(seated());
    expect(dialog()).not.toBeNull();
    press(document.querySelector('[aria-label="Close settings"]'));
    expect(dialog()).toBeNull();
    act(() => store().setDiagramAnchorPick(null));
    expect(dialog(), 'closed by the user').toBeNull();
  });

  it('closes when the workspace changes under it', () => {
    render();
    press(trigger());

    act(() => useLayoutStore.setState({ activeWorkspace: 'simulate' }));

    expect(dialog()).toBeNull();
  });
});
// The dock reconcile that pairs with this drawer moved to `useViewPanelReconcile`,
// called by `WorkspaceShell` — it has to keep running on the pointer where this
// component does not render at all. Its wiring test moved with it, to
// `WorkspaceShell.test.tsx`.
