/** Draws a step's crease pattern over a picture, above the model (`foldVideoPattern.ts`). */
import type { PaperStyle } from '../../lib/paper/paperStyle';
import type { FoldVideoSize } from './foldVideo';
import type { FoldVideoShownPattern } from './foldVideoFilm';

export class FoldVideoPatternOverPaper {
  constructor(_gl: WebGL2RenderingContext) {}

  /** In `style`, on a picture of that size and background. */
  draw(
    _shown: FoldVideoShownPattern,
    _style: PaperStyle,
    _background: string,
    _size: FoldVideoSize
  ): void {}

  dispose(): void {}
}
