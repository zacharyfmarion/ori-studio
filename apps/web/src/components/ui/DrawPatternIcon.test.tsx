import { act, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { Pencil, type LucideIcon } from 'lucide-react';
import { expect, it } from 'vitest';
import { DrawPatternIcon } from './DrawPatternIcon';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('goes where a lucide icon does, drawn on the same terms', () => {
  const icons: readonly LucideIcon[] = [Pencil, DrawPatternIcon];
  const host = document.createElement('div');
  const root = createRoot(host);
  const ref = createRef<SVGSVGElement>();
  act(() =>
    root.render(
      icons.map((Icon, index) => (
        <Icon key={index} ref={index === 1 ? ref : undefined} size={16} data-mark="" />
      ))
    )
  );
  const [pencil, drawn] = [...host.querySelectorAll('svg')];
  expect(ref.current).toBe(drawn);
  const attributes = [
    'width',
    'height',
    'viewBox',
    'fill',
    'stroke',
    'stroke-width',
    'stroke-linecap',
    'stroke-linejoin',
    'aria-hidden',
    'data-mark',
  ];
  const read = (svg?: Element) => attributes.map((name) => [name, svg?.getAttribute(name)]);
  expect(read(drawn)).toEqual(read(pencil));
  act(() => root.unmount());
});
