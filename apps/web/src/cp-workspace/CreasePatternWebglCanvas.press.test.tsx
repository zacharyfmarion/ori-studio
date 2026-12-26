import { act, createRef, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cpSurfacePress } from './picking/cpSurfacePressRegistry';
import { cpTransformPreviewStore } from './cpTransformPreviewStore';
import { useSettingsStore } from '../store/settingsStore';
import { CP_ACTIVE_TOOL_MODES, type ActiveToolMode } from './tools/pointerRelease';
import type { Hand } from './editing/canvasInput.testSupport';
import type { OristudioCpOperationId } from '../lib/oristudioCpCommands';
import type { ToolCommit } from './tools/types';
import { cpInputModel } from './tools/inputModelRegistry';
import type { PointGeometry, StrokeGeometry } from './renderer/types';
import type { CpCanvasFacePick, CreasePatternWebglCanvasProps } from './CreasePatternWebglCanvas';

// Effects only flush inside `act` when React knows it is in a test environment,
// and the registration under test happens in one.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * The canvas' half of crease-over-image press precedence: it publishes a press
 * pipeline the canvas-object overlay can reach, since the two are DOM siblings
 * with the overlay on top.
 *
 * This file exists because that wiring is a single line inside a 3.8k-line
 * effect with no other coverage — cut it and every other test in the suite stays
 * green while creases under a reference image silently become unclickable again.
 *
 * It also guards the sharper failure: `pressClaim` reusing the canvas' own
 * `hitTest` rather than recomputing proximity. A second radius would drift from
 * the first and open a ring around every crease where the overlay declines and
 * the canvas picks nothing either. Asserting *true on a crease, false on empty
 * space* exercises the real radius end to end, which no unit test of the pure
 * rule can do.
 */

/**
 * The renderer is stubbed whole rather than at the regl boundary: this file is
 * about where a press is routed, and nothing below `CpRenderer` can affect that.
 * Stubbing regl instead would mean standing up every draw program just to have
 * them draw nothing into a context jsdom does not have.
 *
 * It keeps the last creases and points uploaded, which is how the eraser tests
 * see what the canvas lit up.
 */
const uploads = vi.hoisted(() => ({
  strokes: null as StrokeGeometry | null,
  points: null as PointGeometry | null,
}));
vi.mock('./renderer/reglRenderer', () => ({
  createReglRenderer: () =>
    new Proxy(
      {},
      {
        get: (_target, name) => {
          if (name === 'setStrokes') {
            return (geometry: StrokeGeometry) => {
              uploads.strokes = geometry;
            };
          }
          if (name === 'setPoints') {
            return (geometry: PointGeometry) => {
              uploads.points = geometry;
            };
          }
          return () => {};
        },
      }
    ) as unknown as ReturnType<typeof import('./renderer/reglRenderer').createReglRenderer>,
}));

/**
 * The Hold still pick, stood in for: not armed unless a test arms it, so every
 * other case here sees the canvas as it always was. What it does with a click
 * and a hover is `held/heldFacePick.test.ts`'s; here, only where the canvas
 * routes them.
 */
const facePick = {
  armed: false,
  /** Whether the armed pick claims a press, as over its figure's paper. */
  claims: true,
  hover: vi.fn(),
  pick: vi.fn(),
  clear: vi.fn(),
  hovering: false,
  onHovering: () => {},
};
const canvasFacePick: CpCanvasFacePick = {
  armed: () => facePick.armed,
  claimsAt: () => facePick.armed && facePick.claims,
  hoverAt: facePick.hover,
  pickAt: facePick.pick,
  clearHover: facePick.clear,
  hovering: () => facePick.hovering,
  subscribeHovering: (listener) => {
    facePick.onHovering = listener;
    return () => (facePick.onHovering = () => {});
  },
};

const { CreasePatternWebglCanvas } = await import('./CreasePatternWebglCanvas');
const { patternOpen, preview, toolInHand } = await import('./editing/canvasInput.testSupport');

/** Viewport the canvas measures itself as; jsdom reports every rect as zero. */
const VIEWPORT = { left: 0, top: 0, width: 400, height: 400 };

/**
 * One unit-per-CSS-pixel camera centred on the geometry below, so a model point
 * maps to a client point by `client = model + 200 - 100`. Supplied rather than
 * fitted so the arithmetic in the assertions is legible.
 */
const CAMERA = { centerX: 100, centerY: 100, zoom: 1, rotation: 0 };

/** Model (x, y) → client point, under {@link CAMERA} and {@link VIEWPORT}. */
function clientOf(x: number, y: number): { clientX: number; clientY: number } {
  return {
    clientX: VIEWPORT.width / 2 + (x - CAMERA.centerX),
    clientY: VIEWPORT.height / 2 + (y - CAMERA.centerY),
  };
}

/**
 * A single horizontal crease from (0, 100) to (200, 100) — id 1, since hit ids
 * are 1-based indices into `lineSegments`.
 */
const CREASE = {
  a: { x: 0, y: 100 },
  b: { x: 200, y: 100 },
  color: 'Black0',
};

const identity = (point: { x: number; y: number }) => point;
const noop = () => {};

