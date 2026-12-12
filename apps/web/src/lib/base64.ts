/**
 * Bytes as base64: for `data:` URLs of SVG pages, captured bitmaps and fonts,
 * and the simulator's shapes in a file (`simulator/simulatorShape.ts`).
 */
export function bytesToBase64(bytes: Uint8Array): string {
  // Modern engines encode directly, avoiding a large intermediate character array.
  const native = bytes as Uint8Array & { toBase64?: () => string };
  if (native.toBase64) return native.toBase64();
  let binary = '';
  // In chunks: spreading a 2 MB array into one call overflows the argument limit.
  for (let at = 0; at < bytes.length; at += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(binary);
}

/**
 * Base64 back to bytes; null for text that is not base64. As lenient as
 * `atob`, which skips white space and needs no padding: a format with one
 * spelling checks its text before this.
 */
export function base64ToBytes(text: string): Uint8Array | null {
  let binary: string;
  try {
    binary = atob(text);
  } catch {
    return null;
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}
