import { describe, expect, it } from 'vitest';
import type { OristudioCpFoldedFigureEntry } from '../../engine/oristudioCpTypes';
import { IDENTITY_FOLDED_PLACEMENT } from '../../engine/oristudioCpTypes';
import { foldedSourceBounds, cpLinesByIds } from '../folded/foldedFigureStaleness';
import { heldFaceRowOf } from './heldFaceRow';
import { heldCanvas, keyedHeldSpot, LEFT, RIGHT } from './heldSpots.fixtures';

const at = heldCanvas(LEFT, RIGHT);

/** A ready flat figure folded from `lines` of the canvas. */
function figure(
  lines: number[],
  more: Partial<OristudioCpFoldedFigureEntry> = {}
): OristudioCpFoldedFigureEntry {
  return {
    id: 'generated-1',
    title: 'Folded model 1',
    handle: 3,
    sourceKind: 'generated-from-current-cp',
    sourceCpRevision: 0,
    startingFaceId: 2,
    heldAt: null,
    displayStyle: 'Paper5',
    status: 'ready',
    snapshot: { model: { state: 'Front0' } } as unknown as OristudioCpFoldedFigureEntry['snapshot'],
    renderSnapshot: null,
    placement: IDENTITY_FOLDED_PLACEMENT,
    sourceBounds: foldedSourceBounds(cpLinesByIds(at.document, lines)),
    sourceLineIds: lines,
    error: null,
    ...more,
  };
}

describe('the Held face row', () => {
  it('reads the middle, a picked spot, and a figure saved before held faces', () => {
    expect(heldFaceRowOf(at.document, at.index, [], figure(at.left))).toEqual({
      held: 'middle',
      canPick: true,
      spot: null,
    });
    const spots = [keyedHeldSpot(at, at.left, { x: 1, y: 2 })];
    expect(heldFaceRowOf(at.document, at.index, spots, figure(at.left))).toEqual({
      held: 'picked',
      canPick: true,
      spot: { x: 1, y: 2 },
    });
    // The spot is its sheet's: a figure of the other sheet holds its own middle.
    expect(heldFaceRowOf(at.document, at.index, spots, figure(at.right))?.held).toBe('middle');
    const { heldAt: _never, ...before } = figure(at.left);
    expect(heldFaceRowOf(at.document, at.index, [], before)).toEqual({
      held: 'own-face',
      canPick: true,
      spot: null,
    });
  });

  it('says why a face cannot be picked', () => {
    const across = figure([...at.left, ...at.right]);
    expect(heldFaceRowOf(at.document, at.index, [], across)).toMatchObject({
      canPick: false,
      reason: 'no-sheet',
    });
    expect(heldFaceRowOf(at.document, null, [], figure(at.left))).toMatchObject({
      canPick: false,
      reason: 'no-index',
    });
    expect(
      heldFaceRowOf(at.document, at.index, [], figure(at.left, { status: 'loading' }))
    ).toMatchObject({
      canPick: false,
      reason: 'not-ready',
    });
    const newer = figure(at.left, { layerOrder: { kind: 'newer', saved: { record: '{"v":9}' } } });
    expect(heldFaceRowOf(at.document, at.index, [], newer)).toMatchObject({
      canPick: false,
      reason: 'blocked',
    });
  });

  it('has no row on a 3D figure, whose pose is its camera', () => {
    const spatial = figure(at.left, {
      snapshot: null,
      folded3d: {} as unknown as OristudioCpFoldedFigureEntry['folded3d'],
    });
    expect(heldFaceRowOf(at.document, at.index, [], spatial)).toBeNull();
  });
});
