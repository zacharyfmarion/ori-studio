import { beforeAll, describe, expect, it } from 'vitest';
import {
  createDiagram,
  createTurn,
  insertSteps,
  setPageSetup,
  type DiagramDocument,
  type DiagramEntry,
  type DiagramPageSetup,
  type DiagramStep,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { cpStep, referencesStep } from '../document/diagramSteps.fixtures';
import { FIXTURE_FONTS } from '../fonts/diagramFonts.fixtures';
import { layoutDiagram } from './diagramPages';
import { fontTextSetter } from './fontTextSetter';
import { adoptPageArrangements } from './pageArrangements';

/**
 * The layout's time budget (`implementation-plans/diagram-flow-pages.md`,
 * Goal): a diagram's pages lay out in milliseconds, so every edit can lay them
 * out again on the main thread — a 50-step diagram in at most 50 ms on an
 * M1-class desktop. #443's packing search took 4.6 s for the 28-step crane,
 * and 1.3 s for every character typed into a caption.
 */

const WORDS = [
  'Fold in half.',
  'Fold the bottom edge up to the top edge, crease firmly, then unfold.',
  'Squash-fold the flap so the crease lines up with the centre, then turn the model over and repeat behind.',
  '',
  'Turn over.',
];

const ARROW: KnownDiagramAnnotation = {
  id: 'arrow',
  kind: 'valley-arrow',
  from: [0.2, 0.3],
  to: [0.8, 0.3],
  bend: 0.1,
};
const PUSH: KnownDiagramAnnotation = {
  id: 'push',
  kind: 'push-arrow',
  from: [-0.2, 0.6],
  to: [0.3, 0.6],
};

/** Fifty steps — crease patterns with arrows, References cards — with their words and a turn every seventh. */
function fiftySteps(page: Partial<DiagramPageSetup> = {}): DiagramDocument {
  const entries: DiagramEntry[] = [];
  for (let index = 0; index < 50; index += 1) {
    const id = `step-${index}`;
    const base = index % 5 === 2 ? referencesStep(id) : cpStep(id);
    const annotations =
      index % 5 === 2 ? base.annotations : index % 3 === 0 ? [ARROW, PUSH] : [ARROW];
    const step: DiagramStep = { ...base, text: WORDS[index % WORDS.length]!, annotations };
    if (index % 7 === 6)
      entries.push(createTurn({ kind: 'turn-over', axis: 'vertical' }, () => `turn-${index}`));
    entries.push(step);
  }
  const document = insertSteps(
    createDiagram({ title: 'Crane', newId: () => 'diagram-budget' }),
    entries,
    0
  );
  return setPageSetup(document, page);
}

/**
 * The budgets are set for CI, which enforces them. A typical CI run lays this
 * diagram out about three times slower than an M-series Mac alone (Node 22),
 * and the slowest runs take about half as long again. A slow runner is slow
 * for the whole run: on four of 26 runs of the web tests (9–10 December 2026)
 * every case took 1.3–1.7× its typical time, and the whole suite 771–861 s
 * against 498–679 s. Measuring again on such a runner would read much the
 * same, so each budget leaves room for it instead: about twice its case's
 * slowest CI reading since #782. On a typical run a case fails at about three
 * times its time.
 */

/**
 * The slowest a layout may take here: what every edit of a caption or a
 * picture costs, a flow diagram's pages held as they were packed
 * (`diagram-flow-packing.md`). A search like #443's fails it by twenty times.
 * Held pages took 10–13 ms alone and about 50 ms on CI, within the 100 ms
 * this budget was (13 October 2026). Numbers set by the drawing (#782) read
 * each picture's ink and keep it with its step, and this case copies every
 * step, so it reads every picture again: 19–29 ms alone (10–14 ms with
 * numbers set by the box; 12–13 ms for a caption edit, which keeps the other
 * steps), about 40–90 ms on a typical CI run, and 106–107 ms on the slowest,
 * which failed #794 twice (10 December 2026).
 */
const BUDGET_MS = 200;

/**
 * The slowest a file that holds its pages' packing may take to open, none of
 * its pictures measured yet — once a file, not once an edit. The flow's costs
 * 24–38 ms alone (22–27 ms before #782; the grid's 14–17 ms), about 60–110 ms
 * on a typical CI run and 110–140 ms on the slowest (10 December 2026),
 * against the 150 ms it was given after a 109 ms CI reading (13 October
 * 2026).
 */
const OPENING_BUDGET_MS = 300;

/**
 * The slowest a layout that packs every flow page afresh may take: an edit
 * that re-cuts the pages, or a file saved before packing, opened. Its six
 * pages packed, each picture measured at its reference scale too: 59–74 ms
 * alone (38–47 ms before #782), about 120–180 ms on a typical CI run and
 * 210–250 ms on the slowest (10 December 2026), against the 300 ms it had.
 */
const PACKING_BUDGET_MS = 500;

const setterFor = (document: DiagramDocument) =>
  fontTextSetter(
    (key, weight) => FIXTURE_FONTS.font(key, weight)?.metrics ?? null,
    document.hanStyle
  );

/** The median time, in ms, of laying out a fresh copy of the diagram, after two layouts to warm the code. */
function medianLayoutMs(make: () => DiagramDocument): number {
  const layOut = (document: DiagramDocument) => layoutDiagram(document, setterFor(document));
  layOut(make());
  layOut(make());
  const times = Array.from({ length: 7 }, () => {
    // A fresh copy each time: nothing kept on the steps themselves is warm.
    const document = make();
    const start = performance.now();
    layOut(document);
    return performance.now() - start;
  });
  return times.sort((a, b) => a - b)[3]!;
}

/**
 * Each case is a test of its own. Together they lay the diagram out 86 times,
 * about 2 s alone here but 7.4 s on a CI runner (13 October 2026), past the
 * 5 s a test may take; each case's nine layouts take well under it.
 */
describe('the layout’s time budget: a 50-step diagram with annotations and turns, laid out in milliseconds', () => {
  for (const page of [
    { layout: 'flow' },
    { layout: 'flow', stepsPerPage: 7 },
    { layout: 'grid', columns: 3, rows: 4 },
  ] as const) {
    describe(JSON.stringify(page), () => {
      // A flow diagram's pages as they are held once packed and adopted, as the store does.
      let packed: ReturnType<typeof layoutDiagram>;
      let held: DiagramDocument;
      const copy = () => ({ ...held, steps: held.steps.map((entry) => ({ ...entry })) });
      beforeAll(() => {
        const fresh = fiftySteps(page);
        packed = layoutDiagram(fresh, setterFor(fresh));
        held = adoptPageArrangements(fresh, packed.packed ?? {});
      });

      if (page.layout === 'flow') {
        // Packed afresh, every page is packed; held, every page is held and none is packed.
        it('packs every page afresh, and none once their packing is held', () => {
          expect(packed.pages.every((each) => each.packing?.packed)).toBe(true);
          expect(Object.keys(held.pageArrangements ?? {})).toHaveLength(packed.pages.length);
          const again = layoutDiagram(copy(), setterFor(held));
          expect(again.packed).toBeUndefined();
          expect(again.pages.some((each) => each.packing?.packed)).toBe(false);
        });
      }

      it('lays its pages out again, as the store holds them', () => {
        expect(medianLayoutMs(copy)).toBeLessThan(BUDGET_MS);
      });

      // A file that holds them, opened: every picture new to the layout, every page held.
      it('opens it as saved, every picture new to the layout', () => {
        expect(
          medianLayoutMs(() => ({ ...fiftySteps(page), pageArrangements: held.pageArrangements }))
        ).toBeLessThan(OPENING_BUDGET_MS);
      });

      it('lays it out afresh, packing every flow page', () => {
        expect(medianLayoutMs(() => fiftySteps(page))).toBeLessThan(PACKING_BUDGET_MS);
      });
    });
  }
});
