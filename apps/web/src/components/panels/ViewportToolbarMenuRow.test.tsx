import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '../ui/Tooltip';
import { ViewportToolbarOverflowMenu } from './ViewportToolbarOverflowMenu';
import type { ViewportToolbarAction } from './viewportToolbarLayout';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Radix's popper measures; jsdom has nothing to measure, and the rows are the subject here. */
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
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;

/** What a test sets on a row's action. */
type RowProps = Partial<Pick<ViewportToolbarAction, 'id' | 'label' | 'title' | 'disabled'>>;

const verb = (props: RowProps = {}): ViewportToolbarAction => ({
  kind: 'action',
  id: 'reset-view',
  label: 'Reset view',
  icon: null,
  onSelect: () => {},
  ...props,
});

const mode = (props: RowProps = {}): ViewportToolbarAction => ({
  kind: 'action',
  id: 'layer-labels',
  label: 'Labels',
  icon: null,
  checked: true,
  onSelect: () => {},
  ...props,
});

/** The rows in a menu, opened, as the bar's `⋯` menus show them. */
function open(...actions: ViewportToolbarAction[]) {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root!.render(
      <TooltipProvider>
        <ViewportToolbarOverflowMenu groups={[{ id: 'rows', items: actions }]} label="More" />
      </TooltipProvider>
    )
  );
  const trigger = container.querySelector('button[aria-label="More"]');
  act(() => {
    trigger?.dispatchEvent(
      new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 })
    );
    trigger?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
}

/** A row by its role and its name, wherever the menu is portalled. */
function row(role: 'menuitem' | 'menuitemcheckbox', name: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>(`[role="menu"] [role="${role}"]`)].find(
    (element) => element.textContent === name
  );
  if (!found) throw new Error(`no ${role} named ${name}`);
  return found;
}

beforeEach(() => stubLayoutApis());

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('ViewportToolbarMenuRow', () => {
  it('gives a verb row and a mode row its action’s title as its tooltip', () => {
    open(
      verb({ title: 'Tilt back to the step’s own view' }),
      mode({ title: 'Show the labels on the tree' })
    );
    expect(row('menuitem', 'Reset view').getAttribute('title')).toBe(
      'Tilt back to the step’s own view'
    );
    expect(row('menuitemcheckbox', 'Labels').getAttribute('title')).toBe(
      'Show the labels on the tree'
    );
  });

  it('keeps the title on a disabled row, as a right-click menu’s rows keep their hints', () => {
    open(verb({ disabled: true, title: 'Fold a step first' }));
    const disabled = row('menuitem', 'Reset view');
    expect(disabled.hasAttribute('data-disabled')).toBe(true);
    expect(disabled.getAttribute('title')).toBe('Fold a step first');
  });

  it('gives a row no tooltip when its action has no title, or one that repeats its label', () => {
    open(
      verb(),
      verb({ id: 'fit', label: 'Fit', title: 'Fit' }),
      mode(),
      mode({ id: 'layer-grid', label: 'Grid', title: 'Grid' })
    );
    expect(row('menuitem', 'Reset view').hasAttribute('title')).toBe(false);
    expect(row('menuitem', 'Fit').hasAttribute('title')).toBe(false);
    expect(row('menuitemcheckbox', 'Labels').hasAttribute('title')).toBe(false);
    expect(row('menuitemcheckbox', 'Grid').hasAttribute('title')).toBe(false);
  });
});
