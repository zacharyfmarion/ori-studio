import { describe, expect, it } from 'vitest';
import {
  PAGE_SETTINGS,
  createDiagram,
  createStep,
  duplicateStep,
  insertSteps,
  moveStep,
  removeSteps,
  setPageSetup,
  setStepBreakBefore,
  setStepText,
  stepIndex,
  stepToTurn,
  stepsOf,
  type DiagramDocument,
  type DiagramPageSetup,
  type DiagramStep,
} from '../document/diagramDocument';
import { moveSteps, nudgeSteps } from '../document/stepOrder';
import { countHoldsLaterPages, pageStepsRange, retainPageCounts, setPageSteps } from './pageCounts';
import { paginate } from './pagePlan';
import { cellSlots } from './stepPlaces';

/**
 * Each flow page's own count, kept through every edit, and set by hand
 * (`implementation-plans/diagram-flow-pages.md`, "Keeping later pages
 * still"): a case for every rule, and for every boundary the verb moves.
 */

/** Steps `s0`… on flow pages of 4 by default, `counts` and `breaks` by step index; no title block unless `page` says. */
function diagram(
  size: number,
  counts: Readonly<Record<number, number>> = {},
  breaks: readonly number[] = [],
  page: Partial<DiagramPageSetup> = {}
): DiagramDocument {
  const steps = Array.from({ length: size }, (_, index): DiagramStep => ({
    ...createStep(() => `s${index}`),
    breakBefore: breaks.includes(index),
    ...(counts[index] !== undefined ? { pageSteps: counts[index] } : {}),
  }));
  return setPageSetup(insertSteps(createDiagram({ newId: () => 'diagram-1' }), steps, 0), {
    layout: 'flow',
    stepsPerPage: 4,
    titleBlock: PAGE_SETTINGS.titleBlock.legacy,
    ...page,
  });
}

/** The flow pages, as ids, with each one's own count where it has one: `s3:4 s4 s5 s6`. */
function pages(document: DiagramDocument): string[] {
  const steps = stepsOf(document);
  return paginate(steps, { ...document.page, layout: 'flow' }).map((page) =>
    page.steps
      .map((at, k) =>
        k === 0 && steps[at]!.pageSteps !== undefined
          ? `${steps[at]!.id}:${steps[at]!.pageSteps}`
          : steps[at]!.id
      )
      .join(' ')
  );
}

/** The steps that start a page by a break, by id. */
function breaks(document: DiagramDocument): string[] {
  return stepsOf(document)
    .filter((step) => step.breakBefore)
    .map((step) => step.id);
}

/** Every step's own count, by id: only the steps that have one. */
function counts(document: DiagramDocument): Record<string, number> {
  return Object.fromEntries(
    stepsOf(document).flatMap((step) =>
      step.pageSteps !== undefined ? [[step.id, step.pageSteps]] : []
    )
  );
}

const fresh = (id: string) => createStep(() => id);
/** An edit as the store makes it: the edit, then the counts kept through it. */
const kept = (before: DiagramDocument, edit: (document: DiagramDocument) => DiagramDocument) =>
  retainPageCounts(before, edit(before));
/** Where a step lands after `afterId`, as an insert there puts it. */
const after = (document: DiagramDocument, afterId: string) => stepIndex(document, afterId) + 1;
/** Moving `id` to land right after `afterId`. */
const moveAfter = (document: DiagramDocument, id: string, afterId: string) => {
  const without =
    stepIndex(document, afterId) > stepIndex(document, id)
      ? stepIndex(document, afterId)
      : stepIndex(document, afterId) + 1;
  return moveStep(document, id, without);
};

/**
 * Twelve steps: a page of 3 by its count, a page of 4 by its count, then
 * pages of the default 4 — `s0:3 s1 s2 | s3:4 s4 s5 s6 | s7 s8 s9 s10 | s11`.
 */
const BASE = diagram(12, { 0: 3, 3: 4 });

