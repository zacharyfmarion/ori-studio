import { describe, expect, it } from 'vitest';
import { sheetGrid, type SheetBox } from './sheetGrid';

/** A 5 × 5 grid of unit-sheet boxes, every third one missing (no box), and one box over the whole sheet last. */
function boxes(): (SheetBox | null)[] {
  const list: (SheetBox | null)[] = [];
  for (let j = 0; j < 5; j += 1)
    for (let i = 0; i < 5; i += 1)
      list.push((j * 5 + i) % 3 === 2 ? null : [i / 5, j / 5, (i + 1) / 5, (j + 1) / 5]);
  list.push([0, 0, 1, 1]);
  return list;
}

describe('sheetGrid', () => {
  it('lists every face whose widened box holds a point, in face order, and never a face with no box', () => {
    const list = boxes();
    const near = sheetGrid(list, 0.01);
    for (let k = 0; k < 2000; k += 1) {
      const at: [number, number] = [
        -0.1 + ((k * 37) % 1200) / 1000,
        -0.1 + ((k * 53) % 1200) / 1000,
      ];
      const found = near(at);
      expect([...found].sort((a, b) => a - b)).toEqual(found);
      list.forEach((box, face) => {
        const holds =
          !!box &&
          at[0] >= box[0] - 0.01 &&
          at[0] <= box[2] + 0.01 &&
          at[1] >= box[1] - 0.01 &&
          at[1] <= box[3] + 0.01;
        if (!box) expect(found).not.toContain(face);
        else if (holds) expect(found).toContain(face);
      });
    }
    expect(near([2, 2])).toEqual([]);
  });

  it('lists every face with a box when there are too few for a grid to pay', () => {
    expect(sheetGrid([[0, 0, 1, 1], null, [2, 2, 3, 3]], 0)([5, 5])).toEqual([0, 2]);
  });
});
