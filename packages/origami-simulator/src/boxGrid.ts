export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Boxes by where they lie, so a query asks only the ones near it. */
export interface BoxGrid {
  /** Calls `onBox` with each box that may touch `box`: some more than once, and some that do not. */
  visit(box: Box, onBox: (index: number) => void): void;
}

/** Grid cells per side at most: enough to keep candidate lists short on the largest scenes. */
const MAX_GRID_CELLS = 128;

/** A grid over `boxes`, or null when there are none. A null box is never visited. */
export function boxGrid(boxes: ReadonlyArray<Box | null>): BoxGrid | null {
  let count = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const box of boxes) {
    if (!box) continue;
    count += 1;
    minX = Math.min(minX, box.minX);
    minY = Math.min(minY, box.minY);
    maxX = Math.max(maxX, box.maxX);
    maxY = Math.max(maxY, box.maxY);
  }
  if (count === 0) return null;
  const side = Math.max(1, Math.min(MAX_GRID_CELLS, Math.ceil(Math.sqrt(count))));
  const width = Math.max(maxX - minX, 1e-9);
  const height = Math.max(maxY - minY, 1e-9);
  const column = (x: number) =>
    Math.max(0, Math.min(side - 1, Math.floor(((x - minX) / width) * side)));
  const row = (y: number) =>
    Math.max(0, Math.min(side - 1, Math.floor(((y - minY) / height) * side)));
  const cells: number[][] = Array.from({ length: side * side }, () => []);
  boxes.forEach((box, index) => {
    if (!box) return;
    for (let r = row(box.minY); r <= row(box.maxY); r += 1) {
      for (let c = column(box.minX); c <= column(box.maxX); c += 1)
        cells[r * side + c]!.push(index);
    }
  });
  return {
    visit(box, onBox) {
      if (box.maxX < minX || box.minX > maxX || box.maxY < minY || box.minY > maxY) return;
      for (let r = row(box.minY); r <= row(box.maxY); r += 1) {
        for (let c = column(box.minX); c <= column(box.maxX); c += 1) {
          for (const index of cells[r * side + c]!) onBox(index);
        }
      }
    },
  };
}
