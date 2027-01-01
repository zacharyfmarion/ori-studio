/**
 * A step's picture as its card in the Diagram has it, with the letters it needs
 * in it: what the page's strip shows, and all there is of a step where the page
 * cannot run.
 */
import { base64ToBytes } from '../../lib/base64';
import { linesUnderMarks } from '../annotate/linesUnderMarks';
import { turnGlyphSvg } from '../annotate/turnGlyph';
import {
  isTurn,
  type DiagramDocument,
  type DiagramEntry,
  type DiagramStyle,
} from '../document/diagramDocument';
import { stepCardUrl } from '../pictures/useStepPictureUrl';
import { inDiagramFonts } from '../video/diagramVideoPictureText';

/** A turn's symbol is seen small, so most of the room around it is left out. */
const SYMBOL = 0.66;

/** As a `data:` URL; null for a step with no picture. */
export async function stepCard(
  entry: DiagramEntry,
  { assets, hanStyle }: Pick<DiagramDocument, 'assets' | 'hanStyle'>,
  style: DiagramStyle
): Promise<string | null> {
  const svg = isTurn(entry) ? turnGlyphSvg(entry, style, SYMBOL) : null;
  if (isTurn(entry)) return svg && urlOfSvg(svg);
  const url = stepCardUrl(entry, assets, style, linesUnderMarks(entry, assets, style), false);
  const drawn = url?.startsWith(SVG_URL) ? base64ToBytes(url.slice(SVG_URL.length)) : null;
  // A photo is an address already.
  if (!drawn) return url;
  const { markup, fonts } = await inDiagramFonts(new TextDecoder().decode(drawn), hanStyle);
  return urlOfSvg(
    fonts === '' ? markup : markup.replace(/<svg\b[^>]*>/, `$&<style>${fonts}</style>`)
  );
}

const SVG_URL = 'data:image/svg+xml;base64,';

/** Only what an address and an attribute cannot hold is put in other words: it is read by eye where the page does not run, and packs smaller. */
const urlOfSvg = (svg: string) =>
  `data:image/svg+xml;charset=utf-8,${svg.replace(/[%#&"<>\s]/g, (sign) => (sign === ' ' ? sign : encodeURIComponent(sign)))}`;
