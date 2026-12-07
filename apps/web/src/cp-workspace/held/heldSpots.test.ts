import { describe, expect, it } from 'vitest';
import { foldedSheetCreases } from '../regions/layerOrderRegion';
import {
  heldCanvas as canvas,
  keyedHeldSpot as keyed,
  LEFT,
  RIGHT,
  type Line,
} from './heldSpots.fixtures';
import {
  heldPointOfSheet,
  heldSpotFor,
  heldSpotOfSheet,
  reanchoredHeldSpot,
  reanchoredHeldSpots,
  withHeldSpot,
  withoutHeldSpot,
  type HeldSpotEntry,
} from './heldSpots';

describe('a sheet’s held spot', () => {
  it('is keyed to its sheet, measured from the outline’s least corner', () => {
    const at = canvas({ x: 2, y: 3 }, RIGHT);
    const entry = keyed(at, at.left, { x: 3, y: 5 });
    if (entry.kind !== 'spot') throw new Error('a spot');
    expect(entry.spot.at).toEqual({ x: 1, y: 2 });
    expect(entry.spot.fingerprint.startsWith('rc2:')).toBe(true);
    expect(entry.spot.region.bounds).toEqual({ minX: 2, minY: 3, maxX: 6, maxY: 7 });
    expect(entry.spot.region.segmentIdHint).toBe(0);
  });

  it('is found on its sheet, and only there', () => {
    const at = canvas(LEFT, RIGHT);
    const entries = [keyed(at, at.left, { x: 1, y: 2 })];
    const found = heldSpotOfSheet(at.document, at.index, 0, entries);
    expect(found?.point).toEqual({ x: 1, y: 2 });
    expect(found?.found).toBe('unchanged');
    expect(heldSpotOfSheet(at.document, at.index, 1, entries)).toBeNull();
    expect(heldPointOfSheet(at.document, at.index, 1, entries)).toBeNull();
  });

  it('follows its sheet when it moves unchanged, last-bit noise and all', () => {
    const before = canvas(LEFT, RIGHT);
    const entries = [keyed(before, before.left, { x: 1, y: 2 })];
    const moved = canvas({ x: 137.3, y: -42.1 + 1e-13 }, RIGHT);
    const found = heldSpotOfSheet(moved.document, moved.index, 0, entries);
    expect(found?.found).toBe('unchanged');
    expect(found?.point.x).toBeCloseTo(138.3, 9);
    expect(found?.point.y).toBeCloseTo(-40.1, 9);
  });

  it('stays on its sheet edited in place, and is lost to one moved and edited', () => {
    const before = canvas(LEFT, RIGHT);
    const entries = [keyed(before, before.left, { x: 1, y: 2 })];
    const crease: Line = [0, 2, 4, 2, 'Blue2'];
    const edited = canvas(LEFT, RIGHT, [crease]);
    expect(heldSpotOfSheet(edited.document, edited.index, 0, entries)?.found).toBe('in-place');
    const movedAndEdited = canvas({ x: 30, y: 30 }, RIGHT, [crease]);
    expect(heldSpotOfSheet(movedAndEdited.document, movedAndEdited.index, 0, entries)).toBeNull();
  });

  it('replaces the spot its sheet held, and goes back to the middle', () => {
    const at = canvas(LEFT, RIGHT);
    const left = keyed(at, at.left, { x: 1, y: 2 });
    const right = keyed(at, at.right, { x: 11, y: 1 });
    const creases = foldedSheetCreases(at.document, at.index, at.left)!;
    const entries = withHeldSpot(
      at.document,
      at.index,
      [left, right],
      0,
      heldSpotFor(creases, { x: 3, y: 1 })
    );
    expect(entries).toHaveLength(2);
    expect(heldPointOfSheet(at.document, at.index, 0, entries)).toEqual({ x: 3, y: 1 });
    expect(heldPointOfSheet(at.document, at.index, 1, entries)).toEqual({ x: 11, y: 1 });
    const released = withoutHeldSpot(at.document, at.index, entries, 0);
    expect(heldPointOfSheet(at.document, at.index, 0, released)).toBeNull();
    expect(heldPointOfSheet(at.document, at.index, 1, released)).toEqual({ x: 11, y: 1 });
    // A sheet with none: the very list.
    expect(withoutHeldSpot(at.document, at.index, released, 0)).toBe(released);
    // A sheet holding that spot already: the very list too, so a pick that moves nothing records nothing.
    expect(
      withHeldSpot(at.document, at.index, entries, 0, heldSpotFor(creases, { x: 3, y: 1 }))
    ).toBe(entries);
  });

  it('carries a newer build’s entry, never resolving or dropping it', () => {
    const at = canvas(LEFT, RIGHT);
    const newer: HeldSpotEntry = {
      kind: 'newer',
      saved: { region: {}, fingerprint: 'rc9:x', at: { x: 1, y: 1 } },
    };
    const entries = [newer, keyed(at, at.left, { x: 1, y: 2 })];
    expect(heldSpotOfSheet(at.document, at.index, 0, entries)?.index).toBe(1);
    expect(withoutHeldSpot(at.document, at.index, entries, 0)).toEqual([newer]);
    expect(reanchoredHeldSpots(at.document, at.index, entries)).toBe(entries);
  });

  it('prefers the spot keyed at its sheet where it is over one that found it moved', () => {
    const before = canvas(LEFT, { x: 20, y: 0 });
    const own = keyed(before, before.right, { x: 21, y: 3 });
    // A spot on a copy of it that was elsewhere, deleted since: it finds this one, as moved.
    const elsewhere = canvas(LEFT, { x: 60, y: 60 });
    const stray = keyed(elsewhere, elsewhere.right, { x: 61, y: 61 });
    expect(heldSpotOfSheet(before.document, before.index, 1, [stray])?.point).toEqual({
      x: 21,
      y: 1,
    });
    const found = heldSpotOfSheet(before.document, before.index, 1, [stray, own]);
    expect(found?.point).toEqual({ x: 21, y: 3 });
    expect(found?.index).toBe(1);
  });

  it('is keyed again to its sheet as it is now, for a fold and a save', () => {
    const before = canvas(LEFT, RIGHT);
    const entries = [keyed(before, before.left, { x: 1, y: 2 })];
    // Unchanged where it was: the very list.
    expect(reanchoredHeldSpots(before.document, before.index, entries)).toBe(entries);
    expect(reanchoredHeldSpot(before.document, before.index, entries, 0)).toBe(entries);
    // Edited in place: keyed to the creases it has now, so a move after it finds it again.
    const edited = canvas(LEFT, RIGHT, [[0, 2, 4, 2, 'Blue2']]);
    const again = reanchoredHeldSpots(edited.document, edited.index, entries);
    expect(again).not.toBe(entries);
    const anchored = again[0]!;
    if (anchored.kind !== 'spot' || entries[0]!.kind !== 'spot') throw new Error('a spot');
    expect(anchored.spot.at).toEqual(entries[0]!.spot.at);
    expect(anchored.spot.fingerprint).not.toBe(entries[0]!.spot.fingerprint);
    expect(reanchoredHeldSpot(edited.document, edited.index, entries, 0)).toEqual(again);
    const movedAfter = canvas({ x: 40, y: 0 }, RIGHT, [[0, 2, 4, 2, 'Blue2']]);
    expect(heldSpotOfSheet(movedAfter.document, movedAfter.index, 0, again)?.point).toEqual({
      x: 41,
      y: 2,
    });
    expect(heldSpotOfSheet(movedAfter.document, movedAfter.index, 0, entries)).toBeNull();
  });

  // implementation-plans/drawing-fingerprint.md: a spot a build before the
  // drawing's fingerprint keyed keeps its piece-by-piece one (`rc1:`).
  it('reads a spot keyed piece by piece by that rule, and keeps it while it matches', () => {
    const before = canvas(LEFT, RIGHT);
    const creases = foldedSheetCreases(before.document, before.index, before.left)!;
    const current = keyed(before, before.left, { x: 1, y: 2 });
    if (current.kind !== 'spot') throw new Error('a spot');
    const old: HeldSpotEntry = {
      kind: 'spot',
      spot: { ...current.spot, fingerprint: creases.pieces.fingerprint },
    };
    const entries = [old];
    expect(heldSpotOfSheet(before.document, before.index, 0, entries)?.found).toBe('unchanged');
    // Saved again unchanged: the very list, its fingerprint as it came.
    expect(reanchoredHeldSpots(before.document, before.index, entries)).toBe(entries);
    // Moved unchanged: found by its own rule, and keyed to where it is now with it.
    const moved = canvas({ x: 137.3, y: -42.1 }, RIGHT);
    expect(heldSpotOfSheet(moved.document, moved.index, 0, entries)?.found).toBe('unchanged');
    const followed = reanchoredHeldSpots(moved.document, moved.index, entries)[0]!;
    if (followed.kind !== 'spot') throw new Error('a spot');
    expect(followed.spot.fingerprint).toBe(old.spot.fingerprint);
    expect(followed.spot.region.bounds.minX).toBeCloseTo(137.3, 9);
    // Edited in place: keyed to the drawing it has now.
    const edited = canvas(LEFT, RIGHT, [[0, 2, 4, 2, 'Blue2']]);
    const rekeyed = reanchoredHeldSpots(edited.document, edited.index, entries)[0]!;
    if (rekeyed.kind !== 'spot') throw new Error('a spot');
    expect(rekeyed.spot.fingerprint.startsWith('rc2:')).toBe(true);
  });
});
