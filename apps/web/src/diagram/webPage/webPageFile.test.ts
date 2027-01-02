// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordedStrip } from '../player/recordedDiagram.testSupport';
import { browserOf, pageDataOf, picturesOf } from './page/diagramPage.testSupport';
import { unpackPage } from './page/pagePack';
import { previewAsked } from './page/pagePreview';
import { fileHead, pageBody, previewHead, type WebPage } from './webPageFile';

const HOSTILE = '</script><script>alert("&1")</script><!-- \u0000';

const pageOf = (page: Partial<WebPage> = {}): WebPage => {
  const data = page.data ?? pageDataOf();
  return {
    ...{ data, cards: picturesOf(data) },
    ...{ lang: 'en', plainNote: 'These are the pictures only.', style: 'p { color: red }' },
    ...page,
  };
};
const CODE = { script: 'run()', scriptHash: 'sha256-abc=' };
const fileOf = (own: Partial<WebPage> = {}) => {
  const page = pageOf(own);
  return fileHead(page, CODE) + pageBody(page);
};
const parsed = (html: string) => new DOMParser().parseFromString(html, 'text/html');

describe('a diagram’s web page as a file', () => {
  it('has the steps as an ordinary page, for where no script runs', () => {
    const page = parsed(fileOf());
    expect([page.documentElement.lang, page.title]).toEqual(['en', 'Strip']);
    const plain = page.querySelector('article')!;
    expect([...plain.querySelectorAll('h1, article > p')].map((one) => one.textContent)).toEqual([
      'Strip',
      'For tests',
      'Author: Nobody',
      'These are the pictures only.',
    ]);
    const steps = [...plain.querySelectorAll('li')];
    expect(steps.map((step) => step.textContent)).toEqual([
      '1Fold the end over.',
      'Turn the model over.',
      '2It looks like this.',
      '3Fold it some other way.',
      '4The finished model.',
    ]);
    expect(steps.map((step) => step.hasAttribute('data-turn'))).toEqual([
      ...[false, true, false, false, false],
    ]);
    const pictures = steps.map((step) => step.querySelector('img')!);
    expect(pictures.every(({ src }) => src.startsWith('data:'))).toBe(true);
    // A browser opens them as it hides them otherwise, all before anything is to be seen.
    expect(pictures.every((one) => one.getAttribute('loading') === 'lazy')).toBe(true);
  });

  it('has no picture where a step has none, and no numbers where they are hidden', () => {
    const diagram = recordedStrip();
    const data = pageDataOf({
      diagram: { ...diagram, script: { ...diagram.script, hidesNumbers: true } },
    });
    const page = parsed(fileOf({ data, cards: data.diagram.steps.map(() => null) }));
    expect(page.querySelector('li')!.innerHTML).toBe('<p dir="auto">Fold the end over.</p>');
  });

  it('asks nothing of any other place, and runs nothing but its own script', () => {
    const html = fileOf();
    const rules = parsed(html).querySelector('meta[http-equiv]')!.getAttribute('content')!;
    expect(rules).toContain("default-src 'none'");
    expect(rules).toContain("script-src 'sha256-abc=';");
    expect(rules).not.toMatch(/https?:|\*/);
    const addresses = [...html.matchAll(/(?:src|href)="([^"]*)"/g)].map(([, address]) => address);
    expect(addresses.filter((address) => !address!.startsWith('data:'))).toEqual([]);
  });

  it('has nothing in it that an author’s words could begin or end', () => {
    const diagram = recordedStrip();
    const data = pageDataOf({
      cover: {
        ...{ title: HOSTILE, subtitle: HOSTILE, note: HOSTILE },
        credits: [{ label: HOSTILE, value: HOSTILE }],
      },
      diagram: {
        ...diagram,
        steps: diagram.steps.map((step) => ({ ...step, read: { ...step.read, words: HOSTILE } })),
      },
    });
    const page = parsed(fileOf({ data, lang: '"><script>' }));
    expect(page.querySelectorAll('script')).toHaveLength(2);
    const words = '</script><script>alert("&1")</script><!-- ';
    expect(page.querySelector('h1')!.textContent).toBe(words);
    expect(page.title).toBe(words.trim());
    expect(unpackPage(page.querySelector('[data-packed]')!.textContent!).cover.title).toBe(HOSTILE);
  });

  it('is shown in the app with its script at an address, and opens where it is asked to', () => {
    const preview = { place: 3, hasPattern: true };
    const head = previewHead(pageOf(), 'blob:http://localhost/1', preview);
    const page = parsed(head + pageBody(pageOf()));
    const script = page.querySelector('head script')!;
    expect([script.getAttribute('src'), script.textContent]).toEqual([
      ...['blob:http://localhost/1', ''],
    ]);
    const rules = page.querySelector('meta[http-equiv]')!.getAttribute('content');
    expect(rules).toContain('script-src blob:;');
    expect(previewAsked(page)).toEqual(preview);
    expect(previewAsked(parsed(fileOf()))).toBeNull();
  });
});

describe('the file as it is opened', () => {
  let stop: AbortController;

  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    stop = new AbortController();
    const listen = document.addEventListener.bind(document);
    vi.spyOn(document, 'addEventListener').mockImplementation(
      (kind: string, listener: EventListenerOrEventListenerObject) =>
        listen(kind, listener, { signal: stop.signal })
    );
  });
  afterEach(() => {
    stop.abort();
    document.documentElement.innerHTML = '';
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** As a browser does: the head's script, then the rest of the file, and then word that it is all there. */
  async function open(html: string) {
    document.documentElement.innerHTML = parsed(html).documentElement.innerHTML;
    await import('./page/pageEntry');
    document.dispatchEvent(new Event('DOMContentLoaded'));
  }

  it('makes its own page, in place of the ordinary one', async () => {
    browserOf();
    await open(fileOf());
    expect(document.querySelector('article, [data-packed]')).toBeNull();
    expect(document.querySelector('[data-place="cover"] h1')!.textContent).toBe('Strip');
    expect(document.querySelectorAll('nav img')).toHaveLength(6);
    expect(document.querySelector('link')!.getAttribute('href')).toContain('step-4');
  });

  it('is the ordinary page again when that fails', async () => {
    browserOf();
    const failed = vi.fn((event: ErrorEvent) => event.preventDefault());
    window.addEventListener('error', failed);
    const html = fileOf().replace(/(data-packed>)[^<]{40}/, '$1');
    await open(html);
    window.removeEventListener('error', failed);
    expect(failed).toHaveBeenCalledOnce();
    expect(document.querySelectorAll('article li')).toHaveLength(5);
    expect(document.querySelectorAll('article img[src^="data:"]')).toHaveLength(5);
    const { documentElement: root } = document;
    expect([root.hasAttribute('data-diagram-page'), root.className]).toEqual([false, '']);
  });
});
