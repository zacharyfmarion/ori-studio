import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FestiveTrim, type FestiveTrimState } from './FestiveTrim';

function trim(state: FestiveTrimState): HTMLElement | null {
  const page = document.createElement('div');
  page.innerHTML = renderToStaticMarkup(<FestiveTrim state={state} />);
  return page.querySelector<HTMLElement>('[data-festive-trim]');
}

describe('FestiveTrim', () => {
  it('is decoration: nothing to read, and nothing to focus', () => {
    const up = trim('up');
    expect(up?.hidden).toBe(false);
    expect(up?.getAttribute('aria-hidden')).toBe('true');
    expect(up?.textContent).toBe('');
    expect(up?.querySelector('a, button, [tabindex]')).toBeNull();
  });

  it('leaves nothing behind when it is not up', () => {
    expect(trim('none')).toBeNull();
  });

  it('is written out of sight on the prerendered page, and is otherwise the same there', () => {
    // The live page takes the place of that copy on screen, flake for flake.
    const held = trim('held');
    expect(held?.hidden).toBe(true);
    held?.removeAttribute('hidden');
    expect(held?.outerHTML).toBe(trim('up')?.outerHTML);
  });
});
