/**
 * A picture's own white edge: what the title block draws under a model
 * standing on its band, which is the paper's colour unless its author chose
 * another, so that the model's faces would show nothing of it but its lines
 * (Zach, 2026-12-15).
 *
 * Pure: no DOM.
 */
import { prefixIds } from './prefixIds';

/**
 * `markup` traced in white: every shape and line it draws, filled and stroked
 * white, `widthPt` wide — drawn under the picture, it reaches half that past
 * its outline — round at its corners and ends, its dashes made whole; its ids
 * renamed under `prefix`, so that it shares none with the picture over it.
 * Only our own painters' markup traces so: each shape says its fill and its
 * stroke in its own attributes, and a shape that fills nothing keeps `none`.
 * Text between tags is never touched.
 */
export function whiteEdgeMarkup(markup: string, widthPt: number, prefix: string): string {
  const width = String(Math.round(widthPt * 1000) / 1000);
  const traced = prefixIds(markup, prefix).replace(/<[^>]*>/g, (tag) =>
    tag
      .replace(/(\s(?:fill|stroke))="(?!none")[^"]*"/g, `$1="${WHITE}"`)
      .replace(/\sstroke-width="[^"]*"/g, ` stroke-width="${width}"`)
      .replace(/\sstroke-linecap="[^"]*"/g, ' stroke-linecap="round"')
      .replace(/\sstroke-dash(?:array|offset)="[^"]*"/g, '')
  );
  return `<g stroke-linejoin="round">${traced}</g>`;
}

/** The page's own paper, white whatever the paper style. */
const WHITE = '#ffffff';
