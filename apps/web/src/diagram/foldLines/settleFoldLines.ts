/**
 * The fold lines the app draws, kept up with their steps
 * (`implementation-plans/diagram-fold-lines-between-steps.md`): one rule, run
 * as every edit lands, whatever the edit was, so no verb can forget it.
 *
 * - **A step given its first crease pattern is turned on**, and the step
 *   before it, which now has a fold to show: each unless its author turned it
 *   off or drew mountain or valley lines on it. Where they have not said
 *   whether they want fold lines, both wait, and the first with a line to draw
 *   is the one to ask about ({@link foldLinesToAskAbout}).
 * - **Lines are drawn again** on a step whose picture or pattern changed, or
 *   whose next step's did; and where the lines their author drew on those two,
 *   or the step after them, now say that another step makes a crease
 *   (`creasesToMake.ts`). One still in its place stays the mark it is; the
 *   rest go, and what is new is drawn under the other marks.
 * - **What the author does to a line stands.** One they change is theirs, and
 *   where they changed or deleted one none is drawn again; nor is one along a
 *   line of their own.
 *
 * Pure.
 */
import {
  cleanAnnotation,
  MAX_STEP_ANNOTATIONS,
  withAnnotationReach,
} from '../annotate/annotationModel';
import { isFoldLine } from '../document/cardMarks';
import {
  isLockedStep,
  isTurn,
  randomDiagramId,
  stepById,
  stepHasPicture,
  stepsOf,
  type DiagramDocument,
  type DiagramIdFactory,
  type DiagramSheetStretch,
  type DiagramStep,
  type DiagramStepFoldLines,
} from '../document/diagramDocument';
import { stepReach } from '../zoom/zoomModel';
import { hasFoldLines } from './foldLineCounts';
import {
  foldLinesFrom,
  foldLinesOf,
  samePartsAs,
  type FoldLine,
  type FoldLines,
} from './foldLinesBetween';
import { linesOnStep, sameLine } from './linesOnStep';
import {
  foldLineSwitch,
  hasOwnFoldLines,
  takesFoldLines,
  waitsForFoldLines,
  withFoldLineSwitches,
} from './foldLineSwitches';

type Steps = ReadonlyMap<string, DiagramStep>;
type Switches = Map<string, DiagramStepFoldLines>;

const stepsById = (document: DiagramDocument): Steps =>
  new Map(stepsOf(document).map((step) => [step.id, step]));

const linesIn = (answer: FoldLines): readonly FoldLine[] => ('lines' in answer ? answer.lines : []);
const linesOf = (document: DiagramDocument, step: DiagramStep) =>
  linesIn(foldLinesOf(document, step));

/**
 * The switches as the edit leaves them: a step's gone with it or its pattern,
 * and a step new to them turned on, with the one before it, or left to wait
 * where `turnsOn` is not said.
 */
function settledSwitches(
  before: Steps,
  edited: DiagramDocument,
  turnsOn: boolean | null
): Switches {
  const switches: Switches = new Map(Object.entries(edited.foldLines?.steps ?? {}));
  const steps = stepsOf(edited);
  const here = stepsById(edited);
  for (const [id, { on }] of switches) {
    const step = here.get(id);
    // Off is what its author said, and stands while the step does.
    if (!step || (on !== false && step.source?.kind !== 'cp' && !isLockedStep(step)))
      switches.delete(id);
  }
  if (turnsOn === false) return switches;
  const bring = (step: DiagramStep) => {
    const said = switches.get(step.id);
    if (!takesFoldLines(step) || said?.on !== undefined || hasOwnFoldLines(step)) return;
    if (turnsOn) switches.set(step.id, { ...said, on: true });
    else if (!said) switches.set(step.id, {});
  };
  let last: DiagramStep | null = null;
  for (const step of steps) {
    if (takesFoldLines(step) && before.get(step.id)?.source?.kind !== 'cp') {
      bring(step);
      if (last) bring(last);
    }
    if (isLockedStep(step) || stepHasPicture(step)) last = step;
  }
  return switches;
}

/** Whether `step`, as `edited` has it, takes its lines from what it did in `base`, where it was `was`. */
const sameFold = (
  base: DiagramDocument,
  was: DiagramStep | undefined,
  edited: DiagramDocument,
  step: DiagramStep
): was is DiagramStep =>
  was !== undefined && samePartsAs(foldLinesFrom(base, was), foldLinesFrom(edited, step));

/** Whether `step`, as `edited` has it, takes a line that it did not in `base`, where it was `was`. */
function takesAnother(
  base: DiagramDocument,
  was: DiagramStep | undefined,
  edited: DiagramDocument,
  step: DiagramStep
): boolean {
  if (sameFold(base, was, edited, step)) return false;
  const had = was ? linesOf(base, was) : [];
  return linesOf(edited, step).some((line) => !had.some((other) => sameLine(line, other)));
}

/** A step without the lines the app drew on it. */
function undrawn(step: DiagramStep): DiagramStep {
  const annotations = step.annotations.filter((mark) => !isFoldLine(step, mark));
  return annotations.length === step.annotations.length ? step : { ...step, annotations };
}

