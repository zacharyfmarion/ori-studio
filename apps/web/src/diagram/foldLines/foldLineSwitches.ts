/**
 * Which steps have the app draw their fold lines
 * (`DiagramDocument.foldLines`): one step's switch, several's, and whether
 * steps added from now on are turned on. The lines follow as the edit lands
 * (`settleFoldLines.ts`).
 *
 * Pure.
 */
import { isFoldLine } from '../document/cardMarks';
import {
  isLockedStep,
  isTurn,
  stepHasPicture,
  stepsOf,
  type DiagramDocument,
  type DiagramEntry,
  type DiagramFoldLines,
  type DiagramStep,
  type DiagramStepFoldLines,
} from '../document/diagramDocument';

/** Whether a step can have fold lines drawn: one of this build's, made from a crease pattern. */
export function takesFoldLines(entry: DiagramEntry): entry is DiagramStep {
  return !isTurn(entry) && !isLockedStep(entry) && entry.source?.kind === 'cp';
}

/** A step's switch; undefined for one never asked. */
export function foldLineSwitch(
  document: DiagramDocument,
  stepId: string
): DiagramStepFoldLines | undefined {
  const steps = document.foldLines?.steps;
  return steps && Object.hasOwn(steps, stepId) ? steps[stepId] : undefined;
}

/** How many steps have a fold line the app drew. */
export function stepsWithFoldLines(document: DiagramDocument | null): number {
  return document
    ? stepsOf(document).filter((step) => step.annotations.some((mark) => isFoldLine(step, mark)))
        .length
    : 0;
}

/** Whether steps added from now on are turned on. */
export function newStepsTakeFoldLines(document: DiagramDocument): boolean {
  return document.foldLines?.newSteps !== false;
}

function withFoldLines(document: DiagramDocument, foldLines: DiagramFoldLines): DiagramDocument {
  if (foldLines.newSteps === false || Object.keys(foldLines.steps).length > 0)
    return { ...document, foldLines };
  const { foldLines: _none, ...rest } = document;
  return rest;
}

/** The document with these switches, and no others. */
export function withFoldLineSwitches(
  document: DiagramDocument,
  switches: ReadonlyMap<string, DiagramStepFoldLines>
): DiagramDocument {
  return withFoldLines(document, {
    ...document.foldLines,
    steps: Object.fromEntries(switches),
  });
}

/**
 * Steps added from now on turned on, or left without: with them the last step,
 * whose lines would be the first new step's.
 */
export function setNewStepFoldLines(document: DiagramDocument, on: boolean): DiagramDocument {
  if (newStepsTakeFoldLines(document) === on) return document;
  const steps = { ...document.foldLines?.steps };
  if (on) return withFoldLines(document, { steps });
  const last = stepsOf(document)
    .filter((step) => isLockedStep(step) || stepHasPicture(step))
    .at(-1);
  if (last && foldLineSwitch(document, last.id)?.on) delete steps[last.id];
  return withFoldLines(document, { newSteps: false, steps });
}

/**
 * Fold lines turned on or off for some steps. Turned on, a step has them all,
 * those its author took away before among them; one already as asked stays as
 * it is.
 */
export function setFoldLines(
  document: DiagramDocument,
  stepIds: Iterable<string>,
  on: boolean
): DiagramDocument {
  const asked = new Set(stepIds);
  const changing = document.steps.filter(
    (entry) =>
      asked.has(entry.id) && takesFoldLines(entry) && foldLineSwitch(document, entry.id)?.on !== on
  );
  if (changing.length === 0) return document;
  const switches = new Map(Object.entries(document.foldLines?.steps ?? {}));
  for (const { id } of changing) switches.set(id, { on });
  return withFoldLineSwitches(document, switches);
}

/** Copies of steps as their originals are: `copies` names each copy's original. */
export function copyFoldLineSwitches(
  document: DiagramDocument,
  copies: Iterable<readonly [copyId: string, originalId: string]>
): DiagramDocument {
  const switches = new Map(Object.entries(document.foldLines?.steps ?? {}));
  const had = switches.size;
  for (const [copyId, originalId] of copies) {
    const original = switches.get(originalId);
    if (original) switches.set(copyId, original);
  }
  return switches.size === had ? document : withFoldLineSwitches(document, switches);
}
