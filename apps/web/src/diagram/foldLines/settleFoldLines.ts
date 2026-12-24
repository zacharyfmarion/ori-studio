/**
 * The fold lines the app draws, kept up with their steps
 * (`implementation-plans/diagram-fold-lines-between-steps.md`): one rule, run
 * as every edit lands, whatever the edit was, so no verb can forget it.
 *
 * - **A step given its first crease pattern is turned on**, and the step
 *   before it, which now has a fold to show: each unless it was asked before
 *   or has mountain or valley lines of its author's.
 * - **Lines are drawn again** on a step whose picture or pattern changed, or
 *   whose next step's did. One still in its place stays the mark it is; the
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
import { isFoldKind, isFoldLine } from '../document/cardMarks';
import {
  isLockedStep,
  isTurn,
  randomDiagramId,
  stepHasPicture,
  stepsOf,
  type DiagramDocument,
  type DiagramIdFactory,
  type DiagramSheetStretch,
  type DiagramStep,
  type DiagramStepFoldLines,
} from '../document/diagramDocument';
import { stepReach } from '../zoom/zoomModel';
import {
  foldLinesFrom,
  foldLinesOf,
  samePartsAs,
  stepAfter,
  type FoldLine,
  type FoldLines,
} from './foldLinesBetween';
import { linesOnStep } from './linesOnStep';
import {
  foldLineSwitch,
  newStepsTakeFoldLines,
  takesFoldLines,
  withFoldLineSwitches,
} from './foldLineSwitches';

type Steps = ReadonlyMap<string, DiagramStep>;
type Switches = Map<string, DiagramStepFoldLines>;

const linesOf = (answer: FoldLines): readonly FoldLine[] => ('lines' in answer ? answer.lines : []);

/** Whether a step has mountain or valley lines of its author's. */
const hasOwnLines = (step: DiagramStep) =>
  step.annotations.some(
    (mark) => mark.unknown === undefined && isFoldKind(mark.kind) && !isFoldLine(step, mark)
  );

/** The switches as the edit leaves them: a step's gone with it or its pattern, a step new to them turned on. */
function settledSwitches(before: Steps, edited: DiagramDocument): Switches {
  const switches: Switches = new Map(Object.entries(edited.foldLines?.steps ?? {}));
  const steps = stepsOf(edited);
  const here = new Map(steps.map((step) => [step.id, step]));
  for (const [id, { on }] of switches) {
    const step = here.get(id);
    // Off is what its author said, and stands while the step does.
    if (!step || (on && step.source?.kind !== 'cp' && !isLockedStep(step))) switches.delete(id);
  }
  if (!newStepsTakeFoldLines(edited)) return switches;
  const turnOn = (step: DiagramStep) => {
    if (takesFoldLines(step) && !switches.has(step.id) && !hasOwnLines(step))
      switches.set(step.id, { on: true });
  };
  let last: DiagramStep | null = null;
  for (const step of steps) {
    if (takesFoldLines(step) && before.get(step.id)?.source?.kind !== 'cp') {
      turnOn(step);
      if (last) turnOn(last);
    }
    if (isLockedStep(step) || stepHasPicture(step)) last = step;
  }
  return switches;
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

/** `edited`, the document an edit of `base` makes, with its fold lines settled; itself when none changes. */
export function settleFoldLines(
  base: DiagramDocument,
  edited: DiagramDocument,
  newId: DiagramIdFactory = randomDiagramId
): DiagramDocument {
  if (base.steps === edited.steps && base.foldLines === edited.foldLines) return edited;
  const before: Steps = new Map(stepsOf(base).map((step) => [step.id, step]));
  const switches = settledSwitches(before, edited);

  const settled = (step: DiagramStep): DiagramStep => {
    const now = switches.get(step.id);
    const then = foldLineSwitch(base, step.id);
    if (!now?.on) return then?.on ? undrawn(step) : step;
    const was = before.get(step.id);
    const lines = () => linesOf(foldLinesOf(edited, step));
    const same =
      was !== undefined &&
      now === then &&
      samePartsAs(
        foldLinesFrom(was, stepAfter(base, step.id), base.assets),
        foldLinesFrom(step, stepAfter(edited, step.id), edited.assets)
      );
    if (!same) return redrawn(step, lines(), now.removed, newId);
    if (was.annotations !== step.annotations) {
      const taken = takenAway(was, step, lines(), now.removed);
      if (taken.length > 0)
        switches.set(step.id, { ...now, removed: [...(now.removed ?? []), ...taken] });
    }
    return step;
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
