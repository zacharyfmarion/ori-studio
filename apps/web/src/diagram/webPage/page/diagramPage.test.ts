// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accessibleName, allByRole, byRole, queryByRole } from '../../../test/roleQueries';
import { recordedStrip } from '../../player/recordedDiagram.testSupport';
import { previewShown } from './pagePreview';
import {
  browserOf,
  COVER_WORDS,
  openPage,
  pageDataOf,
  type Browser,
} from './diagramPage.testSupport';

/** Of the strip: 1, a turn, 2, 3, and 4, which is a picture. */
const LAST = 4;

let browser: Browser;
/** Each page listens to the document; a test's own stop listening with it. */
let stop: AbortController;

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/strip.html');
  stop = new AbortController();
  const { addEventListener } = EventTarget.prototype;
  vi.spyOn(EventTarget.prototype, 'addEventListener').mockImplementation(function (
    this: EventTarget,
    kind,
    listener,
    options
  ) {
    const own = typeof options === 'object' ? options : { capture: options };
    addEventListener.call(this, kind, listener, { ...own, signal: stop.signal });
  });
  browser = browserOf();
});
afterEach(() => {
  stop.abort();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const button = (name: string) => byRole(document.body, 'button', name) as HTMLButtonElement;
const press = (name: string) => button(name).click();
const key = (name: string, on: Element = document.body, more: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', {
    ...{ key: name, bubbles: true, cancelable: true },
    ...more,
  });
  on.dispatchEvent(event);
  return event.defaultPrevented;
};
const place = () => document.querySelector<HTMLElement>('[data-place]')!.dataset.place;
const view = () => document.querySelector<HTMLElement>('[data-place]')!.dataset.view;
const sentence = () => document.querySelector('[aria-live]')!.textContent;
const strip = () => byRole(document.body, 'navigation', 'Steps');
const pick = (name: string) => byRole(strip(), 'button', name).click();
const where = () => document.querySelector('header p')!.textContent;
const isPressed = (name: string) => button(name).getAttribute('aria-pressed') === 'true';

describe('going through a page', () => {
  it('begins with a cover, which leads to the first step', async () => {
    await openPage(pageDataOf(), browser);
    expect(document.querySelector('h1')!.textContent).toBe('Strip');
    expect([place(), view()]).toEqual(['cover', 'cover']);
    press('Start folding');
    expect([place(), view(), sentence()]).toEqual(['0', 'model', '1Fold the end over.']);
    expect(where()).toBe('Step 1 of 4');
  });

  it('counts a turn of the model as part of the step before it, and shows a picture of it', async () => {
    await openPage(pageDataOf(), browser);
    pick('Turn the model over.');
    expect([place(), sentence()]).toEqual(['1', 'Turn the model over.']);
    expect(where()).toBe('Step 1 of 4');
    expect(document.querySelector('[aria-live] img')).not.toBeNull();
  });

  it('leads from the first step back to the cover, and from the last one too', async () => {
    await openPage(pageDataOf(), browser);
    press('Start folding');
    press('Previous');
    expect(place()).toBe('cover');
    pick('Step 4: The finished model.');
    expect(place()).toBe(String(LAST));
    press('Start over');
    expect(place()).toBe('cover');
    // They have begun again: it offers no step to go on from.
    expect(button('Start folding')).toBeTruthy();
  });

  it('leads from the last step to the cover only once that is there', async () => {
    await openPage(pageDataOf(), browser);
    pick('Step 3: Fold it some other way.');
    await browser.frames.pass(2000);
    press('Next');
    press('Start over');
    expect(place()).toBe(String(LAST));
    await browser.frames.pass(2000);
    press('Start over');
    expect(place()).toBe('cover');
  });

  it('folds a step before it leads to the next, which whoever asks again has at once', async () => {
    await openPage(pageDataOf(), browser);
    press('Start folding');
    await browser.frames.pass(300);
    press('Next');
    await browser.frames.pass(600);
    expect([place(), !!button('Pause')]).toEqual(['0', true]);
    press('Next');
    expect(place()).toBe('1');
  });

  it('tells whoever listens which step shows', async () => {
    await openPage(pageDataOf(), browser);
    press('Start folding');
    const current = allByRole(strip(), 'button').filter((one) => one.ariaCurrent !== null);
    expect(current.map(accessibleName)).toEqual(['Step 1: Fold the end over.']);
  });

  it('has the steps go along by a wheel that goes up and down', async () => {
    await openPage(pageDataOf(), browser);
    const turn = (by: WheelEventInit) => {
      const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...by });
      strip().dispatchEvent(event);
      return [strip().scrollLeft, event.defaultPrevented];
    };
    expect(turn({ deltaY: 120 })).toEqual([120, true]);
    expect(turn({ deltaY: -50 })).toEqual([70, true]);
    // The browser does these itself: two fingers that go along, and a page made larger.
    expect(turn({ deltaX: 40, deltaY: 3 })).toEqual([70, false]);
    expect(turn({ deltaY: 120, ctrlKey: true })).toEqual([70, false]);
  });

  it('leads out of it in a tab of its own, which is not told of the page', async () => {
    await openPage(pageDataOf(), browser);
    const links = allByRole(document.body, 'link') as HTMLAnchorElement[];
    expect(links.map(({ href }) => new URL(href).hostname)).toEqual(
      expect.arrayContaining(['oristudio.dev', 'kei-morisue.github.io'])
    );
    for (const { target, rel } of links) {
      expect([target, rel]).toEqual(['_blank', 'noopener noreferrer']);
    }
  });

  it('has no numbers where its author hides them', async () => {
    const diagram = recordedStrip();
    await openPage(
      pageDataOf({ diagram: { ...diagram, script: { ...diagram.script, hidesNumbers: true } } }),
      browser
    );
    press('Start folding');
    expect(sentence()).toBe('Fold the end over.');
    expect(strip().textContent).toBe('');
  });
});

