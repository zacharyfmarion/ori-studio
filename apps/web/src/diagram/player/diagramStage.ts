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
  private kept: ReadonlySet<number> = new Set();

  /** `onContext` is called once its context has been taken away from it, and once it can draw again. */
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly film: StageFilm,
    private readonly pictures: StagePictures,
    private readonly onContext: () => void
  ) {
    this.easel = easelOn(canvas);
    canvas.addEventListener('webglcontextlost', this.onContext);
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
    if (!easel || !this.canDrawStep(state.step)) return false;
    if (size.width < 2 || size.height < 2) return true;
    easel.drawing.keep(pictures.all());
    // One that cannot be drawn does not fade out, or stand in the way of the one that comes up.
    const layers = film
      .layersAt(state, size, (step) => pictures.has(step))
      .filter(({ step }) => this.canDrawStep(step));
    for (const [k, layer] of layers.entries()) {
      try {
        if (k > 0) easel.crossfade.keep(size);
        this.drawLayer(easel, layer, state);
        if (k > 0) easel.crossfade.lay(1 - layer.share, size);
      } catch (error) {
        if (error instanceof WebGlContextLostError) return false;
        this.undrawable.add(layer.step);
        if (error instanceof FoldPaperTooDeepError) return this.draw(state);
        throw error;
      }
    }
    // The paper under marks is another one for every way its layers can lie.
    this.keep(this.kept);
    return layers.length > 0;
  }

  /** Lets go of what was made for every step but these, and of what was made for these and is used no more. */
  keep(steps: ReadonlySet<number>): void {
    this.kept = steps;
    this.easel?.painter.keep(this.film.papersFor(steps));
  }

  dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.onContext);
    this.canvas.removeEventListener('webglcontextrestored', this.restore);
    this.easel?.painter.dispose();
    this.easel = null;
  }

  private canDrawStep(step: number): boolean {
    if (this.undrawable.has(step)) return false;
    // Without its drawings a step still has its paper, unless they are all there is of it.
    return !this.pictures.isBroken(step) || this.film.canTurn(step);
  }

  private drawLayer(easel: Easel, layer: StageLayer, { background, style }: StageState): void {
    const { step, paper, picture, window, marks } = layer;
    const { size } = this;
    const drawing = this.film.steps[step]!.drawing;
    const drawn = this.pictures.of(step);
    if (paper) {
      const ink = { style: paper.style, background };
      easel.painter.draw(paper.paper, paper.progress, paper.shot, ink);
    } else easel.painter.clear(background);
    if (drawing && picture && drawn?.paper)
      easel.drawing.drawPaper({ drawing, shot: picture }, drawn.paper, size);
    if (window) easel.window.draw(window, style.edges, background, size);
    const { light } = foldVideoInkOn(background);
    marks.forEach((shot, mark) => {
      const bitmap = drawn?.marks[mark];
      if (bitmap)
        easel.drawing.drawMarks({ drawing: drawing!.marks[mark]!, shot }, bitmap, size, light);
    });
  }

  private readonly restore = (): void => {
    this.easel = easelOn(this.canvas);
    this.onContext();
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
