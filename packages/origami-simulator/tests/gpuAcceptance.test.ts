import { describe, expect, it } from 'vitest';

import {
  compareFinitePositions,
  findNonFiniteNumbers,
  findStabilityMismatches,
  type StabilityAcceptanceRow,
} from '../bench/gpuAcceptance.js';

function stabilityRow(
  backend: 'webgl2' | 'reference',
  overrides: Partial<StabilityAcceptanceRow> = {}
): StabilityAcceptanceRow {
  return {
    fixture: 'bird-base',
    backend,
    integrator: 'euler',
    timeStepScale: 1,
    pinned: false,
    pulled: false,
    firstBadStep: null,
    firstBadKind: null,
    ...overrides,
  };
}

describe('GPU acceptance helpers', () => {
  it('compares finite positions and returns finite empty metrics', () => {
    expect(compareFinitePositions(new Float32Array([1, 2, 4]), new Float32Array([1, 1, 1]))).toEqual({
      maxAbs: 3,
      meanAbs: 4 / 3,
    });
    expect(compareFinitePositions([], [])).toEqual({ maxAbs: 0, meanAbs: 0 });
  });

  it('rejects position length mismatches', () => {
    expect(() => compareFinitePositions([1], [1, 2])).toThrow(/length mismatch/);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'rejects non-finite input %s on either side',
    (value) => {
      expect(() => compareFinitePositions([0, value], [0, 0])).toThrow(/left position\[1\]/);
      expect(() => compareFinitePositions([0, 0], [0, value])).toThrow(/right position\[1\]/);
    }
  );

  it('rejects non-finite deltas and accumulated metrics', () => {
    expect(() => compareFinitePositions([Number.MAX_VALUE], [-Number.MAX_VALUE])).toThrow(/delta\[0\]/);
    expect(() => compareFinitePositions([Number.MAX_VALUE, Number.MAX_VALUE], [0, 0])).toThrow(
      /sum is not finite/
    );
  });

  it('locates non-finite values in nested browser rows', () => {
    const row = {
      metrics: { maxAbs: Number.NaN, meanAbs: Number.POSITIVE_INFINITY, ok: 1 },
      values: [0, Number.NEGATIVE_INFINITY],
      missing: null,
    };
    expect(findNonFiniteNumbers(row)).toEqual([
      'row.metrics.maxAbs=NaN',
      'row.metrics.meanAbs=Infinity',
      'row.values[1]=-Infinity',
    ]);
  });

  it('accepts pairs that are both stable', () => {
    expect(findStabilityMismatches([stabilityRow('webgl2'), stabilityRow('reference')])).toEqual([]);
  });

  it('accepts shared strain instability even at different steps', () => {
    expect(
      findStabilityMismatches([
        stabilityRow('webgl2', { firstBadKind: 'strain', firstBadStep: 400 }),
        stabilityRow('reference', { firstBadKind: 'strain', firstBadStep: 600 }),
      ])
    ).toEqual([]);
  });

  it('rejects GPU-only and reference-only strain instability', () => {
    expect(
      findStabilityMismatches([
        stabilityRow('webgl2', { firstBadKind: 'strain', firstBadStep: 400 }),
        stabilityRow('reference'),
      ]).join(';')
    ).toContain('kind mismatch');
    expect(
      findStabilityMismatches([
        stabilityRow('webgl2'),
        stabilityRow('reference', { firstBadKind: 'strain', firstBadStep: 400 }),
      ]).join(';')
    ).toContain('kind mismatch');
  });

  it('rejects non-finite outcomes on either backend', () => {
    for (const backend of ['webgl2', 'reference'] as const) {
      const failures = findStabilityMismatches([
        stabilityRow(backend, { firstBadKind: 'nonfinite', firstBadStep: 200 }),
        stabilityRow(backend === 'webgl2' ? 'reference' : 'webgl2'),
      ]);
      expect(failures.join(';')).toContain('became non-finite');
    }
  });

  it('rejects missing and duplicate backend pairs', () => {
    expect(findStabilityMismatches([stabilityRow('webgl2')]).join(';')).toContain('missing reference');
    expect(
      findStabilityMismatches([stabilityRow('webgl2'), stabilityRow('webgl2')]).join(';')
    ).toContain('duplicate webgl2');
  });

  it('rejects inconsistent stable first-bad steps and different scenario keys', () => {
    expect(
      findStabilityMismatches([
        stabilityRow('webgl2', { firstBadStep: 10 }),
        stabilityRow('reference'),
      ]).join(';')
    ).toContain('first bad step mismatch');
    expect(
      findStabilityMismatches([
        stabilityRow('webgl2'),
        stabilityRow('reference', { integrator: 'verlet' }),
      ]).join(';')
    ).toContain('missing reference');
  });
});
