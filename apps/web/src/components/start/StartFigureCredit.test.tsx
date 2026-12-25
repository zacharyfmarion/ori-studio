import i18n from 'i18next';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { allByRole, byRole } from '../../test/roleQueries';
import { StartFigureCredit } from './StartFigureCredit';
import type { StartFigureId } from './startFigures';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { trackDesignerLink } = vi.hoisted(() => ({ trackDesignerLink: vi.fn() }));
vi.mock('../../analytics', () => ({ trackDesignerLink }));

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  trackDesignerLink.mockClear();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(figure: StartFigureId, shown = true) {
  act(() => root.render(<StartFigureCredit figure={figure} shown={shown} />));
}

/** Follow a link as a reader would, without loading what it opens. */
function follow(link: HTMLElement) {
  link.addEventListener('click', (event) => event.preventDefault());
  act(() => link.click());
}

describe('StartFigureCredit', () => {
  it('names the tree card’s designer, and links to where they offer its diagram', () => {
    render('christmas-tree-card');

    expect(container.textContent).toContain('Designed by FoxInTheClouds');
    // They have no page of their own to link the name to.
    expect(allByRole(container, 'link')).toHaveLength(1);
    const link = byRole(container, 'link', 'Get the diagram on Ko-fi');
    expect(link.getAttribute('href')).toBe('https://ko-fi.com/s/d2bcfb8ed8');

    follow(link);
    expect(trackDesignerLink).toHaveBeenCalledExactlyOnceWith({
      model: 'christmas-tree-card',
      surface: 'start-screen',
    });
  });

  it('names the right designer over a cached catalog from before there were several', async () => {
    // The service worker serves the last visit's catalog to the new build once.
    const stale = i18n.createInstance();
    await stale.use(initReactI18next).init({
      lng: 'en',
      resources: {
        en: { common: { startFigure: { credit: 'Designed by <2>Brandon Wong</2>' } } },
      },
    });
    act(() =>
      root.render(
        <I18nextProvider i18n={stale}>
          <StartFigureCredit figure="christmas-tree-card" shown />
        </I18nextProvider>
      )
    );
    expect(container.textContent).toContain('Designed by FoxInTheClouds');
  });

  it('links a designer’s name to their page, and offers no diagram where there is none', () => {
    render('penguin');

    expect(container.textContent).toBe('Designed by Brandon Wong');
    const link = byRole(container, 'link', 'Brandon Wong');
    expect(link.getAttribute('href')).toBe('https://www.instagram.com/theplantpsychologist');

    follow(link);
    expect(trackDesignerLink).toHaveBeenCalledExactlyOnceWith({
      model: 'penguin',
      surface: 'start-screen',
    });
  });

  it('links the woven heart to its designer’s page, and to no diagram', () => {
    render('woven-heart');

    expect(container.textContent).toBe('Designed by Neel Origami');
    expect(allByRole(container, 'link')).toHaveLength(1);
    const link = byRole(container, 'link', 'Neel Origami');
    expect(link.getAttribute('href')).toBe('https://www.instagram.com/neel.origami/');

    follow(link);
    expect(trackDesignerLink).toHaveBeenCalledExactlyOnceWith({
      model: 'woven-heart',
      surface: 'start-screen',
    });
  });

  it('waits for the figure before it appears', () => {
    render('christmas-tree-card', false);
    expect(container.querySelector('[data-shown]')).toBeNull();
    render('christmas-tree-card', true);
    expect(container.querySelector('[data-shown]')).not.toBeNull();
  });
});
