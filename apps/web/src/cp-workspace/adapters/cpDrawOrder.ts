/**
 * Painter's order for a crease pattern's lines when their appearances put them
 * in layers (`CpLineAppearance.layer`, Edit's being `cpLineDrawLayer`).
 *
 * Both scene builders paint line `order[k]` into stroke slot `k`, so the two
 * stay byte-identical by sharing this rather than each sorting its own way.
 */

/**
 * The indices `0..count-1` in painting order: layer 0's lines in document
 * order, then layer 1's, and so on. A counting sort, so a dense pattern pays
 * two linear passes and no comparisons.
 *
 * `null` when every line is in one layer: the order is then the document's
 * own, and the caller paints `i` into slot `i` without the indirection — which
 * is every surface whose appearances carry no layer, and a pattern of one kind
 * of line.
 *
 * `layerOf` must return a small non-negative integer.
 */
export function cpLayeredDrawOrder(
  count: number,
  layerOf: (index: number) => number
): Uint32Array | null {
  if (count === 0) return null;
  const layers = new Uint8Array(count);
  let maxLayer = 0;
  let first = -1;
  let mixed = false;
  for (let i = 0; i < count; i++) {
    const layer = layerOf(i);
    layers[i] = layer;
    if (layer > maxLayer) maxLayer = layer;
    if (first === -1) first = layer;
    else if (layer !== first) mixed = true;
  }
  if (!mixed) return null;

  // Where each layer's run starts in the output.
  const start = new Uint32Array(maxLayer + 2);
  for (let i = 0; i < count; i++) start[layers[i] + 1]++;
  for (let layer = 1; layer < start.length; layer++) start[layer] += start[layer - 1];

  const order = new Uint32Array(count);
  for (let i = 0; i < count; i++) order[start[layers[i]]++] = i;
  return order;
}
