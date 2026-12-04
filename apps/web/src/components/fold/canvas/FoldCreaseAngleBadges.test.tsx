import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FoldCreasePatternLines } from '../../../fold/canvas/foldCreasePatternLines';
import { useWorkspaceStore } from '../../../store/workspaceStore';
import { FoldCreaseAngleBadges } from './FoldCreaseAngleBadges';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A long valley standing at 90° and a mountain folded flat, in sheet units. */
const LINES: FoldCreasePatternLines = {
  creases: [
    { a: { x: 0.5, y: 0 }, b: { x: 0.5, y: 1 }, color: 'Blue2', fold_magnitude: 90 * 10_000_000 },
    { a: { x: 0, y: 0 }, b: { x: 1, y: 1 }, color: 'Red1' },
  ],
  instruction: [],
};

/** The pane's camera: a sheet unit is 200 CSS px, y down. */
const VIEW = { origin: [0, 200] as const, ex: [200, 0] as const, ey: [0, -200] as const };

describe('the crease-pattern pane’s fold-angle badges', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const badges = () => [...host.querySelectorAll<HTMLElement>('[data-fold-angle-badge]')];

  it('badges a crease standing short of flat with its signed angle at its middle on screen', () => {
    act(() => root.render(<FoldCreaseAngleBadges lines={LINES} view={VIEW} />));
    expect(badges().map((badge) => badge.textContent)).toEqual(['90°']);
    expect(badges()[0]!.style.transform).toContain('translate(100px, 100px)');
  });

  it('follows Edit’s switch for the badges, and draws nothing for a pattern folded flat', () => {
    useWorkspaceStore.setState((state) => ({
      oristudioCpViewport: { ...state.oristudioCpViewport, foldAngleLabelsVisible: false },
    }));
    act(() => root.render(<FoldCreaseAngleBadges lines={LINES} view={VIEW} />));
    expect(badges()).toHaveLength(0);
    useWorkspaceStore.setState((state) => ({
      oristudioCpViewport: { ...state.oristudioCpViewport, foldAngleLabelsVisible: true },
    }));
    act(() =>
      root.render(
        <FoldCreaseAngleBadges
          lines={{ creases: [LINES.creases[1]!], instruction: [] }}
          view={VIEW}
        />
      )
    );
    expect(host.querySelector('[data-fold-angle-badges]')).toBeNull();
  });
});
