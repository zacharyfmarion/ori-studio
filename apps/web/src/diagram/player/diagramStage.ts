/**
 * The canvas a recorded diagram is drawn on (`stageFilm.ts`), by the video's own
 * painter and with its marks, its close-ups and its crossfade
 * (`fold/video/`).
 */
import { WebGlContextLostError } from '@treemaker/origami-simulator';
import type { FoldVideoShot, FoldVideoSize } from '../../fold/video/foldVideo';
import { FoldVideoCrossfade } from '../../fold/video/foldVideoCrossfade';
import { FoldVideoDrawingOverPaper } from '../../fold/video/foldVideoDrawingOverPaper';
import { foldVideoInkOn } from '../../fold/video/foldVideoInk';
import { FoldPaperTooDeepError, FoldVideoPainter } from '../../fold/video/foldVideoPainter';
import { FoldVideoWindowOverPaper } from '../../fold/video/foldVideoWindowOverPaper';
import { CloserPictures } from './closerPictures';
import type { StageFilm, StageLayer, StageState } from './stageFilm';
import type { StagePictures } from './stagePictures';
import type { SvgBitmap } from './svgBitmap';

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
  private readonly closer: CloserPictures;

  /** `onChange` is called once there is another picture to draw: also as its context is taken away, and as it is back. */
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly film: StageFilm,
    private readonly pictures: StagePictures,
    private readonly onChange: () => void
  ) {
    this.easel = easelOn(canvas);
    this.closer = new CloserPictures(onChange);
    canvas.addEventListener('webglcontextlost', this.onChange);
    canvas.addEventListener('webglcontextrestored', this.restore);
  }

  get size(): FoldVideoSize {
    return { width: this.canvas.width, height: this.canvas.height };
  }

  /** Whether this browser can draw it at all. */
  get canDraw(): boolean {
    return this.easel !== null;
  }

  /** Whether a picture of its author's shows closer than it was made for. */
  get isCoarse(): boolean {
    return this.closer.isLacking;
  }

  /** False where it could not be drawn: the step is to be shown some other way. */
  draw(state: StageState): boolean {
    return this.closer.drawnWith(() => this.drawLayers(state));
  }

  /** Has the pictures that show closer than they were made for made for that, once nothing moves. */
  sharpen(): void {
    void this.closer.make();
  }

  /** Lets go of what was made for every step but these, and of what was made for these and is used no more. */
  keep(steps: ReadonlySet<number>): void {
    this.kept = steps;
    this.easel?.painter.keep(this.film.papersFor(steps));
  }

  dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.onChange);
    this.canvas.removeEventListener('webglcontextrestored', this.restore);
    this.closer.dispose();
    this.easel?.painter.dispose();
    this.easel = null;
  }

  private canDrawStep(step: number): boolean {
    if (this.undrawable.has(step)) return false;
    // Without its drawings a step still has its paper, unless they are all there is of it.
    return !this.pictures.isBroken(step) || this.film.canTurn(step);
  }

  private drawLayers(state: StageState): boolean {
    const { easel, film, pictures, closer, size } = this;
    if (!easel || !this.canDrawStep(state.step)) return false;
    if (size.width < 2 || size.height < 2) return true;
    easel.drawing.keep([...pictures.all(), ...closer.all()]);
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
        if (error instanceof FoldPaperTooDeepError) return this.drawLayers(state);
        throw error;
      }
    }
    // The paper under marks is another one for every way its layers can lie.
    this.keep(this.kept);
    return layers.length > 0;
  }

  private drawLayer(
    easel: Easel,
    layer: StageLayer,
    { background, style, view }: StageState
  ): void {
    const { step, paper, picture, window, marks } = layer;
    const { size } = this;
    const drawn = this.pictures.of(step);
    const placed = (whole: SvgBitmap, shot: FoldVideoShot) => {
      const { sides, bitmap } = this.closer.of(whole, shot, size);
      return [{ drawing: sides, shot }, bitmap, size] as const;
    };
    if (paper) {
      const ink = { style: paper.style, background, closer: view.zoom };
      easel.painter.draw(paper.paper, paper.progress, paper.shot, ink);
    } else easel.painter.clear(background);
    if (picture && drawn?.paper) easel.drawing.drawPaper(...placed(drawn.paper, picture));
    if (window) {
      const pen = { ...style.edges, width: view.zoom * style.edges.width };
      easel.window.draw(window, pen, background, size);
    }
    const { light } = foldVideoInkOn(background);
    marks.forEach((shot, k) => {
      const mark = drawn?.marks[k];
      if (mark) easel.drawing.drawMarks(...placed(mark, shot), light);
    });
  }

  private readonly restore = (): void => {
    this.easel = easelOn(this.canvas);
    this.onChange();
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
