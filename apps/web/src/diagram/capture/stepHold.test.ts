import { describe, expect, it } from 'vitest';
import { heldSpotFor, NO_HELD_SPOTS, type HeldSpotEntry } from '../../cp-workspace/held/heldSpots';
import { regionReferenceFor } from '../../cp-workspace/regions/regionReference';
import { sheetRegions } from '../../cp-workspace/sheets/cpSheetRegions';
import { FACE_ONE, holdAt, MIDDLE_OF_THE_PAPER } from '../../lib/cpFoldRuntime';
import type { DiagramCpScope, DiagramHeldFace } from '../document/diagramDocument';
import { cpDocument, movedLines, TWO_SQUARES, twoSquaresIndex } from './capture.fixtures';
import { chooseStepCreases } from './captureCreases';
import {
  followSheetHold,
  heldCurrent,
  heldSpotOf,
  isOwnHeld,
  keepStepHold,
  NEW_LINK_HOLD,
  rejoinSheetHold,
  sameHeldFace,
  sheetHoldOf,
  stepFoldPlan,
  stepOwnHold,
  withoutOwn,
  type SheetHold,
} from './stepHold';

/** The right square of the fixture, at (150, 0): a spot picked at (175, 75) on it, and the same sheet with none. */
const ORIGIN = { x: 150, y: 0 };
const PICKED: SheetHold = { origin: ORIGIN, picked: { x: 25, y: 75 } };
const UNPICKED: SheetHold = { origin: ORIGIN, picked: null };
const AT_PICKED: DiagramHeldFace = { at: [25, 75] };
const ELSEWHERE: DiagramHeldFace = { at: [80, 10] };
/** A face held for the step alone, in its Layer order dialog: (230, 10) on the sheet. */
const OWN: DiagramHeldFace = { at: [80, 10], own: true };

describe('how a capture holds a step’s fold (stepFoldPlan)', () => {
  it('records its sheet’s hold for a link made now: the middle, or the spot picked', () => {
    expect(stepFoldPlan(NEW_LINK_HOLD, UNPICKED)).toEqual({
      now: MIDDLE_OF_THE_PAPER,
      held: 'middle',
      kept: 'middle',
      was: null,
    });
    expect(stepFoldPlan(NEW_LINK_HOLD, PICKED)).toEqual({
      now: holdAt({ x: 175, y: 75 }),
      held: AT_PICKED,
      kept: AT_PICKED,
      was: null,
    });
  });

  it('keeps face 1 for a step captured before held faces, writing nothing, until its sheet’s spot is picked', () => {
    const before = followSheetHold({});
    expect(stepFoldPlan(before, UNPICKED)).toEqual({
      now: FACE_ONE,
      held: undefined,
      kept: undefined,
      was: null,
    });
    // Picked: held by the spot, carrying the order face 1 showed; a picture of no fold keeps nothing new.
    expect(stepFoldPlan(before, PICKED)).toEqual({
      now: holdAt({ x: 175, y: 75 }),
      held: AT_PICKED,
      kept: undefined,
      was: FACE_ONE,
    });
  });

  it('moves a step that holds the middle to a spot picked, from the middle', () => {
    expect(stepFoldPlan(followSheetHold({ held: 'middle' }), UNPICKED)).toMatchObject({
      now: MIDDLE_OF_THE_PAPER,
      was: null,
    });
    expect(stepFoldPlan(followSheetHold({ held: 'middle' }), PICKED)).toEqual({
      now: holdAt({ x: 175, y: 75 }),
      held: AT_PICKED,
      kept: 'middle',
      was: MIDDLE_OF_THE_PAPER,
    });
  });

  it('keeps a step on its spot while its sheet holds it, and moves it to another spot or to the middle', () => {
    expect(stepFoldPlan(followSheetHold({ held: AT_PICKED }), PICKED)).toEqual({
      now: holdAt({ x: 175, y: 75 }),
      held: AT_PICKED,
      kept: AT_PICKED,
      was: null,
    });
    // Its spot is measured from where its sheet is now.
    expect(stepFoldPlan(followSheetHold({ held: ELSEWHERE }), PICKED).was).toEqual(
      holdAt({ x: 230, y: 10 })
    );
    expect(stepFoldPlan(followSheetHold({ held: AT_PICKED }), UNPICKED)).toEqual({
      now: MIDDLE_OF_THE_PAPER,
      held: 'middle',
      kept: AT_PICKED,
      was: holdAt({ x: 175, y: 75 }),
    });
  });

  it('keeps the step’s own hold for the dialog’s Apply, whatever its sheet holds now', () => {
    expect(stepFoldPlan(keepStepHold({}), PICKED)).toEqual({
      now: FACE_ONE,
      held: undefined,
      kept: undefined,
      was: null,
    });
    expect(stepFoldPlan(keepStepHold({ held: 'middle' }), PICKED)).toMatchObject({
      now: MIDDLE_OF_THE_PAPER,
      held: 'middle',
      was: null,
    });
    expect(stepFoldPlan(keepStepHold({ held: ELSEWHERE }), UNPICKED)).toEqual({
      now: holdAt({ x: 230, y: 10 }),
      held: ELSEWHERE,
      kept: ELSEWHERE,
      was: null,
    });
  });
});

