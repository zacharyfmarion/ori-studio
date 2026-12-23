/**
 * The steps Copy view from can take a view from
 * (`implementation-plans/diagram-copy-step-view.md`): every other step shown
 * the way the open step is, its picture keeping what a carry reads — a flat
 * fold its faces on the paper — with no newer build's card between the two;
 * and the step right before the open one, over any cards, with why it cannot
 * give its view when it cannot.
 *
 * Read from the steps as saved: no model is read here, so a list over a long
 * diagram costs a pass over its entries.
 *
 * Pure: no React, no store.
 */
import {
  isLockedTurn,
  isStep,
  isTurn,
  ownsPattern,
  stepNumbers,
  type DiagramDocument,
  type DiagramStep,
} from '../document/diagramDocument';
import { stepViewModeOf, type StepViewMode } from './stepViewCarry';

/** Whether a step can give the open step its view, or why not. */
export type CopyViewGives =
  | { kind: 'view' }
  /** It shows its paper another way than the open step: flat, in 3D or as a crease pattern. */
  | { kind: 'shown-as'; mode: StepViewMode }
  /**
   * It has no view to give: an upload, a References step, Simulated, Defox, Perspective, a newer build's step,
   * or a pattern of its own in 3D, which nothing folds for a view (`stepViewNow`).
   */
  | { kind: 'no-view' }
  /**
   * A flat fold kept as a picture alone — an image, too detailed for a
   * drawing, or the see-through drawing of a fold with no layer order — which
   * keeps no faces on the paper, and a Refresh would keep none either.
   */
  | { kind: 'picture-only' }
  /** A flat fold whose picture keeps no faces on the paper: captured before they were kept. */
  | { kind: 'no-faces' }
  /** A newer build's card lies between it and the open step, which this build cannot turn by. */
  | { kind: 'past-newer-card' };

/** A step a view could be copied from, by its id and number. */
export interface CopyViewSource {
  id: string;
  number: number;
  gives: CopyViewGives;
}

export interface CopyViewSources {
  /** The step right before the open one, over any cards between them; null for the first step. */
  previous: CopyViewSource | null;
  /** Every other step that can give the open step its view, in diagram order: the list's steps. */
  listed: readonly CopyViewSource[];
}

/**
 * What a flat picture keeps of its paper, as a carry reads it (`flatPageOf`),
 * unread: its faces; a drawing captured before they were kept; or a picture
 * alone — an image or a fixed drawing — which never keeps any.
 */
function paperOf(step: DiagramStep): 'faces' | 'no-faces' | 'picture-only' {
  if (step.picture?.kind !== 'scene') return 'picture-only';
  return step.picture.paperFaces !== undefined ? 'faces' : 'no-faces';
}

function givesOf(step: DiagramStep, target: StepViewMode, pastNewerCard: boolean): CopyViewGives {
  const mode = stepViewModeOf(step);
  if (mode !== 'folded-3d' && mode !== 'folded-flat' && mode !== 'crease-pattern')
    return { kind: 'no-view' };
  if (mode !== target) return { kind: 'shown-as', mode };
  if (pastNewerCard) return { kind: 'past-newer-card' };
  if (mode === 'folded-3d' && ownsPattern(step.source)) return { kind: 'no-view' };
  if (mode === 'folded-flat') {
    const paper = paperOf(step);
    if (paper !== 'faces') return { kind: paper };
  }
  return { kind: 'view' };
}

/**
 * The steps the step `stepId`, shown as `target`, can take a view from, and
 * the step before it. Nothing for a step not in the diagram.
 */
export function copyViewSourcesOf(
  document: DiagramDocument,
  stepId: string,
  target: StepViewMode
): CopyViewSources {
  const entries = document.steps;
  const at = entries.findIndex((entry) => entry.id === stepId);
  if (at < 0) return { previous: null, listed: [] };
  const numbers = stepNumbers(document);
  // How many newer build's cards lie before each entry: whether one lies between two steps, in one pass.
  const newerBefore = new Int32Array(entries.length + 1);
  entries.forEach((entry, index) => {
    newerBefore[index + 1] = newerBefore[index]! + (isTurn(entry) && isLockedTurn(entry) ? 1 : 0);
  });
  const sourceAt = (index: number): CopyViewSource | null => {
    const entry = entries[index];
    const number = entry && isStep(entry) ? numbers.get(entry.id) : undefined;
    if (!entry || !isStep(entry) || number === undefined) return null;
    const [low, high] = index < at ? [index, at] : [at, index];
    const between = newerBefore[high]! - newerBefore[low + 1]! > 0;
    return { id: entry.id, number, gives: givesOf(entry, target, between) };
  };
  let previous: CopyViewSource | null = null;
  for (let index = at - 1; index >= 0 && previous === null; index -= 1) {
    if (isStep(entries[index]!)) previous = sourceAt(index);
  }
  const listed: CopyViewSource[] = [];
  entries.forEach((entry, index) => {
    if (index === at || !isStep(entry)) return;
    const source = sourceAt(index);
    if (source?.gives.kind === 'view') listed.push(source);
  });
  return { previous, listed };
}
