import { describe, expect, it, vi } from 'vitest';
import { heldSpotFor } from '../../cp-workspace/held/heldSpots';
import { regionReferenceFor } from '../../cp-workspace/regions/regionReference';
import { sheetRegions } from '../../cp-workspace/sheets/cpSheetRegions';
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
import {
  chooseStepCreases,
  creasesFingerprint,
  drawnLinesFingerprint,
} from '../capture/captureCreases';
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
  cpStep,
  foldStepStep,
  ownedStep,
  referencesStep,
} from '../document/diagramSteps.fixtures';
import { previousPattern, PreviousPatternLost, type EditSheets } from './previousPattern';

const CREASES: DiagramCpRender = { mode: 'crease-pattern', rotationDeg: 0 };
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

/** A step captured from one of the two squares: 0 is the left one. */
function linkedStep(id: string, square: 0 | 1 = 0, render: DiagramCpRender = CREASES) {
  const [document, sheets] = [cpDocument(), twoSquaresIndex()];
  const scope = {
    kind: 'segment' as const,
    region: regionReferenceFor(sheetRegions(sheets)[square]!),
  };
  const choice = chooseStepCreases(document, scope, sheets);
  if (choice.status !== 'found') throw new Error('the square should be found');
  const step = cpStep(id, render);
  const source: DiagramCpSource = {
    ...(step.source as DiagramCpSource),
    scope,
    fingerprint: creasesFingerprint(choice.creases, render),
    drawnFingerprint: drawnLinesFingerprint(choice.creases, render),
  };
  return { ...step, source, creases: choice.creases };
}

const step = (id: string) => createStep(() => id);
const upload = (id: string): DiagramEntry => ({
  ...step(id),
  source: { kind: 'upload', assetId: 'photo', rotationQuarterTurns: 0, mirrored: false },
});
const turn = (id: string) => createTurn({ kind: 'turn-over', axis: 'vertical' }, () => id);
const locked = (id: string): DiagramEntry => ({ ...linkedStep(id), unknown: { id, newer: true } });

const linesOf = (document: OristudioCpDocumentSnapshot | (() => unknown) | undefined) => {
  if (!document || typeof document === 'function') throw new Error('a pattern at hand');
  return document.crease_pattern.line_segments;
};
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
    expect(previousPattern(diagram, END, edit)).toEqual({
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
    expect(previousPattern(none, END, editOf())).toBeNull();
    expect(previousPattern(null, END, editOf())).toBeNull();
  });

  it('passes over a step whose own pattern the file has lost', () => {
    const diagram = diagramOf([ownedStep('first', 'drawn'), ownedStep('lost', 'gone')], ASSETS);
    expect(previousPattern(diagram, END, null)?.stepId).toBe('first');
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
    expect(previousPattern(diagram, place, null)?.stepId ?? null).toBe(from);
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
      const found = previousPattern(diagramWith(linkedStep('linked', square)), END, edit);
      expect(found).toMatchObject({ stepId: 'linked', number: 2, changed: false });
      expect(linesOf(found?.document)).toEqual(linesById(edit.document, ids));
    });

    it('gives Edit’s lines as they are now, and says they changed', () => {
      const edit = editOf(recoloured);
      for (const render of [CREASES, FOLDED]) {
        const found = previousPattern(diagramWith(linkedStep('linked', 0, render)), END, edit);
        expect(found).toMatchObject({ stepId: 'linked', changed: true });
        expect(linesOf(found?.document)).toEqual(linesById(edit.document, LEFT_LINE_IDS));
      }
      // The other sheet's lines are the ones its picture shows.
      expect(previousPattern(diagramWith(linkedStep('linked', 1)), END, edit)?.changed).toBe(false);
    });

    it('says a fold’s lines changed when only an aux line did', () => {
      const moved = TWO_SQUARES.map((line, at): FixtureLine =>
        at === 9 ? [0, 60, 50, 60, 'Cyan3'] : line
      );
      const diagram = diagramWith(linkedStep('linked', 0, FOLDED));
      expect(previousPattern(diagram, END, editOf(moved))?.changed).toBe(true);
    });

    it('does not say the lines changed when only the held face did', () => {
      const linked = linkedStep('linked', 0, FOLDED);
      const edit = editOf();
      const spot = heldSpotFor(linked.creases, { x: 10, y: 80 });
      const picked = [{ kind: 'spot' as const, spot }];
      const held: DiagramCpSource = { ...linked.source, held: 'middle' };
      expect(linkStatus(held, edit.document, edit.sheetsNow(), picked)).toBe('stale');
      const found = previousPattern(diagramWith({ ...linked, source: held }), END, edit);
      expect(found).toMatchObject({ stepId: 'linked', changed: false });
    });

    it('is passed over when its sheet is gone, or nothing is open in Edit', () => {
      const gone = editOf(TWO_SQUARES, twoSquaresIndex({ left: false }));
      expect(previousPattern(diagramWith(linkedStep('linked')), END, gone)?.stepId).toBe('before');
      expect(previousPattern(diagramWith(linkedStep('linked')), END, null)?.stepId).toBe('before');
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
      const fetch = async (edit: EditSheets) => {
        const found = previousPattern(diagramWith(linkedStep('linked')), END, edit);
        expect(found).toMatchObject({ stepId: 'linked', number: 2, changed: null });
        if (typeof found?.document !== 'function') throw new Error('a pattern to fetch');
        return found.document();
      };

      it('names the step, and fetches its lines only when asked', async () => {
        const edit = finding(twoSquaresIndex());
        const found = previousPattern(diagramWith(linkedStep('linked')), END, edit);
        expect(found?.document).toBeTypeOf('function');
        expect(edit.sheets).not.toHaveBeenCalled();
        expect(linesOf(await fetch(edit))).toEqual(linesById(edit.document, LEFT_LINE_IDS));
        expect(previousPattern(diagramWith(linkedStep('linked')), END, edit)?.changed).toBe(false);
      });

      it('never waits for a step that owns its pattern', () => {
        const diagram = diagramOf([linkedStep('linked'), before], ASSETS);
        const edit = finding(null);
        expect(previousPattern(diagram, END, edit)?.document).toBe(cpDocumentOf(DRAWN));
      });

      it('says why it did not come, and asked again goes on to the step before', async () => {
        const edit = finding(twoSquaresIndex({ left: false }));
        const lost = await fetch(edit).catch((error: unknown) => error);
        expect(lost).toBeInstanceOf(PreviousPatternLost);
        expect(lost).toMatchObject({ reason: 'sheet-gone' });
        expect(previousPattern(diagramWith(linkedStep('linked')), END, edit)?.stepId).toBe(
          'before'
        );
        await expect(fetch(finding(null))).rejects.toMatchObject({ reason: 'no-sheets' });
      });
    });
  });
});
