import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ToolRailLayout } from './ToolRailLayout';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const render = (rail: ReactNode) =>
  act(() =>
    root.render(
      <ToolRailLayout rail={rail}>
        <canvas />
      </ToolRailLayout>
    )
  );
const layout = () => host.querySelector<HTMLElement>('[data-rail-layout]')!;
const parts = () => [...layout().children].map((child) => child.tagName);

describe('the tool rail’s column', () => {
  it('puts the rail before the canvas, and gives it a column', () => {
    render(<aside />);
    expect(parts()).toEqual(['ASIDE', 'CANVAS']);
    expect(layout().hasAttribute('data-rail')).toBe(true);
  });

  it('has no column without a rail', () => {
    for (const none of [null, false]) {
      render(none);
      expect(parts()).toEqual(['CANVAS']);
      expect(layout().hasAttribute('data-rail')).toBe(false);
    }
  });

  it('keeps the same canvas as the rail comes and goes', () => {
    render(null);
    const canvas = host.querySelector('canvas');
    render(<aside />);
    expect(host.querySelector('canvas')).toBe(canvas);
    render(null);
    expect(host.querySelector('canvas')).toBe(canvas);
  });
});
