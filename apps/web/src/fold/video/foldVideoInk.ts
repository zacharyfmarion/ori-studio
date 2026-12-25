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
