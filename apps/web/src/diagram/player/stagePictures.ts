/**
 * The pictures that the stage lays over and in place of the paper, made into
 * bitmaps: those of the steps near the one that shows, as sharp as this screen
 * shows them, and with the paper in the reader's color.
 */
import type { FoldVideoSides } from '../../fold/video/foldVideo';
import type { Hex } from '../../lib/paper/paperStyle';
import { withPaperColor, type PaperSide } from './paperFills';
import type { RecordedStep } from './recordedDiagram';

export interface StepPictures {
  /** The paper as its author drew it; null where the paper itself shows. */
  paper: ImageBitmap | null;
  /** In the order of the step's marks. */
  marks: readonly ImageBitmap[];
}

/** One side of the paper in a color of the reader's. */
export interface PaperPaint {
  side: PaperSide;
  color: Hex;
}

interface Made extends StepPictures {
  /** How many pixels one unit of them is. */
  fine: number;
  paint: PaperPaint;
}

/** As many pixels as a picture shows at, and half as many again: it is brought closer before it is made anew. */
const SPARE = 1.5;
const MOST_PIXELS = 2400;
/** How far off what is asked a picture may be before it is made again. */
const NEAR_ENOUGH = 0.2;

export const svgDataUrl = (svg: string) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

export class StagePictures {
  private readonly made = new Map<number, Made>();
  private readonly making = new Set<number>();
  private readonly broken = new Set<number>();
  private wanted = {
    steps: new Set<number>() as ReadonlySet<number>,
    paint: null as PaperPaint | null,
  };

  /** `scaleOf` says how many pixels one unit of a step's picture shows at; `onMade` is called for each step that is ready. */
  constructor(
    private readonly steps: readonly RecordedStep[],
    private readonly scaleOf: (step: number) => number | null,
    private readonly onMade: () => void
  ) {}

  of(step: number): StepPictures | null {
    return this.made.get(step) ?? null;
  }

  /** Whether all the pictures that a step has are there. */
  has(step: number): boolean {
    return this.steps[step]!.drawing === null || this.made.has(step);
  }

  /** Whether this browser could not open them. */
  isBroken(step: number): boolean {
    return this.broken.has(step);
  }

  all(): ImageBitmap[] {
    return [...this.made.values()].flatMap(({ paper, marks }) =>
      paper ? [paper, ...marks] : marks
    );
  }

  /** Has the pictures of these steps made, and lets go of the others. */
  want(steps: ReadonlySet<number>, paint: PaperPaint): void {
    this.wanted = { steps, paint };
    for (const step of this.made.keys()) if (!steps.has(step)) this.letGo(step);
    // It may only have been short of memory: they are tried again once the step is near again.
    for (const step of this.broken) if (!steps.has(step)) this.broken.delete(step);
    for (const step of steps) void this.make(step);
  }

  dispose(): void {
    this.want(new Set(), this.wanted.paint ?? { side: 'front', color: '#ffffff' });
  }

  private async make(step: number): Promise<void> {
    const { drawing } = this.steps[step]!;
    const { paint } = this.wanted;
    const scale = drawing && this.scaleOf(step);
    if (!drawing || !scale || !paint || this.making.has(step) || this.broken.has(step)) return;
    const across = Math.max(drawing.right - drawing.left, drawing.top - drawing.bottom);
    const fine = Math.min(MOST_PIXELS / across, scale * SPARE);
    const has = this.made.get(step);
    if (has && isPaint(has.paint, paint) && Math.abs(has.fine / fine - 1) < NEAR_ENOUGH) return;
    this.making.add(step);
    try {
      const inColor = (svg: string) => withPaperColor(svg, paint.side, paint.color);
      const [paper, ...marks] = await Promise.all([
        drawing.paper && bitmapOf(inColor(drawing.paper), drawing, fine),
        ...drawing.marks.map((mark) => bitmapOf(inColor(mark.svg), mark, fine)),
      ]);
      this.letGo(step);
      this.made.set(step, { paper: paper || null, marks: marks as ImageBitmap[], fine, paint });
    } catch {
      this.broken.add(step);
    } finally {
      this.making.delete(step);
    }
    if (!this.wanted.steps.has(step)) return this.letGo(step);
    this.onMade();
    // What is wanted may be another by now.
    return this.make(step);
  }

  private letGo(step: number): void {
    const { paper = null, marks = [] } = this.made.get(step) ?? {};
    for (const picture of [paper, ...marks]) picture?.close();
    this.made.delete(step);
  }
}

const isPaint = (a: PaperPaint, b: PaperPaint) => a.side === b.side && a.color === b.color;

async function bitmapOf(svg: string, sides: FoldVideoSides, fine: number): Promise<ImageBitmap> {
  const image = new Image();
  image.src = svgDataUrl(svg);
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round((sides.right - sides.left) * fine));
  canvas.height = Math.max(1, Math.round((sides.top - sides.bottom) * fine));
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  return createImageBitmap(canvas);
}
