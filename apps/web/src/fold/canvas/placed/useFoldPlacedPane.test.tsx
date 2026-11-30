import { act, useLayoutEffect, type MutableRefObject } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cameraUniforms, type CameraUniforms, type OrbitView } from '@treemaker/origami-simulator';
import type { PaperScene } from '../../../lib/paper/paperScene';
import { DEFAULT_PAPER_STYLE } from '../../../lib/paper/paperStyle';
import type { PaperPanePictureShown } from '../../../cp-workspace/surface/PaperPane';
import type { FoldPlainOp, FoldReturnOp, FoldStep } from '../../document/foldSequenceDocument';
import type { FoldRigidMotion } from '../../engine/foldEngineSpatialWire';
import type { FoldPlacedScene, FoldStateSummary } from '../../engine/foldEngineWire';
import type { FoldStateView } from '../useFoldStateView';
import { foldOrbitOf, resetFoldOrbits, setFoldOrbit } from './foldOrbitStore';
import { FOLD_TOP_VIEW, rotationAbout } from './foldPlacedCamera';
import { foldDefaultView, foldEyeDirection } from './foldPlacedViews';
import { foldViewVerbs } from './foldViewVerbs';
import { useFoldPlacedPane, type FoldPlacedPane, type FoldPlacedSettled } from './useFoldPlacedPane';

/**
 * The folded pane's 3D side as the canvas mounts it (`useFoldPlacedPane`):
 * which layer draws, what the flat painter draws across the switch, the
 * cube's rule (wide panes, 3D states), the view verbs, the orbit store and
 * the orbit mode. The worker's runtime and the mesh are stand-ins; their
 * arithmetic is tested beside them.
 */