describe('retainPageCounts', () => {
  it('lays out the case every rule starts from', () => {
    expect(pages(BASE)).toEqual(['s0:3 s1 s2', 's3:4 s4 s5 s6', 's7 s8 s9 s10', 's11']);
  });

  describe('rule 1: inserted steps join the page of the step they land after, which gains them', () => {
    it('in the middle of a page with its own count', () => {
      expect(pages(kept(BASE, (d) => insertSteps(d, [fresh('x')], after(d, 's4'))))).toEqual([
        's0:3 s1 s2',
        's3:5 s4 x s5 s6',
        's7 s8 s9 s10',
        's11',
      ]);
    });

    it('at the end of a page with its own count: the page after it stays as it was', () => {
      expect(pages(kept(BASE, (d) => insertSteps(d, [fresh('x')], after(d, 's6'))))).toEqual([
        's0:3 s1 s2',
        's3:5 s4 s5 s6 x',
        's7 s8 s9 s10',
        's11',
      ]);
    });

    it('at the start of a page with its own count: after the page before’s last step, so on that page (rule 6)', () => {
      expect(pages(kept(BASE, (d) => insertSteps(d, [fresh('x')], after(d, 's2'))))).toEqual([
        's0:4 s1 s2 x',
        's3:4 s4 s5 s6',
        's7 s8 s9 s10',
        's11',
      ]);
    });

    it('“Add step” after the last step of a page with its own count, followed by another: it stays on the earlier page', () => {
      const two = diagram(8, { 0: 4, 4: 4 });
      expect(pages(kept(two, (d) => insertSteps(d, [fresh('x')], after(d, 's3'))))).toEqual([
        's0:5 s1 s2 s3 x',
        's4:4 s5 s6 s7',
      ]);
    });

    it('after the diagram’s last step: its counted page gains nothing, and once full they start a page of their own', () => {
      // `s0:4 s1 s2 s3 | s4:4 s5 s6 s7 | s8:2 s9`: a last page of its own 2.
      const last = diagram(10, { 0: 4, 4: 4, 8: 2 });
      expect(pages(kept(last, (d) => insertSteps(d, [fresh('x')], after(d, 's9'))))).toEqual([
        's0:4 s1 s2 s3',
        's4:4 s5 s6 s7',
        's8:2 s9',
        'x',
      ]);
      // A step moved to the end, too: it leaves its page and starts one after the last.
      expect(pages(kept(last, (d) => moveAfter(d, 's5', 's9')))).toEqual([
        's0:4 s1 s2 s3',
        's4:3 s6 s7',
        's8:2 s9',
        's5',
      ]);
      // A last page that holds fewer than its count fills to it first.
      const room = diagram(10, { 0: 4, 4: 4, 8: 3 });
      expect(
        pages(kept(room, (d) => insertSteps(d, [fresh('x'), fresh('y')], after(d, 's9'))))
      ).toEqual(['s0:4 s1 s2 s3', 's4:4 s5 s6 s7', 's8:3 s9 x', 'y']);
      // Inside the last page, it gains them as any page with its own count does.
      expect(pages(kept(last, (d) => insertSteps(d, [fresh('x')], after(d, 's8'))))).toEqual([
        's0:4 s1 s2 s3',
        's4:4 s5 s6 s7',
        's8:3 x s9',
      ]);
    });

    it('before the first step: on page 1, which it starts now, the count with it', () => {
      const next = kept(BASE, (d) => insertSteps(d, [fresh('x')], 0));
      expect(pages(next)).toEqual(['x:4 s0 s1 s2', 's3:4 s4 s5 s6', 's7 s8 s9 s10', 's11']);
      expect(counts(next)).toEqual({ x: 4, s3: 4 });
    });

    it('several at once — a paste — and to 30 at most, the last step then spilling onto a page of its own', () => {
      const pasted = kept(BASE, (d) =>
        insertSteps(d, [fresh('x'), fresh('y'), fresh('z')], after(d, 's5'))
      );
      expect(pages(pasted)).toEqual(['s0:3 s1 s2', 's3:7 s4 s5 x y z s6', 's7 s8 s9 s10', 's11']);
      const full = diagram(32, { 0: 30, 30: 2 });
      const over = kept(full, (d) => insertSteps(d, [fresh('x')], after(d, 's3')));
      expect(counts(over)).toEqual({ s0: 30, s30: 2 });
      expect(pages(over).map((page) => page.split(' ').length)).toEqual([30, 1, 2]);
      expect(pages(over)[1]).toBe('s29');
    });
  });

  describe('rule 2: a page with its own count loses its deleted steps', () => {
    it.each([
      [
        'its first step: the count moves to its next',
        ['s3'],
        ['s0:3 s1 s2', 's4:3 s5 s6', 's7 s8 s9 s10', 's11'],
      ],
      ['a middle step', ['s5'], ['s0:3 s1 s2', 's3:3 s4 s6', 's7 s8 s9 s10', 's11']],
      ['its last step', ['s6'], ['s0:3 s1 s2', 's3:3 s4 s5', 's7 s8 s9 s10', 's11']],
      [
        'every step: the page is gone, and the pages after stay as they were',
        ['s3', 's4', 's5', 's6'],
        ['s0:3 s1 s2', 's7 s8 s9 s10', 's11'],
      ],
      ['steps on two pages', ['s2', 's4'], ['s0:2 s1', 's3:3 s5 s6', 's7 s8 s9 s10', 's11']],
    ])('%s', (_label, ids, expected) => {
      expect(pages(kept(BASE, (d) => removeSteps(d, ids)))).toEqual(expected);
    });

    it('a first step made a turn, as a deleted one', () => {
      const next = kept(
        BASE,
        (d) =>
          stepToTurn(d, 's3', { kind: 'turn-over', axis: 'vertical' }, () => 'turn-1')!.document
      );
      expect(pages(next)).toEqual(['s0:3 s1 s2', 's4:3 s5 s6', 's7 s8 s9 s10', 's11']);
    });
  });

  describe('rule 3: moved steps leave their page and join the page of the step they land after', () => {
    it('one step within its page: no count changes', () => {
      expect(pages(kept(BASE, (d) => moveAfter(d, 's4', 's6')))).toEqual([
        's0:3 s1 s2',
        's3:4 s5 s6 s4',
        's7 s8 s9 s10',
        's11',
      ]);
    });

    it('one step across pages', () => {
      expect(pages(kept(BASE, (d) => moveAfter(d, 's1', 's4')))).toEqual([
        's0:2 s2',
        's3:5 s4 s1 s5 s6',
        's7 s8 s9 s10',
        's11',
      ]);
    });

    it('a block within its page', () => {
      const moved = moveAfter(moveAfter(BASE, 's4', 's6'), 's5', 's4');
      expect(pages(retainPageCounts(BASE, moved))).toEqual([
        's0:3 s1 s2',
        's3:4 s6 s4 s5',
        's7 s8 s9 s10',
        's11',
      ]);
    });

    it('a block across pages', () => {
      const moved = moveAfter(moveAfter(BASE, 's1', 's5'), 's2', 's1');
      expect(pages(retainPageCounts(BASE, moved))).toEqual([
        's0:1',
        's3:6 s4 s5 s1 s2 s6',
        's7 s8 s9 s10',
        's11',
      ]);
    });

    it('a page’s first step moved elsewhere: its count goes to its next step, and the step joins an automatic page as any', () => {
      const next = kept(BASE, (d) => moveAfter(d, 's3', 's8'));
      expect(counts(next)).toEqual({ s0: 3, s4: 3 });
      expect(pages(next)).toEqual(['s0:3 s1 s2', 's4:3 s5 s6', 's7 s8 s3 s9', 's10 s11']);
    });

    it('a page’s first step swapped with the step before it: the step before is the one taken to move (rule 6)', () => {
      // Move Earlier on s3 and Move Later on s2 make the same order; the page keeps its first step.
      expect(pages(kept(BASE, (d) => moveStep(d, 's3', stepIndex(d, 's2'))))).toEqual([
        's0:2 s1',
        's3:5 s2 s4 s5 s6',
        's7 s8 s9 s10',
        's11',
      ]);
    });
  });

  it('rule 4: a duplicate is an insert after its original', () => {
    const next = kept(BASE, (d) => duplicateStep(d, 's4', () => 'copy')!.document);
    expect(pages(next)).toEqual(['s0:3 s1 s2', 's3:5 s4 copy s5 s6', 's7 s8 s9 s10', 's11']);
    // A copy of a page's first step follows it on its page, with no count of its own.
    const first = kept(BASE, (d) => duplicateStep(d, 's3', () => 'copy')!.document);
    expect(pages(first)).toEqual(['s0:3 s1 s2', 's3:5 copy s4 s5 s6', 's7 s8 s9 s10', 's11']);
  });

  it('takes the count off a step that carries one where it starts no counted page: a paste of a page’s first step', () => {
    const pasted = { ...fresh('x'), pageSteps: 2 };
    expect(counts(kept(BASE, (d) => insertSteps(d, [pasted], after(d, 's8'))))).toEqual({
      s0: 3,
      s3: 4,
    });
  });

  it('rule 5: an edit on pages without a count of their own changes no count, and leaves the document as the edit made it', () => {
    for (const edit of [
      (d: DiagramDocument) => insertSteps(d, [fresh('x')], after(d, 's8')),
      (d: DiagramDocument) => removeSteps(d, ['s9']),
      (d: DiagramDocument) => moveAfter(d, 's10', 's7'),
    ]) {
      const edited = edit(BASE);
      expect(retainPageCounts(BASE, edited)).toBe(edited);
    }
    // An automatic page fills with the default as before: the pages after it shift.
    expect(pages(kept(BASE, (d) => insertSteps(d, [fresh('x')], after(d, 's8'))))).toEqual([
      's0:3 s1 s2',
      's3:4 s4 s5 s6',
      's7 s8 x s9',
      's10 s11',
    ]);
  });

  it('leaves the document as it is through an edit that moves no step: a text, a page break, a count, a setup', () => {
    for (const edit of [
      (d: DiagramDocument) => setStepText(d, 's4', 'Fold.'),
      (d: DiagramDocument) => setStepBreakBefore(d, 's8', true),
      (d: DiagramDocument) => setPageSteps(d, 1, 2),
      (d: DiagramDocument) => setPageSetup(d, { stepsPerPage: 6 }),
    ]) {
      const edited = edit(BASE);
      expect(retainPageCounts(BASE, edited)).toBe(edited);
    }
    // And through any edit where no page has a count.
    const plain = diagram(10);
    const inserted = insertSteps(plain, [fresh('x')], 2);
    expect(retainPageCounts(plain, inserted)).toBe(inserted);
  });

  it('keeps the counts on a grid too, which ignores them, for when it turns back to flow', () => {
    const grid = setPageSetup(BASE, { layout: 'grid', columns: 2, rows: 2 });
    const next = kept(grid, (d) => insertSteps(d, [fresh('x')], after(d, 's4')));
    expect(counts(next)).toEqual({ s0: 3, s3: 5 });
  });

  it('never edits a newer build’s step: a count it starts a page with stays as it came', () => {
    const steps = stepsOf(BASE).map((step) =>
      step.id === 's3' ? { ...step, unknown: { id: 's3', pageSteps: 4 } } : step
    );
    const locked = { ...BASE, steps };
    const next = kept(locked, (d) => insertSteps(d, [fresh('x')], after(d, 's4')));
    expect(counts(next)).toEqual({ s0: 3, s3: 4 });
  });
});

