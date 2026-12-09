import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../i18n';
import { buildDiagramLinkedPoseActions } from '../../../diagram/actions/diagramLinkedPoseActions';
import { foldViewActions } from '../../../fold/canvas/placed/foldViewVerbs';
import { DiagramLinkedPoseControls } from '../../diagram/DiagramLinkedPoseControls';
import { TooltipProvider } from '../../ui/Tooltip';
import { FoldViewportToolbar } from './FoldViewportToolbar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * Radix positions its portalled menu with floating-ui, which measures, and
 * none of that exists in jsdom (`ViewportToolbar.test.tsx` stubs the same). A
 * fine pointer: the 3D views are in a menu of their own at the bar's end.
 */
function stubLayoutApis() {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  vi.stubGlobal('DOMRect', class {});
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
  );
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(stubLayoutApis);

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

/** A press as Radix's menu takes one: its trigger opens on the pointer going down, an item runs on the click. */
function press(element: Element | null) {
  act(() => {
    element?.dispatchEvent(
      new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 })
    );
    element?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
}

/** The shapes an icon draws, to say two icons are one. */
const shapes = (svg: Element | null | undefined) =>
  [...(svg?.children ?? [])].map((shape) => shape.outerHTML);

describe('FoldViewportToolbar', () => {
  // One concept, one mark (L15): Fold's Top view wears the mark the Pose draws for View From Above
  // (`DiagramLinkedPoseControls`), the one change from main's row; Fold's sink tools keep their arrows.
  it('draws Top view in the 3D view menu with the Pose’s View From Above mark', () => {
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    const verbs = {
      topView: vi.fn(() => true),
      resetView: vi.fn(() => true),
      resetsTo: 'flap' as const,
      facePaper: vi.fn(() => true),
    };
    const t = i18n.t.bind(i18n);
    const fromAbove = buildDiagramLinkedPoseActions(
      {
        render: { mode: 'folded-3d', side: 'front', camera: { yaw: 0, pitch: 0, zoom: 1 } },
        readOnly: false,
        busy: false,
        solutions: null,
      },
      { t, pose: vi.fn() }
    ).filter((action) => action.id === 'view-top');
    act(() =>
      root!.render(
        <TooltipProvider>
          <FoldViewportToolbar
            zoomPercent={100}
            camera={{ zoomIn: vi.fn(), zoomOut: vi.fn(), fit: vi.fn(), setZoomPercent: vi.fn() }}
            display={{ stepCreases: true, precreases: true }}
            onDisplay={vi.fn()}
            views={foldViewActions(t, verbs)}
          />
          <div data-pose="">
            <DiagramLinkedPoseControls actions={fromAbove} keep={(run) => run()} />
          </div>
        </TooltipProvider>
      )
    );
    press(host.querySelector('button[aria-label="3D view"]'));
    const row = [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].find(
      (item) => item.textContent === 'Top view'
    );
    const mark = shapes(host.querySelector('[data-pose] button[aria-label="View From Above"] svg'));
    expect(mark.length).toBeGreaterThan(0);
    expect(shapes(row?.querySelector('[data-menu-icon] svg'))).toEqual(mark);
    press(row ?? null);
    expect(verbs.topView).toHaveBeenCalledOnce();
  });

  it('gives each 3D view row the tooltip its verb has, saying what the row does from the menu', () => {
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    const verbs = {
      topView: vi.fn(() => true),
      resetView: vi.fn(() => true),
      resetsTo: 'turn' as const,
      facePaper: vi.fn(() => true),
    };
    const t = i18n.t.bind(i18n);
    act(() =>
      root!.render(
        <TooltipProvider>
          <FoldViewportToolbar
            zoomPercent={100}
            camera={{ zoomIn: vi.fn(), zoomOut: vi.fn(), fit: vi.fn(), setZoomPercent: vi.fn() }}
            display={{ stepCreases: true, precreases: true }}
            onDisplay={vi.fn()}
            views={foldViewActions(t, verbs)}
          />
        </TooltipProvider>
      )
    );
    press(host.querySelector('button[aria-label="3D view"]'));
    const rows = [...document.querySelectorAll('[role="menu"] [role="menuitem"]')];
    expect(rows.map((item) => [item.textContent, item.getAttribute('title')])).toEqual([
      ['Top view', 'Look straight down at the model, as the step shows it'],
      ['Reset view', 'Tilt back to the turned model’s own view, from the front and above'],
      ['Face this paper', 'Turn to look straight at the paper in the middle of the view'],
    ]);
    // The pointer is on the menu, not the paper: the row faces the paper in the middle of the view.
    press(rows[2] ?? null);
    expect(verbs.facePaper).toHaveBeenCalledWith('middle');
  });
});
