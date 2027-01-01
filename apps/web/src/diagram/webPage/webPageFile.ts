/**
 * The one file that a diagram is exported as: its steps as an ordinary page, for
 * where no script runs, and the script that makes it a page to fold from, with
 * all that it needs. It asks nothing of any other place.
 *
 * Pure.
 */
import { escapeXml, xmlText } from '../../lib/xmlEscape';
import type { PageCover, PageData } from './page/pageData';
import { packPage } from './page/pagePack';

export interface WebPageParts {
  data: PageData;
  /** Each step's picture, as a `data:` URL; null for one without. */
  cards: readonly (string | null)[];
  /** The language that the page is in. */
  lang: string;
  /** What the ordinary page says of itself. */
  plainNote: string;
  page: {
    /** As code to have in the file, or where to load it from: the app's own window runs no script that is written into a page. */
    script: { code: string } | { url: string };
    style: string;
  };
}

export function webPageFile({ data, cards, lang, plainNote, page }: WebPageParts): string {
  const { cover } = data;
  const [scripts, script] =
    'url' in page.script
      ? ['blob:', `<script src="${text(page.script.url)}"></script>`]
      : ["'unsafe-inline'", `<script>${insideScript(page.script.code)}</script>`];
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
    `<html lang="${text(lang)}">`,
    '<head>',
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${rules.join('; ')}">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="generator" content="Ori Studio">',
    `<title>${text(cover.title)}</title>`,
    '<link rel="icon" href="data:,">',
    `<style>${insideStyle(page.style)}</style>`,
    script,
    '</head>',
    '<body>',
    plainPage(cover, data, cards, plainNote),
    `<script type="application/octet-stream" data-packed>${packPage(data)}</script>`,
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

function plainPage(
  { title, subtitle, note, credits }: PageCover,
  { diagram: { script, steps } }: PageData,
  cards: readonly (string | null)[],
  plainNote: string
): string {
  const lines = [subtitle, note, ...credits.map(({ label, value }) => `${label}: ${value}`)];
  const items = steps.map(({ isTurn, read }, k) => {
    const number = script.hidesNumbers ? null : script.steps[k]!.number;
    const card = cards[k];
    const picture = card ? `<img alt="" src="${text(card)}">` : '';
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

/** Code that does not end the element it is in: the same to the script, in its strings and its patterns. */
const insideScript = (code: string) => code.replace(/<(?=\/script|!--)/gi, '\\x3c');

function insideStyle(style: string): string {
  if (/<\/style/i.test(style)) throw new Error('The page’s styles would end their own element');
  return style;
}
