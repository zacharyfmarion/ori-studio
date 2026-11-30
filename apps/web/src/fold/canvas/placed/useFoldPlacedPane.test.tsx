import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PaperScene } from '../../../lib/paper/paperScene';
import { DEFAULT_PAPER_STYLE } from '../../../lib/paper/paperStyle';
import type { FoldPlacedScene, FoldStateSummary } from '../../engine/foldEngineWire';
import type { FoldStateView } from '../useFoldStateView';
import { foldOrbitOf, resetFoldOrbits, setFoldOrbit } from './foldOrbitStore';
import { foldViewVerbs } from './foldViewVerbs';
import { useFoldPlacedPane, type FoldPlacedPane } from './useFoldPlacedPane';

/**
 * The folded pane's 3D side as the canvas mounts it (`useFoldPlacedPane`):
 * which layer draws, what the flat painter draws across the switch, the
 * cube's rule (wide panes, 3D states), the view verbs, the orbit store and
 * the orbit mode. The worker's runtime and the mesh are stand-ins; their
 * arithmetic is tested beside them.
 */

vi.mock('../../session/useFoldSession', () => ({
  useFoldSessionState: (select: (snapshot: { sequence: null; nodes: Map<string, never> }) => unknown) =>
    select({ sequence: null, nodes: new Map<string, never>() }),
}));
const kernel = { scale: 400, linear: [1, 0, 0, 0, -1, 0, 0, 0, 1], offset: [-200, 200, 0] };
vi.mock('./foldPlacedMesh', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./foldPlacedMesh')>()),
  foldPlacedMesh: () => ({ mesh: { radius: 260 }, kind: 'material', kernel, centroid: [0, 0, 60] }),
}));
// The book's right half stood up: its hinge along y, its face that was up now facing the half that stayed.
vi.mock('./foldPlacedViews', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./foldPlacedViews')>()),
  foldRaisedHinge: () => ({ axis: [0, 1, 0], seen: [-1, 0, 0] }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

beforeEach(() => {
  // Reduced motion: every tween lands at once, so the test reads where it lands.
  window.matchMedia = ((query: string) => ({ matches: query.includes('reduce'), addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  resetFoldOrbits();
});

const summary = (spatial: boolean): FoldStateSummary =>
  ({
    step: 1,
    faces: 2,
    pairs: 0,
    creases: { border: 4, mountain: 0, valley: 1, flat: 0 },
    view: { flipped: false, rotation: 0 },
    residual: 0,
    sheet: [[0, 0], [1, 0], [1, 1], [0, 1]],
    ...(spatial ? { spatial: true } : {}),
  }) as FoldStateSummary;
const placedScene = { view_transform: [1, 0, 0, 0, 1, 0], spatial: { render: {}, face_ids: [], edge_ids: [], aux_lines: { faces: [], points: [] }, aux_marks: [], model_to_kernel: [] } } as unknown as FoldPlacedScene;
const flatPaper = { faces: [] } as unknown as PaperScene;
const lastFlat = { faces: ['the sheet'] } as unknown as PaperScene;

function view(cursor: string | null, state: 'flat' | '3d'): FoldStateView {
  const is3d = state === '3d';
  return {
    cursorId: cursor,
    summary: summary(is3d),
    since: 0,
    imported: false,
    scene: null,
    landmarks: null,
    marks: [],
    markPoints: [],
    index: null,
    placed: is3d,
    placedScene: is3d ? placedScene : null,
    flatShown: !is3d,
    placedShown: is3d,
    shown: { cursor, preview: null, report: null },
  };
}

function render(initial: { view: FoldStateView; flat: PaperScene | null; phone?: boolean }) {
  const result: { current: FoldPlacedPane | null } = { current: null };
  function Probe(props: { view: FoldStateView; flat: PaperScene | null; phone?: boolean }) {
    const pane = useFoldPlacedPane({ view: props.view, sequenceId: 'fold-test', style: DEFAULT_PAPER_STYLE, flatScene: props.flat, phone: props.phone ?? false });
    useLayoutEffect(() => {
      result.current = pane;
    });
    return null;
  }
  const rerender = (props: { view: FoldStateView; flat: PaperScene | null; phone?: boolean }) => act(() => root?.render(<Probe {...props} />));
  rerender(initial);
  return { result, rerender };
}

describe('useFoldPlacedPane', () => {
  it('leaves a flat state to the flat painter: no 3D layer, no cube, no view verbs, drag pans', () => {
    const { result } = render({ view: view('s0', 'flat'), flat: flatPaper });
    const pane = result.current!;
    expect(pane.placed).toBe(false);
    expect(pane.layer).toBeNull();
    expect(pane.cube).toBeNull();
    expect(pane.verbs).toBeNull();
    expect(pane.paperScene).toBe(flatPaper);
    expect(pane.orbit()).toBeNull();
    expect(foldViewVerbs()).toBeNull();
  });

  it('draws a 3D state with the core, the cube on a wide pane, and turns to the default view the first time', () => {
    const { result } = render({ view: view('s1', '3d'), flat: null });
    const pane = result.current!;
    expect(pane.placed).toBe(true);
    expect(pane.layer).not.toBeNull();
    expect(pane.cube).not.toBeNull();
    expect(pane.paperScene).toBeNull();
    expect(pane.orbit()).not.toBeNull();
    expect(pane.contentBounds).not.toBeNull();
    expect(foldViewVerbs()).toBe(pane.verbs);
    // The first 3D state of the sequence: its default view, kept for the sequence.
    const kept = foldOrbitOf('fold-test');
    expect(kept).not.toBeNull();
    expect(Math.abs(kept!.pitch)).toBeGreaterThan(0.1);
    // The view attaches the core's runtime; each 2D frame then draws at the orbit, its pivot the principal point.
    expect(pane.layer!.settings.lighting).toBeDefined();
    const setCamera = vi.fn();
    act(() => pane.layer!.attach({ setCamera }));
    act(() =>
      pane.layer!.onFrame({
        view: { origin: [400, 300], ex: [500, 0], ey: [0, -500] },
        userView: { origin: [0, 0], ex: [1, 0], ey: [0, 1] },
        viewport: { width: 800, height: 600, dpr: 2 },
        widthPx: 1,
      })
    );
    const [orbitView, width, height] = setCamera.mock.calls.at(-1)!;
    expect([width, height]).toEqual([800, 600]);
    expect(orbitView.pitch).toBeCloseTo(kept!.pitch, 12);
  });

  it('shows no cube on a phone, where the tool window owns the bottom', () => {
    const { result } = render({ view: view('s1', '3d'), flat: null, phone: true });
    expect(result.current!.layer).not.toBeNull();
    expect(result.current!.cube).toBeNull();
  });

  it('crossfades from the last flat picture into 3D, then goes back to the kept orbit, not the default', () => {
    const { result, rerender } = render({ view: view('s0', 'flat'), flat: lastFlat });
    // Reduced motion lands the tween at once: the crossfade is over, the flat painter draws nothing.
    rerender({ view: view('s1', '3d'), flat: null });
    expect(result.current!.paperScene).toBeNull();
    expect(result.current!.layer).not.toBeNull();
    const first = foldOrbitOf('fold-test');
    // Back to 2D: the flat painter draws the flat state, the 3D layer goes.
    rerender({ view: view('s0', 'flat'), flat: flatPaper });
    expect(result.current!.placed).toBe(false);
    expect(result.current!.layer).toBeNull();
    expect(result.current!.paperScene).toBe(flatPaper);
    expect(foldViewVerbs()).toBeNull();
    // The orbit the user had is kept for the sequence.
    expect(foldOrbitOf('fold-test')).toEqual(first);
  });

  it('fades the last flat picture out over the 3D one while the camera turns in (D16), about a quarter second', async () => {
    window.matchMedia = ((query: string) => ({ matches: false, media: query })) as unknown as typeof window.matchMedia;
    const canvas = document.createElement('canvas');
    const { result, rerender } = render({ view: view('s0', 'flat'), flat: lastFlat });
    act(() => result.current!.onCanvas(canvas));
    rerender({ view: view('s1', '3d'), flat: null });
    expect(result.current!.paperScene).toBe(lastFlat);
    expect(result.current!.layer).not.toBeNull();
    // Turning in, the store already holds where the camera is going.
    expect(foldOrbitOf('fold-test')).not.toBeNull();
    await act(() => new Promise((done) => setTimeout(done, 400)));
    expect(result.current!.paperScene).toBeNull();
    expect(canvas.style.opacity).toBe('');
  });

  it('turns into the orbit the sequence kept, the second time it goes 3D', () => {
    setFoldOrbit('fold-test', { yaw: 1.2, pitch: -0.4, roll: 0 });
    render({ view: view('s1', '3d'), flat: null });
    expect(foldOrbitOf('fold-test')).toEqual({ yaw: 1.2, pitch: -0.4, roll: 0 });
  });

  it('keeps the 3D picture up until the flat state’s own picture is in', () => {
    const { result, rerender } = render({ view: view('s1', '3d'), flat: null });
    const loading: FoldStateView = { ...view('s2', 'flat'), flatShown: false };
    rerender({ view: loading, flat: null });
    expect(result.current!.placed).toBe(true);
    expect(result.current!.layer).not.toBeNull();
    rerender({ view: view('s2', 'flat'), flat: flatPaper });
    expect(result.current!.placed).toBe(false);
  });
});
