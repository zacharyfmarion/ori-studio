/**
 * The one file that a diagram is exported as: its steps as an ordinary page, for
 * where no script runs, and the script that makes it a page to fold from, with
 * all that it needs. It asks nothing of any other place.
 *
 * Pure.
 */
import { escapeXml, xmlText } from '../../lib/xmlEscape';
import type { PageData } from './page/pageData';
import { packPage } from './page/pagePack';
import type { PagePreview } from './page/pagePreview';
import type { WebPageCode } from './webPageServices';

export interface WebPage {
  data: PageData;
  /** Each step's picture, as a `data:` URL; null for one without. */
  cards: readonly (string | null)[];
  /** The language that the page is in. */
  lang: string;
  /** What the ordinary page says of itself. */
  plainNote: string;
  style: string;
}

/** The script as the file holds it. */
export type ScriptInFile = Pick<WebPageCode, 'script' | 'scriptHash'>;

/** The head of the file, with the code of its script in it, which is all that it runs. */
export const fileHead = (page: WebPage, { script, scriptHash }: ScriptInFile): string =>
  headOf(page, {
    script: `<script>${script}</script>`,
    scripts: `'${scriptHash}'`,
    root: '',
  });

/**
 * The head of the same page for a frame of the app's own window, which runs no
 * script that is written into a page: this one comes from a `blob:` address.
 */
export const previewHead = (page: WebPage, scriptUrl: string, preview: PagePreview): string =>
  headOf(page, {
    script: `<script src="${text(scriptUrl)}"></script>`,
    scripts: 'blob:',
    root: ` data-preview="${text(JSON.stringify(preview))}"`,
  });

function headOf(
  page: WebPage,
  { script, scripts, root }: { script: string; scripts: string; root: string }
): string {
  const rules = [
    "default-src 'none'",
    'img-src data: blob:',
    "style-src 'unsafe-inline'",
    `script-src ${scripts}`,
    "base-uri 'none'",
    "form-action 'none'",
  ];
  return [
    '<!doctype html>',
    `<html lang="${text(page.lang)}"${root}>`,
    '<head>',
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${rules.join('; ')}">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="generator" content="Ori Studio">',
    `<title>${text(page.data.cover.title)}</title>`,
    '<link rel="icon" href="data:,">',
    `<style>${insideStyle(page.style)}</style>`,
    script,
    '</head>',
    '',
  ].join('\n');
}

/** What comes after either head. It is nearly all of the file, and takes the time. */
export const pageBody = (page: WebPage): string =>
  [
    '<body>',
    plainPage(page),
    `<script type="application/octet-stream" data-packed>${packPage(page.data)}</script>`,
    '</body>',
    '</html>',
    '',
  ].join('\n');

function plainPage({ data, cards, plainNote }: WebPage): string {
  const { title, subtitle, note, credits } = data.cover;
  const { script, steps } = data.diagram;
  const lines = [subtitle, note, ...credits.map(({ label, value }) => `${label}: ${value}`)];
  const items = steps.map(({ isTurn, read }, k) => {
    const number = script.hidesNumbers ? null : script.steps[k]!.number;
    const card = cards[k];
    // Lazy, as a browser that hides this page opens its pictures too, which takes longer than all else.
    const picture = card ? `<img alt="" loading="lazy" src="${text(card)}">` : '';
    const shown = number === null ? '' : `<b>${number}</b>`;
    const words = `<p dir="auto">${shown}${text(read.words)}</p>`;
    return `<li${isTurn ? ' data-turn' : ''}>${picture}${words}</li>`;
  });
  return [
    '<article data-plain>',
    `<h1 dir="auto">${text(title)}</h1>`,
    ...lines.filter((line) => line !== '').map((line) => `<p dir="auto">${text(line)}</p>`),
    `<p>${text(plainNote)}</p>`,
    '<ol>',
    ...items,
    '</ol>',
    '</article>',
  ].join('\n');
}

const text = (value: string) => escapeXml(xmlText(value));

function insideStyle(style: string): string {
  if (/<\/style/i.test(style)) throw new Error('The page’s styles would end their own element');
  return style;
}
