/**
 * Which steps have the app draw their fold lines
 * (`DiagramDocument.foldLines`): one step's switch, several's, and the
 * diagram's own, which turns every step on or off, and the steps to come. The
 * lines follow as the edit lands (`settleFoldLines.ts`).
 *
 * Pure.
 */
import { isFoldKind, isFoldLine } from '../document/cardMarks';
import {
  isLockedStep,
  isTurn,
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

/** Whether a step has mountain or valley lines of its author's, and so is left as it is unless they ask. */
export function hasOwnFoldLines(step: DiagramStep): boolean {
  return step.annotations.some(
    (mark) => mark.unknown === undefined && isFoldKind(mark.kind) && !isFoldLine(step, mark)
  );
}

/** A step's switch; undefined for one never asked. */
export function foldLineSwitch(
  document: DiagramDocument,
  stepId: string
): DiagramStepFoldLines | undefined {
  const steps = document.foldLines?.steps;
  return steps && Object.hasOwn(steps, stepId) ? steps[stepId] : undefined;
}

/** Whether the app draws a step's fold lines. */
export function drawsFoldLines(document: DiagramDocument, stepId: string): boolean {
  return foldLineSwitch(document, stepId)?.on === true;
}

/** Whether a step waits for its author to say they want fold lines: not once they have drawn their own on it. */
export function waitsForFoldLines(document: DiagramDocument, step: DiagramStep): boolean {
  const said = foldLineSwitch(document, step.id);
  return (
    said !== undefined && said.on === undefined && takesFoldLines(step) && !hasOwnFoldLines(step)
  );
}

function withFoldLines(document: DiagramDocument, foldLines: DiagramFoldLines): DiagramDocument {
  if (foldLines.on !== undefined || Object.keys(foldLines.steps).length > 0)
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

/** What a step's switch becomes: itself for one that stays. */
type SwitchChange = (said: DiagramStepFoldLines | undefined) => DiagramStepFoldLines | undefined;

/** The document with `change` made to the switches of `steps`; itself when that changes none. */
function changeSwitches(
  document: DiagramDocument,
  steps: readonly DiagramStep[],
  change: SwitchChange
): DiagramDocument {
  const switches = new Map(Object.entries(document.foldLines?.steps ?? {}));
  let changed = false;
  for (const { id } of steps) {
    const said = switches.get(id);
    const next = change(said);
    if (!next || next === said) continue;
    switches.set(id, next);
    changed = true;
  }
  return changed ? withFoldLineSwitches(document, switches) : document;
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
  const steps = stepsOf(document).filter((step) => asked.has(step.id) && takesFoldLines(step));
  return changeSwitches(document, steps, (said) => (said?.on === on ? said : { on }));
}

const turnOn: SwitchChange = (said) => (said?.on ? said : { ...said, on: true });

/** Off for now, with what its author took away kept for when it is turned on again. */
const putOff: SwitchChange = (said) => {
  if (!said?.on) return said;
  const { on: _on, ...waiting } = said;
  return waiting;
};

/**
 * The diagram's own switch: fold lines on every step and the steps to come,
 * or on none. Turned on, a step its author turned off stays off, unless every
 * one was.
 */
export function setAllFoldLines(document: DiagramDocument, on: boolean): DiagramDocument {
  const steps = stepsOf(document).filter(takesFoldLines);
  const notOff = steps.filter(({ id }) => foldLineSwitch(document, id)?.on !== false);
  const turned = on
    ? changeSwitches(document, notOff.length > 0 ? notOff : steps, turnOn)
    : changeSwitches(document, steps, putOff);
  return turned.foldLines?.on === on
    ? turned
    : withFoldLines(turned, { steps: turned.foldLines?.steps ?? {}, on });
}

/** Every step that waits turned on. */
export function turnOnWaitingSteps(document: DiagramDocument): DiagramDocument {
  const waiting = stepsOf(document).filter((step) => waitsForFoldLines(document, step));
  return changeSwitches(document, waiting, turnOn);
}

/** What the diagram's own switch shows. */
export interface AllFoldLines {
  /** Halfway where the steps, or they and the steps to come, are not all alike. */
  checked: boolean | 'mixed';
  /** How many steps are on, of those that can be. */
  on: number;
  of: number;
}

/** What the diagram's own switch shows, `setting` being what steps to come go by until it is used. */
export function allFoldLines(
  document: DiagramDocument | null,
  setting: boolean | null
): AllFoldLines {
  const said = document
    ? stepsOf(document)
        .filter(takesFoldLines)
        .map(({ id }) => foldLineSwitch(document, id)?.on)
    : [];
  const toCome = document?.foldLines?.on ?? setting;
  const of = said.length;
  const on = said.filter((each) => each === true).length;
  // One its author turned off is theirs: the switch speaks for the rest.
  const left = said.some((each) => each === undefined);
  const allOn = of === 0 ? toCome === true : on > 0 && !left && toCome !== false;
  const allOff = on === 0 && !toCome;
  return { checked: allOn || (allOff ? false : 'mixed'), on, of };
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