/** The session as the hook reads it: the steps, and each landed step's re-base. */
const session = vi.hoisted(() => ({
  snapshot: { sequence: null as { steps: unknown[] } | null, nodes: new Map<string, { rebase?: unknown }>() },
}));
vi.mock('../../session/useFoldSession', () => ({
  useFoldSessionState: (select: (snapshot: typeof session.snapshot) => unknown) => select(session.snapshot),
}));
const analytics = vi.hoisted(() => ({ orbited: vi.fn() }));
vi.mock('../../../analytics/trackFold', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../analytics/trackFold')>()),
  trackFoldViewOrbited: analytics.orbited,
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
  session.snapshot = { sequence: null, nodes: new Map() };
  analytics.orbited.mockClear();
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

interface ProbeProps {
  view: FoldStateView;
  flat: PaperScene | null;
  phone?: boolean;
  sequence?: string;
  onSettled?: (settled: FoldPlacedSettled) => void;
}

function render(initial: ProbeProps) {
  const result: { current: FoldPlacedPane | null } = { current: null };
  function Probe(props: ProbeProps) {
    const pane = useFoldPlacedPane({
      view: props.view,
      sequenceId: props.sequence ?? 'fold-test',
      style: DEFAULT_PAPER_STYLE,
      flatScene: props.flat,
      phone: props.phone ?? false,
      ...(props.onSettled ? { onSettled: props.onSettled } : {}),
    });
    useLayoutEffect(() => {
      result.current = pane;
    });
    return null;
  }
  const rerender = (props: ProbeProps) => act(() => root?.render(<Probe {...props} />));
  rerender(initial);
  return { result, rerender };
}

/** A 2D frame of the pane: 800 × 600 CSS px at 2 device px each, the sheet 500 device px across. */
const FRAME = {
  view: { origin: [400, 300] as [number, number], ex: [500, 0] as [number, number], ey: [0, -500] as [number, number] },
  userView: { origin: [0, 0] as [number, number], ex: [1, 0] as [number, number], ey: [0, 1] as [number, number] },
  viewport: { width: 800, height: 600, dpr: 2 },
  widthPx: 1,
};

/** A mouse sample at a point of the pane, primary button, no modifier: a press the orbit takes. */
const at = (x: number, y: number) =>
  ({ pointerId: 1, pointerType: 'mouse', button: 0, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, clientX: x, clientY: y, currentTarget: null }) as unknown as PointerEvent;

/** How far the eye at `angles` is from looking at the step face on (1: face on, −1: from behind). */
const faceOn = (angles: { yaw: number; pitch: number; roll: number } | null) => {
  const eye = foldEyeDirection(angles!);
  const top = foldEyeDirection(FOLD_TOP_VIEW);
  return eye[0] * top[0] + eye[1] * top[1] + eye[2] * top[2];
};

/** s1 raises the right half; s2 lays the rest flat against it, the frame re-based onto it (D5). */
const book: FoldPlainOp = {
  kind: 'valley',
  line: { via: 'free', through: [[0.5, 0], [0.5, 1]] },
  moving: [0.75, 0.5],
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
};
const STEPS: FoldStep[] = [
  { id: 's1', parent: null, op: { ...book, angle: 90, on: [0.75, 0.5] } },
  { id: 's2', parent: 's1', op: { ...book, line: { via: 'crease', at: [0.5, 0.5] }, angle: 180, on: [0.25, 0.5], up: 'front' } },
];
const REBASE: FoldRigidMotion = (() => {
  const r = rotationAbout([0, 1, 0], -Math.PI / 2);
  return { r: [[r[0], r[1], r[2]], [r[3], r[4], r[5]], [r[6], r[7], r[8]]], t: [0.5, 0, 0.5] };
})();

/** What the pane was told to show of its drawn picture, in order. */
function pictureShows(pane: FoldPlacedPane) {
  const shows: (PaperPanePictureShown | null)[] = [];
  act(() => {
    pane.picture.bind((shown) => shows.push(shown));
    pane.picture.onFrame(FRAME);
  });
  return shows;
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

  it('shows no picture for a broken step after a 3D one: no 3D model, no cube, no view verbs', () => {
    const { result, rerender } = render({ view: view('s1', '3d'), flat: null });
    const broken: FoldStateView = {
      ...view('s2', 'flat'),
      summary: null,
      placed: false,
      placedScene: null,
      flatShown: false,
      placedShown: false,
      pictureless: true,
    };
    rerender({ view: broken, flat: null });
    expect(result.current).toMatchObject({ placed: false, layer: null, cube: null, verbs: null, paperScene: null });
    expect(foldViewVerbs()).toBeNull();
    // Out of it into 3D again: nothing flat was shown to fade from.
    rerender({ view: view('s1', '3d'), flat: null });
    expect(result.current!.layer).not.toBeNull();
  });

  it('enters another sequence’s first 3D state at its own default view, not the last sequence’s orbit (a file opened over it)', () => {
    const orbitA = { yaw: 1.2, pitch: -0.4, roll: 0 };
    setFoldOrbit('fold-test', orbitA);
    const { result, rerender } = render({ view: view('s1', '3d'), flat: null });
    expect(foldOrbitOf('fold-test')).toEqual(orbitA);
    rerender({ view: view('s1', '3d'), flat: null, sequence: 'fold-other' });
    const expected = foldDefaultView({ axis: [0, 1, 0], seen: [-1, 0, 0] });
    const other = foldOrbitOf('fold-other');
    expect(other).not.toBeNull();
    (['yaw', 'pitch', 'roll'] as const).forEach((key) => expect(other![key]).toBeCloseTo(expected[key], 9));
    // The first sequence's orbit is its own still.
    expect(foldOrbitOf('fold-test')).toEqual(orbitA);
    expect(result.current!.layer).not.toBeNull();
  });

  it('turns a flat state a preview keeps 3D by moving a copy of the picture, never the canvas presses land on', () => {
    const canvas = document.createElement('canvas');
    const { result, rerender } = render({ view: view('s1', '3d'), flat: null });
    act(() => result.current!.onCanvas(canvas));
    const meshBefore = result.current!.layer!.mesh;
    const shows = pictureShows(result.current!);
    const returnOp: FoldReturnOp = { kind: 'unfold-to', target: null, source: { path: 'p', state: 'a', targetState: 'b' } };
    const kept: FoldStateView = { ...view('s1', 'flat'), placed: true, shown: { cursor: 's1', preview: { op: returnOp, rebase: null }, report: null } };
    rerender({ view: kept, flat: flatPaper });
    expect(result.current!.placed).toBe(true);
    expect(result.current!.paperScene).toBe(flatPaper);
    expect(shows.at(-1)?.transform).toMatch(/^matrix3d\(/);
    expect(canvas.style.transform).toBe('');
    expect(canvas.style.opacity).toBe('');
    // The pane is 3D: its cube and its views stay, and its 3D view stays mounted on the same
    // mesh, so the tool letting go restarts nothing and the view is not counted as shown again.
    expect(result.current!.cube).not.toBeNull();
    expect(result.current!.verbs).not.toBeNull();
    expect(result.current!.layer?.mesh).toBe(meshBefore);
    // The tool lets go: back to 2D, the picture as drawn.
    rerender({ view: view('s1', '3d'), flat: null });
    rerender({ view: view('s2', 'flat'), flat: flatPaper });
    expect(shows.at(-1)).toBeNull();
  });

  describe('the orbit mode (D9), the views and the analytics', () => {
    it('turns the model on a drag past the slop, the overlays hidden until it settles, and counts one orbit a drag', () => {
      const { result } = render({ view: view('s1', '3d'), flat: null });
      const orbit = result.current!.orbit()!;
      const before = foldOrbitOf('fold-test');
      act(() => {
        expect(orbit.down(at(100, 100))).toBe(true);
      });
      act(() => {
        orbit.move(at(102, 101));
      });
      // Inside the 4 px slop nothing has turned: the overlays stay.
      expect(result.current!.orbiting).toBe(false);
      act(() => {
        orbit.move(at(160, 130));
      });
      expect(result.current!.orbiting).toBe(true);
      act(() => {
        orbit.move(at(220, 160));
      });
      act(() => {
        expect(orbit.up(at(220, 160))).toBe('turned');
      });
      expect(result.current!.orbiting).toBe(false);
      expect(analytics.orbited).toHaveBeenCalledTimes(1);
      expect(foldOrbitOf('fold-test')).not.toEqual(before);
      // A click inside the slop is the pane's pick: nothing turns, nothing is counted.
      act(() => {
        orbit.down(at(50, 50));
        orbit.move(at(51, 51));
      });
      act(() => {
        expect(orbit.up(at(51, 51))).toBe('click');
      });
      expect(result.current!.orbiting).toBe(false);
      expect(analytics.orbited).toHaveBeenCalledTimes(1);
    });

    it('Top view looks at the step face on, and Reset view turns to the state’s default view', () => {
      const { result } = render({ view: view('s1', '3d'), flat: null });
      const defaultView = foldOrbitOf('fold-test')!;
      expect(faceOn(defaultView)).toBeLessThan(0.9);
      act(() => {
        expect(result.current!.verbs!.topView()).toBe(true);
      });
      expect(faceOn(foldOrbitOf('fold-test'))).toBeCloseTo(1, 9);
      act(() => {
        expect(result.current!.verbs!.resetView()).toBe(true);
      });
      const reset = foldOrbitOf('fold-test')!;
      (['yaw', 'pitch', 'roll'] as const).forEach((key) => expect(reset[key]).toBeCloseTo(defaultView[key], 9));
    });

    it('follows the re-base the session holds for a step when it goes back to 2D: the flat picture eases from where the re-base leaves it', () => {
      session.snapshot = { sequence: { steps: STEPS }, nodes: new Map([['s2', { rebase: REBASE }]]) };
      // The top view kept: with no re-base there would be nothing to ease.
      setFoldOrbit('fold-test', FOLD_TOP_VIEW);
      const { result, rerender } = render({ view: view('s1', '3d'), flat: null });
      const shows = pictureShows(result.current!);
      rerender({ view: view('s2', 'flat'), flat: flatPaper });
      expect(shows.some((shown) => shown !== null && /^matrix3d\(/.test(shown.transform))).toBe(true);
      // Eased to the top view, the flat painter carries on with the picture as drawn.
      expect(shows.at(-1)).toBeNull();
      expect(result.current!.placed).toBe(false);
    });

    it('settles the picks’ frame on the frame drawn at the camera asked for: never on pan or zoom, anew once an orbit settles, the overlays hidden between', () => {
      const settled = vi.fn();
      const { result } = render({ view: view('s1', '3d'), flat: null, onSettled: settled });
      const pane = () => result.current!;
      const asked: { view: OrbitView; width: number; height: number; principal: readonly [number, number] }[] = [];
      act(() => pane().layer!.attach({ setCamera: (view, width, height, principal) => asked.push({ view, width, height, principal: principal ?? [0, 0] }) }));
      // The frame the worker draws: the camera last asked for, or an older one still on its way.
      (pane().layer!.canvasRef as MutableRefObject<HTMLCanvasElement | null>).current = document.createElement('canvas');
      const drawnAt = (k: number) => {
        const { view: v, width, height, principal } = asked.at(k)!;
        return cameraUniforms(v, [0, 0, 0], 260, width, height, principal);
      };
      const bitmap = () => ({ width: 800, height: 600, close: () => undefined }) as unknown as ImageBitmap;
      const draw = (camera: CameraUniforms) => act(() => pane().layer!.paint(bitmap(), camera));
      act(() => pane().layer!.onFrame(FRAME));
      draw(drawnAt(-1));
      expect(settled).toHaveBeenCalledTimes(1);
      expect(pane().settled?.camera).toEqual(drawnAt(-1));
      expect(pane().settled?.turn).toBe(0);
      expect(pane().turning).toBe(false);
      // Pan and zoom move the picture with the pane's frame: the frame the picks were placed at holds.
      act(() => pane().layer!.onFrame({ ...FRAME, view: { origin: [470, 260], ex: [640, 0], ey: [0, -640] } }));
      draw(drawnAt(-1));
      expect(settled).toHaveBeenCalledTimes(1);
      // A turn: while the frame on screen is still the settled one, the overlays placed on it hold; a frame
      // of the camera on its way (neither) hides them until the camera asked for is drawn.
      const before = drawnAt(-1);
      act(() => {
        expect(pane().verbs!.topView()).toBe(true);
      });
      draw(before);
      expect(pane().turning).toBe(false);
      expect(settled).toHaveBeenCalledTimes(1);
      const { view: last, width, height, principal } = asked.at(-1)!;
      draw(cameraUniforms({ ...last, yaw: last.yaw + 0.3 }, [0, 0, 0], 260, width, height, principal));
      expect(pane().turning).toBe(true);
      expect(settled).toHaveBeenCalledTimes(1);
      draw(drawnAt(-1));
      expect(pane().turning).toBe(false);
      expect(settled).toHaveBeenCalledTimes(2);
      // A drag is no settled frame until the pointer lets go, even where its frames are drawn.
      const orbit = pane().orbit()!;
      act(() => {
        orbit.down(at(100, 100));
        orbit.move(at(180, 140));
      });
      draw(drawnAt(-1));
      expect(pane().turning).toBe(true);
      expect(settled).toHaveBeenCalledTimes(2);
      act(() => {
        orbit.up(at(180, 140));
      });
      expect(pane().turning).toBe(false);
      expect(settled).toHaveBeenCalledTimes(3);
      expect(settled.mock.calls.at(-1)![0].camera).toEqual(drawnAt(-1));
    });

    it('hands over at once at the top view when the session holds no re-base between the steps', () => {
      session.snapshot = { sequence: { steps: STEPS }, nodes: new Map() };
      setFoldOrbit('fold-test', FOLD_TOP_VIEW);
      const { result, rerender } = render({ view: view('s1', '3d'), flat: null });
      const shows = pictureShows(result.current!);
      rerender({ view: view('s2', 'flat'), flat: flatPaper });
      expect(shows.every((shown) => shown === null)).toBe(true);
      expect(result.current!.placed).toBe(false);
    });
  });
});
