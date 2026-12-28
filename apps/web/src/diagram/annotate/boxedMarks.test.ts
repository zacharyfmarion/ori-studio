import { describe, expect, it } from 'vitest';
import { ZOOM_FRAME_ID } from '../zoom/zoomModel';
import { boxLeaves } from './boxedMarks';

describe('what a box leaves selected', () => {
  it('is what it touches, in place of what was selected', () => {
    expect(boxLeaves(['a', 'b'], ['c'], false)).toEqual(['c']);
    expect(boxLeaves(['a', 'b'], [], false)).toEqual([]);
  });

  it('is both, each once, where it adds', () => {
    expect(boxLeaves(['a', 'b'], ['b', 'c'], true)).toEqual(['a', 'b', 'c']);
  });

  it('is the same selection where it adds nothing', () => {
    const selected = ['a', 'b'];
    expect(boxLeaves(selected, [], true)).toBe(selected);
  });

  it('is never an enlarged step’s frame among marks', () => {
    expect(boxLeaves([ZOOM_FRAME_ID], ['a'], true)).toEqual(['a']);
    expect(boxLeaves([ZOOM_FRAME_ID], [], true)).toEqual([ZOOM_FRAME_ID]);
  });
});