describe('retainPageCounts through several steps moved at once (diagram-batch-step-actions.md)', () => {
  it('reads a block of K steps moved past fewer steps as the block moving, which the order alone reads backwards', () => {
    // s7–s9 dragged in front of s6: they join s3's page, which gains them.
    const dragged = kept(BASE, (d) => moveSteps(d, ['s7', 's8', 's9'], 's6'));
    expect(pages(dragged)).toEqual(['s0:3 s1 s2', 's3:7 s4 s5 s7 s8 s9 s6', 's10 s11']);
    // The same order by one step's move is s6 moved after s9: it leaves its page for theirs.
    const single = kept(BASE, (d) => moveAfter(d, 's6', 's9'));
    expect(pages(single)).toEqual(['s0:3 s1 s2', 's3:3 s4 s5', 's7 s8 s9 s6', 's10 s11']);
  });

  it('gathers a split selection onto the page of the step it lands after', () => {
    expect(pages(kept(BASE, (d) => moveSteps(d, ['s1', 's9'], 's4')))).toEqual([
      's0:2 s2',
      's3:6 s1 s9 s4 s5 s6',
      's7 s8 s10 s11',
    ]);
    // Gathered where its first step stood, that step stays: the rest join its page.
    expect(pages(kept(BASE, (d) => moveSteps(d, ['s1', 's9'], 's1')))).toEqual([
      's0:4 s1 s9 s2',
      's3:4 s4 s5 s6',
      's7 s8 s10 s11',
    ]);
  });

  it('moves the steps of a nudge as one step’s Move Earlier and Later move it', () => {
    for (const document of [BASE, diagram(12, { 0: 3 }, [3, 6])]) {
      for (const step of stepsOf(document)) {
        const at = stepIndex(document, step.id);
        for (const direction of [-1, 1] as const) {
          if (at + direction < 0 || at + direction >= document.steps.length) continue;
          const nudged = kept(document, (d) => nudgeSteps(d, [step.id], direction));
          const moved = kept(document, (d) => moveStep(d, step.id, at + direction));
          expect(pages(nudged), `${step.id} ${direction}`).toEqual(pages(moved));
          expect(breaks(nudged), `${step.id} ${direction}`).toEqual(breaks(moved));
        }
      }
    }
  });

  it('reads one step’s move where no page break is near as the two orders alone read it', () => {
    // Pages with counts, an automatic page after them, and two counted pages of one step side by side.
    for (const document of [BASE, diagram(8, { 0: 1, 1: 1, 2: 3 })]) {
      for (const step of stepsOf(document)) {
        for (let to = 0; to < document.steps.length; to += 1) {
          const moved = moveStep(document, step.id, to);
          // A copy carries no gesture: the orders alone say which step moved.
          expect(retainPageCounts(document, moved).steps, `${step.id} to ${to}`).toEqual(
            retainPageCounts(document, { ...moved }).steps
          );
        }
      }
    }
  });

  it('reads several edits in a row by the two orders, not by the last edit’s gesture', () => {
    const twice = moveSteps(moveSteps(BASE, ['s1'], null), ['s2'], null);
    expect(pages(retainPageCounts(BASE, twice))).toEqual([
      's0:1',
      's3:4 s4 s5 s6',
      's7 s8 s9 s10',
      's11 s1 s2',
    ]);
    expect(retainPageCounts(BASE, twice).steps).toEqual(retainPageCounts(BASE, { ...twice }).steps);
  });

  it('moves a nudged run as one step: a run before a page’s first step joins the page before', () => {
    expect(pages(kept(BASE, (d) => nudgeSteps(d, ['s4', 's5'], -1)))).toEqual([
      's0:5 s1 s2 s4 s5',
      's3:2 s6',
      's7 s8 s9 s10',
      's11',
    ]);
  });
});