describe('coming back to a page', () => {
  it('offers to go on from the step the reader was at', async () => {
    await openPage(pageDataOf(), browser);
    pick('Step 3: Fold it some other way.');
    expect(window.location.hash).toBe('#step-3');

    window.history.replaceState(null, '', '/strip.html');
    await openPage(pageDataOf(), browser);
    expect(place()).toBe('cover');
    press('Continue from step 3');
    expect(place()).toBe('3');
  });

  it('begins at the first step for whoever was at the last', async () => {
    await openPage(pageDataOf(), browser);
    pick('Step 4: The finished model.');
    pick('Strip');
    press('Start folding');
    expect(place()).toBe('0');
  });

  it('opens at the step that its address asks for, and at the cover for one it has not', async () => {
    window.history.replaceState(null, '', '/strip.html#step-2');
    await openPage(pageDataOf(), browser);
    expect(place()).toBe('2');
    window.history.replaceState(null, '', '/strip.html#step-40');
    await openPage(pageDataOf(), browser);
    expect(place()).toBe('cover');
  });

  it('keeps the rest of its address', async () => {
    window.history.replaceState(null, '', '/strip.html?from=club');
    await openPage(pageDataOf(), browser);
    press('Start folding');
    expect(window.location.href).toMatch(/strip\.html\?from=club#step-1$/);
    press('Previous');
    expect(window.location.href).toMatch(/strip\.html\?from=club$/);
  });

  it('leaves nothing behind where its author looks at it', async () => {
    await openPage(pageDataOf(), browser, { place: 2, hasPattern: true });
    expect([place(), view()]).toEqual(['2', 'both']);
    expect(previewShown(document)).toEqual({ place: 2, hasPattern: true });
    for (const name of ['Next', 'Slow']) press(name);
    byRole(document.body, 'switch', 'Animations').click();
    expect([localStorage.length, window.location.hash]).toEqual([0, '']);
  });
});

describe('the keys', () => {
  it('go from step to step, play, and choose what is seen', async () => {
    await openPage(pageDataOf(), browser);
    expect(key('ArrowRight')).toBe(true);
    expect(place()).toBe('0');
    expect(key(' ')).toBe(true);
    await browser.frames.pass(32);
    expect(button('Pause')).toBeTruthy();
    expect(key('c')).toBe(true);
    expect(view()).toBe('both');
    expect(key('ArrowLeft')).toBe(true);
    expect(place()).toBe('cover');
  });

  it('go on from the cover to the first step, whichever the reader was at', async () => {
    await openPage(pageDataOf(), browser);
    for (const was of ['Step 3: Fold it some other way.', 'Step 4: The finished model.']) {
      pick(was);
      await browser.frames.pass(2000);
      pick('Strip');
      key('ArrowRight');
      expect(place()).toBe('0');
      await browser.frames.pass(2000);
    }
  });

  it('go no further than the last step while one is held, and do nothing else again', async () => {
    await openPage(pageDataOf(), browser);
    const hold = (name: string) => key(name, document.body, { repeat: true });
    expect([hold('ArrowRight'), place()]).toEqual([true, 'cover']);
    key('ArrowRight');
    for (let k = 0; k < 2 * LAST; k += 1) {
      expect(hold('ArrowRight')).toBe(true);
      await browser.frames.pass(2000);
    }
    expect(place()).toBe(String(LAST));
    key('ArrowLeft');
    await browser.frames.pass(2000);
    key('c');
    expect([hold('c'), view()]).toEqual([true, 'both']);
  });

  it('do nothing on the cover that is about a step', async () => {
    await openPage(pageDataOf(), browser);
    expect(['c', 'f', 'r', 'v', ' ', 'Escape'].map((name) => key(name))).not.toContain(true);
    expect(view()).toBe('cover');
  });

  it('are left to the browser, and to what has them for itself', async () => {
    await openPage(pageDataOf(), browser);
    press('Start folding');
    expect(key('r', document.body, { metaKey: true })).toBe(false);
    expect(key(' ', button('Previous'))).toBe(false);
    const slider = document.querySelector('input[aria-label="How far this step is folded"]')!;
    expect(key('ArrowRight', slider)).toBe(true);
    await browser.frames.pass(32);
    expect([place(), slider.getAttribute('aria-valuetext')]).toEqual(['0', '5% folded']);
  });

  it('are the page’s again once a pointer has let go of what would have them', async () => {
    await openPage(pageDataOf(), browser);
    press('Start folding');
    const letGo = (one: HTMLElement) => {
      one.focus();
      one.dispatchEvent(new Event('pointerup', { bubbles: true }));
      return document.activeElement!;
    };
    expect(key(' ', letGo(button('Repeat each step')))).toBe(true);
    await browser.frames.pass(32);
    expect(button('Pause')).toBeTruthy();
    key(
      'ArrowRight',
      letGo(document.querySelector('input[aria-label="How far this step is folded"]')!)
    );
    expect(place()).toBe('1');
  });
});

describe('what can be chosen of the view', () => {
  const panel = () => byRole(document.body, 'complementary', 'View');
  const opener = () => button('View');
  const isOut = () => opener().getAttribute('aria-expanded') === 'true';

  it('is beside the steps on a wide screen, until it is put away', async () => {
    await openPage(pageDataOf(), browser);
    press('Start folding');
    expect(isOut()).toBe(true);
    expect(key('Escape')).toBe(false);
    opener().click();
    expect([isOut(), panel().inert]).toEqual([false, true]);
  });

  it('is a drawer on a narrow one, which a button opens, and Escape closes', async () => {
    browser.widen(390);
    await openPage(pageDataOf(), browser);
    // Out of reach, where nothing of it is to be seen.
    expect(panel().hasAttribute('inert')).toBe(true);
    press('Start folding');
    expect(isOut()).toBe(false);
    opener().click();
    expect([isOut(), document.activeElement]).toEqual([true, panel()]);
    // Before it has come all the way in, too.
    expect(key('Escape')).toBe(true);
    expect([isOut(), document.activeElement]).toEqual([false, opener()]);
  });

  it('goes over to the other when the screen is turned', async () => {
    await openPage(pageDataOf(), browser);
    press('Start folding');
    browser.widen(390);
    expect(isOut()).toBe(false);
    browser.widen(1280);
    expect(isOut()).toBe(true);
  });

  it('shows and hides the crease pattern, and says so of a step without one', async () => {
    await openPage(pageDataOf(), browser);
    press('Start folding');
    const toggle = byRole(document.body, 'switch', 'Crease pattern');
    toggle.click();
    expect([view(), toggle.getAttribute('aria-checked')]).toEqual(['both', 'true']);
    expect(document.querySelector('figcaption')!.textContent).toBe('Mountain and valley folds.');
    pick('Turn the model over.');
    await browser.frames.pass(2000);
    expect(document.querySelector('figcaption')!.textContent).toBe(
      'No crease pattern for this step'
    );
  });

  it('has nothing of a crease pattern where its author left them out', async () => {
    await openPage(pageDataOf({ diagram: recordedStrip() }), browser);
    press('Start folding');
    expect(queryByRole(document.body, 'switch', 'Crease pattern')).toBeNull();
    key('c');
    expect(view()).toBe('model');
  });

  it('opens the layers of one step in another way, until they are reset', async () => {
    await openPage(pageDataOf(), browser);
    const at = async (name: string) => {
      pick(name);
      await browser.frames.pass(300);
    };
    const reset = button('Reset this step’s layers');
    const way = () => [...['Default', 'Affine', 'Depth'].filter(isPressed), reset.disabled];
    await at('Step 2: It looks like this.');
    expect(way()).toEqual(['Depth', true]);
    press('Affine');
    await browser.frames.pass(32);
    expect(way()).toEqual(['Affine', false]);
    expect(button('Top')).toBeTruthy();
    await at('Step 3: Fold it some other way.');
    expect(way()).toEqual(['Default', true]);
    await at('Step 2: It looks like this.');
    expect(way()).toEqual(['Affine', false]);
    reset.click();
    await browser.frames.pass(1000);
    expect(way()).toEqual(['Depth', true]);
  });

  it('has the app’s rows for each kind of spread, with its values in them', async () => {
    await openPage(pageDataOf(), browser);
    pick('Step 2: It looks like this.');
    await browser.frames.pass(300);
    const sliderOf = (name: string) =>
      document.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!;
    const shows = (on: Element) => on.closest('[hidden]') === null;
    const pad = byRole(document.body, 'slider', 'Which way the layers open');
    const rows = () => [
      ...['Amount', 'Skew', 'Axis']
        .filter((name) => shows(sliderOf(name)))
        .map((name) => `${name} ${sliderOf(name).getAttribute('aria-valuetext')}`),
      ...['Top', 'Bottom'].filter((name) => shows(button(name)) && isPressed(name)),
      ...(shows(pad) ? ['the pad'] : []),
    ];
    press('Affine');
    await browser.frames.pass(32);
    expect(rows()).toEqual(['Amount 3%', 'Skew 100%', 'Axis 81°', 'Top']);
    // An arrow key goes by one of what is counted, as in the app.
    for (const name of ['Amount', 'Axis']) key('ArrowRight', sliderOf(name));
    sliderOf('Skew').value = '40';
    sliderOf('Skew').dispatchEvent(new Event('input'));
    press('Bottom');
    await browser.frames.pass(32);
    expect(rows()).toEqual(['Amount 4%', 'Skew 40%', 'Axis 82°', 'Bottom']);
    press('Default');
    await browser.frames.pass(32);
    expect(rows()).toEqual(['Amount 7%', 'the pad']);
  });

  it('folds as fast as is chosen, in any diagram', async () => {
    await openPage(pageDataOf(), browser);
    press('Start folding');
    const speeds = () => ['Slow', 'Normal', 'Fast', 'Custom'].filter(isPressed);
    const own = () => document.querySelector<HTMLInputElement>('input[aria-label="Custom speed"]')!;
    const says = () => [...speeds(), own().getAttribute('aria-valuetext')];
    const isOffered = () => own().closest('[hidden]') === null;
    expect([speeds(), isOffered()]).toEqual([['Normal'], false]);
    await browser.frames.pass(300);
    const after = async (ms: number) => {
      press('Before');
      await browser.frames.pass(3000);
      press('Play this step');
      await browser.frames.pass(ms);
      return Number(document.querySelector<HTMLInputElement>('[data-look="fold"]')!.value);
    };
    const normal = await after(900);
    press('Slow');
    expect(await after(900)).toBeLessThan(0.8 * normal);
    // One of their own starts from the speed it was.
    press('Custom');
    expect([says(), isOffered()]).toEqual([['Custom', '0.6×'], true]);
    key('ArrowRight', own());
    expect(says()).toEqual(['Custom', '0.7×']);
    own().value = '1000';
    own().dispatchEvent(new Event('input'));
    expect(says()).toEqual(['Custom', '4×']);
    expect(await after(900)).toBe(1000);

    await openPage(pageDataOf({ cover: { ...COVER_WORDS, title: 'Another' } }), browser);
    expect(says()).toEqual(['Custom', '4×']);
    press('Fast');
    await openPage(pageDataOf(), browser);
    expect(speeds()).toEqual(['Fast']);
  });

  it('has nothing move that was not asked to, where that is turned off', async () => {
    await openPage(pageDataOf(), browser);
    press('Start folding');
    await browser.frames.pass(300);
    const toggle = () => byRole(document.body, 'switch', 'Animations');
    const isOn = () => toggle().getAttribute('aria-checked') === 'true';
    expect(isOn()).toBe(true);
    toggle().click();
    expect(isOn()).toBe(false);
    press('Next');
    await browser.frames.pass(2000);
    // A turn of the model, which would be made of itself.
    expect([place(), isPressed('Before')]).toEqual(['1', true]);
    press('After');
    await browser.frames.pass(16);
    expect([isPressed('After'), !!button('Play this step')]).toEqual([true, true]);

    await openPage(pageDataOf({ cover: { ...COVER_WORDS, title: 'Another' } }), browser);
    expect(isOn()).toBe(false);
  });

  it('is as still at first as the device is to be', async () => {
    const { matchMedia } = window;
    vi.stubGlobal('matchMedia', (query: string) =>
      query.includes('reduced-motion') ? { matches: true } : matchMedia(query)
    );
    await openPage(pageDataOf(), browser);
    const toggle = () => byRole(document.body, 'switch', 'Animations');
    expect(toggle().getAttribute('aria-checked')).toBe('false');
    toggle().click();
    await openPage(pageDataOf(), browser);
    expect(toggle().getAttribute('aria-checked')).toBe('true');
  });

  it('has the paper in another color everywhere', async () => {
    await openPage(pageDataOf(), browser);
    const page = document.querySelector<HTMLElement>('[data-place]')!;
    const field = page.style.getPropertyValue('--field');
    press('Green');
    expect(page.style.getPropertyValue('--paper')).toBe('#4f9e63');
    expect(page.style.getPropertyValue('--field')).not.toBe(field);
    expect(isPressed('Green')).toBe(true);
  });

  it('keeps a small picture where it is until it is there in the other color', async () => {
    await openPage(pageDataOf(), browser);
    const shown = [...document.querySelectorAll<HTMLImageElement>('nav img')];
    expect(shown.some(({ src }) => src.includes('4f9e63'))).toBe(false);
    press('Green');
    expect([...document.querySelectorAll('nav img')]).toEqual(shown);
    expect(shown.every(({ src }) => src.includes('4f9e63'))).toBe(true);
  });

  it('does not have a step read out again for another color', async () => {
    await openPage(pageDataOf(), browser);
    press('Start folding');
    const said = () =>
      [...document.querySelectorAll('[aria-live] > *')].map((one) => one.firstChild);
    const before = said();
    press('Green');
    await browser.frames.pass(32);
    expect(said().every((text, k) => text === before[k])).toBe(true);
  });
});

describe('the room that it has', () => {
  /** jsdom lays nothing out: every element is this large. */
  const sizeOf = (width: number, height: number) => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(height);
  };
  const canvas = () => document.querySelector<HTMLCanvasElement>('main canvas')!;

  it('is drawn as sharp as the screen, also once the window is on another one', async () => {
    sizeOf(600, 400);
    const waiting: (() => void)[] = [];
    const { matchMedia } = window;
    vi.stubGlobal('matchMedia', (query: string) => ({
      ...matchMedia(query),
      addEventListener: (_: string, listener: () => void) =>
        query.includes('resolution') && waiting.push(listener),
    }));
    await openPage(pageDataOf(), browser);
    press('Start folding');
    expect([canvas().width, canvas().height]).toEqual([600, 400]);
    vi.stubGlobal('devicePixelRatio', 2);
    for (const moved of [...waiting]) moved();
    expect([canvas().width, canvas().height]).toEqual([1200, 800]);
  });

  it('has nothing on the model that there is no room for', async () => {
    const left = async (width: number) => {
      sizeOf(width, 400);
      await openPage(pageDataOf(), browser);
      pick('Step 1: Fold the end over.');
      return Object.keys(canvas().parentElement!.dataset);
    };
    expect(await left(400)).toEqual([]);
    expect(await left(320)).toEqual(['wordless']);
    expect(await left(211)).toEqual(['crowded', 'wordless']);
    expect(await left(118)).toEqual(['crowded', 'wordless', 'bare']);
  });
});

describe('a page that cannot draw', () => {
  it('shows each step’s picture, which is told of in words, and nothing to fold it with', async () => {
    browser = browserOf({ hasGl: false });
    await openPage(pageDataOf(), browser);
    press('Start folding');
    const shown = document.querySelector<HTMLImageElement>('main img')!;
    expect([shown.hidden, shown.alt]).toEqual([false, 'Step 1: Fold the end over.']);
    expect(decodeURIComponent(shown.src)).toContain('id="step-0"');
    press('Next');
    expect(place()).toBe('1');
  });
});

it('has what its author wrote as text, and never as markup', async () => {
  const script = '<img src=x onerror=alert(1)>';
  const diagram = recordedStrip();
  const steps = diagram.steps.map((step) => ({ ...step, read: { ...step.read, words: script } }));
  await openPage(
    pageDataOf({
      cover: { ...COVER_WORDS, title: script, subtitle: script, note: script },
      diagram: { ...diagram, steps },
    }),
    browser
  );
  press('Start folding');
  expect(document.querySelector('[onerror]')).toBeNull();
  expect(sentence()).toBe(`1${script}`);
});