function props(): CreasePatternWebglCanvasProps {
  return {
    lineSegments: [CREASE],
    modelToSvg: identity,
    svgToModel: identity,
    facePick: canvasFacePick,
    // The camera seeds from this rather than from fitting the geometry, so the
    // model→client arithmetic in `clientOf` is exact rather than approximate.
    initialCamera: CAMERA,
    selectedLineIds: [],
    selectedPointIds: [],
    selectedCircleIds: [],
    onSelect: noop,
    onBoxSelect: noop,
    onTranslateSelection: noop,
    resolveMoveSnap: (rawDelta) => ({ delta: rawDelta, snapLabel: null }),
    // The **resting** configuration, not an empty one. The canvas rests with Box
    // Select armed, so `activeToolInputMode` is `'drag-box'` and its click
    // action is `select` — a fixture that said `null` here is what let the
    // hover-cursor gate ship broken while this file stayed green.
    activeToolInputMode: 'drag-box',
    activeToolClickAction: 'select',
    activeToolOperationId: 'CreaseSelect',
    panToolActive: false,
    wheelGesture: 'zoom',
    activeToolStepKinds: [],
    activeToolCommitsLoneCandidate: false,
    snapRadius: 12,
    onSnapDistanceChange: noop,
    activeToolLineCount: 0,
    activeToolRequireSnap: false,
    activeToolDualMirror: false,
    activeToolMeasureCreasePick: false,
    activeToolConverging: false,
    activeToolSquareBisector: false,
    activeToolVoronoi: false,
    activeToolDashedPreview: false,
    activeToolTransform: null,
    voronoiSeeds: [],
    onVoronoiSeedsChange: noop,
    resolveFirstPickKind: () => 'point',
    resolveDrawPoint: (point) => ({ point, snapped: false }),
    resolveDrawPointOnCrease: (point) => ({ point, snappedToVertex: false }),
    onToolCommit: noop,
    onToolPreviewInput: noop,
    onToolPickProgress: noop,
    onToolSnapKind: noop,
    toolCommandPreviewSegments: [],
    toolCommandHighlightSegments: [],
    toolReplacedLineIds: [],
    toolCommandPreviewPoints: [],
    toolPreviewColor: [0, 0, 0, 1],
    // Empty rather than null: these two are read for `.count` unconditionally.
    diagnosticMarkers: {
      center: new Float32Array(),
      size: new Float32Array(),
      shape: new Float32Array(),
      fill: new Float32Array(),
      stroke: new Float32Array(),
      count: 0,
    },
    diagnosticWedges: {
      center: new Float32Array(),
      dir0: new Float32Array(),
      dir1: new Float32Array(),
      radiusPx: new Float32Array(),
      color: new Float32Array(),
      count: 0,
    },
    operationFrame: null,
    onZoomPercentChange: noop,
    onRotationChange: noop,
    onViewChange: noop,
    onEraseBox: noop,
    onEraseLine: noop,
    onEraseCircle: noop,
    onRequestContextMenu: noop,
    mode: 'mvf',
    lineStyle: 'color',
    foldAngleDisplay: 'color',
    lineWidth: 1,
    points: [],
    vertices: [],
    pinnedVertices: [],
    pointSize: 3,
    circles: [],
    circleRadiusToSvg: (radius) => radius,
    foldedFigures: [],
    importedForms: null,
    grid: null,
    gridVisible: false,
  };
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;

beforeEach(() => {
  // The canvas measures itself with ResizeObserver and getBoundingClientRect,
  // neither of which jsdom implements usefully. Without a non-zero rect the
  // camera never seeds and every `clientToModel` returns null — so `hitTest`
  // would answer "nothing here" everywhere and the crease assertion below would
  // pass or fail for reasons unrelated to what it is testing.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  // The canvas probes for WebGL before building anything and renders the
  // "unavailable" state instead when the probe fails — which in jsdom is always,
  // since `getContext` returns null. The probe asks exactly two questions, so
  // answering both is enough; regl itself is mocked above and never touches this.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    getExtension: () => ({ loseContext: () => {} }),
  } as unknown as RenderingContext);
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({
    ...VIEWPORT,
    right: VIEWPORT.width,
    bottom: VIEWPORT.height,
    x: VIEWPORT.left,
    y: VIEWPORT.top,
    toJSON: () => ({}),
  } as DOMRect);

  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mount(): void {
  act(() => root?.render(<CreasePatternWebglCanvas {...props()} />));
}

/** A primary-button press at a client point, as the overlay would hand it over. */
function pressAt(point: { clientX: number; clientY: number }): PointerEvent {
  return new PointerEvent('pointerdown', {
    pointerId: 1,
    pointerType: 'mouse',
    isPrimary: true,
    button: 0,
    buttons: 1,
    ...point,
  });
}

/** Press, drag through one sample, release — the whole gesture. */
function drag(
  canvas: HTMLCanvasElement,
  from: { clientX: number; clientY: number },
  to: { clientX: number; clientY: number },
  end: 'pointerup' | 'pointercancel' = 'pointerup'
): void {
  // The canvas captures the pointer; jsdom has no active pointer to capture.
  canvas.setPointerCapture = () => {};
  canvas.releasePointerCapture = () => {};
  canvas.hasPointerCapture = () => true;
  act(() => {
    canvas.dispatchEvent(
      new PointerEvent('pointerdown', {
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        button: 0,
        buttons: 1,
        ...from,
      })
    );
    canvas.dispatchEvent(
      new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', buttons: 1, ...to })
    );
    canvas.dispatchEvent(
      new PointerEvent(end, {
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        button: 0,
        buttons: 0,
        ...to,
      })
    );
  });
}

describe('the radius the canvas snaps with', () => {
  it('is reported in the pattern’s own units, so it shrinks as the view is zoomed in', () => {
    const reported: number[] = [];
    const mountAt = (zoom: number) =>
      act(() =>
        root?.render(
          <CreasePatternWebglCanvas
            {...props()}
            key={zoom}
            initialCamera={{ ...CAMERA, zoom }}
            onSnapDistanceChange={(distance) => reported.push(distance)}
          />
        )
      );
    mountAt(1);
    mountAt(2);
    expect(reported).toHaveLength(2);
    expect(reported[1]).toBeCloseTo(reported[0] / 2);
  });
});

describe('the view the canvas says it has', () => {
  it('is taken back when it goes, and said again when React runs its effects twice', () => {
    const said: unknown[] = [];
    const canvas = <CreasePatternWebglCanvas {...props()} onViewChange={(v) => said.push(v)} />;
    act(() => root?.render(<StrictMode>{canvas}</StrictMode>));
    expect(said.at(-1)).toMatchObject({ model: { origin: [100, 100] } });
    act(() => root?.render(null));
    expect(said.at(-1)).toBeNull();
  });
});

describe('the canvas press pipeline the overlay hands presses back to', () => {
  it('is published while the canvas is mounted and withdrawn when it goes', () => {
    expect(cpSurfacePress()).toBeNull();
    mount();
    expect(cpSurfacePress()).not.toBeNull();
    act(() => root?.unmount());
    expect(cpSurfacePress()).toBeNull();
  });

  it('claims a press on a crease, so the crease wins over an image beneath it', () => {
    mount();
    expect(cpSurfacePress()?.pressClaim(pressAt(clientOf(100, 100)))).toBe('crease');
  });

  it('declines a press on empty space, so the image keeps it and stays movable', () => {
    mount();
    // Well clear of the crease at y = 100 — far outside any plausible hit radius,
    // so this is not a boundary case in disguise.
    expect(cpSurfacePress()?.pressClaim(pressAt(clientOf(100, 180)))).toBeNull();
  });

  it('calls a modified press a pan, wherever it lands', () => {
    // The verdict every layer above this canvas has to honour — a body, a resize
    // handle, a region's chip bar. Reported as 'pan' rather than as a bare "yes"
    // precisely so those layers can tell it apart from the crease claim, which
    // most of them decline.
    mount();
    const surface = cpSurfacePress()!;
    expect(surface.pressClaim({ ...pressAt(clientOf(100, 180)), metaKey: true })).toBe('pan');
    // Over a crease too: pan outranks the pick rather than losing to it.
    expect(surface.pressClaim({ ...pressAt(clientOf(100, 100)), metaKey: true })).toBe('pan');
    expect(surface.pressClaim({ ...pressAt(clientOf(100, 180)), button: 1 })).toBe('pan');
  });

  /**
   * The cursor half of the same question. Wiring-level rather than a unit test
   * of `cpCanvasCursor`, because what breaks silently is the chain from the
   * pointer handler through the probe to the rendered style — not the pure
   * function, which has its own tests.
   */
  it('points at a crease under the cursor, and only at a crease', () => {
    vi.useFakeTimers();
    try {
      mount();
      const canvas = container!.querySelector('canvas')!;
      const hover = (point: { clientX: number; clientY: number }) => {
        act(() => {
          canvas.dispatchEvent(
            new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', ...point })
          );
          // The probe coalesces onto an animation frame, so nothing has been
          // asked until one runs.
          vi.advanceTimersByTime(32);
        });
      };

      hover(clientOf(100, 100));
      expect(canvas.style.cursor).toBe('pointer');

      hover(clientOf(100, 180));
      expect(canvas.style.cursor).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  /**
   * What the overlay above asks for when the pointer is over a reference image,
   * where this canvas receives no hover of its own. It must be *computed*, not
   * read off this canvas' rendered style — that style is only ever resolved from
   * hovers this canvas receives, so over an image it is stale by construction.
   */
  it('answers what cursor to show at a point it is not itself hovering', () => {
    mount();
    const surface = cpSurfacePress()!;

    expect(surface.hoverCursor({ button: 0, metaKey: false, ...clientOf(100, 100) })).toBe(
      'pointer'
    );
    // Empty space: the press belongs to the object, so the canvas offers nothing
    // and the object keeps its own move cursor.
    expect(surface.hoverCursor({ button: 0, metaKey: false, ...clientOf(100, 180) })).toBeNull();
  });

  it('offers its pan cursor over an image, where a modifier still pans', () => {
    mount();
    const surface = cpSurfacePress()!;

    // Meta claims the press wherever it lands, so the answer is the pan
    // affordance rather than the crease one — even directly over a crease.
    expect(surface.hoverCursor({ button: 0, metaKey: true, ...clientOf(100, 100) })).toBe('grab');
    expect(surface.hoverCursor({ button: 0, metaKey: true, ...clientOf(100, 180) })).toBe('grab');
  });

  it('leaves the cursor to a draw tool, which owns its own hover feedback', () => {
    // The other half of the gate. It is not "no tool armed" — the canvas rests
    // with Box Select armed — it is "a click here would select", which a draw
    // tool's click would not.
    vi.useFakeTimers();
    try {
      act(() =>
        root?.render(
          <CreasePatternWebglCanvas
            {...props()}
            activeToolInputMode="drag-line"
            activeToolClickAction={null}
            activeToolOperationId="DrawCreaseFree"
          />
        )
      );
      const canvas = container!.querySelector('canvas')!;
      act(() => {
        canvas.dispatchEvent(
          new PointerEvent('pointermove', {
            pointerId: 1,
            pointerType: 'mouse',
            ...clientOf(100, 100),
          })
        );
        vi.advanceTimersByTime(32);
      });

      expect(canvas.style.cursor).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('uses the canvas own hit radius, not a second one of its own', () => {
    // A few pixels off the crease still counts as on it: `CP_LINE_HIT_MIN_CSS`
    // floors the line radius at 8 CSS px so a crease stays clickable. If
    // `pressClaim` ever recomputed proximity instead of reusing `hitTest`, this
    // is the band the two would disagree about — and a press landing in it would
    // be taken by neither layer.
    mount();
    expect(cpSurfacePress()?.pressClaim(pressAt(clientOf(100, 104)))).toBe('crease');
  });
});

/**
 * Pan against the one thing on this canvas that used to outrank it.
 *
 * A focused 3D folded figure has no element of its own — the overlay makes its
 * body inert and the press lands on the canvas — so the orbit branch of
 * `onPointerDown` is where a Cmd+drag over one was being spent. `cpCanvasCursor`
 * has always ranked pan above the orbit and showed `grab` there, so this was a
 * cursor promising a gesture the press did not perform.
 */
describe('pan against a focused folded figure', () => {
  /** An orbit that claims every point, as a focused figure under the pointer does. */
  function orbitStub() {
    const begun: { x: number; y: number }[] = [];
    return {
      begun,
      orbit: {
        focusedId: 'figure-1',
        claimsPress: () => true,
        begin: (point: { x: number; y: number }) => {
          begun.push(point);
          return true;
        },
        advance: noop,
        commit: noop,
        claimsWheel: () => false,
        zoom: noop,
      },
    };
  }

  function mountWithOrbit(orbit: ReturnType<typeof orbitStub>['orbit']): HTMLCanvasElement {
    act(() => root?.render(<CreasePatternWebglCanvas {...props()} foldedOrbit={orbit} />));
    return container!.querySelector('canvas')!;
  }

  function pressCanvas(canvas: HTMLCanvasElement, init: PointerEventInit): void {
    // The pan branch ends by taking pointer capture, which jsdom does not
    // implement — and an unhandled throw there would leave the assertion below
    // green while the branch it is about never finished.
    const target = canvas as unknown as Record<string, unknown>;
    target.setPointerCapture = () => {};
    target.hasPointerCapture = () => false;
    target.releasePointerCapture = () => {};
    act(() => {
      canvas.dispatchEvent(
        new PointerEvent('pointerdown', {
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
          button: 0,
          buttons: 1,
          cancelable: true,
          ...clientOf(100, 180),
          ...init,
        })
      );
    });
  }

  it('turns the figure on a plain drag', () => {
    const { begun, orbit } = orbitStub();
    pressCanvas(mountWithOrbit(orbit), {});
    expect(begun).toHaveLength(1);
  });

  it('pans instead when Meta is held, matching the cursor it already shows', () => {
    const { begun, orbit } = orbitStub();
    pressCanvas(mountWithOrbit(orbit), { metaKey: true });
    expect(begun).toEqual([]);
  });

  it('pans on the middle button too, which no gesture may claim', () => {
    const { begun, orbit } = orbitStub();
    pressCanvas(mountWithOrbit(orbit), { button: 1, buttons: 4 });
    expect(begun).toEqual([]);
  });

  it('pans with the hand tool on, which is the same branch', () => {
    const { begun, orbit } = orbitStub();
    act(() =>
      root?.render(<CreasePatternWebglCanvas {...props()} foldedOrbit={orbit} panToolActive />)
    );
    pressCanvas(container!.querySelector('canvas')!, {});
    expect(begun).toEqual([]);
  });
});

/**
 * Move Vertex, at the wiring level. Its three rules all live in the pointer
 * effect and none of them are reachable from a unit test of `dragVertexTool`,
 * which never learns whether there was a vertex under the press at all.
 *
 * The cancel case is here because it shipped broken once: `feedTool`'s
 * `kind === 'cancel'` arm returns before the drag-vertex block below it, so a
 * cancelled gesture left the moved creases stranded at the dragged position with
 * the document unchanged. `pointercancel` is routine on touch — iOS raises one
 * whenever the system claims a touch — so this is a real state, not a corner.
 */
describe('the Move Vertex tool', () => {
  /** A right angle meeting at (100, 100), plus its derived vertex dots. */
  const JUNCTION = [
    { a: { x: 100, y: 100 }, b: { x: 0, y: 100 }, color: 'Red1' },
    { a: { x: 100, y: 100 }, b: { x: 100, y: 0 }, color: 'Red1' },
  ];
  const VERTICES = [
    { x: 100, y: 100 },
    { x: 0, y: 100 },
    { x: 100, y: 0 },
  ];

  function mountVertexTool(onToolCommit: (commit: ToolCommit) => void = noop): HTMLCanvasElement {
    act(() =>
      root?.render(
        <CreasePatternWebglCanvas
          {...props()}
          lineSegments={JUNCTION}
          vertices={VERTICES}
          activeToolInputMode="drag-vertex"
          activeToolClickAction={null}
          activeToolOperationId="VertexMove"
          onToolCommit={onToolCommit}
        />
      )
    );
    return container!.querySelector('canvas')!;
  }

  afterEach(() => cpTransformPreviewStore.set(null));

  it('commits [vertex, destination] for a drag that starts on a vertex', () => {
    const commits: ToolCommit[] = [];
    const canvas = mountVertexTool((commit) => commits.push(commit));

    drag(canvas, clientOf(100, 100), clientOf(140, 130));

    expect(commits).toHaveLength(1);
    expect(commits[0].points).toEqual([
      { x: 100, y: 100 },
      { x: 140, y: 130 },
    ]);
  });

  it('anchors on the vertex, not on where inside its hit radius the press landed', () => {
    // The rule a unit test of the engine cannot reach: the surface substitutes
    // the resolved vertex for the press point. Pressing 3px off the junction must
    // still pivot the star on the junction.
    const commits: ToolCommit[] = [];
    const canvas = mountVertexTool((commit) => commits.push(commit));

    drag(canvas, clientOf(103, 100), clientOf(140, 130));

    expect(commits[0]?.points?.[0]).toEqual({ x: 100, y: 100 });
  });

  it('starts nothing when the press misses every vertex', () => {
    // And, critically, does not fall through to the marquee — which would clear
    // the selection every time you reached for a junction and missed.
    const commits: ToolCommit[] = [];
    const selections: unknown[] = [];
    act(() =>
      root?.render(
        <CreasePatternWebglCanvas
          {...props()}
          lineSegments={JUNCTION}
          vertices={VERTICES}
          activeToolInputMode="drag-vertex"
          activeToolClickAction={null}
          activeToolOperationId="VertexMove"
          onToolCommit={(commit) => commits.push(commit)}
          onSelect={(hit) => selections.push(hit)}
          onBoxSelect={(...args) => selections.push(args)}
        />
      )
    );
    const canvas = container!.querySelector('canvas')!;

    drag(canvas, clientOf(40, 40), clientOf(80, 70));

    expect(commits).toEqual([]);
    expect(selections).toEqual([]);
  });

  it('commits nothing for a click in place, and leaves no preview behind', () => {
    const commits: ToolCommit[] = [];
    const canvas = mountVertexTool((commit) => commits.push(commit));

    drag(canvas, clientOf(100, 100), clientOf(100, 100));

    expect(commits).toEqual([]);
    expect(cpTransformPreviewStore.get()).toBeNull();
  });

  it('clears the live preview when the gesture is cancelled', () => {
    const commits: ToolCommit[] = [];
    const canvas = mountVertexTool((commit) => commits.push(commit));

    drag(canvas, clientOf(100, 100), clientOf(140, 130), 'pointercancel');

    expect(commits).toEqual([]);
    // The regression: the moved creases must not stay drawn where the cancelled
    // drag left them, because the document never changed.
    expect(cpTransformPreviewStore.get()).toBeNull();
  });

  it('moves only the endpoints on the grabbed vertex, not whole creases', () => {
    // Read off the live channel mid-drag, which is what both stroke builders
    // consume. `endpointKey` is `segmentIndex * 2 + (0 for a, 1 for b)`, so both
    // creases contribute their `a` end and neither contributes its `b`.
    const canvas = mountVertexTool();
    canvas.setPointerCapture = () => {};
    canvas.hasPointerCapture = () => true;
    act(() => {
      canvas.dispatchEvent(
        new PointerEvent('pointerdown', {
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
          button: 0,
          buttons: 1,
          ...clientOf(100, 100),
        })
      );
      canvas.dispatchEvent(
        new PointerEvent('pointermove', {
          pointerId: 1,
          pointerType: 'mouse',
          buttons: 1,
          ...clientOf(140, 130),
        })
      );
    });

    const preview = cpTransformPreviewStore.get();
    expect([...(preview?.ids ?? [])]).toEqual([]);
    expect([...(preview?.endpoints ?? [])].sort((a, b) => a - b)).toEqual([0, 2]);
    expect(preview?.matrix).toEqual([1, 0, 0, 1, 40, 30]);
  });

  it('offers a grab cursor over a vertex, and only over one', () => {
    vi.useFakeTimers();
    try {
      const canvas = mountVertexTool();
      const hover = (point: { clientX: number; clientY: number }) => {
        act(() => {
          canvas.dispatchEvent(
            new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', ...point })
          );
          // The probe coalesces onto an animation frame, like the crease one.
          vi.advanceTimersByTime(32);
        });
      };

      hover(clientOf(100, 100));
      expect(canvas.style.cursor).toBe('grab');

      // On the crease but well away from either of its ends: draggable is about
      // the junction, not the line.
      hover(clientOf(50, 100));
      expect(canvas.style.cursor).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });
});

/**
 * Draw Circle and Free Circle share the click-based point sequence and differ only
 * in their step snap. Upstream's restricted handler (CIRCLE_DRAW_42) drops a
 * center or radius point that is not on a grid point / vertex, while the free one
 * (CIRCLE_DRAW_FREE_47) keeps the raw point when nothing is near. The rule lives in
 * the surface's sequence handler, so it is checked here end to end rather than
 * only as a registry value.
 */
describe('restricted vs free circle draw', () => {
  /** Two snap targets; anything else resolves to the raw point, unsnapped. */
  const TARGETS = [
    { x: 100, y: 100 },
    { x: 140, y: 100 },
  ];
  const resolveDrawPoint: CreasePatternWebglCanvasProps['resolveDrawPoint'] = (
    point,
    tolerance
  ) => {
    const hit = TARGETS.find((t) => Math.hypot(t.x - point.x, t.y - point.y) <= tolerance);
    return hit ? { point: hit, snapped: true, kind: 'grid' } : { point, snapped: false };
  };

  function mountCircleTool(
    operationId: 'CircleDraw' | 'CircleDrawFree',
    commits: ToolCommit[]
  ): HTMLCanvasElement {
    act(() =>
      root?.render(
        <CreasePatternWebglCanvas
          {...props()}
          activeToolInputMode="sequence"
          activeToolClickAction={null}
          activeToolOperationId={operationId}
          activeToolStepKinds={cpInputModel(operationId)?.snapPerStep ?? []}
          resolveDrawPoint={resolveDrawPoint}
          onToolCommit={(commit) => commits.push(commit)}
        />
      )
    );
    const canvas = container!.querySelector('canvas')!;
    canvas.setPointerCapture = () => {};
    canvas.releasePointerCapture = () => {};
    canvas.hasPointerCapture = () => true;
    return canvas;
  }

  function click(canvas: HTMLCanvasElement, at: { clientX: number; clientY: number }): void {
    act(() => {
      canvas.dispatchEvent(pressAt(at));
      canvas.dispatchEvent(
        new PointerEvent('pointerup', {
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
          button: 0,
          buttons: 0,
          ...at,
        })
      );
    });
  }

  it('Draw Circle ignores a center or radius pick that snaps to nothing', () => {
    const commits: ToolCommit[] = [];
    const canvas = mountCircleTool('CircleDraw', commits);

    click(canvas, clientOf(60, 160)); // off-target center: ignored
    click(canvas, clientOf(100, 100)); // snapped center
    click(canvas, clientOf(170, 160)); // off-target radius point: ignored
    expect(commits).toEqual([]);
    click(canvas, clientOf(141, 101)); // snapped radius point

    expect(commits).toHaveLength(1);
    expect(commits[0].points).toEqual(TARGETS);
  });

  it('Free Circle keeps the raw point where nothing is near, and still snaps when it is', () => {
    const commits: ToolCommit[] = [];
    const canvas = mountCircleTool('CircleDrawFree', commits);

    click(canvas, clientOf(101, 99)); // near a target: snaps
    click(canvas, clientOf(170, 160)); // nothing near: raw point

    expect(commits).toHaveLength(1);
    expect(commits[0].points).toEqual([
      { x: 100, y: 100 },
      { x: 170, y: 160 },
    ]);
  });
});

/**
 * The Hold still pick at the wiring level (`implementation-plans/hold-still-face.md`,
 * D3): while it is armed it takes the primary press ahead of every tool, a
 * click in place picks at its model point, a drag picks nothing, the pointer's
 * face is asked on every move, and the camera and the erase gesture keep
 * their buttons.
 */
describe('the Hold still pick', () => {
  beforeEach(() => {
    facePick.armed = true;
    facePick.claims = true;
    facePick.hover.mockClear();
    facePick.pick.mockClear();
    facePick.clear.mockClear();
  });

  afterEach(() => {
    facePick.armed = false;
  });

  /** The canvas, with what reaches a tool or the selection recorded. */
  function mountRecording() {
    const reached: unknown[] = [];
    act(() =>
      root?.render(
        <CreasePatternWebglCanvas
          {...props()}
          activeToolInputMode="drag-line"
          activeToolClickAction={null}
          activeToolOperationId="DrawCreaseFree"
          onToolCommit={(commit) => reached.push(['commit', commit])}
          onSelect={(hit) => reached.push(['select', hit])}
          onBoxSelect={(...args) => reached.push(['box', args])}
          onEraseBox={(points) => reached.push(['erase', points])}
          onEraseLine={(id) => reached.push(['erase-line', id])}
        />
      )
    );
    const canvas = container!.querySelector('canvas')!;
    canvas.setPointerCapture = () => {};
    canvas.releasePointerCapture = () => {};
    canvas.hasPointerCapture = () => true;
    return { canvas, reached };
  }

  function gesture(
    canvas: HTMLCanvasElement,
    from: { clientX: number; clientY: number },
    to: { clientX: number; clientY: number },
    button = 0
  ) {
    act(() => {
      canvas.dispatchEvent(
        new PointerEvent('pointerdown', {
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
          button,
          buttons: button === 2 ? 2 : 1,
          ...from,
        })
      );
      canvas.dispatchEvent(
        new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', buttons: 1, ...to })
      );
      canvas.dispatchEvent(
        new PointerEvent('pointerup', {
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
          button,
          buttons: 0,
          ...to,
        })
      );
    });
  }

  it('picks at a click’s model point, and no tool or selection sees it', () => {
    const { canvas, reached } = mountRecording();
    gesture(canvas, clientOf(40, 60), clientOf(40, 60));
    expect(facePick.pick).toHaveBeenCalledTimes(1);
    expect(facePick.pick).toHaveBeenCalledWith({ x: 40, y: 60 });
    expect(reached).toEqual([]);
  });

  it('picks nothing on a drag, and still no tool sees it', () => {
    const { canvas, reached } = mountRecording();
    gesture(canvas, clientOf(40, 60), clientOf(90, 120));
    expect(facePick.pick).not.toHaveBeenCalled();
    expect(reached).toEqual([]);
  });

  it('asks for the face under the pointer as it moves', () => {
    const { canvas } = mountRecording();
    act(() => {
      canvas.dispatchEvent(
        new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', ...clientOf(30, 20) })
      );
    });
    expect(facePick.hover).toHaveBeenLastCalledWith({ x: 30, y: 20 });
  });

  it('shows the pointer over a face, by what the pick says and not by the move', () => {
    const { canvas } = mountRecording();
    const say = (hovering: boolean) =>
      act(() => {
        facePick.hovering = hovering;
        facePick.onHovering();
      });
    say(true);
    expect(canvas.style.cursor).toBe('pointer');
    say(false);
    expect(canvas.style.cursor).toBe('');
  });

  it('leaves the right button its erase, and the tool its press once the pick is off', () => {
    const { canvas, reached } = mountRecording();
    gesture(canvas, clientOf(100, 100), clientOf(100, 100), 2);
    expect(facePick.pick).not.toHaveBeenCalled();
    expect(reached).toEqual([['erase-line', 1]]);

    facePick.armed = false;
    gesture(canvas, clientOf(40, 60), clientOf(40, 60));
    expect(facePick.pick).not.toHaveBeenCalled();
  });

  it('claims a primary press over its figure’s paper from a layer above, crease or none', () => {
    mountRecording();
    const surface = cpSurfacePress()!;
    // Empty space, which an image beneath would otherwise keep.
    expect(surface.pressClaim(pressAt(clientOf(100, 180)))).toBe('crease');
    expect(surface.hoverCursor({ button: 0, metaKey: false, ...clientOf(100, 180) })).toBe(
      'pointer'
    );
    // Pan still outranks it.
    expect(surface.pressClaim({ ...pressAt(clientOf(100, 180)), metaKey: true })).toBe('pan');
    // Off its figure's paper the layer keeps its press.
    facePick.claims = false;
    expect(surface.pressClaim(pressAt(clientOf(100, 180)))).toBeNull();
  });
});

/**
 * What an eraser click takes, as Oriedita's eraser does: hidden aux lines like
 * any other (the switch only changes what is drawn, never what an erase
 * reaches), only the Filter's type for the Eraser's own click, and anything for
 * a right-click.
 */
describe('what an eraser click takes', () => {
  /** 4 below the crease, so a click at y = 103 is 1 from it and 3 from the crease. */
  const AUX = { a: { x: 0, y: 104 }, b: { x: 200, y: 104 }, color: 'Cyan3' };
  /** Far from everything else. */
  const LONE_AUX = { a: { x: 0, y: 160 }, b: { x: 200, y: 160 }, color: 'Cyan3' };

  afterEach(() => {
    useSettingsStore.setState({ cpAuxLinesVisible: true });
  });

  function mountRecording(overrides: Partial<CreasePatternWebglCanvasProps> = {}) {
    const reached: unknown[] = [];
    act(() =>
      root?.render(
        <CreasePatternWebglCanvas
          {...props()}
          lineSegments={[CREASE, AUX, LONE_AUX]}
          activeToolInputMode="drag-line"
          activeToolClickAction={null}
          activeToolOperationId="DrawCreaseFree"
          onEraseLine={(id) => reached.push(['erase-line', id])}
          onEraseBox={() => reached.push(['erase-box'])}
          onRequestContextMenu={(request) => reached.push(['menu', request.target.kind])}
          {...overrides}
        />
      )
    );
    const canvas = container!.querySelector('canvas')!;
    canvas.setPointerCapture = () => {};
    canvas.releasePointerCapture = () => {};
    canvas.hasPointerCapture = () => true;
    return { canvas, reached };
  }

  function click(canvas: HTMLCanvasElement, at: { clientX: number; clientY: number }, button = 0) {
    const buttons = button === 2 ? 2 : 1;
    act(() => {
      canvas.dispatchEvent(
        new PointerEvent('pointerdown', {
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
          button,
          buttons,
          ...at,
        })
      );
      canvas.dispatchEvent(
        new PointerEvent('pointerup', {
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
          button,
          buttons: 0,
          ...at,
        })
      );
    });
  }

  const ERASER_TOOL = {
    activeToolInputMode: 'drag-box',
    activeToolClickAction: 'erase',
    activeToolOperationId: 'LineSegmentDelete',
  } as const;

  it('erases the nearer aux line on a right-click, shown or hidden', () => {
    const { canvas, reached } = mountRecording();
    click(canvas, clientOf(100, 103), 2);
    useSettingsStore.setState({ cpAuxLinesVisible: false });
    click(canvas, clientOf(100, 103), 2);
    expect(reached).toEqual([
      ['erase-line', 2],
      ['erase-line', 2],
    ]);
  });

  it('erases the nearer hidden aux line with the Eraser tool, not the crease beside it', () => {
    useSettingsStore.setState({ cpAuxLinesVisible: false });
    const { canvas, reached } = mountRecording(ERASER_TOOL);
    click(canvas, clientOf(100, 103));
    expect(reached).toEqual([['erase-line', 2]]);
  });

  it('erases a lone hidden aux line, and a right-click there erases it instead of opening the menu', () => {
    useSettingsStore.setState({ cpAuxLinesVisible: false });
    const { canvas, reached } = mountRecording(ERASER_TOOL);
    click(canvas, clientOf(100, 160));
    click(canvas, clientOf(100, 160), 2);
    expect(reached).toEqual([
      ['erase-line', 3],
      ['erase-line', 3],
    ]);
  });

  it('takes only its Filter’s type with the Eraser tool, never reaching past the nearest line', () => {
    const { canvas, reached } = mountRecording({ ...ERASER_TOOL, eraseLineType: 'Edge' });
    // Nearest is the aux line, 1 away: no edge is taken in its place.
    click(canvas, clientOf(100, 103));
    // Nearest is the edge, 2 away.
    click(canvas, clientOf(100, 98));
    expect(reached).toEqual([['erase-line', 1]]);
  });

  it('takes what is under a right-click that wobbles under the click threshold, not a box', () => {
    const { canvas, reached } = mountRecording();
    const to = clientOf(102, 101);
    act(() => {
      canvas.dispatchEvent(
        new PointerEvent('pointerdown', {
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
          button: 2,
          buttons: 2,
          ...clientOf(100, 98),
        })
      );
      canvas.dispatchEvent(
        new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', buttons: 2, ...to })
      );
      canvas.dispatchEvent(
        new PointerEvent('pointerup', {
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
          button: 2,
          buttons: 0,
          ...to,
        })
      );
    });
    expect(reached).toEqual([['erase-line', 1]]);
  });

  it('takes anything on a right-click, whatever the Eraser’s Filter', () => {
    const { canvas, reached } = mountRecording({ ...ERASER_TOOL, eraseLineType: 'Aux' });
    click(canvas, clientOf(100, 98), 2);
    expect(reached).toEqual([['erase-line', 1]]);
  });
});

/**
 * What the eraser lights up before it erases, as Oriedita's does: whatever the
 * release would take as things stand, drawn as a selected crease or circle is.
 * Hidden aux lines light up with the rest, since the eraser takes them.
 */
describe('what the eraser lights up', () => {
  /** 4 below the crease, as in the click tests above. */
  const AUX = { a: { x: 0, y: 104 }, b: { x: 200, y: 104 }, color: 'Cyan3' };
  const LONE_AUX = { a: { x: 0, y: 160 }, b: { x: 200, y: 160 }, color: 'Cyan3' };
  const LINES = [CREASE, AUX, LONE_AUX];
  /** Its ring's top is at y = 210. */
  const CIRCLE = { x: 100, y: 230, r: 20 };
  const ERASER_TOOL = {
    activeToolInputMode: 'drag-box',
    activeToolClickAction: 'erase',
    activeToolOperationId: 'LineSegmentDelete',
  } as const;

  // One Dark rings a circle in the gold it selects with, so a lit circle would
  // look like any other; a selection colour of its own tells them apart.
  let themeSelection = '';
  beforeEach(() => {
    vi.useFakeTimers();
    const rootStyle = document.documentElement.style;
    themeSelection = rootStyle.getPropertyValue('--cp-selection');
    rootStyle.setProperty('--cp-selection', '#ff0000');
  });

  afterEach(() => {
    vi.useRealTimers();
    useSettingsStore.setState({ cpAuxLinesVisible: true });
    const rootStyle = document.documentElement.style;
    if (themeSelection) rootStyle.setProperty('--cp-selection', themeSelection);
    else rootStyle.removeProperty('--cp-selection');
  });

  /** The canvas over `LINES` and `CIRCLE`, a crease tool armed unless overridden. */
  function render(overrides: Partial<CreasePatternWebglCanvasProps> = {}) {
    act(() =>
      root?.render(
        <CreasePatternWebglCanvas
          {...props()}
          lineSegments={LINES}
          circles={[CIRCLE]}
          activeToolInputMode="drag-line"
          activeToolClickAction={null}
          activeToolOperationId="DrawCreaseFree"
          {...overrides}
        />
      )
    );
    const canvas = container!.querySelector('canvas')!;
    canvas.setPointerCapture = () => {};
    canvas.releasePointerCapture = () => {};
    canvas.hasPointerCapture = () => true;
    return canvas;
  }

  /** Dispatch a pointer event, then let a frame run: the highlight waits for one. */
  function pointer(
    canvas: HTMLCanvasElement,
    type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointerleave',
    at: { clientX: number; clientY: number },
    button: 0 | 2 | null = null
  ) {
    act(() => {
      canvas.dispatchEvent(
        new PointerEvent(type, {
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
          button: button ?? -1,
          buttons: button === null || type === 'pointerup' ? 0 : button === 2 ? 2 : 1,
          ...at,
        })
      );
      vi.advanceTimersByTime(32);
    });
  }

  /** How the last strokes uploaded draw each of `LINES`: its colour and width. */
  function lineLooks(): string[] {
    const strokes = uploads.strokes!;
    return LINES.map(({ a, b }) => {
      for (let slot = 0; slot < strokes.widthMul.length; slot++) {
        const at = strokes.a.subarray(slot * 2, slot * 2 + 2);
        const to = strokes.b.subarray(slot * 2, slot * 2 + 2);
        if (at[0] === a.x && at[1] === a.y && to[0] === b.x && to[1] === b.y) {
          return `${strokes.color.subarray(slot * 4, slot * 4 + 4).join()} × ${strokes.widthMul[slot]}`;
        }
      }
      throw new Error('a line was not drawn');
    });
  }

  /** How the last points uploaded draw `CIRCLE`'s ring. */
  function circleLook(): string {
    const points = uploads.points!;
    for (let i = 0; i < points.count; i++) {
      const at = points.center.subarray(i * 2, i * 2 + 2);
      if (points.screenSpace[i] === 0 && at[0] === CIRCLE.x && at[1] === CIRCLE.y) {
        return points.stroke.subarray(i * 4, i * 4 + 4).join();
      }
    }
    throw new Error('the circle was not drawn');
  }

  /** How a selected line and a selected circle draw. */
  function selectedLooks(): { line: string; circle: string } {
    render({ selectedLineIds: [1], selectedCircleIds: [1] });
    return { line: lineLooks()[0], circle: circleLook() };
  }

  /** The lines and the circle the canvas draws lit: exactly as selected ones draw. */
  function lit(selected: { line: string; circle: string }) {
    return {
      lines: lineLooks().flatMap((look, index) => (look === selected.line ? [index + 1] : [])),
      circle: circleLook() === selected.circle,
    };
  }

  it('lights up what a click would take as the Eraser hovers, a hidden aux line included', () => {
    const selected = selectedLooks();
    act(() => useSettingsStore.setState({ cpAuxLinesVisible: false }));
    const canvas = render(ERASER_TOOL);
    pointer(canvas, 'pointermove', clientOf(100, 103));
    expect(lit(selected)).toEqual({ lines: [2], circle: false });
    pointer(canvas, 'pointermove', clientOf(100, 98));
    expect(lit(selected)).toEqual({ lines: [1], circle: false });
    pointer(canvas, 'pointermove', clientOf(100, 211));
    expect(lit(selected)).toEqual({ lines: [], circle: true });
    pointer(canvas, 'pointerleave', clientOf(100, 211));
    expect(lit(selected)).toEqual({ lines: [], circle: false });
  });

  it('lights up nothing where the Eraser’s Filter takes nothing', () => {
    const selected = selectedLooks();
    const canvas = render({ ...ERASER_TOOL, eraseLineType: 'Edge' });
    // Nearest is the aux line, which an Edge eraser leaves.
    pointer(canvas, 'pointermove', clientOf(100, 103));
    expect(lit(selected)).toEqual({ lines: [], circle: false });
    // Only Any takes circles.
    pointer(canvas, 'pointermove', clientOf(100, 211));
    expect(lit(selected)).toEqual({ lines: [], circle: false });
    // The crease is an edge, which it takes.
    pointer(canvas, 'pointermove', clientOf(100, 98));
    expect(lit(selected)).toEqual({ lines: [1], circle: false });
  });

  it('lights up what the Eraser’s box holds of its Filter’s type, until the release', () => {
    const selected = selectedLooks();
    act(() => useSettingsStore.setState({ cpAuxLinesVisible: false }));
    const canvas = render({ ...ERASER_TOOL, eraseLineType: 'Aux' });
    pointer(canvas, 'pointerdown', clientOf(50, 90), 0);
    // Holds every line, and the circle's centre.
    pointer(canvas, 'pointermove', clientOf(150, 240), 0);
    expect(lit(selected)).toEqual({ lines: [2, 3], circle: false });
    pointer(canvas, 'pointerup', clientOf(150, 240), 0);
    expect(lit(selected)).toEqual({ lines: [], circle: false });
  });

  it('lights up everything a right-drag’s box holds, whatever the tool', () => {
    const selected = selectedLooks();
    const canvas = render();
    pointer(canvas, 'pointerdown', clientOf(50, 90), 2);
    pointer(canvas, 'pointermove', clientOf(150, 240), 2);
    expect(lit(selected)).toEqual({ lines: [1, 2, 3], circle: true });
    pointer(canvas, 'pointerup', clientOf(150, 240), 2);
    expect(lit(selected)).toEqual({ lines: [], circle: false });
  });

  it('lights up what a right-press would take, unless its release opens a menu instead', () => {
    const selected = selectedLooks();
    let canvas = render();
    pointer(canvas, 'pointerdown', clientOf(100, 211), 2);
    expect(lit(selected)).toEqual({ lines: [], circle: true });
    pointer(canvas, 'pointerup', clientOf(100, 211), 2);
    // With something selected, a right-click opens the selection menu and
    // erases nothing: only the selection stays lit.
    canvas = render({ selectedLineIds: [3] });
    pointer(canvas, 'pointerdown', clientOf(100, 98), 2);
    expect(lit(selected)).toEqual({ lines: [3], circle: false });
    pointer(canvas, 'pointerup', clientOf(100, 98), 2);
  });
});

/**
 * The vertex tools while aux lines are hidden: they grab the dots Edit draws,
 * and no others. A dot only hidden aux lines end at is gone, so a press there
 * starts nothing; a pinned one still shows, so Pin Vertex can take it back.
 */
describe('the vertex tools while aux lines are hidden', () => {
  /** Two aux segments meeting at (100, 100), where no crease ends. */
  const AUX_JUNCTION = [
    { a: { x: 100, y: 100 }, b: { x: 0, y: 100 }, color: 'Cyan3' },
    { a: { x: 100, y: 100 }, b: { x: 100, y: 0 }, color: 'Cyan3' },
  ];
  const VERTICES = [
    { x: 100, y: 100 },
    { x: 0, y: 100 },
    { x: 100, y: 0 },
  ];

  afterEach(() => {
    useSettingsStore.setState({ cpAuxLinesVisible: true });
    cpTransformPreviewStore.set(null);
  });

  function mountVertexTool(
    mode: 'drag-vertex' | 'pick-vertex',
    pinnedVertices: { x: number; y: number }[] = []
  ) {
    const commits: ToolCommit[] = [];
    act(() =>
      root?.render(
        <CreasePatternWebglCanvas
          {...props()}
          lineSegments={AUX_JUNCTION}
          vertices={VERTICES}
          pinnedVertices={pinnedVertices}
          activeToolInputMode={mode}
          activeToolClickAction={null}
          activeToolOperationId={mode === 'drag-vertex' ? 'VertexMove' : 'VertexPin'}
          onToolCommit={(commit) => commits.push(commit)}
        />
      )
    );
    return { canvas: container!.querySelector('canvas')!, commits };
  }

  it('Move Vertex grabs a dot only aux lines end at while they show, not once hidden', () => {
    const shown = mountVertexTool('drag-vertex');
    drag(shown.canvas, clientOf(100, 100), clientOf(140, 130));
    expect(shown.commits).toHaveLength(1);

    useSettingsStore.setState({ cpAuxLinesVisible: false });
    const hidden = mountVertexTool('drag-vertex');
    drag(hidden.canvas, clientOf(100, 100), clientOf(140, 130));
    expect(hidden.commits).toEqual([]);
  });

  it('Pin Vertex cannot pin a hidden dot, and can still unpin a pinned one', () => {
    useSettingsStore.setState({ cpAuxLinesVisible: false });
    const unpinned = mountVertexTool('pick-vertex');
    drag(unpinned.canvas, clientOf(100, 100), clientOf(100, 100));
    expect(unpinned.commits).toEqual([]);

    const pinned = mountVertexTool('pick-vertex', [{ x: 100, y: 100 }]);
    drag(pinned.canvas, clientOf(100, 100), clientOf(100, 100));
    expect(pinned.commits).toHaveLength(1);
    expect(pinned.commits[0].points?.[0]).toEqual({ x: 100, y: 100 });
  });
});

/**
 * Escape, in each way a tool takes its input. What is half placed is dropped, so
 * the next click starts the tool over. A box, a lasso and a text box go on under
 * the button that draws them, and a pin is set by the press itself.
 */
describe('Escape on the canvas', () => {
  type Point = readonly [number, number];
  interface Gesture {
    readonly mode: ActiveToolMode;
    readonly canvas?: Partial<CreasePatternWebglCanvasProps>;
    readonly start: (hand: CanvasHand) => void;
    readonly finish: (hand: CanvasHand) => void;
    readonly escapeDropsIt: boolean;
  }

  class CanvasHand {
    constructor(private readonly canvas: HTMLCanvasElement) {
      canvas.setPointerCapture = () => {};
      canvas.releasePointerCapture = () => {};
      canvas.hasPointerCapture = () => true;
    }

    private send(type: string, [x, y]: Point, held: boolean): void {
      const at = { pointerId: 1, pointerType: 'mouse', isPrimary: true, ...clientOf(x, y) };
      const event = new PointerEvent(type, { ...at, button: 0, buttons: held ? 1 : 0 });
      act(() => void this.canvas.dispatchEvent(event));
    }

    move = (to: Point) => this.send('pointermove', to, false);
    press = (at: Point) => this.send('pointerdown', at, true);
    drag = (to: Point) => this.send('pointermove', to, true);
    release = (at: Point) => this.send('pointerup', at, false);
    click = (at: Point) => {
      this.press(at);
      this.release(at);
    };
  }

  const A: Point = [20, 40];
  const B: Point = [80, 40];
  const C: Point = [80, 70];
  const D: Point = [20, 70];
  /** Creases 1 and 2, crossing at (100, 100). */
  const CROSS = [CREASE, { a: { x: 100, y: 0 }, b: { x: 100, y: 200 }, color: 'Red1' }];
  const ON_FIRST: Point = [40, 100];
  const ON_SECOND: Point = [100, 40];

  const GESTURES: Record<string, Gesture> = {
    'a line whose start is set': {
      mode: 'drag-line',
      start: (hand) => hand.click(A),
      finish: (hand) => hand.click(B),
      escapeDropsIt: true,
    },
    'a line being dragged': {
      mode: 'drag-line',
      start: (hand) => {
        hand.press(A);
        hand.drag(B);
      },
      finish: (hand) => hand.release(B),
      escapeDropsIt: true,
    },
    'an angle restricted line whose start is set': {
      mode: 'angle-drag',
      start: (hand) => hand.click(A),
      finish: (hand) => hand.click(B),
      escapeDropsIt: true,
    },
    'one point of two': {
      mode: 'sequence',
      canvas: { activeToolStepKinds: ['point', 'point'] },
      start: (hand) => hand.click(A),
      finish: (hand) => hand.click(B),
      escapeDropsIt: true,
    },
    'one point of a mirror line’s three': {
      mode: 'sequence',
      canvas: { activeToolDualMirror: true },
      start: (hand) => hand.click(A),
      finish: (hand) => {
        hand.click(B);
        hand.click(C);
      },
      escapeDropsIt: true,
    },
    'the base of converging lines': {
      mode: 'sequence',
      canvas: {
        activeToolConverging: true,
        toolCommandPreviewPoints: [{ x: C[0], y: C[1] }],
      },
      start: (hand) => {
        hand.click(A);
        hand.click(B);
      },
      finish: (hand) => hand.click(C),
      escapeDropsIt: true,
    },
    'an angle to bisect': {
      mode: 'sequence',
      canvas: { activeToolSquareBisector: true },
      start: (hand) => {
        for (const point of [A, B, C]) hand.click(point);
      },
      finish: (hand) => hand.click(D),
      escapeDropsIt: true,
    },
    'one crease of two': {
      mode: 'line-entity',
      canvas: { activeToolLineCount: 2, lineSegments: CROSS },
      start: (hand) => hand.click(ON_FIRST),
      finish: (hand) => hand.click(ON_SECOND),
      escapeDropsIt: true,
    },
    'a crease to extend': {
      mode: 'lengthen',
      start: (hand) => hand.click(ON_FIRST),
      finish: (hand) => hand.click(A),
      escapeDropsIt: true,
    },
    'a line drawn over creases to extend': {
      mode: 'lengthen',
      start: (hand) => {
        hand.press([40, 80]);
        hand.drag([40, 120]);
      },
      finish: (hand) => {
        hand.release([40, 120]);
        hand.click(A);
      },
      escapeDropsIt: true,
    },
    'a vertex being moved': {
      mode: 'drag-vertex',
      canvas: { vertices: [CREASE.a, CREASE.b] },
      start: (hand) => {
        hand.press([CREASE.a.x, CREASE.a.y]);
        hand.drag(A);
      },
      finish: (hand) => hand.release(A),
      escapeDropsIt: true,
    },
    'a box being drawn': {
      mode: 'drag-box',
      start: (hand) => {
        hand.press(A);
        hand.drag(C);
      },
      finish: (hand) => hand.release(C),
      escapeDropsIt: false,
    },
    'a lasso being drawn': {
      mode: 'drag-path',
      start: (hand) => {
        hand.press(A);
        for (const point of [B, C, D]) hand.drag(point);
      },
      finish: (hand) => hand.release(D),
      escapeDropsIt: false,
    },
    'a text box being drawn': {
      mode: 'text',
      start: (hand) => {
        hand.press(A);
        hand.drag(C);
      },
      finish: (hand) => hand.release(C),
      escapeDropsIt: false,
    },
    'a vertex just pinned': {
      mode: 'pick-vertex',
      canvas: { vertices: [CREASE.a, CREASE.b] },
      start: (hand) => hand.press([CREASE.a.x, CREASE.a.y]),
      finish: (hand) => hand.release([CREASE.a.x, CREASE.a.y]),
      escapeDropsIt: false,
    },
  };

  let made = 0;
  function mountGesture({ mode, canvas }: Gesture): CanvasHand {
    made = 0;
    const make = () => void (made += 1);
    act(() => root?.render(null));
    act(() =>
      root?.render(
        <CreasePatternWebglCanvas
          {...props()}
          activeToolClickAction={null}
          {...canvas}
          activeToolInputMode={mode}
          onToolCommit={make}
          onTextCreateBox={make}
        />
      )
    );
    return new CanvasHand(container!.querySelector('canvas')!);
  }
  const escape = () =>
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));

  afterEach(() => cpTransformPreviewStore.set(null));

  it('is held here for every way a tool takes its input', () => {
    const held = new Set(Object.values(GESTURES).map(({ mode }) => mode));
    expect([...held].sort()).toEqual([...CP_ACTIVE_TOOL_MODES].sort());
  });

  it.each(Object.entries(GESTURES))('with %s', (_name, gesture) => {
    const { start, finish, escapeDropsIt } = gesture;
    const undisturbed = mountGesture(gesture);
    start(undisturbed);
    finish(undisturbed);
    expect(made).toBe(1);

    const hand = mountGesture(gesture);
    start(hand);
    escape();
    expect(cpTransformPreviewStore.get()).toBeNull();
    finish(hand);
    expect(made).toBe(escapeDropsIt ? 0 : 1);
  });

  it.each([
    'a line whose start is set',
    'one point of two',
    'one crease of two',
    'a crease to extend',
  ])('says that nothing is picked any more, with %s', (name) => {
    const reported: number[] = [];
    const { canvas, ...gesture } = GESTURES[name];
    const onToolPickProgress = (picked: number) => void reported.push(picked);
    const hand = mountGesture({ ...gesture, canvas: { ...canvas, onToolPickProgress } });
    gesture.start(hand);
    escape();
    expect(reported).toEqual([1, 0]);
  });

  /** Voronoi's points wait in the tool, not on the canvas. */
  const voronoi = (canvas: Partial<CreasePatternWebglCanvasProps>): Gesture => ({
    mode: 'sequence',
    canvas: { activeToolVoronoi: true, ...canvas },
    start: noop,
    finish: noop,
    escapeDropsIt: true,
  });

  it('takes Voronoi’s points away', () => {
    const changes: unknown[] = [];
    mountGesture(
      voronoi({
        voronoiSeeds: [{ x: 20, y: 40 }],
        onVoronoiSeedsChange: (seeds) => changes.push(seeds),
      })
    );
    escape();
    expect(changes).toEqual([[]]);
  });

  describe('and another file opened over the pattern', () => {
    /** On the grid, and clear of the pattern's two creases. */
    const FROM: Point = [50, 50];
    const TO: Point = [150, 50];
    const ON_ONE: Point = [75, 0];
    const ON_OTHER: Point = [0, 75];
    const TOOLS = {
      DrawCreaseFree: [FROM, TO],
      DrawCreaseAngleRestricted5: [FROM, TO],
      FishBoneDraw: [FROM, TO],
      SymmetricDraw: [FROM, [150, 150], TO],
      PerpendicularDraw: [FROM, [150, 0]],
      LengthenCrease: [[50, 0], FROM],
      DisplayLengthBetweenPoints1: [FROM, TO],
    } satisfies Partial<Record<OristudioCpOperationId, readonly Point[]>>;

    let edit: Hand | null = null;
    afterEach(() => {
      edit?.letGo();
      edit = null;
    });

    const done = ({ editor, measure }: Hand) =>
      vi.mocked(editor.runCommand).mock.calls.length + measure.window.measurements.length;
    async function takeUp(
      operation: OristudioCpOperationId,
      canvas: Partial<CreasePatternWebglCanvasProps> = {}
    ) {
      edit?.letGo();
      edit = toolInHand({}, {}, (session) => (
        <CreasePatternWebglCanvas
          {...props()}
          {...canvas}
          lineSegments={patternOpen().document.crease_pattern.line_segments}
          {...session.input.canvas}
        />
      ));
      vi.mocked(edit.editor.previewCommand).mockResolvedValue(preview({ measurement: 1 }));
      await edit.pick(operation);
      return { edit, hand: new CanvasHand(edit.container.querySelector('canvas')!) };
    }
    async function begin(operation: OristudioCpOperationId, first: Point) {
      const held = await takeUp(operation);
      await act(async () => held.hand.click(first));
      return held;
    }

    it.each(Object.entries(TOOLS))('nothing half placed stays of %s', async (name, points) => {
      const operation = name as OristudioCpOperationId;
      const [first, ...rest] = points as readonly Point[];
      const { edit, hand } = await begin(operation, first);
      const step = () => edit.tool.toolState.stepIndex;
      expect([step(), edit.tool.inputPending]).toEqual([1, true]);

      act(() => edit.editor.setState({ document: patternOpen(2) }));
      expect(edit.tool.toolState.activeOperationId).toBe(operation);
      expect([step(), edit.tool.inputPending]).toEqual([0, false]);
      expect(edit.session.cancelOnCanvas()).toBe(false);

      for (const point of rest) await act(async () => hand.click(point));
      expect(done(edit)).toBe(0);
    });

    it.each(Object.entries(TOOLS))('(%s takes no more than this)', async (name, points) => {
      const [first, ...rest] = points as readonly Point[];
      const { edit, hand } = await begin(name as OristudioCpOperationId, first);
      for (const point of rest) await act(async () => hand.click(point));
      expect(done(edit)).toBe(1);
    });

    /** Its first pick says whether it takes two creases or three points. */
    it.each([
      ['a crease, then points', ON_ONE, [FROM, [150, 150], TO]],
      ['a point, then creases', FROM, [ON_ONE, ON_OTHER]],
    ] as const)('Mirror Line asks anew what it takes: %s', async (_name, first, next) => {
      const { edit, hand } = await begin('SymmetricDraw', first);
      act(() => edit.editor.setState({ document: patternOpen(2) }));
      for (const point of next.slice(0, -1)) await act(async () => hand.click(point));
      expect(done(edit)).toBe(0);
      await act(async () => hand.click(next[next.length - 1]));
      expect(done(edit)).toBe(1);
    });

    it.each([
      'CreaseSelect',
      'LineSegmentDelete',
      'CreaseToggleMv',
      'SelectLasso',
      'Text',
    ] as const)('lets go of what %s was drawing under the button', async (operation) => {
      const drawn = async (opensAnother: boolean) => {
        const onTextCreateBox = vi.fn();
        const { edit, hand } = await takeUp(operation, { onTextCreateBox });
        hand.press(FROM);
        hand.drag([150, 150]);
        hand.drag([50, 150]);
        if (opensAnother) act(() => edit.editor.setState({ document: patternOpen(2) }));
        hand.drag([60, 150]);
        await act(async () => hand.release([60, 150]));
        return done(edit) + onTextCreateBox.mock.calls.length;
      };
      expect(await drawn(false)).toBe(1);
      expect(await drawn(true)).toBe(0);
    });

    it('it stays while the pattern is only edited', async () => {
      const { edit, hand } = await begin('DrawCreaseFree', FROM);
      act(() => edit.editor.setState({ document: { ...patternOpen() } }));
      await act(async () => hand.click(TO));
      expect(done(edit)).toBe(1);
    });
  });

  describe('asked for by a screen of its own', () => {
    /** Presses Escape by the canvas's own handle, which answers whether it did anything. */
    function mountWithCancel(gesture: Gesture) {
      const cancelInputRef = createRef<() => boolean>();
      const hand = mountGesture({ ...gesture, canvas: { ...gesture.canvas, cancelInputRef } });
      const cancel = () => {
        let did: boolean | undefined;
        act(() => void (did = cancelInputRef.current?.()));
        return did;
      };
      return { hand, cancel };
    }

    it.each(Object.entries(GESTURES))('it says whether it dropped %s', (_name, gesture) => {
      const { hand, cancel } = mountWithCancel(gesture);
      hand.move(B);
      hand.move([CREASE.a.x, CREASE.a.y]);
      expect(cancel()).toBe(false);

      gesture.start(hand);
      expect(cancel()).toBe(gesture.escapeDropsIt);
      expect(cancel()).toBe(false);

      gesture.finish(hand);
      expect(made).toBe(gesture.escapeDropsIt ? 0 : 1);
    });

    it('it has nothing to drop once the gesture is finished', () => {
      for (const gesture of Object.values(GESTURES)) {
        const { hand, cancel } = mountWithCancel(gesture);
        gesture.start(hand);
        gesture.finish(hand);
        expect(cancel()).toBe(false);
      }
    });

    it('it goes by the points Voronoi has', () => {
      expect(mountWithCancel(voronoi({ voronoiSeeds: [{ x: 20, y: 40 }] })).cancel()).toBe(true);
      expect(mountWithCancel(voronoi({ voronoiSeeds: [] })).cancel()).toBe(false);
    });
  });
});