describe('rule 8: a page break stays at its place in the order (D5)', () => {
  /** Pages of 4, broken at s3 and s6: `s0 s1 s2 | s3 s4 s5 | s6 s7 s8 s9 | s10 s11`. */
  const BROKEN = diagram(12, {}, [3, 6]);

  it('lays out the case it starts from', () => {
    expect(pages(BROKEN)).toEqual(['s0 s1 s2', 's3 s4 s5', 's6 s7 s8 s9', 's10 s11']);
  });

  it('hands a deleted step’s break to the next step that remains', () => {
    const deleted = kept(BROKEN, (d) => removeSteps(d, ['s3']));
    expect(breaks(deleted)).toEqual(['s4', 's6']);
    expect(pages(deleted)).toEqual(['s0 s1 s2', 's4 s5', 's6 s7 s8 s9', 's10 s11']);
    // A run deleted: past every step of it.
    expect(breaks(kept(BROKEN, (d) => removeSteps(d, ['s3', 's4'])))).toEqual(['s5', 's6']);
  });

  it('drops one whose next step has a break already, or that has no step after it', () => {
    expect(breaks(kept(diagram(12, {}, [3, 4]), (d) => removeSteps(d, ['s3'])))).toEqual(['s4']);
    expect(breaks(kept(BROKEN, (d) => removeSteps(d, ['s5', 's6'])))).toEqual(['s3', 's7']);
    expect(breaks(kept(diagram(12, {}, [11]), (d) => removeSteps(d, ['s11'])))).toEqual([]);
  });

  it('hands a moved step’s break on, one step or several, and the moved steps start no page', () => {
    const block = kept(BROKEN, (d) => moveSteps(d, ['s3'], null));
    expect(breaks(block)).toEqual(['s4', 's6']);
    expect(pages(block)).toEqual(['s0 s1 s2', 's4 s5', 's6 s7 s8 s9', 's10 s11 s3']);
    // One step's move, as before any selection: the same.
    expect(kept(BROKEN, (d) => moveStep(d, 's3', 11)).steps.map((s) => s.id)).toEqual(
      block.steps.map((s) => s.id)
    );
    expect(breaks(kept(BROKEN, (d) => moveStep(d, 's3', 11)))).toEqual(['s4', 's6']);
    // Dropped mid-page, a page's first step lands on that page.
    const dropped = kept(BROKEN, (d) => moveSteps(d, ['s6'], 's4'));
    expect(pages(dropped)).toEqual(['s0 s1 s2', 's3 s6 s4 s5', 's7 s8 s9 s10', 's11']);
    expect(breaks(dropped)).toEqual(['s3', 's7']);
  });

  it('moves a page’s first step off its start on Move Earlier or Later, the start staying where it was', () => {
    // Move Earlier: s3 goes onto the page before, and the page still starts after s2.
    for (const edit of [
      (d: DiagramDocument) => nudgeSteps(d, ['s3'], -1),
      (d: DiagramDocument) => moveStep(d, 's3', stepIndex(d, 's2')),
    ]) {
      const earlier = kept(BROKEN, edit);
      expect(pages(earlier)).toEqual(['s0 s1 s3 s2', 's4 s5', 's6 s7 s8 s9', 's10 s11']);
      expect(breaks(earlier)).toEqual(['s4', 's6']);
    }
    // Move Later: s3 moves within its page, which s4 now starts.
    for (const edit of [
      (d: DiagramDocument) => nudgeSteps(d, ['s3'], 1),
      (d: DiagramDocument) => moveStep(d, 's3', stepIndex(d, 's4')),
    ]) {
      const later = kept(BROKEN, edit);
      expect(pages(later)).toEqual(['s0 s1 s2', 's4 s3 s5', 's6 s7 s8 s9', 's10 s11']);
      expect(breaks(later)).toEqual(['s4', 's6']);
    }
    // The step after a page's first, moved earlier past it, lands on the page before, as it always has.
    const past = kept(BROKEN, (d) => nudgeSteps(d, ['s4'], -1));
    expect(pages(past)).toEqual(['s0 s1 s2 s4', 's3 s5', 's6 s7 s8 s9', 's10 s11']);
    expect(breaks(past)).toEqual(['s3', 's6']);
  });

  it('gives the same pages for Move Earlier twice as for the same move in one go', () => {
    const twice = kept(
      kept(BROKEN, (d) => nudgeSteps(d, ['s3'], -1)),
      (d) => nudgeSteps(d, ['s3'], -1)
    );
    const once = kept(BROKEN, (d) => moveSteps(d, ['s3'], 's1'));
    expect(twice.steps.map((s) => s.id)).toEqual(once.steps.map((s) => s.id));
    expect(pages(twice)).toEqual(pages(once));
    expect(pages(once)).toEqual(['s0 s3 s1 s2', 's4 s5', 's6 s7 s8 s9', 's10 s11']);
  });

  it('moves a nudged block that starts a page across the page’s start, which passes to the step it moved past', () => {
    const later = kept(BROKEN, (d) => nudgeSteps(d, ['s3', 's4'], 1));
    expect(pages(later)).toEqual(['s0 s1 s2', 's5 s3 s4', 's6 s7 s8 s9', 's10 s11']);
    expect(breaks(later)).toEqual(['s5', 's6']);
    // And the same block moved there in one go.
    const moved = kept(BROKEN, (d) => moveSteps(d, ['s3', 's4'], 's6'));
    expect(pages(moved)).toEqual(pages(later));
  });

  it('keeps a page start with its own count whole on its step in a swap: count and break (rule 6)', () => {
    const both = diagram(12, { 3: 3 }, [3, 6]);
    expect(pages(both)).toEqual(['s0 s1 s2', 's3:3 s4 s5', 's6 s7 s8 s9', 's10 s11']);
    const earlier = kept(both, (d) => nudgeSteps(d, ['s3'], -1));
    expect(pages(earlier)).toEqual(['s0 s1', 's3:4 s2 s4 s5', 's6 s7 s8 s9', 's10 s11']);
    expect(breaks(earlier)).toEqual(['s3', 's6']);
  });

  it('gives an added step no break of its own', () => {
    const pasted = { ...fresh('x'), breakBefore: true };
    expect(breaks(kept(BROKEN, (d) => insertSteps(d, [pasted], after(d, 's4'))))).toEqual([
      's3',
      's6',
    ]);
  });

  it('never edits a newer build’s step: one moved keeps its break, and none is handed to one', () => {
    const lock = (document: DiagramDocument, id: string): DiagramDocument => ({
      ...document,
      steps: document.steps.map((step) =>
        step.id === id ? { ...step, unknown: { id, hologram: true } } : step
      ),
    });
    const movedLocked = kept(lock(BROKEN, 's3'), (d) => moveSteps(d, ['s3'], null));
    expect(breaks(movedLocked)).toEqual(['s6', 's3']);
    const toLocked = kept(lock(BROKEN, 's4'), (d) => removeSteps(d, ['s3']));
    expect(breaks(toLocked)).toEqual(['s6']);
  });

  it('keeps counts and breaks together: a counted page’s first step deleted hands on both', () => {
    const both = diagram(12, { 3: 3 }, [3, 6]);
    const deleted = kept(both, (d) => removeSteps(d, ['s3']));
    expect(counts(deleted)).toEqual({ s4: 2 });
    expect(breaks(deleted)).toEqual(['s4', 's6']);
  });

  it('leaves the document as the edit made it where no step has a break or a count', () => {
    const plain = diagram(10);
    const moved = moveSteps(plain, ['s1', 's2'], null);
    expect(retainPageCounts(plain, moved)).toBe(moved);
  });
});

