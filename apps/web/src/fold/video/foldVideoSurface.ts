/**
 * The canvas a video's pictures are drawn on (`foldVideoStudio.ts`): the paper,
 * and the step's marks and words over it. One for the preview and the file
 * alike.
 */
import type { PaperStyle } from '../../lib/paper/paperStyle';
import type { FoldMovingPaper } from '../engine/foldEngineMotionWire';
import type { FoldVideoFrame } from './foldVideoFilm';
import { foldVideoInkOn } from './foldVideoInk';
import { FoldVideoMarksOverPaper } from './foldVideoMarksOverPaper';
import { FoldVideoPainter } from './foldVideoPainter';
import type { FoldVideoCanvas } from './foldVideoStudio';
import { FoldVideoWordsOverPaper } from './foldVideoWordsOverPaper';

export class FoldVideoSurface implements FoldVideoCanvas {
  private readonly marks: FoldVideoMarksOverPaper;
  private readonly words: FoldVideoWordsOverPaper;

  private constructor(
    private readonly canvas: OffscreenCanvas,
    private readonly gl: WebGL2RenderingContext,
    private readonly painter: FoldVideoPainter
  ) {
    this.marks = new FoldVideoMarksOverPaper(gl);
    this.words = new FoldVideoWordsOverPaper(gl);
  }

  /** Null where this browser cannot draw a video. */
  static open(): FoldVideoSurface | null {
    if (typeof OffscreenCanvas === 'undefined') return null;
    const canvas = new OffscreenCanvas(2, 2);
    const painter = FoldVideoPainter.on(canvas);
    // The painter's own context: a canvas has one.
    const gl = canvas.getContext('webgl2');
    return painter && gl && new FoldVideoSurface(canvas, gl, painter);
  }

  prepare(paper: FoldMovingPaper): void {
    this.painter.prepare(paper);
  }

  keep(papers: readonly FoldMovingPaper[]): void {
    this.painter.keep(papers);
  }

  draw(
    { size, paper, progress, shot, marks, background, caption }: FoldVideoFrame,
    style: PaperStyle,
    picture: ImageBitmap | null
  ): void {
    const { canvas } = this;
    // Setting either, even to what it was, makes the browser start the canvas over.
    if (canvas.width !== size.width) canvas.width = size.width;
    if (canvas.height !== size.height) canvas.height = size.height;
    this.painter.draw(paper, progress, shot, { style, background });
    const ink = foldVideoInkOn(background);
    if (marks && picture) this.marks.draw(marks, picture, size, ink.light);
    if (caption) this.words.draw(caption, ink, size.height);
  }

  take(): ImageBitmap {
    return this.canvas.transferToImageBitmap();
  }

  read(pixels: Uint8Array): void {
    const { gl, canvas } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  }
}
