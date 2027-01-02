/**
 * The canvas a video's pictures are drawn on (`foldVideoStudio.ts`): its layers
 * one over another, each the paper, the outline it is seen through and the
 * marks on it, and the step's crease pattern and words over them all. One for
 * the preview and the file alike.
 */
import type { FoldMovingPaper } from '../engine/foldEngineMotionWire';
import { FoldVideoCrossfade } from './foldVideoCrossfade';
import { FoldVideoDrawingOverPaper } from './foldVideoDrawingOverPaper';
import type { FoldVideoFrame, FoldVideoLayer } from './foldVideoFilm';
import { FoldVideoI420 } from './foldVideoI420';
import { foldVideoInkOn } from './foldVideoInk';
import { FoldVideoPainter } from './foldVideoPainter';
import { FoldVideoPatternOverPaper } from './foldVideoPatternOverPaper';
import type { FoldVideoCanvas, FoldVideoOpenDrawings } from './foldVideoStudio';
import { FoldVideoWindowOverPaper } from './foldVideoWindowOverPaper';
import { FoldVideoWordsOverPaper } from './foldVideoWordsOverPaper';

export class FoldVideoSurface implements FoldVideoCanvas {
  private readonly crossfade: FoldVideoCrossfade;
  private readonly drawing: FoldVideoDrawingOverPaper;
  /** Made for the first zoomed step: few videos have one. */
  private window: FoldVideoWindowOverPaper | null = null;
  private readonly pattern: FoldVideoPatternOverPaper;
  private readonly words: FoldVideoWordsOverPaper;
  private readonly encoded: FoldVideoI420;

  private constructor(
    private readonly canvas: OffscreenCanvas,
    private readonly gl: WebGL2RenderingContext,
    private readonly painter: FoldVideoPainter
  ) {
    this.crossfade = new FoldVideoCrossfade(gl);
    this.drawing = new FoldVideoDrawingOverPaper(gl);
    this.pattern = new FoldVideoPatternOverPaper(gl);
    this.words = new FoldVideoWordsOverPaper(gl);
    this.encoded = new FoldVideoI420(gl);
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

  draw(frame: FoldVideoFrame, drawings: FoldVideoOpenDrawings): void {
    const { size, background, layers, pattern, caption } = frame;
    const { canvas, crossfade } = this;
    // Setting either, even to what it was, makes the browser start the canvas over.
    if (canvas.width !== size.width) canvas.width = size.width;
    if (canvas.height !== size.height) canvas.height = size.height;
    this.drawing.keep([...drawings.values()].flatMap(({ paper, marks }) => [paper, marks]));
    layers.forEach((layer, k) => {
      if (k > 0) crossfade.keep(size);
      this.drawLayer(layer, frame, drawings);
      if (k > 0) crossfade.lay(1 - layer.share, size);
    });
    if (pattern) this.pattern.draw(pattern, background, size);
    if (caption) this.words.draw(caption, foldVideoInkOn(background), size.height);
  }

  private drawLayer(
    { paper, drawing, window }: FoldVideoLayer,
    { size, style, background }: FoldVideoFrame,
    drawings: FoldVideoOpenDrawings
  ): void {
    if (paper) {
      const { progress, shot } = paper;
      this.painter.draw(paper.paper, progress, shot, { style: paper.style, background });
    } else this.painter.clear(background);
    const pictures = drawing && drawings.get(drawing.drawing);
    if (drawing?.paper && pictures?.paper) this.drawing.drawPaper(drawing, pictures.paper, size);
    if (window) {
      this.window ??= new FoldVideoWindowOverPaper(this.gl);
      this.window.draw(window, style.edges, background, size);
    }
    if (drawing?.marks && pictures?.marks)
      this.drawing.drawMarks(drawing, pictures.marks, size, foldVideoInkOn(background).light);
  }

  take(): ImageBitmap {
    return this.canvas.transferToImageBitmap();
  }

  read(): Uint8Array {
    return this.encoded.read(this.canvas);
  }
}