// A face held for one step (`implementation-plans/hold-still-face.md`, P3–P5).
describe('a face held for one step', () => {
  it('records a pick as the step’s own, measured from its sheet’s least corner, whatever its sheet holds', () => {
    for (const sheet of [UNPICKED, PICKED]) {
      expect(stepFoldPlan({ follow: 'pick', spot: { x: 230, y: 10 } }, sheet)).toEqual({
        now: holdAt({ x: 230, y: 10 }),
        held: OWN,
        kept: OWN,
        // The dialog's applied order carries the step's order across itself.
        was: null,
      });
    }
  });

  it('keeps it through every capture that follows the sheet, from where its sheet is now', () => {
    for (const sheet of [UNPICKED, PICKED]) {
      expect(stepFoldPlan(followSheetHold({ held: OWN }), sheet)).toEqual({
        now: holdAt({ x: 230, y: 10 }),
        held: OWN,
        kept: OWN,
        was: null,
      });
    }
    expect(
      stepFoldPlan(followSheetHold({ held: OWN }), { origin: { x: -3, y: 4 }, picked: null }).now
    ).toEqual(holdAt({ x: 77, y: 14 }));
    expect(stepFoldPlan(keepStepHold({ held: OWN }), PICKED)).toMatchObject({
      held: OWN,
      was: null,
    });
  });

  it('drops it for a new link, whose sheet’s hold it records: its spot is the old sheet’s', () => {
    // Link, relink to another sheet, import: none of them reads the step's hold.
    expect(stepFoldPlan(NEW_LINK_HOLD, PICKED)).toMatchObject({ held: AT_PICKED, kept: AT_PICKED });
    expect(stepFoldPlan(NEW_LINK_HOLD, UNPICKED)).toMatchObject({ held: 'middle', kept: 'middle' });
  });

  it('puts it back on its sheet’s face on a reset, carrying the order it shows from its own', () => {
    expect(rejoinSheetHold({ held: OWN })).toEqual({ follow: 'sheet', held: ELSEWHERE });
    expect(stepFoldPlan(rejoinSheetHold({ held: OWN }), PICKED)).toEqual({
      now: holdAt({ x: 175, y: 75 }),
      held: AT_PICKED,
      kept: ELSEWHERE,
      was: holdAt({ x: 230, y: 10 }),
    });
    expect(stepFoldPlan(rejoinSheetHold({ held: OWN }), UNPICKED)).toEqual({
      now: MIDDLE_OF_THE_PAPER,
      held: 'middle',
      kept: ELSEWHERE,
      was: holdAt({ x: 230, y: 10 }),
    });
    // Its own on the very spot its sheet holds: the same face, nothing to carry.
    expect(
      stepFoldPlan(rejoinSheetHold({ held: { at: [25, 75], own: true } }), PICKED)
    ).toMatchObject({
      held: AT_PICKED,
      was: null,
    });
    // A step following its sheet is reset to what it already follows.
    expect(rejoinSheetHold({ held: 'middle' })).toEqual(followSheetHold({ held: 'middle' }));
    expect(rejoinSheetHold({})).toEqual(followSheetHold({}));
  });

  it('is never out of date for a hold, whatever its sheet picks', () => {
    expect(heldCurrent(OWN, UNPICKED)).toBe(true);
    expect(heldCurrent(OWN, PICKED)).toBe(true);
    expect(heldCurrent({ at: [25, 75], own: true }, PICKED)).toBe(true);
  });

  it('is told from a spot that follows the sheet, and read as one for the sheet', () => {
    expect(isOwnHeld(OWN)).toBe(true);
    expect(
      [undefined, 'middle', ELSEWHERE].map((held) => isOwnHeld(held as DiagramHeldFace | undefined))
    ).toEqual([false, false, false]);
    expect(sameHeldFace(OWN, ELSEWHERE)).toBe(false);
    expect(sameHeldFace(OWN, { at: [80, 10], own: true })).toBe(true);
    expect(withoutOwn(OWN)).toEqual(ELSEWHERE);
    expect(withoutOwn('middle')).toBe('middle');
    expect(withoutOwn(undefined)).toBeUndefined();
  });

  it('is held by its spot where its sheet is now, as a sheet’s spot is; the middle and face 1 by none', () => {
    expect(heldSpotOf(OWN, ORIGIN)).toEqual({ x: 230, y: 10 });
    expect(heldSpotOf(AT_PICKED, { x: -3, y: 4 })).toEqual({ x: 22, y: 79 });
    expect(heldSpotOf('middle', ORIGIN)).toBeNull();
    expect(heldSpotOf(undefined, ORIGIN)).toBeNull();
    expect(stepOwnHold(OWN, UNPICKED)).toEqual(holdAt({ x: 230, y: 10 }));
  });
});

