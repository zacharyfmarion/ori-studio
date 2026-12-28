import { describe, expect, it } from 'vitest';
import { thickFlapOpens } from '../video/foldMovingPaper.testSupport';
import { foldMovingPaperBuffers } from './foldEngineMotionWire';

/** Every list in a value, however deep. */
function listsIn(value: unknown): ArrayBufferView[] {
  if (ArrayBuffer.isView(value)) return [value];
  return value && typeof value === 'object' ? Object.values(value).flatMap(listsIn) : [];
}

describe('a moving paper on its way between threads', () => {
  it('takes all of its lists along, whatever orders it has', () => {
    const paper = thickFlapOpens();
    expect(paper.moving).toHaveLength(2);
    const buffers = foldMovingPaperBuffers(paper);
    expect(new Set(buffers)).toEqual(new Set(listsIn(paper).map((list) => list.buffer)));
    expect(new Set(buffers).size).toBe(buffers.length);
  });
});
