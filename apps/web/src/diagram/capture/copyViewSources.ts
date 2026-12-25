/**
 * The steps Copy view from can take a view from
 * (`implementation-plans/diagram-copy-step-view.md`), for the step open in
 * Pose or the steps selected (`implementation-plans/diagram-batch-copy-view.md`):
 * every step shown the way another of the steps asked for is, its picture
 * keeping what a carry reads — a flat fold its faces on the paper — with no
 * newer build's card between the two; and the step right before the first of
 * them, over any cards, with why it cannot give its view when it cannot.
 *
 * Read from the steps as saved: no model is read here, so a list over a long
 * diagram costs a pass over its entries.
 *
 * Pure: no React, no store.
 */
import {
  isLockedTurn,
  isTurn,
  stepNumbers,
  type DiagramDocument,
  type DiagramStep,
} from '../document/diagramDocument';
import { isStepViewMode, stepViewModeOf, type StepViewMode } from './stepViewCarry';

/** Whether a step can give its view to one of the steps asked for, or why not. */
export type CopyViewGives =
  | { kind: 'view' }
  /** It shows its paper another way than any of them: flat, in 3D or as a crease pattern. */
  | { kind: 'shown-as'; mode: StepViewMode }
  /** It has no view to give: an upload, a References step, Simulated, Defox, Perspective, a newer build's step. */
  | { kind: 'no-view' }
  /**
   * A flat fold kept as a picture alone — an image, too detailed for a
   * drawing, or the see-through drawing of a fold with no layer order — which
   * keeps no faces on the paper, and a Refresh would keep none either.
   */
  | { kind: 'picture-only' }
  /** A flat fold whose picture keeps no faces on the paper: captured before they were kept. */
  | { kind: 'no-faces' }
  /** A newer build's card lies between it and each of them, which this build cannot turn by. */
  | { kind: 'past-newer-card' };

/** A step a view could be copied from, by its id and number. */
export interface CopyViewSource {
  id: string;
  number: number;
  gives: CopyViewGives;
}

export interface CopyViewSources {
  /** The step right before the first of the steps asked for, over any cards between them; null for the first step. */
  previous: CopyViewSource | null;
  /** Every step that can give another of them its view, in diagram order: the list's steps. */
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

/**
 * The steps that the steps `targets` names can take a view from, and the step
 * before the first of them. One of them is a source for the others. Nothing
 * for steps not in the diagram.
 */
export function copyViewSourcesOf(
  document: DiagramDocument,
  targets: ReadonlySet<string>
): CopyViewSources {
  // The newer build's cards before each entry: two steps have none between them when theirs are as many.
  const newerBefore = new Map<string, number>();
  let newer = 0;
  // How many targets show their paper each way: in all, and among the steps with no such card between them.
  const shown = new Map<string, number>();
  const count = (key: string) => shown.set(key, (shown.get(key) ?? 0) + 1);
  const steps: DiagramStep[] = [];
  let first = -1;
  for (const entry of document.steps) {
    if (isTurn(entry)) {
      if (isLockedTurn(entry)) newer += 1;
      continue;
    }
    newerBefore.set(entry.id, newer);
    if (targets.has(entry.id)) {
      if (first < 0) first = steps.length;
      const mode = stepViewModeOf(entry);
      count(mode);
      count(`${mode} ${newer}`);
    }
    steps.push(entry);
  }
  if (first < 0) return { previous: null, listed: [] };

  const givesOf = (step: DiagramStep): CopyViewGives => {
    const mode = stepViewModeOf(step);
    if (!isStepViewMode(mode)) return { kind: 'no-view' };
    // A step gives its view to the others, never to itself.
    const others = (key: string) => (shown.get(key) ?? 0) - (targets.has(step.id) ? 1 : 0) > 0;
    if (!others(mode)) return { kind: 'shown-as', mode };
    if (!others(`${mode} ${newerBefore.get(step.id)}`)) return { kind: 'past-newer-card' };
    if (mode === 'folded-flat') {
      const paper = paperOf(step);
      if (paper !== 'faces') return { kind: paper };
    }
    return { kind: 'view' };
  };
  const numbers = stepNumbers(document);
  const sourceOf = (step: DiagramStep): CopyViewSource => ({
    id: step.id,
    number: numbers.get(step.id)!,
    gives: givesOf(step),
  });
  const before = steps[first - 1];
  return {
    previous: before ? sourceOf(before) : null,
    listed: steps.map(sourceOf).filter(({ gives }) => gives.kind === 'view'),
  };
}
