import { act, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, onTestFinished, vi } from 'vitest';
import { useOverflowEnds } from './useOverflowEnds';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Row({ count }: { count: number }) {
  const row = useRef<HTMLDivElement>(null);
  return <div ref={row} data-goes-on={useOverflowEnds(row, count)} />;
}

it('says which ends a row goes on past, but for one that has a bar to scroll it with', () => {
  /** A row 300 wide, of things that are 100 each. */
  const sizes = { offsetHeight: 90, clientHeight: 90, clientWidth: 300, scrollWidth: 300 };
  for (const [name, size] of Object.entries(sizes)) {
    vi.spyOn(HTMLElement.prototype, name as 'offsetHeight', 'get').mockImplementation(
      () => sizes[name as keyof typeof sizes] ?? size
    );
  }
  const host = document.createElement('div');
  const root = createRoot(host);
  onTestFinished(() => {
    act(() => root.unmount());
    vi.restoreAllMocks();
  });
  const show = (count: number) => {
    sizes.scrollWidth = Math.max(300, 100 * count);
    act(() => root.render(<Row count={count} />));
  };
  const row = () => host.querySelector<HTMLElement>('div')!;
  const scrollTo = (left: number) => {
    row().scrollLeft = left;
    act(() => void row().dispatchEvent(new Event('scroll')));
  };
  const goesOn = () => row().dataset.goesOn;

  show(3);
  expect(goesOn()).toBeUndefined();
  show(5);
  expect(goesOn()).toBe('end');
  scrollTo(90);
  expect(goesOn()).toBe('both');
  // Its end, less a part of a px.
  scrollTo(199.5);
  expect(goesOn()).toBe('start');
  sizes.offsetHeight = 101;
  scrollTo(90);
  expect(goesOn()).toBeUndefined();
});
