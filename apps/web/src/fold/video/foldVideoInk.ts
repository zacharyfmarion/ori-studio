/** What a video's words and marks are drawn in, on the color behind them. */
import { textReadableOn } from '../../themes/textOnFill';

const DARK = '#383a42';
const LIGHT = '#ffffff';

export interface FoldVideoInkOnGround {
  color: string;
  /** Whether it is lighter than what it is drawn on. */
  light: boolean;
}

/** Dark gray where it reads on `background`; else black or white. */
export function foldVideoInkOn(background: string): FoldVideoInkOnGround {
  const color = textReadableOn(DARK, background);
  return { color, light: color === LIGHT };
}

/** An ink as light as it is dark, and of the same hue: what a mark turns into on a dark background. */
export function foldVideoLightInk(ink: readonly number[]): number[] {
  const lighter = 1 - Math.max(...ink) - Math.min(...ink);
  return ink.map((share) => share + lighter);
}

/** The same for a shader, of an ink multiplied by its alpha. */
export const FOLD_VIDEO_LIGHT_INK = `
vec3 lightInk(vec4 ink) {
  float most = max(ink.r, max(ink.g, ink.b));
  float least = min(ink.r, min(ink.g, ink.b));
  return ink.rgb + ink.a - most - least;
}`;
