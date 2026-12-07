/**
 * The spot an Import CP holds still, as the engine takes it (`foldHeldSpot.ts`),
 * and the one "Start from Edit's folded figure" brings (`foldEditFigure.ts`).
 */
import { describe, expect, it } from 'vitest';
import { halfFoldOnSheetKernelScene } from '../../diagram/capture/capture.fixtures';
import type {
  OristudioCpFoldedFigureEntry,
  OristudioCpFoldedPaperScene,
} from '../../engine/oristudioCpTypes';
import { foldStartingFigureImport } from './foldEditFigure';
import { foldHeldOnPaper, foldScenePaperBounds } from './foldHeldSpot';

describe('a spot as an import names it', () => {
  it('is fractions of the paper’s box, from its least corner, the same wherever and however large the sheet is drawn', () => {
    const box = { minX: -100, minY: -160, maxX: 100, maxY: 160 };
    expect(foldHeldOnPaper({ x: -40, y: 40 }, box)).toEqual([0.3, 0.625]);
    const moved = { minX: 350, minY: -540, maxX: 650, maxY: -60 };
    expect(foldHeldOnPaper({ x: -40 * 1.5 + 500, y: 40 * 1.5 - 300 }, moved)).toEqual([0.3, 0.625]);
    // Off the box is off the paper: the engine holds the middle then.
    expect(foldHeldOnPaper({ x: 300, y: 0 }, box)).toEqual([2, 0.5]);
  });

  it('is none on a box with no area, or for a point that is no number', () => {
    expect(foldHeldOnPaper({ x: 0, y: 0 }, { minX: 0, minY: 0, maxX: 0, maxY: 4 })).toBeNull();
    expect(
      foldHeldOnPaper({ x: Number.NaN, y: 0 }, { minX: 0, minY: 0, maxX: 4, maxY: 4 })
    ).toBeNull();
  });

  it('is measured on the box of a figure’s faces on the sheet', () => {
    expect(foldScenePaperBounds(halfFoldOnSheetKernelScene())).toEqual({
      minX: 0,
      minY: 0,
      maxX: 100,
      maxY: 100,
    });
    // A scene from before it said where its faces lie on the sheet.
    const older = { ...halfFoldOnSheetKernelScene(), schema_version: 2, sheet_points: [] };
    expect(foldScenePaperBounds(older)).toBeNull();
  });
});

describe('Edit’s folded figure as an import takes it', () => {
  const scene = halfFoldOnSheetKernelScene();
  const figure = (heldAt?: OristudioCpFoldedFigureEntry['heldAt']) =>
    ({
      id: 'figure-1',
      handle: 7,
      folded3d: null,
      snapshot: { outcome: 'Solved' },
      ...(heldAt === undefined ? {} : { heldAt }),
    }) as unknown as OristudioCpFoldedFigureEntry;
  const read = (
    entry: OristudioCpFoldedFigureEntry,
    picture: OristudioCpFoldedPaperScene | null = scene
  ) =>
    foldStartingFigureImport(
      { oristudioCpFoldedFigures: [entry], oristudioCpActiveFoldedFigureId: entry.id },
      async (handle) => (handle === entry.handle ? picture : null)
    );

  it('brings the spot its sheet was picked at, on the box of its own faces', async () => {
    expect(await read(figure({ x: 25, y: 75 }))).toEqual({ scene, held: [0.25, 0.75] });
  });

  it('brings none for a figure that holds the middle, or one saved before held faces', async () => {
    expect(await read(figure(null))).toEqual({ scene });
    expect(await read(figure())).toEqual({ scene });
  });

  it('brings none when its scene does not say where its faces lie, and nothing without a scene', async () => {
    const older = { ...scene, schema_version: 2, sheet_points: [] };
    expect(await read(figure({ x: 25, y: 75 }), older)).toEqual({ scene: older });
    expect(await read(figure({ x: 25, y: 75 }), null)).toBeNull();
  });
});
