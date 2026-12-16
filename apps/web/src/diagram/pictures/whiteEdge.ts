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
  const width = num(widthPt);
  const traced = prefixIds(markup, prefix).replace(/<[^>]*>/g, (tag) =>
    tag
      .replace(/(\s(?:fill|stroke))="(?!none")[^"]*"/g, `$1="${WHITE}"`)
      .replace(/\sstroke-width="[^"]*"/g, ` stroke-width="${width}"`)
      .replace(/\sstroke-linecap="[^"]*"/g, ' stroke-linecap="round"')
      .replace(/\sstroke-dash(?:array|offset)="[^"]*"/g, '')
  );
  return `<g stroke-linejoin="round">${traced}</g>`;
}

/**
 * `markup` as a white silhouette `radiusPt` wider all round: what it paints,
 * grown by a filter and filled white. So a drawing the page cannot trace — an
 * upload's, which says its colours as it likes, or a bitmap — is edged along
 * its own outline as {@link whiteEdgeMarkup} edges ours; a photo with no
 * transparency, a rectangle, along its frame. Its ids are renamed under
 * `prefix`, the filter's among them. `framePt` is the picture's frame: the
 * filter's region is that, grown twice as far. The PDF writer draws a filter
 * as a bitmap, at four times the page's scale.
 */
export function whiteHaloMarkup(
  markup: string,
  framePt: { x: number; y: number; width: number; height: number },
  radiusPt: number,
  prefix: string
): string {
  const id = `${prefix}white-edge`;
  const reach = 2 * radiusPt;
  const region =
    `x="${num(framePt.x - reach)}" y="${num(framePt.y - reach)}" ` +
    `width="${num(framePt.width + 2 * reach)}" height="${num(framePt.height + 2 * reach)}"`;
  return (
    `<defs><filter id="${id}" filterUnits="userSpaceOnUse" ${region}>` +
    `<feMorphology in="SourceAlpha" operator="dilate" radius="${num(radiusPt)}" result="grown"/>` +
    `<feFlood flood-color="${WHITE}"/>` +
    `<feComposite in2="grown" operator="in"/>` +
    `</filter></defs>` +
    `<g filter="url(#${id})">${prefixIds(markup, prefix)}</g>`
  );
}

/** The page's own paper, white whatever the paper style. */
const WHITE = '#ffffff';

function num(value: number): string {
  return String(Math.round(value * 1000) / 1000);
}
