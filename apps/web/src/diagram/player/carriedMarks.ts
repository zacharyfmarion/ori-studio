/**
 * The marks of a diagram's steps over paper whose layers a reader opens: where
 * each of them goes (`markShifts.ts`), and the paper under them without the
 * lines they are drawn along (`foldPaperUnderMarks.ts`).
 */
import type { Vec3 } from '../../fold/canvas/placed/foldPlacedCamera';
import type { FoldFrameMotion } from '../../fold/canvas/placed/foldPlacedViews';
import type { FoldMovingPaper } from '../../fold/engine/foldEngineMotionWire';
import { foldPaperUnderMarks } from '../../fold/video/foldPaperUnderMarks';
import type { FoldVideoShownPaper } from '../../fold/video/foldVideoFilm';
import { restingAt, sheetPlaceOf } from './layerWays';
import {
  footingsOf,
  markShift,
  pointOnSheet,
  shiftedPoint,
  valueAt,
  type Footing,
  type MarkShift,
  type PaperPoint,
} from './markShifts';
import type { AskedLayers, OpenedPapers } from './openedPapers';
import type { RecordedDiagram, RecordedDrawing } from './recordedDiagram';

/** How far off a mark's point may be from the paper it was put on, as a share of the picture. */
const NEAR = 3e-4;

/** The picture that a step's marks were drawn on: how its author has the layers, and what takes their paper's frame to its plane. */
export interface DrawnOn {
  authors: AskedLayers;
  lies: FoldFrameMotion;
}

/** What each of a step's marks is on; null for a point of one that is on no paper. */
type StepFootings = readonly (readonly (Footing | null)[])[];

/** A paper without the lines that marks are drawn along, and what it was made from. */
interface Cut {
  of: FoldMovingPaper;
  as: string | null;
  progress: number;
  /** Null where no mark is along any. */
  paper: FoldMovingPaper | null;
}

export class CarriedMarks {
  private readonly footings = new Map<number, StepFootings>();
  private readonly points = new WeakMap<FoldMovingPaper, Map<number, readonly PaperPoint[]>>();
  private readonly cuts = new Map<number, Cut>();

  /** `drawnOn` is null for a step that nothing is known of the layers of. */
  constructor(
    private readonly steps: RecordedDiagram['steps'],
    private readonly opened: OpenedPapers,
    private readonly drawnOn: (step: number) => DrawnOn | null | undefined
  ) {}

  /**
   * Where a step's marks go on a paper of its picture with its layers opened;
   * `lies` takes the paper's frame to the picture's plane.
   */
  shiftsOn(step: number, paper: FoldMovingPaper, lies: FoldFrameMotion): readonly MarkShift[] {
    const { marks } = this.drawingOf(step);
    const footings = this.footingsOf(step);
    const seen = seenIn(lies, paper.places);
    const now = footings.map((ends) => ends.map((footing) => footing && valueAt(footing, seen)));
    const levels = now.flatMap((ends) => ends.flatMap((at) => (at ? [at[2]] : [])));
    // What lies on no paper is as near the eye as the rest.
    const level = levels.reduce((sum, one) => sum + one, 0) / Math.max(1, levels.length);
    return marks.map((mark, m) => markShift(mark, footings[m]!, now[m]!, level));
  }

  /** How far a paper goes where a step's marks are on it, all in all; `moves` is how far each of its vertices does. */
  movedOn(step: number, paper: FoldMovingPaper, moves: Float32Array): Vec3 {
    const went = this.pointsOn(step, paper).map((point) => valueAt(point, moves));
    const mean = (axis: 0 | 1 | 2) =>
      went.reduce((sum, far) => sum + far[axis], 0) / Math.max(1, went.length);
    return [mean(0), mean(1), mean(2)];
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

  /** Found in the picture they were drawn on, whatever shows as they are asked for. */
  private footingsOf(step: number): StepFootings {
    const has = this.footings.get(step);
    if (has) return has;
    const { marks, left, right, bottom, top } = this.drawingOf(step);
    const on = this.drawnOn(step);
    // Where nothing is known of its layers, its marks stay where they were drawn.
    let found: StepFootings = marks.map(({ points }) => points.map(() => null));
    if (on) {
      const { authors, lies } = on;
      const { places } = restingAt(authors.paper, authors.atEnd);
      this.opened.movesOf(authors).forEach((move, k) => {
        places[k]! += move;
      });
      const seen = seenIn(lies, places);
      const near = NEAR * Math.max(right - left, top - bottom);
      found = marks.map((mark) => footingsOf(mark, authors.paper, seen, near));
    }
    this.footings.set(step, found);
    return found;
  }

  /** The places of the sheet that a step's marks are on, on a paper of it: its own, or that folded further. */
  private pointsOn(step: number, paper: FoldMovingPaper): readonly PaperPoint[] {
    const known = this.points.get(paper) ?? new Map<number, readonly PaperPoint[]>();
    this.points.set(paper, known);
    const has = known.get(step);
    if (has) return has;
    const footings = this.footingsOf(step)
      .flat()
      .flatMap((footing) => footing ?? []);
    const own = this.drawnOn(step)?.authors.paper;
    const found =
      !own || own === paper
        ? footings
        : footings.flatMap(({ corners, weights }) => {
            const on = (axis: 0 | 1) =>
              weights.reduce(
                (sum, weight, c) => sum + weight * own.sheet[2 * corners[c]! + axis]!,
                0
              );
            return pointOnSheet(paper, sheetPlaceOf(own, [on(0), on(1)])) ?? [];
          });
    known.set(step, found);
    return found;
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
