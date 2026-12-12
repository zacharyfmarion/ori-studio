import { expect, it, vi } from 'vitest';
import { base64ToBytes, bytesToBase64 } from './base64';
it('uses native byte encoding when available and retains the identical chunked fallback', () => {
  const bytes = new Uint8Array(100_000).map((_, i) => i % 256);
  const expected = Buffer.from(bytes).toString('base64');
  Object.defineProperty(bytes, 'toBase64', { value: undefined, configurable: true });
  expect(bytesToBase64(bytes)).toBe(expected);
  const native = vi.fn(() => expected);
  Object.defineProperty(bytes, 'toBase64', { value: native, configurable: true });
  expect(bytesToBase64(bytes)).toBe(expected);
  expect(native).toHaveBeenCalledOnce();
});

it('decodes what it encodes, every byte value, and refuses text that is not base64', () => {
  const bytes = new Uint8Array(70_000).map((_, i) => (i * 7) % 256);
  expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
  expect(base64ToBytes('')).toEqual(new Uint8Array(0));
  // As lenient as `atob`: unpadded and spaced text reads.
  expect(base64ToBytes('AAAAPw')).toEqual(Uint8Array.from([0, 0, 0, 0x3f]));
  expect(base64ToBytes('AAAA Pw==')).toEqual(Uint8Array.from([0, 0, 0, 0x3f]));
  expect(base64ToBytes('not base64!')).toBeNull();
  expect(base64ToBytes('AAAAA')).toBeNull();
});
