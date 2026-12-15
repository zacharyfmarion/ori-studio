import { describe, expect, it } from 'vitest';
import { cpLayeredDrawOrder } from './cpDrawOrder';

describe('cpLayeredDrawOrder', () => {
  it('is null for no lines', () => {
    expect(cpLayeredDrawOrder(0, () => 0)).toBeNull();
  });

  it('is null when every line is in one layer, whichever layer that is', () => {
    expect(cpLayeredDrawOrder(4, () => 0)).toBeNull();
    expect(cpLayeredDrawOrder(4, () => 2)).toBeNull();
  });

  it('paints layer by layer, back to front', () => {
    const layers = [2, 0, 1, 3, 0];
    expect(Array.from(cpLayeredDrawOrder(layers.length, (i) => layers[i]) ?? [])).toEqual([
      1, 4, 2, 0, 3,
    ]);
  });

  it('keeps document order within a layer', () => {
    const layers = [1, 0, 1, 0, 1, 0];
    expect(Array.from(cpLayeredDrawOrder(layers.length, (i) => layers[i]) ?? [])).toEqual([
      1, 3, 5, 0, 2, 4,
    ]);
  });

  it('skips a layer no line is in', () => {
    const layers = [3, 0, 3];
    expect(Array.from(cpLayeredDrawOrder(layers.length, (i) => layers[i]) ?? [])).toEqual([
      1, 0, 2,
    ]);
  });
});
