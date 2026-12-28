import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIGHT_DISC_SIZE } from '../../lib/paper/paperLightDisc';
import { DEFAULT_PAPER_STYLE, type PaperLight, type PaperStyle } from '../../lib/paper/paperStyle';
import { byRole } from '../../test/roleQueries';
import { PaperLightDisc } from './PaperLightDisc';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;
const onAdjust = vi.fn<(light: PaperLight) => void>();
const onSet = vi.fn<(light: PaperLight) => void>();
const onCommit = vi.fn();

function render(
  light: Partial<PaperLight> = {},
  props: { paper?: PaperStyle; disabled?: boolean } = {}
) {
  act(() =>
    root.render(
      <PaperLightDisc
        light={{ ...DEFAULT_PAPER_STYLE.light, ...light }}
        onAdjust={onAdjust}
        onSet={onSet}
        onCommit={onCommit}
        {...props}
      />
    )
  );
}

const disc = () => byRole(host, 'button', /^Light direction/u) as HTMLButtonElement;

/** A pointer event jsdom will carry: it has no `PointerEvent` of its own. */
function pointer(type: string, x: number, y: number) {
  const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
  Object.defineProperty(event, 'pointerId', { value: 7 });
  act(() => {
    disc().dispatchEvent(event);
  });
}

/** jsdom lays nothing out, so the disc has to be told where it is, and how big. */
function place(size = LIGHT_DISC_SIZE) {
  disc().getBoundingClientRect = () => new DOMRect(200, 100, size, size);
  return { cx: 200 + size / 2, cy: 100 + size / 2 };
}

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

describe('the light disc', () => {
  it('says both angles in its name, and has its highlight where the light is', () => {
    render({ azimuth: 90, elevation: 45 });
    expect(disc().getAttribute('aria-label')).toBe('Light direction: azimuth 90°, elevation 45°');
    // Half the elevation is half way out from the centre, due east of it.
    const at = (axis: string) =>
      Number.parseFloat(disc().style.getPropertyValue(`--light-${axis}`));
    expect(at('x')).toBeCloseTo(((52 + 23) / LIGHT_DISC_SIZE) * 100, 6);
    expect(at('y')).toBeCloseTo(50, 6);
  });

  it('is one gesture: a change for each move, and an end to it', () => {
    render();
    const { cx, cy } = place();
    // The press is the first of them: the light goes where the disc was pressed.
    pointer('pointerdown', cx, cy);
    pointer('pointermove', cx + 23, cy);
    pointer('pointermove', cx, cy - 46);
    const [pressed, east, north] = onAdjust.mock.calls.map(([light]) => light);
    expect(pressed!.elevation).toBeCloseTo(90, 6);
    expect(east).toMatchObject({ azimuth: 90, elevation: 45 });
    expect(north).toMatchObject({ azimuth: 0, elevation: 0 });
    expect(onSet).not.toHaveBeenCalled();
    expect(onCommit).not.toHaveBeenCalled();
    pointer('pointerup', cx, cy - 46);
    expect(onCommit).toHaveBeenCalledTimes(1);
    pointer('pointermove', cx + 23, cy);
    expect(onAdjust).toHaveBeenCalledTimes(3);
  });

  it('aims the same at any size', () => {
    render();
    const { cx, cy } = place(LIGHT_DISC_SIZE * 1.5);
    pointer('pointerdown', cx + 23 * 1.5, cy);
    expect(onAdjust.mock.calls[0]![0]).toMatchObject({ azimuth: 90, elevation: 45 });
  });

  it('ignores a move that is not part of a press', () => {
    render();
    const { cx, cy } = place();
    pointer('pointermove', cx + 20, cy);
    expect(onAdjust).not.toHaveBeenCalled();
  });

  it('steps the light by arrow key, each press a change of its own', () => {
    render({ azimuth: 2, elevation: 88 });
    for (const key of ['ArrowLeft', 'ArrowUp', 'ArrowDown', 'Enter']) {
      act(() => {
        disc().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      });
    }
    const angles = onSet.mock.calls.map(([{ azimuth, elevation }]) => [azimuth, elevation]);
    expect(angles).toEqual([
      [357, 88],
      [2, 90],
      [2, 83],
    ]);
    expect(onAdjust).not.toHaveBeenCalled();
  });

  it('is a ball of the paper, flat while the light is off', () => {
    const colors = () => ['--lit', '--dim'].map((name) => disc().style.getPropertyValue(name));
    render();
    expect(disc().hasAttribute('data-paper')).toBe(false);
    render({ enabled: true }, { paper: DEFAULT_PAPER_STYLE });
    expect(disc().hasAttribute('data-paper')).toBe(true);
    expect(new Set(colors()).size).toBe(2);
    render({ enabled: false }, { paper: DEFAULT_PAPER_STYLE });
    expect(new Set(colors()).size).toBe(1);
  });

  it('can be out of use', () => {
    render({}, { disabled: true });
    const { cx, cy } = place();
    pointer('pointerdown', cx, cy);
    expect(disc().disabled).toBe(true);
    expect(onAdjust).not.toHaveBeenCalled();
  });
});
