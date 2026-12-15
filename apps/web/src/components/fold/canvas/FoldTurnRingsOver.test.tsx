import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../i18n';
import { dropFoldTurn, foldTurnPending } from '../../../fold/tools/rotate/foldTurnPending';
import { focusStore, NOTHING_DRAWN } from '../../paper/TurnRings.testSupport';
import { FoldTurnRingsOver } from './FoldTurnRingsOver';

/**
 * Fold's rings over the folded pane show the pending turn's angles in their
 * pill (`foldTurnPending`), as they did before the rings moved out of Fold
 * and took the turn as a prop (`implementation-plans/pose-floor-rotation.md`,
 * section 3).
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
  dropFoldTurn();
});

const pill = () => document.querySelector('[data-fold-ring-pill]');

describe('FoldTurnRingsOver', () => {
  it('names the ring in focus with its angle in the pending turn, and follows the turn as it changes', () => {
    foldTurnPending().setState({ turn: { frontBack: 0, leftRight: -20, spin: 0 } });
    const focus = focusStore();
    act(() =>
      root?.render(<FoldTurnRingsOver binding={NOTHING_DRAWN} focus={focus} inkKey="light" />)
    );
    act(() => focus.set({ ring: 'leftRight', dragging: true, x: 10, y: 10 }));
    expect(pill()?.textContent).toBe('Tilt left/right -20°');
    // On the pane's ground, in the theme's ring colours: the near canvas and the pill alike.
    expect(pill()?.getAttribute('data-ground')).toBe('pane');
    expect(
      document.querySelector('canvas[data-fold-rings="near"]')?.getAttribute('data-ground')
    ).toBe('pane');
    // A ring dragged on: the pending turn changes, and the pill with it.
    act(() => foldTurnPending().setState((state) => ({ turn: { ...state.turn, leftRight: -21 } })));
    expect(pill()?.textContent).toBe('Tilt left/right -21°');
    // Nothing pending: every angle back to 0.
    act(() => dropFoldTurn());
    expect(pill()?.textContent).toBe('Tilt left/right 0°');
  });
});
