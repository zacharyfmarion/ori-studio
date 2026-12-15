import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FoldOrderConstraints } from '../../../fold/orders/useFoldOrderConstraints';
import { FoldOrderChooser } from './FoldOrderChooser';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const props = () => ({
  index: 0,
  count: 3,
  exact: true,
  ready: true,
  waiting: false,
  onStep: vi.fn(),
  onBack: vi.fn(),
  onAccept: vi.fn(),
});

it('previews the first order without accepting it; cycling and explicit acceptance are separate', () => {
  const p = props();
  act(() => root.render(<FoldOrderChooser {...p} />));
  expect(p.onAccept).not.toHaveBeenCalled();
  expect(host.textContent).toContain('Order 1 of 3');
  act(() => host.querySelector<HTMLButtonElement>('[aria-label="Next layer order"]')!.click());
  expect(p.onStep).toHaveBeenCalledWith(1);
  expect(p.onAccept).not.toHaveBeenCalled();
  act(() => host.querySelector<HTMLButtonElement>('[data-fold-order-accept]')!.click());
  expect(p.onAccept).toHaveBeenCalledOnce();
  expect(host.textContent).not.toContain('Spread');
});

it('keeps the orders found named while a search for more runs, offers Stop in place of Find more, and says when none are left', () => {
  const p = {
    ...props(),
    count: 1,
    exact: false,
    ready: false,
    waiting: true,
    searching: true,
    onSearch: vi.fn(),
    onStop: vi.fn(),
  };
  act(() => root.render(<FoldOrderChooser {...p} />));
  expect(host.textContent).toContain('Order 1 of 1 found');
  expect(host.textContent).toContain('Searching for more orders');
  expect(host.textContent).not.toContain('Search incomplete');
  const buttons = () => [...host.querySelectorAll('button')].map((b) => b.textContent);
  expect(buttons()).not.toContain('Find more orders');
  act(() =>
    [...host.querySelectorAll('button')].find((b) => b.textContent === 'Stop searching')!.click()
  );
  expect(p.onStop).toHaveBeenCalledOnce();
  // Finished: an exact count after a search says there are no others.
  act(() => root.render(<FoldOrderChooser {...props()} count={1} searched />));
  expect(host.textContent).toContain('There are no other orders');
  expect(buttons()).not.toContain('Stop searching');
  // Exact without a search for more says nothing of the kind.
  act(() => root.render(<FoldOrderChooser {...props()} />));
  expect(host.textContent).not.toContain('no other orders');
});

it('cannot accept a candidate while it is loading, and names incomplete searches honestly', () => {
  const p = { ...props(), count: 1, exact: false, ready: false, waiting: true, onSearch: vi.fn() };
  act(() => root.render(<FoldOrderChooser {...p} />));
  expect(host.textContent).toContain('Search incomplete');
  act(() => host.querySelector<HTMLButtonElement>('[data-fold-order-accept]')!.click());
  expect(p.onAccept).not.toHaveBeenCalled();
  expect(host.querySelector<HTMLButtonElement>('[aria-label="Next layer order"]')!.disabled).toBe(
    true
  );
});

describe('Add constraints…', () => {
  const constrain = (over: Partial<FoldOrderConstraints> = {}): FoldOrderConstraints => ({
    offer: 'ready',
    busy: false,
    failed: null,
    open: vi.fn(() => true),
    prefetch: vi.fn(),
    ...over,
  });
  const button = () => host.querySelector<HTMLButtonElement>('[data-fold-order-constrain]');

  it('opens the Layer order dialog on the order previewed, and is not there where a review offers none', () => {
    act(() => root.render(<FoldOrderChooser {...props()} />));
    expect(button()).toBeNull();
    const c = constrain();
    act(() => root.render(<FoldOrderChooser {...props()} constrain={c} />));
    expect(button()!.textContent).toBe('Add constraints…');
    expect(button()!.disabled).toBe(false);
    act(() => button()!.click());
    expect(c.open).toHaveBeenCalledOnce();
  });

  it('keeps its place, disabled, while the order lands, while it is open, and when the order leaves nothing to choose', () => {
    for (const over of [
      { offer: 'landing' },
      { busy: true },
      { offer: 'no_choice' },
    ] as Partial<FoldOrderConstraints>[]) {
      act(() => root.render(<FoldOrderChooser {...props()} constrain={constrain(over)} />));
      expect(button()!.disabled, JSON.stringify(over)).toBe(true);
    }
    expect(button()!.title).toContain('no layers to choose');
    act(() => root.render(<FoldOrderChooser {...props()} waiting constrain={constrain()} />));
    expect(button()!.disabled).toBe(true);
  });

  it('says under it why it could not open, or could not add the order chosen', () => {
    act(() =>
      root.render(<FoldOrderChooser {...props()} constrain={constrain({ failed: 'open' })} />)
    );
    expect(host.querySelector('[role="alert"]')!.textContent).toContain('can’t open on this order');
    act(() =>
      root.render(<FoldOrderChooser {...props()} constrain={constrain({ failed: 'apply' })} />)
    );
    expect(host.querySelector('[role="alert"]')!.textContent).toContain(
      'could not be added as a step'
    );
  });
});
