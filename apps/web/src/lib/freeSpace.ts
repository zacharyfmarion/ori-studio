/** A box on the page, as `getBoundingClientRect` gives it. */
export interface PageBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

const overlap = (a: PageBox, b: PageBox) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** The largest part of `pane` that nothing in `covers` lies over: the pane itself when it is covered whole. */
export function freeSpace(pane: PageBox, covers: readonly PageBox[]): PageBox {
  const over = covers.filter((cover) => overlap(pane, cover));
  // On every side the largest part ends at the pane's edge or at a cover's.
  const lefts = [pane.left, ...over.map(({ right }) => right)];
  const tops = [pane.top, ...over.map(({ bottom }) => bottom)];
  const rights = [pane.right, ...over.map(({ left }) => left)];
  const bottoms = [pane.bottom, ...over.map(({ top }) => top)];
  let best = pane;
  let most = 0;
  for (const left of lefts) {
    for (const right of rights) {
      for (const top of tops) {
        for (const bottom of bottoms) {
          if (right <= left || bottom <= top) continue;
          const area = (right - left) * (bottom - top);
          const part = { left, top, right, bottom };
          if (area <= most || over.some((cover) => overlap(part, cover))) continue;
          best = part;
          most = area;
        }
      }
    }
  }
  return best;
}
