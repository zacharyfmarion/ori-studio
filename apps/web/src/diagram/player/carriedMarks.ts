/**
 * The marks of a diagram's steps over paper whose layers a reader opens: where
 * each of them goes (`markShifts.ts`), and the paper under them without the
 * lines they are drawn along (`foldPaperUnderMarks.ts`).
 */
import type { FoldFrameMotion } from '../../fold/canvas/placed/foldPlacedViews';
import type { FoldMovingPaper } from '../../fold/engine/foldEngineMotionWire';
import { foldPaperUnderMarks } from '../../fold/video/foldPaperUnderMarks';
import type { FoldVideoShownPaper } from '../../fold/video/foldVideoFilm';
import { restingAt } from './layerWays';
import {
  footingsOf,
  markShift,
  placeOf,
  shiftedPoint,
  type Footing,
  type MarkShift,
  type PlaceInView,
} from './markShifts';
import type { AskedLayers, OpenedPapers } from './openedPapers';
import type { PlanePoint, RecordedDiagram, RecordedDrawing } from './recordedDiagram';

/** How far off a mark's point may be from the paper it was put on, as a share of the picture. */
const NEAR = 3e-4;

/** A paper without the lines that marks are drawn along, and what it was made from. */
interface Cut {
  of: FoldMovingPaper;
  as: string | null;
  progress: number;
  /** Null where no mark is along any. */
  paper: FoldMovingPaper | null;
}

export class CarriedMarks {
  private readonly footings = new Map<number, readonly (readonly (Footing | null)[])[]>();
  private readonly cuts = new Map<number, Cut>();

  constructor(
    private readonly steps: RecordedDiagram['steps'],
    private readonly opened: OpenedPapers
  ) {}

  /**
   * Where a step's marks go on a paper of its picture with its layers opened.
   * `authors` is how its author has those, which is what it was drawn on, and
   * `lies` takes the paper's frame to the picture's plane.
   */
  shiftsOn(
    step: number,
    paper: FoldMovingPaper,
    lies: FoldFrameMotion,
    authors: AskedLayers | null
  ): readonly MarkShift[] {
    const { marks } = this.drawingOf(step);
    const footings = this.footingsOf(step, lies, authors);
    const now = this.placesNow(footings, paper, lies);
    const levels = now.flatMap((ends) => ends.flatMap((at) => (at ? [at[2]] : [])));
    // What lies on no paper is as near the eye as the rest.
    const level = levels.reduce((sum, one) => sum + one, 0) / Math.max(1, levels.length);
    return marks.map((mark, m) => markShift(mark, footings[m]!, now[m]!, level));
  }

  /**
   * How far a close-up's paper goes back, for the layers that its marks are on
   * to stay where they are and the others to open round them: what it is there
   * to show would leave it otherwise.
   */
  slideOn(
    step: number,
    paper: FoldMovingPaper,
    lies: FoldFrameMotion,
    authors: AskedLayers | null
  ): PlanePoint {
    const footings = this.footingsOf(step, lies, authors);
    const gone = this.placesNow(footings, paper, lies).flatMap((ends, m) =>
      ends.flatMap((at, k) => {
        const from = footings[m]![k]?.at;
        return at && from ? [[at[0] - from[0], at[1] - from[1]] as const] : [];
      })
    );
    const back = (axis: 0 | 1) =>
      -gone.reduce((sum, far) => sum + far[axis], 0) / Math.max(1, gone.length);
    return [back(0), back(1)];
  }

  /** The paper as it is under a step's marks: a dashed line along one of its own would read as a solid one. */
  paperUnder(
    step: number,
    shown: FoldVideoShownPaper,
    lies: FoldFrameMotion,
    shifts: readonly MarkShift[] | null
  ): FoldVideoShownPaper {
    const { marks, reach } = this.drawingOf(step);
    if (marks.every(({ line }) => !line)) return shown;
    const { paper: of, progress } = shown;
    const as = this.opened.asOf(of);
    let cut = this.cuts.get(step);
    if (cut?.of !== of || cut.as !== as || cut.progress !== progress) {
      const lines = Float32Array.from(
        marks.flatMap(({ line }, m) => {
          const shift = shifts?.[m];
          if (!line || !shift) return line ?? [];
          const [x0, y0, x1, y1] = line;
          return [...shiftedPoint(shift, [x0, y0]), ...shiftedPoint(shift, [x1, y1])];
        })
      );
      cut = { of, as, progress, paper: foldPaperUnderMarks(of, progress, lies, { lines, reach }) };
      this.cuts.set(step, cut);
    }
    return cut.paper ? { ...shown, paper: cut.paper, progress: 1 } : shown;
  }

  /** Lets go of what was worked out for every step but these. */
  keep(steps: ReadonlySet<number>): void {
    for (const step of this.cuts.keys()) if (!steps.has(step)) this.cuts.delete(step);
  }

  papers(): FoldMovingPaper[] {
    return [...this.cuts.values()].flatMap(({ paper }) => paper ?? []);
  }

  private drawingOf(step: number): RecordedDrawing {
    return this.steps[step]!.drawing!;
  }

  /** What each of a step's marks is on, with the layers as its author has them. */
  private footingsOf(
    step: number,
    lies: FoldFrameMotion,
    authors: AskedLayers | null
  ): readonly (readonly (Footing | null)[])[] {
    const has = this.footings.get(step);
    if (has) return has;
    const { marks, left, right, bottom, top } = this.drawingOf(step);
    // Where nothing is known of its layers, its marks stay where they were drawn.
    if (!authors) return marks.map(({ points }) => points.map(() => null));
    const { places } = restingAt(authors.paper, authors.atEnd);
    this.opened.movesOf(authors).forEach((move, k) => {
      places[k]! += move;
    });
    const seen = seenIn(lies, places);
    const near = NEAR * Math.max(right - left, top - bottom);
    const found = marks.map((mark) => footingsOf(mark, authors.paper, seen, near));
    this.footings.set(step, found);
    return found;
  }

  private placesNow(
    footings: readonly (readonly (Footing | null)[])[],
    { places }: FoldMovingPaper,
    lies: FoldFrameMotion
  ): (PlaceInView | null)[][] {
    const seen = seenIn(lies, places);
    return footings.map((ends) => ends.map((footing) => footing && placeOf(footing, seen)));
  }
}

/** Where each vertex is from the picture's plane. */
function seenIn({ r, t }: FoldFrameMotion, places: Float32Array): Float64Array {
  const seen = new Float64Array(places.length);
  for (let k = 0; k < places.length; k += 3) {
    const [x, y, z] = [places[k]!, places[k + 1]!, places[k + 2]!];
    for (let axis = 0; axis < 3; axis += 1)
      seen[k + axis] = r[3 * axis]! * x + r[3 * axis + 1]! * y + r[3 * axis + 2]! * z + t[axis]!;
  }
  return seen;
}
