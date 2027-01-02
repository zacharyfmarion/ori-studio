/**
 * A step's picture as its card in the Diagram has it, with the letters it needs
 * in it: what the page's strip shows, and all there is of a step where the page
 * cannot run.
 */
import { base64ToBytes } from '../../lib/base64';
import type { PaperStyle } from '../../lib/paper/paperStyle';
import { linesUnderMarks } from '../annotate/linesUnderMarks';
import { turnGlyphSvg } from '../annotate/turnGlyph';
import { isTurn, type DiagramDocument, type DiagramEntry } from '../document/diagramDocument';
import { stepCardUrl } from '../pictures/useStepPictureUrl';
import { FINDING_COLORS, withPaperMarked, type PaperColors } from '../player/paperFills';
import { inDiagramFonts } from '../video/diagramVideoPictureText';
import { withPensShared } from './sharedPens';

/** A turn's symbol is seen small, so most of the room around it is left out. */
const SYMBOL = 0.66;

/** As a `data:` URL, the paper in it marked for a reader to color (`paperFills.ts`); null for a step with no picture. */
export async function stepCard(
  entry: DiagramEntry,
  { assets, hanStyle }: Pick<DiagramDocument, 'assets' | 'hanStyle'>,
  style: PaperStyle
): Promise<string | null> {
  const svg = isTurn(entry) ? turnGlyphSvg(entry, { style }, SYMBOL) : null;
  if (isTurn(entry)) return svg && urlOfSvg(svg);
  const covering = linesUnderMarks(entry, assets, { style });
  const cardIn = (paper: PaperColors) =>
    stepCardUrl(entry, assets, { style: { ...style, paper } }, covering, false);
  const url = cardIn(style.paper);
  const card = svgOf(url);
  // A photo is an address already.
  if (!card) return url;
  const found = svgOf(cardIn(FINDING_COLORS)) ?? card;
  const drawn = withPensShared(withPaperMarked(card, found));
  const { markup, fonts } = await inDiagramFonts(drawn, hanStyle);
  return urlOfSvg(
    fonts === '' ? markup : markup.replace(/<svg\b[^>]*>/, `$&<style>${fonts}</style>`)
  );
}

const SVG_URL = 'data:image/svg+xml;base64,';

function svgOf(url: string | null): string | null {
  const drawn = url?.startsWith(SVG_URL) ? base64ToBytes(url.slice(SVG_URL.length)) : null;
  return drawn && new TextDecoder().decode(drawn);
}

/** Only what an address and an attribute cannot hold is put in other words: it is read by eye where the page does not run, and packs smaller. */
const urlOfSvg = (svg: string) =>
  `data:image/svg+xml;charset=utf-8,${svg.replace(/[%#&"<>\s]/g, (sign) => (sign === ' ' ? sign : encodeURIComponent(sign)))}`;
