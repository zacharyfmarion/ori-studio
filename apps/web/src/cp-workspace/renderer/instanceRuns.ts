import type { InstanceRun } from './types';

/**
 * Instances of a geometry buffer as runs to upload, ascending. Two runs with at
 * most `joinGap` instances between them are joined into one: an upload costs a
 * call, and a few unchanged instances riding along cost nothing. Repeats are
 * harmless.
 */
export function instanceRuns(instances: readonly number[], joinGap = 64): InstanceRun[] {
  if (instances.length === 0) return [];
  const sorted = Uint32Array.from(instances).sort();
  const runs: InstanceRun[] = [];
  let first = sorted[0];
  let last = sorted[0];
  for (let k = 1; k < sorted.length; k++) {
    const at = sorted[k];
    if (at - last - 1 <= joinGap) {
      last = at;
      continue;
    }
    runs.push({ first, count: last - first + 1 });
    first = at;
    last = at;
  }
  runs.push({ first, count: last - first + 1 });
  return runs;
}

/**
 * Upload again these runs of an attribute with `size` floats per instance, from
 * the array the buffer was last filled from whole.
 */
export function uploadInstanceRuns(
  buffer: { subdata(data: Float32Array, byteOffset: number): unknown } | null,
  data: Float32Array | undefined,
  size: number,
  runs: readonly InstanceRun[]
): void {
  if (!buffer || !data) return;
  for (const { first, count } of runs) {
    buffer.subdata(
      data.subarray(first * size, (first + count) * size),
      first * size * Float32Array.BYTES_PER_ELEMENT
    );
  }
}
