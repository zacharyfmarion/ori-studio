import { uncoveredSpans } from '../../lib/uncoveredSpans';
import { foldOpenCreaseAngles } from '../canvas/foldCreasePatternLines';
import type { FoldOp } from '../document/foldSequenceDocument';
import type {
  FoldScene,
  FoldSceneCrease,
  FoldSceneCreaseMark,
  FoldStateScene,
} from '../engine/foldEngineWire';
import { cutOf, HAIRLINE, uncoveredStretches, type Ends, type Stretch } from './creaseStretches';
import type { FoldStateFrame } from './foldStateFrame';

type Pattern = Pick<FoldScene | FoldStateFrame, 'creases' | 'crease_marks'>;
type Segment = Ends & Pick<FoldSceneCreaseMark, 'made_at'>;

/** The angle two folds may differ by, in degrees, and be folded as far: a pattern can hold its angles rounded. */
const SAME_ANGLE = 0.1;

type Creases = Pick<FoldStateScene, 'creases' | 'spatial'>;

/** How far a state's folds are folded, in degrees: 180 folded flat. */
function foldedBy({ spatial }: Creases): (fold: FoldSceneCrease) => number {
  const open = foldOpenCreaseAngles(spatial);
  return ({ id }) => open.get(id) ?? 180;
}

/** Whether a step is a collapse: a crease pattern folded all at once, imported or by the Collapse tool. */
export const isCollapse = (op: FoldOp | null | undefined): boolean =>
  op?.kind === 'cp-jump' || op?.kind === 'collapse';

/**
 * A collapse's creases, dated by what it folds: the step's own are the stretches it folds that the state
 * before does not fold the same way and as far, and all the rest — a fold the paper had, a crease lying
 * flat — are of that state. The engine dates every crease of an imported pattern as the import's, and dates
 * a crease as a whole, so one that is new for part of its length is cut there, at a vertex of its own.
 */
export function collapseCreases(
  before: Creases,
  after: Creases,
  { step, since }: { step: number; since: number }
): FoldSceneCrease[] {
  const [was, is] = [foldedBy(before), foldedBy(after)];
  const had = before.creases
    .filter(({ kind }) => kind === 'fold')
    .map((fold) => ({ ...fold, degrees: was(fold) }));
  let vertex = 0;
  for (const { vertices } of after.creases) vertex = Math.max(vertex, ...vertices);
  return after.creases.flatMap((crease) => {
    const kept = Math.min(crease.made_at, since);
    if (crease.kind !== 'fold') return [{ ...crease, made_at: kept }];
    const degrees = is(crease);
    const same = had.filter(
      (fold) => fold.letter === crease.letter && Math.abs(fold.degrees - degrees) <= SAME_ANGLE
    );
    const vertices = new Map([
      [0, crease.vertices[0]],
      [1, crease.vertices[1]],
    ]);
    const vertexAt = (t: number) => {
      const id = vertices.get(t) ?? (vertex += 1);
      vertices.set(t, id);
      return id;
    };
    const piece = (stretch: Stretch, made_at: number): FoldSceneCrease => ({
      ...crease,
      made_at,
      vertices: [vertexAt(stretch[0]), vertexAt(stretch[1])],
      ...cutOf(crease, stretch),
    });
    const made = uncoveredStretches(crease, same, HAIRLINE);
    return [
      ...made.map((stretch) => piece(stretch, step)),
      ...uncoveredSpans(made, 0).map((stretch) => piece(stretch, kept)),
    ];
  });
}

/** Splitting or refolding a crease preserves its creation step. A new edge or mark
 * can also take the place of older partial marks along the same stretch of paper. */
export function entirelyPrecreased(before: Pattern, after: Pattern): boolean {
  const marks = before.crease_marks ?? [];
  let latest = 0;
  for (const crease of before.creases.values()) latest = Math.max(latest, crease.made_at);
  for (const mark of marks) latest = Math.max(latest, mark.made_at);
  const isNew = (segment: Segment) =>
    segment.made_at > latest &&
    (marks.length === 0 || uncoveredStretches(segment, marks).length > 0);
  for (const crease of after.creases.values()) {
    if (crease.kind !== 'border' && isNew(crease)) return false;
  }
  return !after.crease_marks?.some(isNew);
}
