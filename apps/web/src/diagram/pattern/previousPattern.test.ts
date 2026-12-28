import { describe, expect, it, vi } from 'vitest';
import { heldSpotFor } from '../../cp-workspace/held/heldSpots';
import type { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import type { DiagramPatternPlace } from '../../store/workspaceStore/diagramPatternStep';
import {
  cpDocument,
  LEFT_LINE_IDS,
  RIGHT_LINE_IDS,
  TWO_SQUARES,
  twoSquaresIndex,
  type FixtureLine,
} from '../capture/capture.fixtures';
import { linkStatus } from '../capture/linkStatus';
import { cpDocumentOf } from '../document/cpDocumentAsset';
import {
  createDiagram,
  createStep,
  createTurn,
  type DiagramAsset,
  type DiagramCpRender,
  type DiagramCpSource,
  type DiagramDocument,
  type DiagramEntry,
} from '../document/diagramDocument';
import {
  cpDocumentAsset,
  foldStepStep,
  ownedStep,
  referencesStep,
} from '../document/diagramSteps.fixtures';
import {
  previousPattern,
  settledPreviousPattern,
  type EditSheets,
  type PreviousPattern,
} from './previousPattern';
import { CREASES, linkedStep } from './previousPattern.testSupport';

const FOLDED: DiagramCpRender = { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 };
const END: DiagramPatternPlace = { kind: 'end' };

/** Everything under `value` frozen, so that a write to it throws. */
function frozen<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(frozen);
  }
  return value;
}

function diagramOf(
  steps: DiagramEntry[],
  assets: Record<string, DiagramAsset> = {}
): DiagramDocument {
  return frozen({ ...createDiagram({ newId: () => 'diagram-1' }), steps, assets });
}

/** Edit's pattern: two squares, a sheet each. */
function editOf(lines: FixtureLine[] = TWO_SQUARES, sheets = twoSquaresIndex({ lines })) {
  return {
    document: frozen(cpDocument(lines)),
    sheets: () => Promise.resolve<CpSheetIndex | null>(sheets),
    sheetsNow: (): CpSheetIndex | null => sheets,
  };
}

const step = (id: string) => createStep(() => id);
const upload = (id: string): DiagramEntry => ({
  ...step(id),
  source: { kind: 'upload', assetId: 'photo', rotationQuarterTurns: 0, mirrored: false },
});
const turn = (id: string) => createTurn({ kind: 'turn-over', axis: 'vertical' }, () => id);
const locked = (id: string): DiagramEntry => ({ ...linkedStep(id), unknown: { id, newer: true } });

/** What is found without waiting for Edit. */
function foundNow(...asked: Parameters<typeof previousPattern>): PreviousPattern | null {
  const found = previousPattern(...asked);
  if (found === 'unsettled') throw new Error('an answer that does not wait');
  return found;
}
const linesOf = (found: PreviousPattern | null) => found?.document.crease_pattern.line_segments;
const linesById = (document: OristudioCpDocumentSnapshot, ids: number[]) =>
  ids.map((id) => document.crease_pattern.line_segments[id - 1]);

const DRAWN = cpDocumentAsset('drawn', 7);
const OTHER = cpDocumentAsset('other', 9);
const ASSETS = { drawn: DRAWN, other: OTHER };

