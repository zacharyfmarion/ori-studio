import { describe, expect, it } from 'vitest';
import { boxGrid, type Box } from '../src/boxGrid.js';

describe('a grid of boxes', () => {
  it('answers with every box a query touches', () => {
    let seed = 11;
    const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const boxOf = (size: number): Box => {
      const [minX, minY] = [next() * 300 - 50, next() * 200];
      return { minX, minY, maxX: minX + next() * size, maxY: minY + next() * size };
    };
    const boxes = Array.from({ length: 200 }, () => boxOf(40));
    const grid = boxGrid(boxes)!;
    for (let i = 0; i < 100; i += 1) {
      const query = boxOf(60);
      const found = new Set<number>();
      grid.visit(query, (index) => found.add(index));
      boxes.forEach((box, index) => {
        const touches =
          box.minX <= query.maxX &&
          query.minX <= box.maxX &&
          box.minY <= query.maxY &&
          query.minY <= box.maxY;
        if (touches) expect(found.has(index)).toBe(true);
      });
    }
  });

  it('never answers with a box left out, or for a query outside them all', () => {
    const grid = boxGrid([null, { minX: 0, minY: 0, maxX: 10, maxY: 10 }])!;
    const found: number[] = [];
    grid.visit({ minX: -5, minY: -5, maxX: 20, maxY: 20 }, (index) => found.push(index));
    expect(found).toEqual([1]);
    grid.visit({ minX: 11, minY: 0, maxX: 20, maxY: 10 }, (index) => found.push(index));
    expect(found).toEqual([1]);
    expect(boxGrid([])).toBeNull();
    expect(boxGrid([null])).toBeNull();
  });
});
