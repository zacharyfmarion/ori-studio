import { vi } from 'vitest';

export interface TestDevice {
  readonly pointer: 'coarse' | 'fine';
  readonly width: number;
  readonly height: number;
}

export const PHONE: TestDevice = { pointer: 'coarse', width: 390, height: 844 };
export const TABLET: TestDevice = { pointer: 'coarse', width: 768, height: 1024 };

/** A media query of a pointer and limits on the window's size, answered for `device`. */
function answer(query: string, { pointer, width, height }: TestDevice): boolean {
  return query.split(',').some((clause) => {
    const terms = [...clause.matchAll(/\(([a-z-]+):\s*([^)]+)\)/g)];
    return (
      terms.length > 0 &&
      terms.every(([, feature, value]) => {
        if (feature === 'pointer') return value === pointer;
        const [, bound, side] = /^(min|max)-(width|height)$/.exec(feature) ?? [];
        if (!bound) return false;
        const size = side === 'width' ? width : height;
        return bound === 'min' ? size >= parseFloat(value) : size <= parseFloat(value);
      })
    );
  });
}

/**
 * What the media queries answer from now on, until `vi.unstubAllGlobals()`.
 * Answers with what turns it into another device, inside an `act`.
 */
export function stubDevice(first: TestDevice): (next: TestDevice) => void {
  let device = first;
  const listeners = new Set<() => void>();
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    get matches() {
      return answer(media, device);
    },
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  }));
  return (next) => {
    device = next;
    for (const listener of [...listeners]) listener();
  };
}
