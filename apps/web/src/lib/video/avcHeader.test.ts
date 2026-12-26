import { describe, expect, it } from 'vitest';
import { sayLimitedRange, withoutDoubledBytes } from './avcHeader';

const bytes = (hex: string) =>
  Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
const hex = (header: Uint8Array) =>
  [...header].map((byte) => byte.toString(16).padStart(2, '0')).join('');

describe('sayLimitedRange', () => {
  // As macOS 26.6's system web view writes them for limited pictures.
  it.each([
    [
      'High, 1080 × 1080',
      '01640020ffe1001127640020ac5650110089e5966e0404040401000428ee3cb0fdf8f800',
      '01640020ffe1001127640020ac5650110089e5966a0404040401000428ee3cb0fdf8f800',
    ],
    [
      'High, 1920 × 1080',
      '01640028ffe1001127640028ac56501e0089f966e04040404001000428ee3cb0fdf8f800',
      '01640028ffe1001127640028ac56501e0089f966a04040404001000428ee3cb0fdf8f800',
    ],
    [
      'Main, 1080 × 1920',
      '014d0028ffe10010274d0028ab28088078f2f3702020202001000428ee3c80',
      '014d0028ffe10010274d0028ab28088078f2f3502020202001000428ee3c80',
    ],
    [
      'Baseline, 1080 × 1080',
      '01420020ffe1001027420020ab28088044f2cb370202020201000428ce3c80',
      '01420020ffe1001027420020ab28088044f2cb350202020201000428ce3c80',
    ],
  ])('corrects the one bit macOS’s web view gets wrong: %s', (_name, written, right) => {
    expect(hex(sayLimitedRange(bytes(written)))).toBe(right);
  });

  // x264 can be told to write either, and says more before the bit and after it.
  it.each([
    [
      'High, 1080 × 1080',
      '01640020ffe1001f67640020acd940440227965c05b808680a000003000200000300781e30632c01000668ebe3cb22c0fdf8f800',
      '01640020ffe1001f67640020acd940440227965c05a808680a000003000200000300781e30632c01000668ebe3cb22c0fdf8f800',
    ],
    [
      'Main, 1920 × 1080',
      '014d4028ffe1001e674d4028eca03c0113f2e02dc0434050000003001000000303c0f183196001000568ebe3cb20',
      '014d4028ffe1001e674d4028eca03c0113f2e02d40434050000003001000000303c0f183196001000568ebe3cb20',
    ],
    [
      'pixels that are not square, with a guard byte in their shape',
      '01640028ffe1002367640028acd940780227e5ffc1000003005b808680a0000003002000000781e30632c001000668ebe3cb22c0fdf8f800',
      '01640028ffe1002367640028acd940780227e5ffc1000003005a808680a0000003002000000781e30632c001000668ebe3cb22c0fdf8f800',
    ],
    [
      'overscan',
      '01640028ffe1001f67640028acd940780227e5c06dc0434050000003001000000303c0f183196001000668ebe3cb22c0fdf8f800',
      '01640028ffe1001f67640028acd940780227e5c06d40434050000003001000000303c0f183196001000668ebe3cb22c0fdf8f800',
    ],
  ])(
    'turns another encoder’s full-range header into its limited one: %s',
    (_name, full, limited) => {
      expect(hex(sayLimitedRange(bytes(full)))).toBe(limited);
    }
  );

  it.each([
    [
      'Chrome, which says limited',
      '01640020ffe1001127640020ac5650110089e5966a021a020401000428ee3cb0fdf8f800',
    ],
    ['Chrome, Main', '014d0028ffe10010274d0028ab28088078f2f35010d0102001000428ee3c80'],
    [
      'Firefox, which says nothing',
      '01640020ffe1000c27640020ac5650110089e59501000428ee3cb0fdf8f800',
    ],
    ['Firefox, Baseline', '01420020ffe1000c27420020ab28088044f2ca8001000428ce3c80'],
  ])('leaves a header alone that is right already: %s', (_name, header) => {
    expect(hex(sayLimitedRange(bytes(header)))).toBe(header);
  });

  it('refuses a header that is cut short', () => {
    expect(() => sayLimitedRange(bytes('01640020ffe1000527640020ac'))).toThrow(RangeError);
  });
});

describe('withoutDoubledBytes', () => {
  const RIGHT = '01640020ffe1000c27640020ac5650110089e59501000428ee3cb0fdf8f800';

  it('writes once what some Firefox encoders write twice', () => {
    const doubled = '01640020ffe1000d2727640020ac5650110089e5950100052828ee3cb0fdf8f800';
    expect(hex(withoutDoubledBytes(bytes(doubled)))).toBe(RIGHT);
  });

  it('leaves a header alone that is right already', () => {
    expect(hex(withoutDoubledBytes(bytes(RIGHT)))).toBe(RIGHT);
  });
});
