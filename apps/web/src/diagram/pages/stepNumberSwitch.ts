/**
 * Switching where a diagram's step numbers go (`DiagramPageSetup.stepNumbers`,
 * `implementation-plans/step-number-placement.md`) leaves every number a hand
 * moved where it was on its page. A number's offset is from the spot its
 * rule gives (`placeCell`), so a new rule would carry it off with that spot:
 * each one is given its offset from the new spot instead, as
 * `oldHome + offset − newHome`. A number never moved takes the new rule's
 * spot. The pages keep their layout: the rule is no part of a page's
 * signature, so a held page holds. Numbers shown before their captions or
 * hidden (`stepNumberDisplay`, `step-number-display.md`) keep their rule and
 * their offsets as they are, for when they stand apart again.
 *
 * Pure.
 */
import {
  setPageSetup,
  stepsOf,
  type DiagramDocument,
  type DiagramStepNumbersSetup,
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
 * The offset each number a hand moved takes under the rule `numbers` gives
 * to stay where it is, by step: null for one that lands on the new spot.
 * Empty when no number was moved, or `numbers` gives no new rule. Both
 * spots are a number's standing apart, however the numbers show now, each
 * layout set by `setter`.
 */
export function keptNumberOffsets(
  document: DiagramDocument,
  numbers: DiagramStepNumbersSetup,
  setter: TextSetter
): Map<string, [number, number] | null> {
  const kept = new Map<string, [number, number] | null>();
  const rule = numbers.stepNumbers;
  const moved = stepsOf(document).filter((step) => step.place?.number !== undefined);
  if (moved.length === 0 || rule === undefined || document.page.stepNumbers === rule) return kept;
  const apart = setPageSetup(document, { stepNumberDisplay: 'apart' });
  const before = numberHomes(layoutDiagram(apart, setter));
  const after = numberHomes(layoutDiagram(setPageSetup(apart, { stepNumbers: rule }), setter));
  for (const step of moved) {
    const [was, now] = [before.get(step.id), after.get(step.id)];
    if (!was || !now) continue;
    const [dx, dy] = step.place!.number!;
    kept.set(step.id, placeOffset([dx + was.x - now.x, dy + was.y - now.y]));
  }
  return kept;
}
