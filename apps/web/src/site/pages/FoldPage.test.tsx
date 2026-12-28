import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PHONE_MEDIA_QUERY } from '../../platform/mobileSurface';
import { accessibleName, allByRole, byRole } from '../../test/roleQueries';
import { FoldPage } from './FoldPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { track } = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock('../../analytics', async (original) => ({
  ...(await original<typeof import('../../analytics')>()),
  track,
}));

/** The folds with tools of their own, in the page's order. */
const FOLDS = [
  'Inside reverse fold',
  'Outside reverse fold',
  'Squash fold',
  'Petal fold',
  'Rabbit ear',
  'Crimp',
  'Swivel fold',
  'Collapse',
];

let root: Root | null = null;
let container: HTMLDivElement | null = null;

/**
 * The page as a device shows it: a phone answers the phone query, and nothing else does.
 * Every reader here has asked for less motion, so the hero holds still and no timer runs.
 */
function render(device: 'phone' | 'desktop'): HTMLElement {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches:
        query === '(prefers-reduced-motion: reduce)' ||
        (query === PHONE_MEDIA_QUERY && device === 'phone'),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
  );
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root?.render(
      <MemoryRouter initialEntries={['/origami-folding/']}>
        <FoldPage />
      </MemoryRouter>
    )
  );
  return byRole(container, 'region', 'Every fold is a tool');
}

/** The slides of the section's slideshow, in order. */
function slides(section: HTMLElement): HTMLElement[] {
  return allByRole(section, 'group').filter(
    (group) => group.getAttribute('aria-roledescription') === 'slide'
  );
}

beforeEach(() => {
  track.mockClear();
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('FoldPage: the folds with tools of their own', () => {
  it('lays them out as a list of eight cards where there is room, each with its picture', () => {
    const section = render('desktop');

    const cards = [...section.querySelectorAll('ul > li')];
    expect(cards.map((card) => card.querySelector('h3')?.textContent)).toEqual(FOLDS);
    for (const card of cards) {
      const picture = card.querySelector('img');
      expect(picture?.getAttribute('src')).toMatch(/^\/fold-page\/[a-z-]+\.svg$/);
      expect(picture?.getAttribute('alt')).toBe(
        `${card.querySelector('h3')?.textContent}: the step as a diagram draws it, then the paper it leaves.`
      );
      expect(card.querySelector('p')?.textContent).toBeTruthy();
    }
    expect(slides(section)).toEqual([]);
  });

  it('shows them one at a time on a phone, in a slideshow of eight, and not as a column', () => {
    const section = render('phone');

    expect(section.querySelectorAll('ul > li')).toHaveLength(0);
    const shown = slides(section);
    expect(shown.map((slide) => slide.querySelector('h3')?.textContent)).toEqual(FOLDS);
    // The track is what a keyboard lands on, and it says what it holds.
    const [slideshow] = allByRole(section, 'group').filter((group) => !shown.includes(group));
    expect(slideshow && accessibleName(slideshow)).toBe('Fold tools');
    expect(slideshow?.tabIndex).toBe(0);
    // One fold on show; the rest are there to be swiped to, and are not read out.
    expect(shown.filter((slide) => slide.getAttribute('aria-hidden') !== 'true')).toEqual([
      shown[0],
    ]);
    // The same picture and the same words a card has.
    for (const slide of shown) {
      const name = slide.querySelector('h3')?.textContent;
      const picture = slide.querySelector('figure img');
      expect(picture?.getAttribute('src')).toMatch(/^\/fold-page\/[a-z-]+\.svg$/);
      expect(picture?.getAttribute('alt')).toBe(
        `${name}: the step as a diagram draws it, then the paper it leaves.`
      );
      expect(slide.querySelector('p')?.textContent).toBeTruthy();
    }
    // A dot each, named for its fold.
    for (const fold of FOLDS) expect(byRole(section, 'button', fold)).toBeTruthy();
    // What else there is still follows them.
    expect(section.textContent).toContain(
      'Pleats, tucks, open sinks, closed sinks and unsinks have tools of their own too.'
    );
  });

  it('shows the fold whose dot is pressed, and reports it once it has come to rest', () => {
    vi.useFakeTimers();
    const section = render('phone');
    const shown = slides(section);
    const slideshow = shown[0]!.parentElement!;
    // jsdom lays nothing out and scrolls nothing: the track is given a width and a scroll, as the carousel's own
    // tests give it.
    Object.defineProperty(slideshow, 'clientWidth', { configurable: true, value: 350 });
    Object.defineProperty(slideshow, 'scrollTo', {
      configurable: true,
      value: ({ left = 0 }: ScrollToOptions) => {
        slideshow.scrollLeft = left;
      },
    });

    act(() => byRole(section, 'button', 'Crimp').click());
    expect(slideshow.scrollLeft).toBe(5 * 350);
    expect(shown.filter((slide) => slide.getAttribute('aria-hidden') !== 'true')).toEqual([
      shown[5],
    ]);
    expect(track).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith('landing feature opened', { feature: 'fold-tool-crimp' });
  });

  it('keeps the three pictures of the sequence section as cards on a phone', () => {
    render('phone');
    const sequence = byRole(container!, 'region', 'Work on the whole sequence');
    // Its cards are the ones with a picture; the points after them have none.
    const pictured = [...sequence.querySelectorAll('ul > li')].filter((card) =>
      card.querySelector('img')
    );
    expect(pictured.map((card) => card.querySelector('h3')?.textContent)).toEqual([
      'Repeat',
      'Unfold to step',
      'Import crease pattern',
    ]);
    expect(slides(sequence)).toEqual([]);
  });
});
