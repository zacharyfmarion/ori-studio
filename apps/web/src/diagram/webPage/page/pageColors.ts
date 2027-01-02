/**
 * The page's colors, which follow the paper's: a pale tint of it behind the
 * model, and a dark one that can be read on that and on white.
 *
 * Pure.
 */
import type { Hex } from '../../../lib/paper/paperStyle';
import { hexToRgbColor, mixHexColors, rgbColorToHex } from '../../../lib/rgbColor';
import { wcagContrast } from '../../../themes/paperBack';
import type { PaperColorName } from './pageWords';

export interface PageColors {
  /** The side of the paper that has a color, and the other one. */
  paper: Hex;
  other: Hex;
  field: Hex;
  deep: Hex;
}

/** What a reader can have the paper in, beside its own color. */
export const PAPER_COLORS: readonly (readonly [Exclude<PaperColorName, 'drawn'>, Hex])[] = [
  ['red', '#d5402f'],
  ['orange', '#ee9a2b'],
  ['yellow', '#f2cf3a'],
  ['green', '#4f9e63'],
  ['blue', '#3c7fc4'],
  ['purple', '#7c5bb0'],
  ['black', '#45413f'],
];

const WHITE = '#ffffff';
const INK = '#231f20';
/** How much of the paper's color is in what is behind it. */
const TINT = 0.2;
/** What small letters need to be read (WCAG AA). */
const READABLE = 4.5;
/** Paper with less color than this is gray, and so is what goes with it. */
const GRAY = 0.12;

export function pageColors(paper: Hex, other: Hex): PageColors {
  const field = mixHexColors(paper, WHITE, TINT) as Hex;
  return { paper, other, field, deep: deepOf(paper, field) };
}

/** The paper's own hue, as dark as it takes to be read. */
function deepOf(paper: Hex, field: Hex): Hex {
  const { hue, full, light } = hueOf(paper);
  const rich = full < GRAY ? full : Math.min(0.85, Math.max(0.5, full * 1.1));
  for (let dark = Math.min(light, 0.6); dark > 0.08; dark -= 0.01) {
    const deep = fromHue(hue, rich, dark);
    if (Math.min(wcagContrast(deep, WHITE), wcagContrast(deep, field)) >= READABLE) return deep;
  }
  return INK;
}

/** In degrees, and shares of what there can be. */
function hueOf(color: Hex): { hue: number; full: number; light: number } {
  const { red, green, blue } = hexToRgbColor(color);
  const [r, g, b] = [red / 255, green / 255, blue / 255];
  const [most, least] = [Math.max(r, g, b), Math.min(r, g, b)];
  const [light, span] = [(most + least) / 2, most - least];
  if (span === 0) return { hue: 0, full: 0, light };
  const sixth =
    most === r ? ((g - b) / span + 6) % 6 : most === g ? (b - r) / span + 2 : (r - g) / span + 4;
  return { hue: 60 * sixth, full: span / (1 - Math.abs(2 * light - 1)), light };
}

function fromHue(hue: number, full: number, light: number): Hex {
  const channel = (from: number) => {
    const k = (from + hue / 30) % 12;
    const off = Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return 255 * (light - full * Math.min(light, 1 - light) * off);
  };
  return rgbColorToHex({ red: channel(0), green: channel(8), blue: channel(4) }) as Hex;
}
