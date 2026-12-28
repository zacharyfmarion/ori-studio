import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { TURN_NONE, type Turn3d } from '../../paper3d/turn/turnGimbal';
import type { PaperGround } from './paperGround';
import { TurnRingsOver } from './TurnRings';
import { focusStore, NOTHING_DRAWN } from './TurnRings.testSupport';

/**
 * The pill beside the pointer names the ring in focus with its angle in the
 * turn its host passes (`TurnRingsOver`'s `turn`): Fold's pending turn
 * (`FoldTurnRingsOver`), or Pose's. To a tenth of a degree, and never −0.
 * It is ringed in its ring's ink on the ground the rings are laid on.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  // jsdom has no 2D canvas; the rings' canvases are not what this reads.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  vi.restoreAllMocks();
});

const pill = () => document.querySelector('[data-fold-ring-pill]');

describe('the rings’ pill', () => {
  it('names the ring in focus with its angle in the turn the host passes', () => {
    const focus = focusStore();
    const render = (turn: Turn3d) =>
      act(() =>
        root?.render(
          <TurnRingsOver binding={NOTHING_DRAWN} focus={focus} inkKey="light" turn={turn} />
        )
      );
    render({ frontBack: -0.04, leftRight: -20, spin: 35.04 });
    expect(pill()).toBeNull();
    act(() => focus.set({ ring: 'spin', dragging: false, x: 10, y: 10 }));
    expect(pill()?.textContent).toBe('Spin 35°');
    expect(pill()?.getAttribute('data-ring')).toBe('spin');
    act(() => focus.set({ ring: 'leftRight', dragging: true, x: 10, y: 10 }));
    expect(pill()?.textContent).toBe('Tilt left/right -20°');
    // A new turn from the host: the pill says it.
    render({ frontBack: -0.04, leftRight: 12.36, spin: 35.04 });
    expect(pill()?.textContent).toBe('Tilt left/right 12.4°');
    act(() => focus.set({ ring: 'frontBack', dragging: false, x: 10, y: 10 }));
    expect(pill()?.textContent).toBe('Tilt front/back 0°');
    act(() => focus.leave());
    expect(pill()).toBeNull();
  });

  it('carries the ground the rings are laid on, as their near canvas does: the pane’s unless told', () => {
    const focus = focusStore();
    const render = (ground?: PaperGround) =>
      act(() =>
        root?.render(
          <TurnRingsOver
            binding={NOTHING_DRAWN}
            focus={focus}
            inkKey="light"
            ground={ground}
            turn={TURN_NONE}
          />
        )
      );
    const near = () => document.querySelector('canvas[data-fold-rings="near"]');
    render();
    act(() => focus.set({ ring: 'spin', dragging: false, x: 10, y: 10 }));
    expect(pill()?.getAttribute('data-ground')).toBe('pane');
    expect(near()?.getAttribute('data-ground')).toBe('pane');
    // On Pose's stage: the pill's ring, like the ring itself, in the stage's ink.
    render('stage');
    expect(pill()?.getAttribute('data-ground')).toBe('stage');
    expect(near()?.getAttribute('data-ground')).toBe('stage');
  });
});
