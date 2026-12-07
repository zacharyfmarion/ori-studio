import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../i18n';
import { foldViewActions } from '../../../fold/canvas/placed/foldViewVerbs';
import { FrontViewIcon } from '../../ui/FrontViewIcon';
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
  // One concept, one mark (L15): a Fold step's Pose draws its Front View with it too
  // (`DiagramLinkedPoseControls`), and Fold's sink tools keep the arrows it used to wear.
  it('draws Front view in the 3D view menu with Front view’s mark', () => {
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    const verbs = {
      frontView: vi.fn(() => true),
      resetView: vi.fn(() => true),
      facePaper: vi.fn(() => true),
    };
    act(() =>
      root!.render(
        <TooltipProvider>
          <FoldViewportToolbar
            zoomPercent={100}
            camera={{ zoomIn: vi.fn(), zoomOut: vi.fn(), fit: vi.fn(), setZoomPercent: vi.fn() }}
            display={{ stepCreases: true, precreases: true }}
            onDisplay={vi.fn()}
            views={foldViewActions(i18n.t.bind(i18n), verbs)}
          />
          <span data-mark="front-view">
            <FrontViewIcon size={14} />
          </span>
        </TooltipProvider>
      )
    );
    press(host.querySelector('button[aria-label="3D view"]'));
    const row = [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].find(
      (item) => item.textContent === 'Front view'
    );
    const mark = shapes(host.querySelector('[data-mark="front-view"] svg'));
    expect(mark.length).toBeGreaterThan(0);
    expect(shapes(row?.querySelector('[data-menu-icon] svg'))).toEqual(mark);
    press(row ?? null);
    expect(verbs.frontView).toHaveBeenCalledOnce();
  });
});