describe('setPageSteps', () => {
  /** Fourteen steps, 4 a page by default: `s0 s1 s2 s3 | s4 … s7 | s8 … s11 | s12 s13`. */
  const plain = diagram(14);

  it('gives an automatic page its count, and every earlier automatic page its present size as its own', () => {
    expect(pages(setPageSteps(plain, 2, 3))).toEqual([
      's0:4 s1 s2 s3',
      's4:4 s5 s6 s7',
      's8:3 s9 s10',
      's11 s12 s13',
    ]);
    // Page 1 holds no earlier page.
    expect(pages(setPageSteps(plain, 0, 2))).toEqual([
      's0:2 s1',
      's2 s3 s4 s5',
      's6 s7 s8 s9',
      's10 s11 s12 s13',
    ]);
  });

  it('grows into an automatic next page, which refills', () => {
    expect(pages(setPageSteps(plain, 1, 6))).toEqual([
      's0:4 s1 s2 s3',
      's4:6 s5 s6 s7 s8 s9',
      's10 s11 s12 s13',
    ]);
  });

  it('grows into a next page with its own count, which keeps it and starts later: the page the shift empties at the end is gone', () => {
    const counted = diagram(14, { 4: 4, 8: 4 });
    expect(pages(setPageSteps(counted, 1, 6))).toEqual([
      's0:4 s1 s2 s3',
      's4:6 s5 s6 s7 s8 s9',
      's10:4 s11 s12 s13',
    ]);
  });

  it('shifts every later page with its own count on, each keeping it; one pushed past the last step is gone', () => {
    const counted = diagram(14, { 4: 4, 8: 2, 10: 3 });
    expect(pages(counted)).toEqual([
      's0 s1 s2 s3',
      's4:4 s5 s6 s7',
      's8:2 s9',
      's10:3 s11 s12',
      's13',
    ]);
    expect(pages(setPageSteps(counted, 1, 7))).toEqual([
      's0:4 s1 s2 s3',
      's4:7 s5 s6 s7 s8 s9 s10',
      's11:2 s12',
      's13:3',
    ]);
    expect(pages(setPageSteps(counted, 1, 9))).toEqual([
      's0:4 s1 s2 s3',
      's4:9 s5 s6 s7 s8 s9 s10 s11 s12',
      's13:2',
    ]);
    // As far as the last step: every page after is gone, and the count is the steps it holds.
    expect(pages(setPageSteps(counted, 1, 30))).toEqual([
      's0:4 s1 s2 s3',
      's4:10 s5 s6 s7 s8 s9 s10 s11 s12 s13',
    ]);
  });

  it('shifts the crane’s pages (Zach, 2026-10-15): its first page set to 7 holds 7 / 11 / 9 / 1, and back to 9 its pages as they were', () => {
    // 28 steps, each page with its own count, the last laid out for 9 and holding 8.
    const crane = diagram(28, { 0: 9, 9: 11, 20: 9 }, [], { stepsPerPage: 9 });
    const sizes = (document: DiagramDocument) =>
      pages(document).map((page) => page.split(' ').length);
    expect(sizes(crane)).toEqual([9, 11, 8]);
    const seven = setPageSteps(crane, 0, 7);
    expect(sizes(seven)).toEqual([7, 11, 9, 1]);
    expect(counts(seven)).toEqual({ s0: 7, s7: 11, s18: 9 });
    expect(setPageSteps(seven, 0, 9)).toEqual(crane);
  });

  it('stops the shift at a page break: the page in front of it takes up the difference, so the break stays on its step', () => {
    // `s0:4 … | s4:4 … | s8:4 … | |s12 s13 s14 s15`: a break before s12, a page with its own count in front of it.
    const broken = diagram(16, { 0: 4, 4: 4, 8: 4 }, [12]);
    expect(pages(setPageSteps(broken, 0, 2))).toEqual([
      's0:2 s1',
      's2:4 s3 s4 s5',
      's6:6 s7 s8 s9 s10 s11',
      's12 s13 s14 s15',
    ]);
    expect(pages(setPageSteps(broken, 0, 6))).toEqual([
      's0:6 s1 s2 s3 s4 s5',
      's6:4 s7 s8 s9',
      's10:2 s11',
      's12 s13 s14 s15',
    ]);
    // Pushed up to the break, the page in front of it is gone, and the one the shift brings there ends at it.
    expect(pages(setPageSteps(broken, 0, 9))).toEqual([
      's0:9 s1 s2 s3 s4 s5 s6 s7 s8',
      's9:3 s10 s11',
      's12 s13 s14 s15',
    ]);
    for (const count of [2, 6, 9]) expect(breaks(setPageSteps(broken, 0, count))).toEqual(['s12']);
    // Grown past the break, the page it starts takes up the rest, its break moving on, as before.
    const past = setPageSteps(broken, 0, 13);
    expect(pages(past)).toEqual(['s0:13 s1 s2 s3 s4 s5 s6 s7 s8 s9 s10 s11 s12', 's13 s14 s15']);
    expect(breaks(past)).toEqual(['s13']);
    // A page in front of the break with no count of its own refills, the steps it cannot hold on a page of their own.
    const automatic = diagram(16, { 0: 4, 4: 4 }, [12]);
    expect(pages(setPageSteps(automatic, 0, 2))).toEqual([
      's0:2 s1',
      's2:4 s3 s4 s5',
      's6 s7 s8 s9',
      's10 s11',
      's12 s13 s14 s15',
    ]);
  });

  it('shrinks no further than leaves the page in front of a break 30 at most', () => {
    // 70 steps, 30 a page: pages of 10 and 29 by their counts, a break before s39 and the steps after it.
    const full = diagram(70, { 0: 10, 10: 29 }, [39], { stepsPerPage: 30 });
    expect(pages(full).map((page) => page.split(' ').length)).toEqual([10, 29, 30, 1]);
    expect(pageStepsRange(full, 0)).toEqual({ min: 9, max: 30 });
    const shrunk = setPageSteps(full, 0, 5);
    expect(pages(shrunk).map((page) => page.split(' ').length)).toEqual([9, 30, 30, 1]);
    expect(breaks(shrunk)).toEqual(['s39']);
  });

  it('never empties a page that starts by a page break: it grows to that page’s last step, and gives the steps back', () => {
    // `s0 s1 s2 s3 | s4 s5 s6 s7 | |s8 s9 s10 s11 | s12:2 s13`: a break, and a count after it.
    const broken = diagram(14, { 12: 2 }, [8]);
    const grown = setPageSteps(broken, 1, 30);
    // The page in front of s12's holds its size, which it gives up as the break moves on.
    expect(pages(grown)).toEqual([
      's0:4 s1 s2 s3',
      's4:7 s5 s6 s7 s8 s9 s10',
      's11:1',
      's12:2 s13',
    ]);
    expect(breaks(grown)).toEqual(['s11']);
    // Back to 4: the break where it was, and the count after it never touched.
    const back = setPageSteps(grown, 1, 4);
    expect(pages(back)).toEqual(['s0:4 s1 s2 s3', 's4:4 s5 s6 s7', 's8:4 s9 s10 s11', 's12:2 s13']);
    expect(breaks(back)).toEqual(['s8']);
    expect(pageStepsRange(broken, 1)).toEqual({ min: 1, max: 7 });
  });

  it('shifts a later page of 29 back as it is, with no break to take up the change: the steps after it fill the page at the end', () => {
    // 62 steps, 30 a page: pages of 30 and 29 by their counts, and 3 more.
    const full = diagram(62, { 0: 30, 30: 29 }, [], { stepsPerPage: 30 });
    expect(pages(full).map((page) => page.split(' ').length)).toEqual([30, 29, 3]);
    expect(pageStepsRange(full, 0)).toEqual({ min: 1, max: 30 });
    const shrunk = setPageSteps(full, 0, 20);
    expect(pages(shrunk).map((page) => page.split(' ').length)).toEqual([20, 29, 13]);
    expect(counts(shrunk)).toEqual({ s0: 20, s20: 29 });
  });

  it('lets the last page take any count up to 30, the count it is then laid out for', () => {
    // A last page of its own 2 holding 2: a count past them sizes the page for more, its steps filling it in order.
    const counted = diagram(14, { 12: 2 });
    const roomier = setPageSteps(counted, 3, 7);
    expect(pages(roomier)).toEqual([
      's0:4 s1 s2 s3',
      's4:4 s5 s6 s7',
      's8:4 s9 s10 s11',
      's12:7 s13',
    ]);
    expect(pageStepsRange(counted, 3)).toEqual({ min: 1, max: 30 });
    // An automatic last page is laid out for the default already: given it, it stays automatic.
    expect(setPageSteps(plain, 3, 4)).toBe(plain);
    // More or fewer give it a count of its own, which it is laid out for.
    expect(pages(setPageSteps(plain, 3, 12))).toEqual([
      's0:4 s1 s2 s3',
      's4:4 s5 s6 s7',
      's8:4 s9 s10 s11',
      's12:12 s13',
    ]);
    expect(pages(setPageSteps(plain, 3, 3))).toEqual([
      's0:4 s1 s2 s3',
      's4:4 s5 s6 s7',
      's8:4 s9 s10 s11',
      's12:3 s13',
    ]);
    // Fewer than it holds: the rest start an automatic page after it.
    expect(pages(setPageSteps(plain, 3, 1))).toEqual([
      's0:4 s1 s2 s3',
      's4:4 s5 s6 s7',
      's8:4 s9 s10 s11',
      's12:1',
      's13',
    ]);
    expect(pageStepsRange(plain, 3)).toEqual({ min: 1, max: 30 });
    expect(pageStepsRange(plain, 9)).toBeNull();
  });

  it('moves a next page’s break with its start', () => {
    const broken = diagram(14, {}, [8]);
    const next = setPageSteps(broken, 1, 5);
    expect(pages(next)).toEqual(['s0:4 s1 s2 s3', 's4:5 s5 s6 s7 s8', 's9 s10 s11 s12', 's13']);
    expect(
      stepsOf(next)
        .filter((step) => step.breakBefore)
        .map((step) => step.id)
    ).toEqual(['s9']);
  });

  it('shrinks back from a next page with its own count, which keeps it and starts earlier, the pages after refilling', () => {
    const counted = diagram(14, { 4: 4, 8: 4 });
    expect(pages(setPageSteps(counted, 1, 2))).toEqual([
      's0:4 s1 s2 s3',
      's4:2 s5',
      's6:4 s7 s8 s9',
      's10 s11 s12 s13',
    ]);
  });

  it('shrinks back from an automatic next page, which refills with the steps it gave up', () => {
    expect(pages(setPageSteps(plain, 1, 2))).toEqual([
      's0:4 s1 s2 s3',
      's4:2 s5',
      's6 s7 s8 s9',
      's10 s11 s12 s13',
    ]);
  });

  it('takes a count away, the page filling with the default again', () => {
    const counted = diagram(14, { 4: 2 });
    expect(pages(counted)).toEqual(['s0 s1 s2 s3', 's4:2 s5', 's6 s7 s8 s9', 's10 s11 s12 s13']);
    expect(pages(setPageSteps(counted, 1, null))).toEqual([
      's0 s1 s2 s3',
      's4 s5 s6 s7',
      's8 s9 s10 s11',
      's12 s13',
    ]);
  });

  it('keeps the count of a page in front of a page with one: an added step grows it, never a page of one between', () => {
    // Page 2 given 6: page 1 holds its 4 as its own.
    const counted = setPageSteps(plain, 1, 6);
    expect(pages(counted)).toEqual(['s0:4 s1 s2 s3', 's4:6 s5 s6 s7 s8 s9', 's10 s11 s12 s13']);
    expect(countHoldsLaterPages(counted, 0)).toBe(true);
    expect(setPageSteps(counted, 0, null)).toBe(counted);
    expect(pages(kept(counted, (d) => insertSteps(d, [fresh('x')], after(d, 's3'))))).toEqual([
      's0:5 s1 s2 s3 x',
      's4:6 s5 s6 s7 s8 s9',
      's10 s11 s12 s13',
    ]);
    // Page 2's count taken away, page 1's can go.
    expect(countHoldsLaterPages(counted, 1)).toBe(false);
    const back = setPageSteps(counted, 1, null);
    expect(countHoldsLaterPages(back, 0)).toBe(false);
    expect(pages(setPageSteps(back, 0, null))).toEqual([
      's0 s1 s2 s3',
      's4 s5 s6 s7',
      's8 s9 s10 s11',
      's12 s13',
    ]);
    // A page without a count holds nothing.
    expect(countHoldsLaterPages(plain, 0)).toBe(false);
  });

  it('gives a page between this one and a later one with a count its size, which it keeps as the pages shift', () => {
    // `s0 s1 s2 s3 | s4 s5 s6 s7 | s8:4 …`: page 2 holds its four, and every page after page 1 starts two earlier.
    const counted = diagram(12, { 8: 4 });
    expect(pages(setPageSteps(counted, 0, 2))).toEqual([
      's0:2 s1',
      's2:4 s3 s4 s5',
      's6:4 s7 s8 s9',
      's10 s11',
    ]);
    expect(pageStepsRange(counted, 0)).toEqual({ min: 1, max: 12 });
  });

  it('changes nothing for a count a page already has, null on a page without one, or a page that is not there', () => {
    const counted = diagram(14, { 4: 4 });
    expect(setPageSteps(counted, 1, 4)).toBe(counted);
    expect(setPageSteps(counted, 0, null)).toBe(counted);
    expect(setPageSteps(counted, 9, 3)).toBe(counted);
    expect(setPageSteps(counted, -1, 3)).toBe(counted);
    expect(setPageSteps(counted, 1, Number.NaN)).toBe(counted);
  });

  it('holds a count to 1–30, whole, and to the steps from the page’s start to the last', () => {
    expect(counts(setPageSteps(plain, 1, 0))).toMatchObject({ s4: 1 });
    expect(counts(setPageSteps(plain, 1, 2.4))).toMatchObject({ s4: 2 });
    expect(counts(setPageSteps(plain, 1, 40))).toMatchObject({ s4: 10 });
    expect(counts(setPageSteps(diagram(40), 1, 40))).toMatchObject({ s4: 30 });
  });

  it('counts the flow’s pages on a grid too', () => {
    const grid = setPageSetup(plain, { layout: 'grid', columns: 2, rows: 2 });
    expect(counts(setPageSteps(grid, 1, 3))).toEqual({ s0: 4, s4: 3 });
  });

  it('changes nothing where it would have to edit a newer build’s step', () => {
    const steps = stepsOf(plain).map((step) =>
      step.id === 's4' ? { ...step, unknown: { id: 's4' } } : step
    );
    const locked = { ...plain, steps };
    expect(setPageSteps(locked, 1, 3)).toBe(locked);
    // A page whose boundary is clear of it is set.
    expect(counts(setPageSteps(locked, 2, 3))).toEqual({ s0: 4, s8: 3 });
  });

  it('stops the shift at a page a newer build’s step starts by its own count, offering only what reaches it', () => {
    // The crane’s shape, its third page started by a newer build’s step with its own 9.
    const crane = diagram(28, { 0: 9, 9: 11, 20: 9 }, [], { stepsPerPage: 9 });
    const lock = (id: string) => ({
      ...crane,
      steps: stepsOf(crane).map((step) => (step.id === id ? { ...step, unknown: { id } } : step)),
    });
    const later = lock('s20');
    // The page in front of it takes up the difference, as in front of a page break; nothing grows past it.
    expect(pageStepsRange(later, 0)).toEqual({ min: 1, max: 20 });
    const seven = setPageSteps(later, 0, 7);
    expect(counts(seven)).toEqual({ s0: 7, s7: 13, s20: 9 });
    expect(counts(setPageSteps(later, 0, 20))).toEqual({ s0: 20, s20: 9 });
    // Directly after the page set, it never moves: the page gives steps up to a page in front of it, and grows no further.
    const next = lock('s9');
    expect(pageStepsRange(next, 0)).toEqual({ min: 1, max: 9 });
    expect(pages(setPageSteps(next, 0, 7))).toEqual([
      's0:7 s1 s2 s3 s4 s5 s6',
      's7 s8',
      's9:11 s10 s11 s12 s13 s14 s15 s16 s17 s18 s19',
      's20:9 s21 s22 s23 s24 s25 s26 s27',
    ]);
  });
});