describe('previousPattern', () => {
  it('is the nearest one, by the number the diagram shows, over everything that has none', () => {
    const diagram = diagramOf(
      [
        ownedStep('far', 'other'),
        turn('t1'),
        ownedStep('near', 'drawn'),
        upload('photo'),
        step('empty'),
        turn('t2'),
        locked('newer'),
        referencesStep('sent'),
        foldStepStep('fold'),
      ],
      ASSETS
    );
    const edit = editOf();
    expect(foundNow(diagram, END, edit)).toEqual({
      stepId: 'near',
      number: 2,
      document: cpDocumentOf(DRAWN),
      changed: false,
    });
  });

  it('is none where no step before has one, or there is no diagram', () => {
    const none = diagramOf([
      turn('t'),
      step('empty'),
      referencesStep('sent'),
      foldStepStep('fold'),
    ]);
    expect(foundNow(none, END, editOf())).toBeNull();
    expect(foundNow(null, END, editOf())).toBeNull();
  });

  it('passes over a step whose own pattern the file has lost', () => {
    const diagram = diagramOf([ownedStep('first', 'drawn'), ownedStep('lost', 'gone')], ASSETS);
    expect(foundNow(diagram, END, null)?.stepId).toBe('first');
  });

  it.each<[string, DiagramPatternPlace, string | null]>([
    ['at the end', END, 'c'],
    ['after a step, which it goes on from', { kind: 'after', stepId: 'a' }, 'a'],
    ['after a turn', { kind: 'after', stepId: 'turn' }, 'a'],
    ['after a step that is gone, so at the end', { kind: 'after', stepId: 'nowhere' }, 'c'],
    ['into an empty step', { kind: 'fill', stepId: 'empty' }, 'b'],
    ['into a step filled meanwhile, so after it', { kind: 'fill', stepId: 'b' }, 'b'],
    ['back into the step it came from', { kind: 'step', stepId: 'b' }, 'a'],
    ['back into the first step', { kind: 'step', stepId: 'a' }, null],
    ['back into a step that is gone', { kind: 'step', stepId: 'nowhere' }, null],
  ])('looks before the place a step lands: %s', (_, place, from) => {
    const diagram = diagramOf(
      [
        ownedStep('a', 'drawn'),
        turn('turn'),
        ownedStep('b', 'drawn'),
        step('empty'),
        ownedStep('c', 'drawn'),
      ],
      ASSETS
    );
    expect(foundNow(diagram, place, null)?.stepId ?? null).toBe(from);
  });

  describe('a step linked to Edit’s pattern', () => {
    const before = ownedStep('before', 'drawn');
    const diagramWith = (linked: DiagramEntry) => diagramOf([before, linked], ASSETS);
    /** The left square's diagonal turned valley. */
    const recoloured = TWO_SQUARES.map((line, at): FixtureLine =>
      at === 7 ? [0, 0, 100, 100, 'Blue2'] : line
    );

    it.each<[string, 0 | 1, number[]]>([
      ['left', 0, LEFT_LINE_IDS],
      ['right', 1, RIGHT_LINE_IDS],
    ])('gives the lines of its own sheet: the %s one', (_, square, ids) => {
      const edit = editOf();
      const found = foundNow(diagramWith(linkedStep('linked', square)), END, edit);
      expect(found).toMatchObject({ stepId: 'linked', number: 2, changed: false });
      expect(linesOf(found)).toEqual(linesById(edit.document, ids));
    });

    it('gives Edit’s lines as they are now, and says they changed', () => {
      const edit = editOf(recoloured);
      for (const render of [CREASES, FOLDED]) {
        const found = foundNow(diagramWith(linkedStep('linked', 0, render)), END, edit);
        expect(found).toMatchObject({ stepId: 'linked', changed: true });
        expect(linesOf(found)).toEqual(linesById(edit.document, LEFT_LINE_IDS));
      }
      // The other sheet's lines are the ones its picture shows.
      expect(foundNow(diagramWith(linkedStep('linked', 1)), END, edit)?.changed).toBe(false);
    });

    it('says a fold’s lines changed when only an aux line did', () => {
      const moved = TWO_SQUARES.map((line, at): FixtureLine =>
        at === 9 ? [0, 60, 50, 60, 'Cyan3'] : line
      );
      const diagram = diagramWith(linkedStep('linked', 0, FOLDED));
      expect(foundNow(diagram, END, editOf(moved))?.changed).toBe(true);
    });

    it('does not say the lines changed when only the held face did', () => {
      const linked = linkedStep('linked', 0, FOLDED);
      const edit = editOf();
      const spot = heldSpotFor(linked.creases, { x: 10, y: 80 });
      const picked = [{ kind: 'spot' as const, spot }];
      const held: DiagramCpSource = { ...linked.source, held: 'middle' };
      expect(linkStatus(held, edit.document, edit.sheetsNow(), picked)).toBe('stale');
      const found = foundNow(diagramWith({ ...linked, source: held }), END, edit);
      expect(found).toMatchObject({ stepId: 'linked', changed: false });
    });

    it('is passed over when its sheet is gone, or nothing is open in Edit', () => {
      const gone = editOf(TWO_SQUARES, twoSquaresIndex({ left: false }));
      expect(foundNow(diagramWith(linkedStep('linked')), END, gone)?.stepId).toBe('before');
      expect(foundNow(diagramWith(linkedStep('linked')), END, null)?.stepId).toBe('before');
    });

    describe('while Edit’s sheets are not known', () => {
      /** Edit's pattern before its sheets are found, and after `sheets()` has answered. */
      function finding(answer: CpSheetIndex | null) {
        let now: CpSheetIndex | null = null;
        return {
          document: frozen(cpDocument()),
          sheets: vi.fn(async () => (now = answer)),
          sheetsNow: () => now,
        } satisfies EditSheets;
      }
      const diagram = diagramWith(linkedStep('linked'));

      it('says so, and gives the step’s lines once they are', async () => {
        const edit = finding(twoSquaresIndex());
        expect(previousPattern(diagram, END, edit)).toBe('unsettled');
        expect(edit.sheets).not.toHaveBeenCalled();
        const found = await settledPreviousPattern(diagram, END, edit);
        expect(found).toMatchObject({ stepId: 'linked', number: 2, changed: false });
        expect(linesOf(found)).toEqual(linesById(edit.document, LEFT_LINE_IDS));
        expect(foundNow(diagram, END, edit)).toEqual(found);
      });

      it('is settled already where a step nearer by owns its pattern', () => {
        const nearer = diagramOf([linkedStep('linked'), before], ASSETS);
        expect(foundNow(nearer, END, finding(null))?.document).toBe(cpDocumentOf(DRAWN));
      });

      it.each<[string, CpSheetIndex | null]>([
        ['the step’s sheet turns out to be gone', twoSquaresIndex({ left: false })],
        ['they cannot be found', null],
      ])('goes on to the step before when %s', async (_, answer) => {
        const found = await settledPreviousPattern(diagram, END, finding(answer));
        expect(found?.stepId).toBe('before');
        const alone = diagramOf([linkedStep('linked')]);
        expect(await settledPreviousPattern(alone, END, finding(answer))).toBeNull();
      });
    });
  });
});
