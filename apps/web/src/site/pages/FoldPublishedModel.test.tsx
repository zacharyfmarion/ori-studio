import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accessibleName, allByRole, byRole } from '../../test/roleQueries';
import { TREE_CARD } from './foldPageFigures';
import { FoldPublishedModel } from './FoldPublishedModel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { trackDesignerLink } = vi.hoisted(() => ({ trackDesignerLink: vi.fn() }));
vi.mock('../../analytics', () => ({ trackDesignerLink }));

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(path = '/origami-folding/'): HTMLDivElement {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root?.render(
      <MemoryRouter initialEntries={[path]}>
        <FoldPublishedModel />
      </MemoryRouter>
    )
  );
  return container;
}

beforeEach(() => {
  trackDesignerLink.mockClear();
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

describe('FoldPublishedModel', () => {
  it('names the model and its designer, and says which workspace made what', () => {
    const published = render();

    expect(byRole(published, 'heading', 'Christmas Tree Card').tagName).toBe('H3');
    // The block is the model's: it takes its name from the heading.
    const block = published.querySelector('article');
    expect(block && accessibleName(block)).toBe('Christmas Tree Card');

    const facts = [...published.querySelectorAll('dl > div')].map((fact) => [
      fact.querySelector('dt')?.textContent,
      ...[...fact.querySelectorAll('dd')].map((said) => said.textContent),
    ]);
    expect(facts).toEqual([
      ['Designer and diagrammer', 'FoxInTheClouds'],
      ['Folding sequence', '56 steps', 'Made in the Fold workspace'],
      ['Diagram', '59 steps on 11 pages', 'Finished in the Diagram workspace'],
    ]);
  });

  it('shows the sequence’s window, then the first page of the diagram, each over its fact', () => {
    const published = render();

    const pictures = [...published.querySelectorAll('img')];
    expect(pictures).toHaveLength(2);
    for (const picture of pictures) expect(picture.alt.length).toBeGreaterThan(40);
    const [capture, page] = pictures;
    expect(capture?.alt).toContain('the last step');
    expect(page?.getAttribute('src')).toBe(TREE_CARD.page.src);
    // The page's own size, so the browser keeps its place before it has loaded.
    expect(page?.getAttribute('width')).toBe(String(TREE_CARD.page.width));
    expect(page?.getAttribute('height')).toBe(String(TREE_CARD.page.height));

    // Read in order: the window, what it is, the page, what it is.
    const order = [
      ...published.querySelectorAll('img, [data-of="sequence"], [data-of="diagram"]'),
    ].map((part) => part.getAttribute('data-of') ?? (part === capture ? 'window' : 'page'));
    expect(order).toEqual(['window', 'sequence', 'page', 'diagram']);
  });

  it('links to where the designer offers the diagram, and counts the link being followed', () => {
    const published = render();

    const link = byRole(published, 'link', 'Get the diagram on Ko-fi');
    expect(link.getAttribute('href')).toBe('https://ko-fi.com/s/d2bcfb8ed8');
    expect(trackDesignerLink).not.toHaveBeenCalled();

    // The click is the reader's; the page it would open is not this test's to load.
    link.addEventListener('click', (event) => event.preventDefault());
    act(() => link.click());
    expect(trackDesignerLink).toHaveBeenCalledTimes(1);
    expect(trackDesignerLink).toHaveBeenCalledWith({
      model: 'christmas-tree-card',
      surface: 'fold-page',
    });
  });

  it.each([
    ['/origami-folding/', '/origami-diagrams/'],
    ['/ja/origami-folding/', '/ja/origami-diagrams/'],
  ])('on %s, leads on to the page about the workspace that finished the diagram', (path, to) => {
    const published = render(path);

    expect(allByRole(published, 'link')).toHaveLength(2);
    const onward = byRole(published, 'link', 'Finished in the Diagram workspace');
    expect(onward.getAttribute('href')).toBe(to);
    // Following it is ordinary navigation, not the designer's link.
    expect(trackDesignerLink).not.toHaveBeenCalled();
  });
});
