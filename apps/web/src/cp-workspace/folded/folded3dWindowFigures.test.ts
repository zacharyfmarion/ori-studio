import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  OristudioCpFolded3dRenderModel,
  OristudioCpFoldedFigureEntry,
} from '../../engine/oristudioCpTypes';
import { resetFolded3dRenderModels, setFolded3dRenderModel } from './folded3dRenderModels';
import { canWindowFolded3dFigure, folded3dWindowIds } from './folded3dWindowFigures';

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '../../paper3d/__fixtures__');

function fixture(name: string): OristudioCpFolded3dRenderModel {
  return JSON.parse(readFileSync(join(FIXTURES, `${name}.rendermodel.json`), 'utf8'));
}

function figure(
  overrides: Partial<OristudioCpFoldedFigureEntry> = {}
): OristudioCpFoldedFigureEntry {
  return {
    id: 'folded-1',
    title: 'Folded model 1',
    handle: 7,
    sourceKind: 'generated-from-current-cp',
    sourceCpRevision: 1,
    startingFaceId: 1,
    displayStyle: 'Paper5',
    status: 'ready',
    snapshot: null,
    folded3d: { model: {} } as never,
    renderSnapshot: {} as never,
    frameRadius: 40,
    placement: { offset: { x: 0, y: 0 }, scale: 1, rotation: 0 },
    error: null,
    ...overrides,
  } as OristudioCpFoldedFigureEntry;
}

const GPU = { gpuAvailable: true };

afterEach(() => {
  resetFolded3dRenderModels();
});

describe('deciding which figures become windows', () => {
  it('windows a 3D figure that has its geometry, a frame and a GPU', () => {
    setFolded3dRenderModel(7, fixture('pinwheel'));
    expect(canWindowFolded3dFigure(figure(), GPU)).toBe(true);
  });

  it('leaves a flat figure exactly where it is', () => {
    // The non-negotiable: the flat folded figure does not change, in any respect.
    setFolded3dRenderModel(7, fixture('pinwheel'));
    expect(canWindowFolded3dFigure(figure({ folded3d: null }), GPU)).toBe(false);
  });

  it('leaves every figure in the scene without WebGL2', () => {
    // A folded figure already has a correct picture, so "no GPU" means keep
    // drawing it — not an empty box and a badge, which is the honest answer for
    // an inline simulation and the wrong one here.
    setFolded3dRenderModel(7, fixture('pinwheel'));
    expect(canWindowFolded3dFigure(figure(), { gpuAvailable: false })).toBe(false);
  });

  it('leaves a figure whose geometry is gone in the scene', () => {
    // A figure reopened from a file has no render model: it draws its stored
    // snapshot and cannot be meshed until Phase 5 makes it live.
    expect(canWindowFolded3dFigure(figure(), GPU)).toBe(false);
  });

  it('leaves a figure with no frame in the scene', () => {
    // Without `frameRadius` the box is the bounds of the last projection, which
    // change on every orbit frame. As a window that is a per-frame layout write,
    // which wakes the canvas's ResizeObserver and re-renders it — the exact
    // failure the placement module exists to prevent.
    setFolded3dRenderModel(7, fixture('pinwheel'));
    expect(canWindowFolded3dFigure(figure({ frameRadius: null }), GPU)).toBe(false);
    expect(canWindowFolded3dFigure(figure({ frameRadius: 0 }), GPU)).toBe(false);
  });

  it('collects the windowed ids, and only those', () => {
    setFolded3dRenderModel(7, fixture('pinwheel'));
    const ids = folded3dWindowIds(
      [
        figure(),
        figure({ id: 'folded-2', handle: 99 }),
        figure({ id: 'folded-3', folded3d: null }),
      ],
      GPU
    );
    expect([...ids]).toEqual(['folded-1']);
  });
});