/** A step with the lines worked out for it, and no other of the app's. */
function redrawn(
  step: DiagramStep,
  lines: readonly FoldLine[],
  removed: readonly DiagramSheetStretch[] | undefined,
  newId: DiagramIdFactory
): DiagramStep {
  const found = linesOnStep(step, lines, removed);
  const kept = new Set(found.flatMap(({ mark }) => (mark ? [mark.id] : [])));
  const missing = found.filter(({ is }) => is === 'missing');
  const others = step.annotations.filter((mark) => !isFoldLine(step, mark) || kept.has(mark.id));
  if (others.length + missing.length > MAX_STEP_ANNOTATIONS) return undrawn(step);
  const added = withAnnotationReach(stepReach(step), () =>
    missing.map(({ line: { kind, from, to } }) =>
      cleanAnnotation({ id: newId('annotation'), kind, from, to, imported: 'untouched' })
    )
  );
  const same = added.length === 0 && others.length === step.annotations.length;
  const annotations = same ? step.annotations : [...added, ...others];
  // With none of its author's beside them, its marks are drawn on the picture it has.
  const key =
    annotations.length > 0 && annotations.every((mark) => isFoldLine(step, mark))
      ? (step.picture?.key ?? null)
      : step.annotatedPictureKey;
  return same && key === step.annotatedPictureKey
    ? step
    : { ...step, annotations, annotatedPictureKey: key };
}

/**
 * Where on the sheet an edit of a step's marks alone, `before` to `after`,
 * took a line away: one of the app's changed or deleted, or one of the
 * author's that ran along a fold, with none left along it.
 */
function takenAway(
  before: DiagramStep,
  after: DiagramStep,
  lines: readonly FoldLine[],
  removed: readonly DiagramSheetStretch[] | undefined
): DiagramSheetStretch[] {
  const was = linesOnStep(before, lines, removed);
  const now = linesOnStep(after, lines, removed);
  const taken = lines.filter(
    (_line, index) =>
      (was[index]!.is === 'drawn' && now[index]!.is !== 'drawn') ||
      (was[index]!.is === 'own' && now[index]!.is === 'missing')
  );
  const rounded = (value: number) => Math.round(value * 1e5) / 1e5 + 0;
  return taken.flatMap(({ paper }) =>
    paper.map(({ from, to }): DiagramSheetStretch => [
      rounded(from.x),
      rounded(from.y),
      rounded(to.x),
      rounded(to.y),
    ])
  );
}

/**
 * `edited`, the document an edit of `base` makes, with its fold lines settled;
 * itself when none changes. `turnsOn` is whether steps new to them are turned
 * on; null while their author has not said.
 */
export function settleFoldLines(
  base: DiagramDocument,
  edited: DiagramDocument,
  turnsOn: boolean | null,
  newId: DiagramIdFactory = randomDiagramId
): DiagramDocument {
  if (base.steps === edited.steps && base.foldLines === edited.foldLines) return edited;
  const before = stepsById(base);
  const switches = settledSwitches(before, edited, turnsOn);

  const settled = (step: DiagramStep): DiagramStep => {
    const now = switches.get(step.id);
    const then = foldLineSwitch(base, step.id);
    if (!now?.on) return then?.on ? undrawn(step) : step;
    const was = before.get(step.id);
    if (now !== then || !sameFold(base, was, edited, step))
      return redrawn(step, linesOf(edited, step), now.removed, newId);
    if (was.annotations === step.annotations) return step;
    const [had, has] = [foldLinesOf(base, was), foldLinesOf(edited, step)];
    const taken = takenAway(was, step, linesIn(had), now.removed);
    const removed = taken.length > 0 ? [...(now.removed ?? []), ...taken] : now.removed;
    if (removed !== now.removed) switches.set(step.id, { ...now, removed });
    // With a line of its author's come or gone, another step can be the one to make a crease.
    return has === had ? step : redrawn(step, linesIn(has), removed, newId);
  };

  const steps = edited.steps.map((entry) =>
    !isTurn(entry) && takesFoldLines(entry) ? settled(entry) : entry
  );
  const drawn = steps.some((entry, index) => entry !== edited.steps[index])
    ? { ...edited, steps }
    : edited;
  const said = Object.entries(edited.foldLines?.steps ?? {});
  const asSaid =
    said.length === switches.size && said.every(([id, each]) => switches.get(id) === each);
  return asSaid ? drawn : withFoldLineSwitches(drawn, switches);
}

/** A step that waits, as it would be with its fold lines; null where it would have none, or does not wait. */
export function stepWithFoldLines(
  document: DiagramDocument,
  step: DiagramStep
): DiagramStep | null {
  if (!waitsForFoldLines(document, step)) return null;
  const removed = foldLineSwitch(document, step.id)?.removed;
  const drawn = redrawn(step, linesOf(document, step), removed, randomDiagramId);
  return hasFoldLines(drawn) ? drawn : null;
}

/**
 * The step to ask its author about, by id, as an edit of `base` to `edited`
 * leaves it: the one they are being asked about, `asked`, while it waits with
 * a line to draw; else the first that has one it did not have before. Null
 * where there is none.
 */
export function foldLinesToAskAbout(
  base: DiagramDocument,
  edited: DiagramDocument,
  asked: string | null
): string | null {
  const standing = asked === null ? null : stepById(edited, asked);
  if (standing && stepWithFoldLines(edited, standing)) return standing.id;
  if (base.steps === edited.steps) return null;
  const before = stepsById(base);
  const found = stepsOf(edited).find(
    (step) =>
      waitsForFoldLines(edited, step) &&
      takesAnother(base, before.get(step.id), edited, step) &&
      stepWithFoldLines(edited, step) !== null
  );
  return found?.id ?? null;
}
