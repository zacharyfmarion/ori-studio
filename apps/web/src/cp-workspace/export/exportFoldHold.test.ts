import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import { holdAt, MIDDLE_OF_THE_PAPER } from '../../lib/cpFoldRuntime';
import { NO_HELD_SPOTS } from '../held/heldSpots';
import { heldCanvas, keyedHeldSpot, LEFT, RIGHT } from '../held/heldSpots.fixtures';
import { exportFoldHold } from './exportFoldHold';

const sheetIndex = vi.hoisted(() => ({ index: null as CpSheetIndex | null }));
vi.mock('../sheets/cpSheetIndex', () => ({
  peekCpSheetIndex: vi.fn(() => null),
  ensureCpSheetIndex: vi.fn(async () => sheetIndex.index),
}));

/**
 * The face the Export dialog's, a sheet export's and the Share card's fold
 * holds still (`implementation-plans/hold-still-face.md`, build decision 10):
 * the picked spot of the sheet the folded lines lie on, as Edit finds it, in
 * the crease pattern's coordinates; else the middle of the paper folded.
 */
describe('exportFoldHold', () => {
  const at = heldCanvas(LEFT, RIGHT);
  const picked = [keyedHeldSpot(at, at.left, { x: 1, y: 3 })];

  beforeEach(() => {
    sheetIndex.index = at.index;
  });

  it('holds the spot picked on the sheet the lines lie on', async () => {
    expect(await exportFoldHold(at.document, at.left, picked)).toEqual(holdAt({ x: 1, y: 3 }));
  });

  it('holds the middle of the paper for a sheet with no spot, lines across sheets, or nothing picked', async () => {
    expect(await exportFoldHold(at.document, at.right, picked)).toBe(MIDDLE_OF_THE_PAPER);
    expect(await exportFoldHold(at.document, [...at.left, ...at.right], picked)).toBe(
      MIDDLE_OF_THE_PAPER
    );
    expect(await exportFoldHold(at.document, at.left, NO_HELD_SPOTS)).toBe(MIDDLE_OF_THE_PAPER);
    expect(await exportFoldHold(at.document, [], picked)).toBe(MIDDLE_OF_THE_PAPER);
  });

  it('follows a sheet moved since the spot was picked: the spot where the sheet is now', async () => {
    const moved = heldCanvas({ x: 40, y: -7 }, RIGHT);
    sheetIndex.index = moved.index;
    expect(await exportFoldHold(moved.document, moved.left, picked)).toEqual(
      holdAt({ x: 41, y: -4 })
    );
  });

  it('holds the middle while the sheets cannot be worked out', async () => {
    sheetIndex.index = null;
    expect(await exportFoldHold(at.document, at.left, picked)).toBe(MIDDLE_OF_THE_PAPER);
  });
});