describe('the hold a step’s picture shows (stepOwnHold)', () => {
  it('is face 1 before held faces, the middle, or its spot where its sheet is now', () => {
    expect(stepOwnHold(undefined, UNPICKED)).toBe(FACE_ONE);
    expect(stepOwnHold('middle', PICKED)).toBe(MIDDLE_OF_THE_PAPER);
    expect(stepOwnHold(AT_PICKED, { origin: { x: -3, y: 4 } })).toEqual(holdAt({ x: 22, y: 79 }));
  });
});

describe('whether a step holds what its sheet asks (heldCurrent)', () => {
  it('reads one captured before held faces, or holding the middle, current while no spot is picked', () => {
    expect(heldCurrent(undefined, UNPICKED)).toBe(true);
    expect(heldCurrent('middle', UNPICKED)).toBe(true);
    expect(heldCurrent(AT_PICKED, UNPICKED)).toBe(false);
  });

  it('reads only the very spot picked current once one is', () => {
    expect(heldCurrent(AT_PICKED, PICKED)).toBe(true);
    expect(heldCurrent(ELSEWHERE, PICKED)).toBe(false);
    expect(heldCurrent('middle', PICKED)).toBe(false);
    expect(heldCurrent(undefined, PICKED)).toBe(false);
  });

  it('agrees with what a Refresh would do: current exactly when it would move nothing and write the same', () => {
    for (const held of [undefined, 'middle', AT_PICKED, ELSEWHERE, OWN] as const) {
      for (const sheet of [UNPICKED, PICKED]) {
        const plan = stepFoldPlan(followSheetHold({ held }), sheet);
        expect(heldCurrent(held, sheet), JSON.stringify({ held, sheet })).toBe(
          plan.was === null && sameHeldFace(plan.held, held)
        );
      }
    }
  });
});

describe('what a step’s sheet holds (sheetHoldOf)', () => {
  const sheets = twoSquaresIndex();
  const [left, right] = sheetRegions(sheets);
  const document = cpDocument();
  const creasesOf = (sheet: typeof left, at = document, index = sheets) => {
    const scope: DiagramCpScope = { kind: 'segment', region: regionReferenceFor(sheet!) };
    const choice = chooseStepCreases(at, scope, index);
    if (choice.status !== 'found') throw new Error('the sheet is found');
    return choice.creases;
  };
  const spotOn = (sheet: typeof left, point: { x: number; y: number }): HeldSpotEntry => ({
    kind: 'spot',
    spot: heldSpotFor(creasesOf(sheet), point),
  });

  it('is the middle, from the sheet’s least corner, while no spot is picked anywhere', () => {
    expect(sheetHoldOf(document, sheets, creasesOf(right), NO_HELD_SPOTS)).toEqual({
      origin: { x: 150, y: 0 },
      picked: null,
    });
  });

  it('is its own spot, measured as the sheet keeps it, and never another sheet’s', () => {
    const spots = [spotOn(right, { x: 175, y: 75 })];
    expect(sheetHoldOf(document, sheets, creasesOf(right), spots)).toEqual({
      origin: { x: 150, y: 0 },
      picked: { x: 25, y: 75 },
    });
    expect(sheetHoldOf(document, sheets, creasesOf(left), spots)).toEqual({
      origin: { x: 0, y: 0 },
      picked: null,
    });
  });

  it('follows a sheet moved unchanged: the same spot, from where its corner is now', () => {
    const spots = [spotOn(right, { x: 175, y: 75 })];
    const [dx, dy] = [37.5, -12];
    const moved = cpDocument(movedLines(TWO_SQUARES, dx, dy));
    const movedSheets = twoSquaresIndex({ dx, dy });
    const [, movedRight] = sheetRegions(movedSheets);
    expect(
      sheetHoldOf(moved, movedSheets, creasesOf(movedRight, moved, movedSheets), spots)
    ).toEqual({
      origin: { x: 150 + dx, y: dy },
      picked: { x: 25, y: 75 },
    });
  });
});
