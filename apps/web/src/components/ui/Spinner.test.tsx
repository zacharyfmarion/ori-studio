import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { byRole } from '../../test/roleQueries';
import { PictureLoading } from './PictureLoading';
import { Spinner } from './Spinner';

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

const render = (node: ReactNode) => act(() => root.render(node));

describe('Spinner', () => {
  it('is decoration beside the words that say what is under way', () => {
    render(<Spinner size={13} />);
    const spinner = host.querySelector('svg[data-spinner]');
    expect(spinner?.getAttribute('aria-hidden')).toBe('true');
    expect(spinner?.hasAttribute('role')).toBe(false);
    expect([spinner?.getAttribute('width'), spinner?.getAttribute('height')]).toEqual(['13', '13']);
  });

  it('is an image named for what is under way, given a label', () => {
    render(<Spinner label="Loading the picture" />);
    const spinner = byRole(host, 'img', 'Loading the picture');
    expect(spinner.hasAttribute('aria-hidden')).toBe(false);
    expect(spinner.getAttribute('width')).toBe('16');
  });

  it('is the spinner a picture on its way shows, hidden and as large as before', () => {
    render(<PictureLoading />);
    const spinner = host.querySelector('[data-picture-loading] > svg[data-spinner]');
    expect(spinner?.getAttribute('aria-hidden')).toBe('true');
    expect(spinner?.getAttribute('width')).toBe('16');
  });
});
