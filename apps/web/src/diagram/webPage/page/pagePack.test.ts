import { describe, expect, it } from 'vitest';
import { pageDataOf } from './diagramPage.testSupport';
import type { PageData } from './pageData';
import { packPage, unpackPage } from './pagePack';

const withExtra = (extra: unknown) => ({ ...pageDataOf(), extra }) as PageData;
const extraOf = (data: PageData) =>
  (unpackPage(packPage(data)) as PageData & { extra: unknown }).extra;

describe('a page’s data in its file', () => {
  it('comes out as it went in', () => {
    const data = pageDataOf({ cover: { ...pageDataOf().cover, title: '折り鶴 ✂ “crane”' } });
    expect(unpackPage(packPage(data))).toEqual(data);
  });

  it('has each kind of list as it was, wherever in its memory that began', () => {
    const lists = [
      Float32Array.of(0.1, -2.5),
      Float64Array.of(Math.PI),
      Int32Array.of(-7, 8),
      Uint32Array.of(4_000_000_000),
      Uint16Array.of(1, 2, 65_535),
      Uint8Array.of(255),
      new Float32Array(0),
      new Float32Array([9, 1, 2, 9]).subarray(1, 3),
    ];
    expect(extraOf(withExtra(lists))).toEqual(lists);
  });

  it('holds a list that several steps have only once', () => {
    const list = Float32Array.from({ length: 2000 }, () => Math.random());
    const once = packPage(withExtra([list])).length;
    const often = packPage(withExtra([list, list, list])).length;
    expect(often - once).toBeLessThan(once / 20);
  });

  it('is the same file each time', () => {
    expect(packPage(pageDataOf())).toBe(packPage(pageDataOf()));
  });

  it('does not take a list that it could not give back', () => {
    expect(() => packPage(withExtra(new BigInt64Array(1)))).toThrow('BigInt64Array');
  });
});
