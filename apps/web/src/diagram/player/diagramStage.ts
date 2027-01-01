/**
 * The canvas a recorded diagram is drawn on (`stageFilm.ts`), by the video's own
 * painter and with its marks, its close-ups and its crossfade
 * (`fold/video/`).
 */
import { WebGlContextLostError } from '@treemaker/origami-simulator';
import type { FoldVideoSize } from '../../fold/video/foldVideo';
import { FoldVideoCrossfade } from '../../fold/video/foldVideoCrossfade';
import { FoldVideoDrawingOverPaper } from '../../fold/video/foldVideoDrawingOverPaper';
import { foldVideoInkOn } from '../../fold/video/foldVideoInk';
import { FoldPaperTooDeepError, FoldVideoPainter } from '../../fold/video/foldVideoPainter';
import { FoldVideoWindowOverPaper } from '../../fold/video/foldVideoWindowOverPaper';
import type { StageFilm, StageLayer, StageState } from './stageFilm';
import type { StagePictures } from './stagePictures';

interface Easel {
  painter: FoldVideoPainter;
  crossfade: FoldVideoCrossfade;
  drawing: FoldVideoDrawingOverPaper;
  window: FoldVideoWindowOverPaper;
}

export class DiagramStage {
  private easel: Easel | null;
  /** The steps that cannot be drawn, such as those with too many layers on each other. */
  private readonly undrawable = new Set<number>();

  /** `onRestored` is called once it can draw again after its context was taken away. */
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly film: StageFilm,
    private readonly pictures: StagePictures,
    private readonly onRestored: () => void
  ) {
    this.easel = easelOn(canvas);
    canvas.addEventListener('webglcontextrestored', this.restore);
  }

  get size(): FoldVideoSize {
    return { width: this.canvas.width, height: this.canvas.height };
  }

  /** Whether this browser can draw it at all. */
  get canDraw(): boolean {
    return this.easel !== null;
  }

  /** False where it could not be drawn: the step is to be shown some other way. */
  draw(state: StageState): boolean {
    const { easel, film, pictures, size } = this;
    if (!easel || this.undrawable.has(state.step)) return false;
    // Without its drawings a step still has its paper, unless they are all there is of it.
    if (pictures.isBroken(state.step) && !film.canTurn(state.step)) return false;
    if (size.width < 2 || size.height < 2) return true;
    try {
      easel.drawing.keep(pictures.all());
      const layers = film.layersAt(state, size, (step) => pictures.has(step));
      layers.forEach((layer, k) => {
        if (k > 0) easel.crossfade.keep(size);
        this.drawLayer(easel, layer, state);
        if (k > 0) easel.crossfade.lay(1 - layer.share, size);
      });
      return true;
    } catch (error) {
      if (error instanceof WebGlContextLostError) return false;
      this.undrawable.add(state.step);
      if (error instanceof FoldPaperTooDeepError) return false;
      throw error;
    }
  }

  /** Lets go of what was made for every step but these. */
  keep(steps: ReadonlySet<number>): void {
    this.easel?.painter.keep(this.film.papersFor(steps));
  }

  dispose(): void {
    this.canvas.removeEventListener('webglcontextrestored', this.restore);
    this.easel?.painter.dispose();
    this.easel = null;
  }

  private drawLayer(easel: Easel, layer: StageLayer, { background, style }: StageState): void {
    const { paper, picture, window, marks } = layer;
    const { size } = this;
    if (paper) {
      const ink = { style: paper.style, background };
      easel.painter.draw(paper.paper, paper.progress, paper.shot, ink);
    } else easel.painter.clear(background);
    const { steps } = this.film;
    const drawn = picture && this.pictures.of(picture.step)?.paper;
    if (picture && drawn) {
      const placed = { drawing: steps[picture.step]!.drawing!, shot: picture.shot };
      easel.drawing.drawPaper(placed, drawn, size);
    }
    if (window) easel.window.draw(window, style.edges, background, size);
    const { light } = foldVideoInkOn(background);
    for (const { mark, step, shot } of marks) {
      const bitmap = this.pictures.of(step)?.marks[mark];
      const drawing = steps[step]!.drawing!.marks[mark]!;
      if (bitmap) easel.drawing.drawMarks({ drawing, shot }, bitmap, size, light);
    }
  }

  private readonly restore = (): void => {
    this.easel = easelOn(this.canvas);
    this.onRestored();
  };
}

/** Null where this browser cannot draw it. */
function easelOn(canvas: HTMLCanvasElement): Easel | null {
  try {
    const painter = FoldVideoPainter.on(canvas);
    // The painter's own context: a canvas has one.
    const gl = canvas.getContext('webgl2');
    return (
      painter &&
      gl && {
        painter,
        crossfade: new FoldVideoCrossfade(gl),
        drawing: new FoldVideoDrawingOverPaper(gl),
        window: new FoldVideoWindowOverPaper(gl),
      }
    );
  } catch {
    return null;
  }
}
