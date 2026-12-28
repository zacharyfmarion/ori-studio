import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { foldCubeLift } from '../../../fold/canvas/placed/useFoldCubeLift';
import { FoldViewCubeCorner } from './FoldViewCubeCorner';

/**
 * The folded pane's view cube clears the viewport toolbar
 * (`FoldViewCubeCorner`, `useFoldCubeLift`): at an ordinary desktop width the
 * bar, centred under both panes, reaches the folded pane's bottom-left
 * corner, and a press on the cube's lower part landed on the bar's zoom-out
 * button. The rects are the ones measured in the browser at 1024 × 700.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const rect = (left: number, top: number, right: number, bottom: number) => ({
  left,
  top,
  right,
  bottom,
});
/** The folded pane at 1024 × 700, and the cube where its bottom-left placement puts it, unlifted. */
const PANE = rect(225, 60, 633, 700);
const CUBE = rect(255, 604, 317, 666);
/** The viewport toolbar at 1024 × 700, and at 1440 × 900, where it starts right of the cube. */
const BAR_NARROW = rect(292, 650, 677, 688);
const BAR_WIDE = rect(520, 850, 905, 888);

describe('foldCubeLift: how far the cube moves up clear of what covers the pane’s bottom', () => {
  it('lifts the cube above a toolbar that reaches its corner', () => {
    expect(foldCubeLift(PANE, CUBE, BAR_NARROW)).toBe(50);
  });

  it('counts a turned cube’s overhang, and leaves a cube that nothing covers where it is', () => {
    // 15 px right of the cube's box, the bar is under its turned silhouette (≈ 23 px overhang).
    expect(foldCubeLift(PANE, CUBE, rect(332, 650, 700, 688))).toBe(50);
    expect(foldCubeLift(rect(225, 60, 633, 900), rect(255, 804, 317, 866), BAR_WIDE)).toBe(0);
    expect(foldCubeLift(PANE, CUBE, null)).toBe(0);
  });
});

describe('FoldViewCubeCorner', () => {
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
    vi.restoreAllMocks();
  });

  it('raises the cube’s box clear of the Fold canvas’s toolbar, in the pane it is placed in', () => {
    const rects = new Map<string, ReturnType<typeof rect>>([
      ['pane', PANE],
      ['cube', CUBE],
      ['bar', BAR_NARROW],
    ]);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      const box = rects.get(this.dataset.box ?? '') ?? rect(0, 0, 0, 0);
      return {
        ...box,
        x: box.left,
        y: box.top,
        width: box.right - box.left,
        height: box.bottom - box.top,
        toJSON: () => ({}),
      } as DOMRect;
    });
    act(() =>
      root?.render(
        <div data-fold-canvas="">
          <div data-box="pane">
            <FoldViewCubeCorner>
              <div data-box="cube" />
            </FoldViewCubeCorner>
          </div>
          <div data-viewport-toolbar="" data-box="bar" />
        </div>
      )
    );
    const corner = host!.querySelector<HTMLElement>('[data-fold-cube-corner]')!;
    expect(corner.style.bottom).toBe('50px');
  });
});
