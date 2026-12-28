// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EDGE_SCROLL_BAND_PX,
  EDGE_SCROLL_SPEED_PX_PER_MS,
  edgeScrollSpeed,
  startEdgeScroll,
} from './edgeScroll';

describe('edgeScrollSpeed', () => {
  it('scrolls nowhere between the bands, and faster the deeper the pointer is in one', () => {
    expect(edgeScrollSpeed(500, 0, 1000)).toBe(0);
    expect(edgeScrollSpeed(EDGE_SCROLL_BAND_PX + 1, 0, 1000)).toBe(0);
    expect(edgeScrollSpeed(EDGE_SCROLL_BAND_PX / 2, 0, 1000)).toBeCloseTo(-0.5);
    expect(edgeScrollSpeed(1000 - EDGE_SCROLL_BAND_PX / 4, 0, 1000)).toBeCloseTo(0.75);
  });

  it('scrolls at full speed at and past an edge', () => {
    expect(edgeScrollSpeed(0, 0, 1000)).toBe(-1);
    expect(edgeScrollSpeed(-300, 0, 1000)).toBe(-1);
    expect(edgeScrollSpeed(1000, 0, 1000)).toBe(1);
    expect(edgeScrollSpeed(1400, 0, 1000)).toBe(1);
  });

  it('keeps a short box’s bands to a quarter of its height', () => {
    // 100px tall: bands of 25px, so its middle half never scrolls.
    expect(edgeScrollSpeed(30, 0, 100)).toBe(0);
    expect(edgeScrollSpeed(70, 0, 100)).toBe(0);
    expect(edgeScrollSpeed(80, 0, 100)).toBeCloseTo(0.2);
  });

  it('never scrolls a box with no height', () => {
    expect(edgeScrollSpeed(0, 0, 0)).toBe(0);
  });
});

describe('startEdgeScroll', () => {
  let scroller: HTMLDivElement;
  let pointer = 500;

  beforeEach(() => {
    vi.useFakeTimers();
    scroller = document.createElement('div');
    scroller.getBoundingClientRect = () => ({ top: 0, bottom: 1000, height: 1000 }) as DOMRect;
    document.body.append(scroller);
    pointer = 500;
  });

  afterEach(() => {
    scroller.remove();
    vi.useRealTimers();
  });

  it('scrolls down with the pointer past the bottom edge, at most 0.6px a millisecond, until stopped', () => {
    const scrolled = vi.fn();
    pointer = 1200;
    const stop = startEdgeScroll(scroller, () => pointer, scrolled);
    vi.advanceTimersByTime(500);
    expect(scroller.scrollTop).toBeGreaterThan(0);
    expect(scroller.scrollTop).toBeLessThanOrEqual(500 * EDGE_SCROLL_SPEED_PX_PER_MS);
    // Each frame that moved the box says so, for what the pointer is over to be read again.
    expect(scrolled).toHaveBeenCalled();

    stop();
    const stopped = scroller.scrollTop;
    vi.advanceTimersByTime(500);
    expect(scroller.scrollTop).toBe(stopped);
  });

  it('scrolls up at the top edge, and not at all with the pointer between the bands', () => {
    scroller.scrollTop = 400;
    const stop = startEdgeScroll(
      scroller,
      () => pointer,
      () => {}
    );
    vi.advanceTimersByTime(300);
    expect(scroller.scrollTop).toBe(400);

    pointer = 5;
    vi.advanceTimersByTime(300);
    expect(scroller.scrollTop).toBeLessThan(400);
    stop();
  });

  it('follows the pointer as it moves into a band and out again', () => {
    const scrolled = vi.fn();
    const stop = startEdgeScroll(scroller, () => pointer, scrolled);
    pointer = 990;
    vi.advanceTimersByTime(200);
    const moved = scroller.scrollTop;
    expect(moved).toBeGreaterThan(0);

    pointer = 500;
    scrolled.mockClear();
    vi.advanceTimersByTime(200);
    expect(scroller.scrollTop).toBe(moved);
    expect(scrolled).not.toHaveBeenCalled();
    stop();
  });

  it('carries a slow scroll’s fractions of a pixel until they make a whole one', () => {
    // Just inside the band: a fraction of a pixel a frame, which a box of whole pixels would drop.
    pointer = 1000 - EDGE_SCROLL_BAND_PX + 1;
    const stop = startEdgeScroll(
      scroller,
      () => pointer,
      () => {}
    );
    vi.advanceTimersByTime(1000);
    expect(scroller.scrollTop).toBeGreaterThan(0);
    expect(Number.isInteger(scroller.scrollTop)).toBe(true);
    stop();
  });
});
