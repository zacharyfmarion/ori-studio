/**
 * The paper in a recorded picture, marked so that a reader can have it in
 * another color: each face that is filled with the paper's own color says which
 * side of it that is, and how lit. Told by their color alone, gray lines and
 * white sides would pass for gray paper.
 *
 * Pure.
 */
import { shadeColor } from '@treemaker/origami-simulator';
import type { Hex, PaperStyle } from '../../lib/paper/paperStyle';
import { hexToUnitRgb, unitRgbToHex } from '../../lib/paper/paperStyleResolve';
import { wcagContrast } from '../../themes/paperBack';

export type PaperColors = PaperStyle['paper'];
export type PaperSide = keyof PaperColors;

/** The side a reader can have in another color: the one with the color, where the other is white. */
export const coloredSide = ({ front, back }: PaperColors): PaperSide =>
  wcagContrast(front, '#ffffff') > wcagContrast(back, '#ffffff') ? 'front' : 'back';

/**
 * Paper in two colors that say which side a face is and how lit, for a picture
 * to be drawn in once more: what is in another color there than in its own is
 * paper. Not the brightest, as a lit face is brighter than its paper.
 */
export const FINDING_COLORS: PaperColors = { front: '#c800c8', back: '#00c8c8' };
const FINDING_LIGHT = 200;

const ELEMENT = /<[a-z]+ [^>]*>/gi;
const PAINT = / (fill|stroke)="(#[0-9a-f]{6})"/gi;
const MARKED = /<[a-z]+ data-paper="(front|back) (\d+)( stroke)?"[^>]*>/gi;

interface PaperFace {
  side: PaperSide;
  /** In percent. */
  light: number;
}

/** What a color is in the finding colors; null where it is none of them. */
function faceOf(paint: string): PaperFace | null {
  const [r, g, b] = [1, 3, 5].map((k) => parseInt(paint.slice(k, k + 2), 16)) as [
    number,
    number,
    number,
  ];
  const light = Math.round((100 * b) / FINDING_LIGHT);
  if (b < 8) return null;
  if (g === 0 && r === b) return { side: 'front', light };
  return r === 0 && g === b ? { side: 'back', light } : null;
}

/** An element with its paper marked: what it is filled with, or what goes round it, as round letters on a sheet. */
function marked(tag: string, found: string): string {
  const others = [...found.matchAll(PAINT)];
  for (const [k, [, name, paint]] of [...tag.matchAll(PAINT)].entries()) {
    const other = others[k]?.[2]!.toLowerCase();
    const face = other && other !== paint!.toLowerCase() && faceOf(other);
    if (!face) continue;
    const round = name === 'stroke' ? ' stroke' : '';
    return tag.replace(' ', ` data-paper="${face.side} ${face.light}${round}" `);
  }
  return tag;
}

/** `svg` with its paper marked; `found` is the same picture with its paper in the finding colors. */
export function withPaperMarked(svg: string, found: string): string {
  const others = found.match(ELEMENT) ?? [];
  // Another picture altogether: it keeps its color rather than have something else take a new one.
  if (svg.match(ELEMENT)?.length !== others.length) return svg;
  let k = -1;
  return svg.replace(ELEMENT, (tag) => marked(tag, others[(k += 1)]!));
}

/** A marked picture with one side of its paper in another color, its outline that closes the seams too. */
export function withPaperColor(svg: string, side: PaperSide, color: Hex): string {
  const paper = hexToUnitRgb(color);
  return svg.replace(MARKED, (tag, of: string, light: string, round?: string) => {
    if (of !== side) return tag;
    const name = round ? 'stroke' : 'fill';
    const paint = [...tag.matchAll(PAINT)].find(([, each]) => each === name)![2]!;
    const lit = unitRgbToHex(shadeColor(paper, Number(light) / 100));
    return tag.replaceAll(`"${paint}"`, `"${lit}"`);
  });
}
