import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pruneMenuItems } from '../menus/menuVisibility';
import { COARSE_POINTER_QUERY } from '../platform/pointerSurface';
import { PHONE_MEDIA_QUERY } from '../platform/phoneLayout';
import type { MenuItemDef } from '../menus/menuDefinition';
import type { WorkspaceCapabilities } from '../lib/workspaceCapabilities';
import { useLayoutStore } from '../store/layoutStore';
import { useWorkspaceStore } from '../store/workspaceStore';
import { openPatternDialog } from '../test/dialogPattern';
import { MenuBar } from './MenuBar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// pruneMenuItems only reads capabilities[id].visible; ids absent from the map
// default to visible, so a partial fixture suffices.
function caps(visibility: Record<string, boolean>): WorkspaceCapabilities {
  const entries = Object.fromEntries(
    Object.entries(visibility).map(([id, visible]) => [
      id,
      { visible, enabled: visible, label: id, reason: '' },
    ])
  );
  return entries as unknown as WorkspaceCapabilities;
}

const exportItems: MenuItemDef[] = [
  { type: 'action', id: 'file.exportV5', label: 'Export TreeMaker 5...' },
  { type: 'action', id: 'file.exportV4', label: 'Export TreeMaker 4...' },
  { type: 'separator' },
  { type: 'action', id: 'file.exportCp', label: 'Export CP...' },
  { type: 'action', id: 'file.exportBps', label: 'Export .bps...' },
  { type: 'separator' },
  { type: 'action', id: 'file.exportSvg', label: 'Export SVG...' },
];

describe('pruneMenuItems', () => {
  it('drops separators orphaned around a lone visible item', () => {
    const pruned = pruneMenuItems(
      exportItems,
      caps({
        'file.exportV5': false,
        'file.exportV4': false,
        'file.exportCp': false,
        'file.exportBps': true,
        'file.exportSvg': false,
      })
    );
    expect(pruned).toEqual([{ type: 'action', id: 'file.exportBps', label: 'Export .bps...' }]);
  });

  it('keeps a separator that divides two visible groups', () => {
    const pruned = pruneMenuItems(
      exportItems,
      caps({
        'file.exportV5': true,
        'file.exportV4': false,
        'file.exportCp': false,
        'file.exportBps': false,
        'file.exportSvg': true,
      })
    );
    expect(pruned.map((item) => (item.type === 'action' ? item.id : item.type))).toEqual([
      'file.exportV5',
      'separator',
      'file.exportSvg',
    ]);
  });

  it('collapses leading and doubled separators', () => {
    const items: MenuItemDef[] = [
      { type: 'separator' },
      { type: 'separator' },
      { type: 'action', id: 'file.exportBps', label: 'Export .bps...' },
      { type: 'separator' },
    ];
    expect(pruneMenuItems(items, caps({ 'file.exportBps': true }))).toEqual([
      { type: 'action', id: 'file.exportBps', label: 'Export .bps...' },
    ]);
  });
});

/**
 * jsdom has no `matchMedia`, so both predicates answer `false` and the bar
 * renders its desktop arm — which is what every other test in this file wants,
 * and why the touch arms need this. A stub, not a boolean: both hooks
 * *subscribe* to their query, and one that cannot be subscribed to would throw
 * on mount rather than fail on an assertion.
 *
 * Two independent axes, because the bar asks two independent questions: the
 * phone layout decides inline submenus and the scroll cap, and the *pointer*
 * decides how the menu is dismissed. `isCoarse` defaults to `isPhone` because
 * every phone is a touch device — but the case that matters is the one in
 * between, coarse and not phone, and conflating the two is exactly how every
 * tablet ended up unable to close a menu without drawing on the canvas. There
 * was no test for that combination at all.
 */
function stubViewport(isPhone: boolean, isCoarse: boolean = isPhone): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches:
        query === PHONE_MEDIA_QUERY ? isPhone : query === COARSE_POINTER_QUERY ? isCoarse : false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
  );
}

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function renderMenuBar(): HTMLDivElement {
  container = document.createElement('div');
  // The dropdown measures its floor against `.app-layout`; without one the hook
  // finds neither shell nor tab bar and leaves the cap to the stylesheet, which
  // is the branch this exercises.
  container.className = 'app-layout';
  document.body.append(container);
  root = createRoot(container);
  act(() => root!.render(createElement(MenuBar)));
  return container;
}

function openMenu(host: HTMLElement, label: string): void {
  const trigger = [
    ...host.querySelectorAll<HTMLButtonElement>(
      'button[aria-haspopup="menu"]:not([role="menuitem"])'
    ),
  ].find((button) => button.textContent?.trim() === label);
  if (!trigger) throw new Error(`no menu named ${label}`);
  act(() => trigger.click());
}

