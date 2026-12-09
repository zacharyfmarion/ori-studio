/**
 * Switching where a diagram's step numbers go (`DiagramPageSetup.stepNumbers`,
 * `implementation-plans/step-number-placement.md`) leaves every number a hand
 * moved where it was on its page. A number's offset is from the spot its
 * rule gives (`placeCell`), so a new rule would carry it off with that spot:
 * each one is given its offset from the new spot instead, as
 * `oldHome + offset − newHome`. A number never moved takes the new rule's
 * spot. The pages keep their layout: the rule is no part of a page's
 * signature, so a held page holds.
 *
 * Pure.
 */
import {
  setPageSetup,
  stepsOf,
  type DiagramDocument,
  type DiagramStepNumberPlace,
} from '../document/diagramDocument';
import { placeOffset } from '../document/placeValues';
import type { DiagramPagesLayout, TextSetter } from './diagramPageLayout';
import { layoutDiagram } from './diagramPages';

/** Each step's number's home on its page (`LayoutCell.homeParts`), by step. */
function numberHomes(layout: DiagramPagesLayout): Map<string, { x: number; y: number }> {
  const homes = new Map<string, { x: number; y: number }>();
  for (const page of layout.pages) {
    for (const cell of page.cells) {
      const home = cell.homeParts?.number;
      if (home) homes.set(cell.stepId, home);
    }
  }
  return homes;
}

/**
 * The offset each number a hand moved takes under `rule` to stay where it is,
 * by step: null for one that lands on the new spot. Empty when no number was
 * moved, or the rule is already `rule`. Both layouts are set by `setter`.
 */
export function keptNumberOffsets(
  document: DiagramDocument,
  rule: DiagramStepNumberPlace,
  setter: TextSetter
): Map<string, [number, number] | null> {
  const kept = new Map<string, [number, number] | null>();
  const moved = stepsOf(document).filter((step) => step.place?.number !== undefined);
  if (moved.length === 0 || document.page.stepNumbers === rule) return kept;
  const before = numberHomes(layoutDiagram(document, setter));
  const after = numberHomes(layoutDiagram(setPageSetup(document, { stepNumbers: rule }), setter));
  for (const step of moved) {
    const [was, now] = [before.get(step.id), after.get(step.id)];
    if (!was || !now) continue;
    const [dx, dy] = step.place!.number!;
    kept.set(step.id, placeOffset([dx + was.x - now.x, dy + was.y - now.y]));
  }
  return kept;
}