describe('the first page with the title block (diagram-title-block.md)', () => {
  /** Twelve steps, 4 a page by default and 3 on the first under the block: `s0 s1 s2 | s3 … s6 | s7 … s10 | s11`. */
  const blocked = diagram(12, {}, [], { titleBlock: { enabled: true, heightShare: 0.27 } });
  const joined = (ids: readonly (readonly string[])[]) => ids.map((page) => page.join(' '));

  it('is cut alike by the pagination, the store’s cells and the counts', () => {
    expect(pages(blocked)).toEqual(['s0 s1 s2', 's3 s4 s5 s6', 's7 s8 s9 s10', 's11']);
    expect(joined(cellSlots(blocked).pages)).toEqual(pages(blocked));
    // A count given a later page holds the first at the three it holds, as it holds every page in front.
    expect(pages(setPageSteps(blocked, 1, 5))).toEqual([
      's0:3 s1 s2',
      's3:5 s4 s5 s6 s7',
      's8 s9 s10 s11',
    ]);
    expect(counts(setPageSteps(blocked, 2, 3))).toEqual({ s0: 3, s3: 4, s7: 3 });
  });

  it('leaves a lone first page automatic only when given what it is laid out for: its own default, not the steps per page', () => {
    // Five steps on one page, laid out for the seven the first page holds under the block, not the nine of every other.
    const lone = diagram(5, {}, [], {
      stepsPerPage: 9,
      titleBlock: { enabled: true, heightShare: 0.27 },
    });
    expect(paginate(stepsOf(lone), lone.page)[0]).toMatchObject({
      layoutCount: 7,
      ownCount: false,
    });
    expect(setPageSteps(lone, 0, 7)).toBe(lone);
    expect(counts(setPageSteps(lone, 0, 9))).toEqual({ s0: 9 });
  });

  describe('rule 7: the block coming or going moves the first page’s count by what it takes, and the pages after shift (Zach, 2026-10-15)', () => {
    const ON = { titleBlock: { enabled: true, heightShare: 0.27 } };
    const OFF = { titleBlock: PAGE_SETTINGS.titleBlock.legacy };
    const toggled = (document: DiagramDocument, page: Partial<DiagramPageSetup>) =>
      kept(document, (d) => setPageSetup(d, page));
    const sizes = (document: DiagramDocument) =>
      pages(document).map((page) => page.split(' ').length);

    it('moves the crane’s own counts: 9 / 11 / 9 holding 8 becomes 7 / 11 / 9 / 1, and off again the pages as they were', () => {
      const crane = diagram(28, { 0: 9, 9: 11, 20: 9 }, [], { stepsPerPage: 9 });
      expect(sizes(crane)).toEqual([9, 11, 8]);
      const on = toggled(crane, ON);
      expect(sizes(on)).toEqual([7, 11, 9, 1]);
      expect(counts(on)).toEqual({ s0: 7, s7: 11, s18: 9 });
      const off = toggled(on, OFF);
      expect(sizes(off)).toEqual([9, 11, 8]);
      expect(off).toEqual(crane);
    });

    it('moves a first page’s count a later page’s count held it at, as one set by hand', () => {
      const held = setPageSteps(diagram(12), 1, 5);
      expect(pages(held)).toEqual(['s0:4 s1 s2 s3', 's4:5 s5 s6 s7 s8', 's9 s10 s11']);
      const on = toggled(held, ON);
      expect(pages(on)).toEqual(['s0:3 s1 s2', 's3:5 s4 s5 s6 s7', 's8 s9 s10 s11']);
      expect(toggled(on, OFF)).toEqual(held);
    });

    it('gives an automatic first page no count, its default doing the moving: a later page with one shifts all the same', () => {
      const plain = diagram(12);
      const on = setPageSetup(plain, ON);
      expect(retainPageCounts(plain, on)).toBe(on);
      expect(pages(on)).toEqual(['s0 s1 s2', 's3 s4 s5 s6', 's7 s8 s9 s10', 's11']);
      // A later page with its own count, as an older build could leave one, starts one earlier.
      const counted = diagram(12, { 8: 4 });
      const shifted = toggled(counted, ON);
      expect(pages(shifted)).toEqual(['s0 s1 s2', 's3 s4 s5 s6', 's7:4 s8 s9 s10', 's11']);
      expect(counts(shifted)).toEqual({ s7: 4 });
      expect(toggled(shifted, OFF)).toEqual(counted);
    });

    it('moves a page cut short by a break only past its new count, and a lone page’s count as it is laid out', () => {
      // A first page of its own 6, cut to 4 by a break: under the block its count is 5, and it still holds its 4.
      const cut = toggled(diagram(12, { 0: 6 }, [4]), ON);
      expect(pages(cut)).toEqual(['s0:5 s1 s2 s3', 's4 s5 s6 s7', 's8 s9 s10 s11']);
      // A lone page of its own 4 holding 2: laid out for 3 under the block.
      expect(counts(toggled(diagram(2, { 0: 4 }), ON))).toEqual({ s0: 3 });
    });

    it('stops at a page break as Set Steps on Page does', () => {
      const broken = diagram(16, { 0: 4, 4: 4, 8: 4 }, [12]);
      expect(pages(toggled(broken, ON))).toEqual([
        's0:3 s1 s2',
        's3:4 s4 s5 s6',
        's7:5 s8 s9 s10 s11',
        's12 s13 s14 s15',
      ]);
    });

    it('never moves a page break directly after the first page: the steps it gives up refill a page in front of the break, and come back', () => {
      // 30 steps, 9 a page, a break before s9: page 1 automatic, with its own 9, and with its own 6 cut to 5 by a break before s5.
      const automatic = diagram(30, {}, [9], { stepsPerPage: 9 });
      const counted = diagram(30, { 0: 9 }, [9], { stepsPerPage: 9 });
      const cut = diagram(20, { 0: 6 }, [5], { stepsPerPage: 9 });
      expect(pages(automatic)).toEqual([
        's0 s1 s2 s3 s4 s5 s6 s7 s8',
        's9 s10 s11 s12 s13 s14 s15 s16 s17',
        's18 s19 s20 s21 s22 s23 s24 s25 s26',
        's27 s28 s29',
      ]);
      const automaticOn = toggled(automatic, ON);
      expect(pages(automaticOn)).toEqual([
        's0 s1 s2 s3 s4 s5 s6',
        's7 s8',
        's9 s10 s11 s12 s13 s14 s15 s16 s17',
        's18 s19 s20 s21 s22 s23 s24 s25 s26',
        's27 s28 s29',
      ]);
      expect(pages(toggled(counted, ON))).toEqual([
        's0:7 s1 s2 s3 s4 s5 s6',
        ...pages(automaticOn).slice(1),
      ]);
      const cutOn = toggled(cut, ON);
      expect(pages(cutOn)).toEqual([
        's0:4 s1 s2 s3',
        's4',
        's5 s6 s7 s8 s9 s10 s11 s12 s13',
        's14 s15 s16 s17 s18 s19',
      ]);
      for (const [document, on] of [
        [automatic, automaticOn],
        [counted, toggled(counted, ON)],
        [cut, cutOn],
      ] as const) {
        expect(breaks(on)).toEqual(breaks(document));
        expect(toggled(on, OFF)).toEqual(document);
      }
    });

    it('gives the document back when the block goes off again, at every first-page count it can move by the whole of what the block takes', () => {
      // Page 1 with its own count from 1 to 30, alone, before more steps, cut short by a later page’s count, and in front of a break.
      const cases: { name: string; document: DiagramDocument }[] = [];
      for (const [perPage, takes] of [
        [9, 2],
        [4, 1],
      ] as const) {
        const setup = { stepsPerPage: perPage };
        for (let own = 1; own <= 30; own += 1) {
          for (const size of [own - 2, own - 1, own, own + 1, own + 9]) {
            if (size < 1) continue;
            cases.push({
              name: `own ${own} of ${size}`,
              document: diagram(size, { 0: own }, [], setup),
            });
          }
          // Cut short by a later page with its own count, or by a break.
          for (let at = 1; at <= own; at += 1) {
            cases.push({
              name: `own ${own} cut at ${at} by a count`,
              document: diagram(own + 12, { 0: own, [at]: 5 }, [], setup),
            });
            cases.push({
              name: `own ${own} cut at ${at} by a break`,
              document: diagram(own + 12, { 0: own }, [at], setup),
            });
          }
        }
        // An automatic page 1, cut short by a later page’s count.
        for (let at = 1; at <= perPage; at += 1) {
          cases.push({
            name: `automatic cut at ${at}`,
            document: diagram(perPage + 12, { [at]: 5 }, [], setup),
          });
        }
        for (const { name, document } of cases.splice(0)) {
          // A count the block would take below 1, or a first page it would cut to nothing, is held: those cannot come back.
          const own = stepsOf(document)[0]!.pageSteps;
          const first = pages(document)[0]!.split(' ').length;
          if ((own !== undefined && own - takes < 1) || first - takes < 1) continue;
          const on = toggled(document, ON);
          expect(breaks(on), name).toEqual(breaks(document));
          expect(toggled(on, OFF), name).toEqual(document);
        }
      }
    });

    it('holds a first-page count at 1 and 30, which the block coming back cannot undo', () => {
      // At 1 the block takes nothing off, and off again gives the two it would have taken.
      const one = diagram(12, { 0: 1, 1: 9 }, [], { stepsPerPage: 9 });
      const oneOn = toggled(one, ON);
      expect(counts(oneOn)).toEqual({ s0: 1, s1: 9 });
      expect(counts(toggled(oneOn, OFF))).toEqual({ s0: 3, s3: 9 });
      // At 29 under the block, off gives 30, and on again 28.
      const most = diagram(40, { 0: 29 }, [], { stepsPerPage: 9, ...ON });
      const mostOff = toggled(most, OFF);
      expect(counts(mostOff)).toEqual({ s0: 30 });
      expect(counts(toggled(mostOff, ON))).toEqual({ s0: 28 });
    });

    it('moves the flow’s counts on a grid too, which ignores them', () => {
      const grid = diagram(28, { 0: 9, 9: 11, 20: 9 }, [], {
        stepsPerPage: 9,
        layout: 'grid',
        columns: 3,
        rows: 3,
      });
      expect(counts(toggled(grid, ON))).toEqual({ s0: 7, s7: 11, s18: 9 });
    });

    it('moves nothing where the block did not change what the first page holds, or would have to edit a newer build’s step', () => {
      const crane = diagram(28, { 0: 9, 9: 11, 20: 9 }, [], { stepsPerPage: 9 });
      // A share that still leaves the first page its 7 of 9.
      const on = toggled(crane, ON);
      const share = setPageSetup(on, { titleBlock: { enabled: true, heightShare: 0.25 } });
      expect(retainPageCounts(on, share)).toBe(share);
      // A newer build's step the shift would start a page on: page 2's start moving onto s7.
      const steps = stepsOf(crane).map((step) =>
        step.id === 's7' ? { ...step, unknown: { id: 's7' } } : step
      );
      const locked = { ...crane, steps };
      const lockedOn = setPageSetup(locked, ON);
      expect(retainPageCounts(locked, lockedOn)).toBe(lockedOn);
    });

    it('stops at a page a newer build’s step starts by its own count, as at a page break', () => {
      const crane = diagram(28, { 0: 9, 9: 11, 20: 9 }, [], { stepsPerPage: 9 });
      const lock = (id: string) => ({
        ...crane,
        steps: stepsOf(crane).map((step) => (step.id === id ? { ...step, unknown: { id } } : step)),
      });
      // Directly after page 1: the two steps it gives up refill a page in front of it.
      const next = lock('s9');
      const nextOn = toggled(next, ON);
      expect(pages(nextOn)).toEqual([
        's0:7 s1 s2 s3 s4 s5 s6',
        's7 s8',
        's9:11 s10 s11 s12 s13 s14 s15 s16 s17 s18 s19',
        's20:9 s21 s22 s23 s24 s25 s26 s27',
      ]);
      expect(toggled(nextOn, OFF)).toEqual(next);
      // Two pages on: the page in front of it takes up the difference.
      const later = lock('s20');
      const laterOn = toggled(later, ON);
      expect(pages(laterOn).map((page) => page.split(' ').length)).toEqual([7, 13, 8]);
      expect(counts(laterOn)).toEqual({ s0: 7, s7: 13, s20: 9 });
      expect(toggled(laterOn, OFF)).toEqual(later);
    });
  });

  it('keeps a first page’s own count through an edit on it, as without the block', () => {
    const counted = setPageSteps(blocked, 0, 5);
    expect(pages(counted)).toEqual(['s0:5 s1 s2 s3 s4', 's5 s6 s7 s8', 's9 s10 s11']);
    expect(
      pages(kept(counted, (document) => insertSteps(document, [fresh('n')], after(document, 's1'))))
    ).toEqual(['s0:6 s1 n s2 s3 s4', 's5 s6 s7 s8', 's9 s10 s11']);
  });
});