function submenuTrigger(host: HTMLElement, label: string): HTMLButtonElement {
  const trigger = [
    ...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"][aria-haspopup="menu"]'),
  ].find((button) => button.textContent?.trim().startsWith(label));
  if (!trigger) throw new Error(`no submenu named ${label}`);
  return trigger;
}

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.unstubAllGlobals();
});

describe('the menu bar on a phone', () => {
  it('names no keyboard chord there, as the tool sheet names none', () => {
    stubViewport(false);
    let host = renderMenuBar();
    openMenu(host, 'File');
    expect(host.querySelectorAll('[data-menu-shortcut]').length).toBeGreaterThan(0);
    act(() => root!.unmount());
    container?.remove();

    stubViewport(true);
    host = renderMenuBar();
    openMenu(host, 'File');
    expect(host.querySelectorAll('[role="menuitem"]').length).toBeGreaterThan(0);
    expect(host.querySelector('[data-menu-shortcut]')).toBeNull();
  });

  it('expands a submenu in place, and says so', () => {
    stubViewport(true);
    const host = renderMenuBar();
    openMenu(host, 'File');

    const exportTrigger = submenuTrigger(host, 'Export');
    expect(exportTrigger.getAttribute('aria-haspopup')).toBe('menu');
    expect(exportTrigger.getAttribute('aria-expanded')).toBe('false');
    // Collapsed means gone from the tree, not merely hidden.
    expect(host.querySelectorAll('[role="menu"]')).toHaveLength(1);

    act(() => exportTrigger.click());
    expect(exportTrigger.getAttribute('aria-expanded')).toBe('true');
    expect(host.querySelectorAll('[role="menu"]')).toHaveLength(2);
    expect(host.querySelector('[role="menu"][data-phone] [role="menu"]')).not.toBeNull();
    expect(
      host.querySelectorAll('[role="menu"][data-phone] [role="menu"] [role="menuitem"]').length
    ).toBeGreaterThan(0);

    act(() => exportTrigger.click());
    expect(exportTrigger.getAttribute('aria-expanded')).toBe('false');
    expect(host.querySelector('[role="menu"][data-phone] [role="menu"]')).toBeNull();
  });

  it('never emits the fly-out classes, so no overflow can clip one', () => {
    stubViewport(true);
    const host = renderMenuBar();
    openMenu(host, 'File');
    act(() => submenuTrigger(host, 'Export').click());

    // `data-flyout` is what `top: -5px; left: calc(100% - 4px)` and
    // the `:hover` / `:focus-within` reveal both key off. Absent, the scroll
    // container on the root has nothing left to clip.
    expect(host.querySelector('[data-flyout]')).toBeNull();
    expect(host.querySelector('[data-phone][role="menu"]')).not.toBeNull();
  });

  it('keeps one group open at a time', () => {
    stubViewport(true);
    const host = renderMenuBar();
    openMenu(host, 'Edit');

    // Select, Node, Edge, Strain, Stubs — asserted so this cannot go vacuous if
    // a capability change ever prunes the menu down to one group.
    const groups = [
      ...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"][aria-haspopup="menu"]'),
    ];
    expect(groups.length).toBeGreaterThanOrEqual(2);

    act(() => groups[0].click());
    act(() => groups[1].click());
    expect(groups[0].getAttribute('aria-expanded')).toBe('false');
    expect(groups[1].getAttribute('aria-expanded')).toBe('true');
    expect(host.querySelectorAll('[role="menu"][data-phone] [role="menu"]')).toHaveLength(1);
  });

  /**
   * The regression is specifically `pointerdown`, and specifically outside the
   * bar. `mousedown` is a compatibility event on touch — synthesised after
   * `touchend`, and not synthesised at all when the page claims the contact —
   * so over the crease-pattern canvas it never arrives and the only way out of
   * an open menu goes with it. Measured in Mobile Safari before the fix: one tap
   * on the canvas selected a crease and left File standing.
   */
  it('closes on a pointerdown outside it, without waiting for a mouse event', () => {
    stubViewport(true);
    const host = renderMenuBar();
    openMenu(host, 'File');
    expect(host.querySelector('[role="menu"]')).not.toBeNull();

    act(() => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(host.querySelector('[role="menu"]')).toBeNull();
  });

  it('dismisses on a tablet too, and swallows the tap that did it', () => {
    // Coarse but not phone — the combination that had no test, and the one an
    // iPad is. Gating the listener on the phone layout left every tablet with
    // `mousedown`, which Safari does not synthesise over a canvas that claims
    // the contact: measured at 820x1180, the menu stayed open and two taps
    // aimed at dismissing it committed a crease instead.
    stubViewport(false, true);
    const host = renderMenuBar();
    openMenu(host, 'File');
    expect(host.querySelector('[role="menu"]')).not.toBeNull();

    const outside = document.createElement('div');
    document.body.append(outside);
    const event = new Event('pointerdown', { bubbles: true, cancelable: true });
    let reachedTheCanvas = false;
    document.body.addEventListener('pointerdown', () => {
      reachedTheCanvas = true;
    });

    act(() => {
      outside.dispatchEvent(event);
    });

    expect(host.querySelector('[role="menu"]')).toBeNull();
    // The second half. Closing is not enough if the same contact goes on to
    // reach the tool underneath — a dismissal has to be only a dismissal.
    expect(reachedTheCanvas).toBe(false);
    outside.remove();
  });

  it('leaves a pointerdown on its own rows alone', () => {
    stubViewport(true);
    const host = renderMenuBar();
    openMenu(host, 'File');

    const row = host.querySelector('[role="menuitem"]');
    act(() => {
      row!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    // Otherwise the menu would tear itself down under the finger between
    // pointerdown and click, and no row could ever be chosen.
    expect(host.querySelector('[role="menu"]')).not.toBeNull();
  });
});

describe('the menu bar behind a dialog that edits a crease pattern', () => {
  it('keeps the workspace’s menus and rows', () => {
    stubViewport(false);
    useLayoutStore.getState().activateWorkspace('diagram');
    useWorkspaceStore.getState().addDiagramStep();
    const host = renderMenuBar();
    openMenu(host, 'Edit');
    const shown = () =>
      [...host.querySelectorAll<HTMLButtonElement>('button')].map((button) => [
        button.textContent,
        button.disabled,
      ]);
    const before = shown();

    let dialog: ReturnType<typeof openPatternDialog> | undefined;
    act(() => {
      dialog = openPatternDialog();
      dialog.select(2);
    });
    act(() => root!.render(createElement(MenuBar)));

    expect(shown()).toEqual(before);
    expect(before.map(([label]) => label)).not.toContain('Crease Pattern');
    act(() => dialog?.close());
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    useLayoutStore.setState(useLayoutStore.getInitialState(), true);
  });
});

describe('the menu bar on a mouse', () => {
  it('keeps the fly-out mounted and claims nothing about its open state', () => {
    stubViewport(false);
    const host = renderMenuBar();
    openMenu(host, 'File');

    const exportTrigger = submenuTrigger(host, 'Export');
    // The open state is `:hover` / `:focus-within` here, so React genuinely does
    // not know it — and a hardcoded `aria-expanded` would be a lie.
    expect(exportTrigger.hasAttribute('aria-expanded')).toBe(false);
    expect(host.querySelector('[data-flyout]')).not.toBeNull();
    expect(host.querySelector('[role="menu"][data-phone] [role="menu"]')).toBeNull();
    expect(host.querySelector('[data-phone][role="menu"]')).toBeNull();

    // Clicking it does nothing at all: the fly-out is CSS's business.
    act(() => exportTrigger.click());
    expect(host.querySelector('[data-flyout]')).not.toBeNull();
    expect(host.querySelector('[role="menu"][data-phone] [role="menu"]')).toBeNull();
  });

  it('dismisses on a press outside it, and lets the press through', () => {
    stubViewport(false);
    const host = renderMenuBar();
    openMenu(host, 'File');

    // On `pointerdown`, not `mousedown`, for a mouse too: the crease pattern
    // canvas cancels every `pointerdown`, and a cancelled one is followed by no
    // `mousedown` whatever the pointer. View, open over Edit's canvas, stayed
    // open through a click there.
    const canvas = document.createElement('div');
    canvas.addEventListener('pointerdown', (event) => event.preventDefault());
    document.body.append(canvas);
    const event = new Event('pointerdown', { bubbles: true, cancelable: true });
    let reachedTheCanvas = false;
    const onCanvas = () => {
      reachedTheCanvas = true;
    };
    document.body.addEventListener('pointerdown', onCanvas);

    act(() => {
      canvas.dispatchEvent(event);
    });

    expect(host.querySelector('[role="menu"]')).toBeNull();
    // Unlike a tap, a click outside both dismisses and acts, as it always has.
    expect(reachedTheCanvas).toBe(true);
    document.body.removeEventListener('pointerdown', onCanvas);
    canvas.remove();
  });
});
