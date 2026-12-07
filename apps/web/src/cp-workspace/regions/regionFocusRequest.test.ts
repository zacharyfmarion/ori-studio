import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  requestCpRegionFocus,
  subscribeCpRegionFocus,
  takeCpRegionFocus,
} from './regionFocusRequest';

const box = { minX: 0, minY: 0, maxX: 10, maxY: 10 };

afterEach(() => {
  takeCpRegionFocus();
});

describe('regionFocusRequest', () => {
  it('jumps by default and fits only when asked', () => {
    requestCpRegionFocus(box);
    expect(takeCpRegionFocus()).toEqual({ bounds: box, fit: false });
    requestCpRegionFocus(box, { fit: true });
    expect(takeCpRegionFocus()).toEqual({ bounds: box, fit: true });
  });

  it('keeps only the newest request, and taking it clears it', () => {
    requestCpRegionFocus(box);
    const later = { minX: 5, minY: 5, maxX: 6, maxY: 6 };
    requestCpRegionFocus(later, { fit: true });
    expect(takeCpRegionFocus()).toEqual({ bounds: later, fit: true });
    expect(takeCpRegionFocus()).toBeNull();
  });

  it('copies the bounds and tells a mounted canvas to draw', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeCpRegionFocus(listener);
    const bounds = { ...box };
    requestCpRegionFocus(bounds, { fit: true });
    bounds.maxX = 99;
    expect(listener).toHaveBeenCalledTimes(1);
    expect(takeCpRegionFocus()?.bounds.maxX).toBe(10);
    unsubscribe();
  });
});
