import { describe, expect, it } from 'vitest';
import { HELD_FACES_KEY, linkHeldSpots, withHeldSpots } from './heldFacesFile';
import type { HeldSpotEntry } from './heldSpots';

const SPOT = {
  region: {
    boundary: [
      [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 4, y: 4 },
        { x: 0, y: 4 },
      ],
    ],
    bounds: { minX: 0, minY: 0, maxX: 4, maxY: 4 },
    segmentIdHint: 0,
  },
  fingerprint: 'rc2:0123456789abcdef',
  at: { x: 1.5, y: 2.25 },
};

const ENTRY: HeldSpotEntry = { kind: 'spot', spot: SPOT };

describe('the held spots in the extensions bag', () => {
  it('writes nothing, and the very bag, with no spot and no key', () => {
    const bag = { 'oristudio.simulation': { auxLinesAreFacets: true } };
    expect(withHeldSpots(bag, [])).toBe(bag);
    const linked = linkHeldSpots(bag);
    expect(linked.extensions).toBe(bag);
    expect(linked.heldSpots).toEqual([]);
  });

  it('round-trips a spot, beside the bag’s other keys', () => {
    const bag = { other: 1 };
    const written = withHeldSpots(bag, [ENTRY]);
    expect(written).toEqual({ other: 1, [HELD_FACES_KEY]: { sheets: [SPOT] } });
    const file = JSON.parse(JSON.stringify(written)) as Record<string, unknown>;
    const linked = linkHeldSpots(file);
    expect(linked.heldSpots).toEqual([ENTRY]);
    // The key stays where it was, holding the value's other fields (none).
    expect(linked.extensions).toEqual({ other: 1, [HELD_FACES_KEY]: {} });
    // Saved again with the spot, the same bytes; with none, the key goes.
    expect(JSON.stringify(withHeldSpots(linked.extensions, linked.heldSpots))).toBe(
      JSON.stringify(written)
    );
    expect(withHeldSpots(linked.extensions, [])).toEqual({ other: 1 });
  });

  it('drops damage and carries a newer build’s entries as they came', () => {
    const newerKey = { ...SPOT, depth: 2 };
    const newerRegion = { ...SPOT, region: { ...SPOT.region, rotation: 90 } };
    const newerFingerprint = { ...SPOT, fingerprint: 'rc3:feed' };
    // A build before the drawing's fingerprint keyed it piece by piece: this build's to read.
    const piecesSpot = { ...SPOT, fingerprint: 'rc1:0123456789abcdef' };
    const file = {
      [HELD_FACES_KEY]: {
        sheets: [
          'not an entry',
          { ...SPOT, region: { bounds: SPOT.region.bounds } },
          { ...SPOT, fingerprint: '' },
          { ...SPOT, at: { x: 'one', y: 2 } },
          newerKey,
          newerRegion,
          newerFingerprint,
          piecesSpot,
          SPOT,
        ],
        future: { kept: true },
      },
    };
    const linked = linkHeldSpots(file);
    expect(linked.heldSpots).toEqual([
      { kind: 'newer', saved: newerKey },
      { kind: 'newer', saved: newerRegion },
      { kind: 'newer', saved: newerFingerprint },
      { kind: 'spot', spot: piecesSpot },
      ENTRY,
    ]);
    expect(linked.extensions).toEqual({ [HELD_FACES_KEY]: { future: { kept: true } } });
    expect(withHeldSpots(linked.extensions, linked.heldSpots)).toEqual({
      [HELD_FACES_KEY]: {
        sheets: [newerKey, newerRegion, newerFingerprint, piecesSpot, SPOT],
        future: { kept: true },
      },
    });
  });

  it('reads sheets that are not a list as none, keeping the value’s other fields', () => {
    const linked = linkHeldSpots({ [HELD_FACES_KEY]: { sheets: 'many', note: 'x' } });
    expect(linked.heldSpots).toEqual([]);
    expect(withHeldSpots(linked.extensions, [])).toEqual({ [HELD_FACES_KEY]: { note: 'x' } });
  });

  it('leaves a value it cannot read as it came, until it holds a spot to write', () => {
    const bag = { [HELD_FACES_KEY]: 'garbled' };
    const linked = linkHeldSpots(bag);
    expect(linked.extensions).toBe(bag);
    expect(linked.heldSpots).toEqual([]);
    expect(withHeldSpots(bag, [])).toBe(bag);
    expect(withHeldSpots(bag, [ENTRY])).toEqual({ [HELD_FACES_KEY]: { sheets: [SPOT] } });
  });
});
