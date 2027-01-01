/**
 * A page's data as text, for a file to hold: JSON, and after it the bytes of
 * every list of numbers in it, compressed together.
 */
import { deflateSync, inflateSync } from 'fflate';
import { base64ToBytes, bytesToBase64 } from '../../../lib/base64';
import type { PageData } from './pageData';

const ARRAYS = { Float32Array, Float64Array, Int32Array, Uint32Array, Uint16Array, Uint8Array };
type NumberArray = InstanceType<(typeof ARRAYS)[keyof typeof ARRAYS]>;

/** What stands in the JSON for a list: where among the bytes it is, and how many numbers. */
interface ListPlace {
  $: keyof typeof ARRAYS;
  at: number;
  of: number;
}

/** Each list starts at a multiple of this, as the longest numbers need it. */
const STEP = 8;
const padded = (length: number) => Math.ceil(length / STEP) * STEP;

export function packPage(data: PageData): string {
  const lists: Uint8Array[] = [];
  const places = new Map<NumberArray, ListPlace>();
  let length = 0;
  const placeOf = (list: NumberArray, kind: keyof typeof ARRAYS): ListPlace => {
    const known = places.get(list);
    if (known) return known;
    const place = { $: kind, at: length, of: list.length };
    places.set(list, place);
    lists.push(new Uint8Array(list.buffer, list.byteOffset, list.byteLength));
    length += padded(list.byteLength);
    return place;
  };
  const json = JSON.stringify(data, (_name, value: unknown) => {
    if (!ArrayBuffer.isView(value)) return value;
    const kind = value.constructor.name;
    if (!(kind in ARRAYS)) throw new Error(`A page cannot hold a ${kind}`);
    return placeOf(value as NumberArray, kind as keyof typeof ARRAYS);
  });
  const text = new TextEncoder().encode(json);
  const first = padded(4 + text.length);
  const bytes = new Uint8Array(first + length);
  new DataView(bytes.buffer).setUint32(0, text.length, true);
  bytes.set(text, 4);
  let at = first;
  for (const list of lists) {
    bytes.set(list, at);
    at += padded(list.length);
  }
  return bytesToBase64(deflateSync(bytes));
}

export function unpackPage(packed: string): PageData {
  // Its own buffer, for the lists to be read in place.
  const { buffer } = inflateSync(base64ToBytes(packed)!).slice();
  const length = new DataView(buffer).getUint32(0, true);
  const first = padded(4 + length);
  const json = new TextDecoder().decode(new Uint8Array(buffer, 4, length));
  return JSON.parse(json, (_name, value: unknown) => {
    if (typeof value !== 'object' || value === null || !('$' in value)) return value;
    const { $: kind, at, of } = value as ListPlace;
    return new ARRAYS[kind](buffer, first + at, of);
  }) as PageData;
}
