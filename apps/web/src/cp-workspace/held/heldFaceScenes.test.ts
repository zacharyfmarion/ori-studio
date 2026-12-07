import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  OristudioCpFoldedFigureEntry,
  OristudioCpFoldedFigureSnapshot,
  OristudioCpFoldedPaperScene,
} from '../../engine/oristudioCpTypes';

/**
 * A flat figure's faces as the Hold still pick and its dot read them: rings on
 * the crease pattern from the kernel's paper scene, the face under a point,
 * and the scene asked for once per handle and paper scene.
 */

const kernel = vi.hoisted(() => ({
  snapshot: vi.fn(),
  scene: vi.fn(),
}));
vi.mock('../../store/workspaceStore/oristudioCpRuntime', () => ({
  getOristudioCpFoldedFigureSnapshot: kernel.snapshot,
  getOristudioCpFoldedFigurePaperScene: kernel.scene,
}));

import { releaseFoldedFigureHandle, retainFoldedFigureHandle } from '../folded/foldedFigureHandles';
import { resetFoldedFlatScenes, setFoldedFlatScene } from '../folded/foldedFlatScenes';
import {
  heldFaceAt,
  heldFaceFacesOf,
  heldFaceScene,
  heldFaceScenesVersion,
  requestHeldFaceScene,
  resetHeldFaceScenes,
  subscribeHeldFaceScenes,
} from './heldFaceScenes';

/** The X's four faces, from the middle out to each side of a 4-square: face 0 is the one along y = 0. */
function scene(sheetPoints = true): OristudioCpFoldedPaperScene {
  const points = [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 4 },
    { x: 0, y: 4 },
    { x: 2, y: 2 },
  ];
  const face = (corners: number[]) => ({
    outline: corners.map((at) => points[at]!),
    points: corners,
    front_up: true,
    edges: [],
  });
  return {
    schema_version: sheetPoints ? 3 : 2,
    flipped: false,
    sheet: 4,
    faces: [face([0, 1, 4]), face([1, 2, 4]), face([2, 3, 4]), face([3, 0, 4])],
    subfaces: [],
    aux_lines: [],
    sheet_points: sheetPoints ? points : [],
  };
}

function snapshot(state = 'Front0'): OristudioCpFoldedFigureSnapshot {
  return {
    model: { state, rotation: 0, scale: 1 },
    discovered_fold_cases: 1,
    current_fold_case: 1,
  } as unknown as OristudioCpFoldedFigureSnapshot;
}

function figure(
  handle: number | null,
  more: Partial<OristudioCpFoldedFigureEntry> = {}
): OristudioCpFoldedFigureEntry {
  return {
    id: 'a',
    handle,
    status: 'ready',
    snapshot: snapshot(),
    ...more,
  } as unknown as OristudioCpFoldedFigureEntry;
}

/** Let every pending answer land. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  kernel.snapshot.mockReset();
  kernel.scene.mockReset();
});

afterEach(() => {
  resetHeldFaceScenes();
  resetFoldedFlatScenes();
  releaseFoldedFigureHandle(3);
});

describe('the face under a point', () => {
  it('is the face whose ring on the crease pattern holds it, from 0 in the kernel’s order', () => {
    const x = scene();
    expect(heldFaceAt(x, { x: 2, y: 0.5 })).toBe(0);
    expect(heldFaceAt(x, { x: 3.5, y: 2 })).toBe(1);
    expect(heldFaceAt(x, { x: 2, y: 3.5 })).toBe(2);
    expect(heldFaceAt(x, { x: 0.5, y: 2 })).toBe(3);
    expect(heldFaceAt(x, { x: 9, y: 9 })).toBeNull();
    expect(heldFaceFacesOf(x).rings[1]).toEqual([
      { x: 4, y: 0 },
      { x: 4, y: 4 },
      { x: 2, y: 2 },
    ]);
    // Built once per scene.
    expect(heldFaceFacesOf(x)).toBe(heldFaceFacesOf(x));
  });
});

describe('a figure’s scene', () => {
  it('is none for a figure the kernel cannot answer for', () => {
    expect(heldFaceScene(figure(null))).toBeNull();
    expect(heldFaceScene(figure(3, { snapshot: null }))).toBeNull();
    expect(
      heldFaceScene(figure(3, { folded3d: {} as OristudioCpFoldedFigureEntry['folded3d'] }))
    ).toBeNull();
  });

  it('is the canvas’s own when the aux overlay or a spread fetched it, and none of an older schema', () => {
    const flat = figure(3);
    expect(heldFaceScene(flat)).toBeUndefined();
    const x = scene();
    setFoldedFlatScene(3, flat.snapshot!, x);
    expect(heldFaceScene(flat)).toBe(x);
    setFoldedFlatScene(3, flat.snapshot!, scene(false));
    expect(heldFaceScene(flat)).toBeNull();
  });

  it('is asked for once, and lands for the paper scene it was asked for', async () => {
    retainFoldedFigureHandle(3);
    const flat = figure(3);
    const x = scene();
    kernel.snapshot.mockResolvedValue(flat.snapshot);
    kernel.scene.mockResolvedValue(x);
    const heard = vi.fn();
    const off = subscribeHeldFaceScenes(heard);
    const version = heldFaceScenesVersion();
    requestHeldFaceScene(flat);
    requestHeldFaceScene(flat);
    await settle();
    off();
    expect(kernel.scene).toHaveBeenCalledTimes(1);
    expect(heldFaceScene(flat)).toBe(x);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(heldFaceScenesVersion()).toBe(version + 1);
    // A colour write replaces the snapshot and keeps the paper scene: still here.
    expect(
      heldFaceScene({
        ...flat,
        snapshot: { ...flat.snapshot!, model: { ...flat.snapshot!.model } },
      })
    ).toBe(x);
    // Turned over: another paper scene, not asked for yet.
    expect(heldFaceScene({ ...flat, snapshot: snapshot('Back1') })).toBeUndefined();
  });

  it('is none when the handle shows another scene than the figure (an undo put the entry back)', async () => {
    retainFoldedFigureHandle(3);
    const flat = figure(3);
    kernel.snapshot.mockResolvedValue(snapshot('Back1'));
    requestHeldFaceScene(flat);
    await settle();
    expect(kernel.scene).not.toHaveBeenCalled();
    expect(heldFaceScene(flat)).toBeNull();
  });

  it('lands nothing for a handle let go meanwhile', async () => {
    const flat = figure(3);
    kernel.snapshot.mockResolvedValue(flat.snapshot);
    kernel.scene.mockResolvedValue(scene());
    requestHeldFaceScene(flat);
    await settle();
    expect(heldFaceScene(flat)).toBeUndefined();
  });
});
