/** Pictures that open at once, or not at all, for the tests of what draws them: jsdom opens none. */
import { vi } from 'vitest';

export interface HandPictures {
  /** What was opened, as the address of each. */
  readonly opened: readonly string[];
  /** The size of each that was made. */
  readonly sizes: readonly (readonly [number, number])[];
  /** Where on its canvas each was drawn: from the left, from the top, how wide and how tall. */
  readonly drawn: readonly (readonly number[])[];
  /** How many of those were let go. */
  readonly closed: number;
  /** From now on none can be opened. */
  fail: () => void;
  /** Has everything that was asked for made. */
  settle: () => Promise<void>;
}

export function picturesByHand(): HandPictures {
  const opened: string[] = [];
  const sizes: (readonly [number, number])[] = [];
  const drawn: number[][] = [];
  let closed = 0;
  let fails = false;
  vi.stubGlobal(
    'Image',
    class {
      src = '';
      decode() {
        opened.push(this.src);
        return fails ? Promise.reject(new Error('It cannot be opened')) : Promise.resolve();
      }
    }
  );
  const { createElement } = document;
  vi.spyOn(document, 'createElement').mockImplementation((tag: string) =>
    tag === 'canvas'
      ? ({
          width: 0,
          height: 0,
          getContext: () => ({
            drawImage: (_: unknown, ...where: number[]) => void drawn.push(where),
          }),
        } as never)
      : createElement.call(document, tag)
  );
  vi.stubGlobal('createImageBitmap', async ({ width, height }: HTMLCanvasElement) => {
    sizes.push([width, height]);
    return { width, height, close: () => (closed += 1) };
  });
  return {
    opened,
    sizes,
    drawn,
    get closed() {
      return closed;
    },
    fail: () => {
      fails = true;
    },
    settle: async () => {
      for (let turn = 0; turn < 30; turn += 1) await Promise.resolve();
    },
  };
}
