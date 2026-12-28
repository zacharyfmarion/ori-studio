import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The session as the canvas reads it, without the worker: the flat sheet on
 * screen, nothing landed yet, every verb a spy. The canvas's wiring is the
 * subject — which surfaces mount and what each is handed — not the engine.
 */
const session = vi.hoisted(() => {
  const node = {
    status: 'pending' as const,
    path: null,
    state: null,
    fingerprint: null,
    summary: null,
    report: null,
    refusal: null,
  };
  const surface = {
    cursor: node,
    cursorId: null,
    readOnly: false,
    pending: { status: 'idle' as const },
    analysis: { status: 'idle' as const },
    insert: { status: 'idle' as const },
    error: null,
    analyse: () => Promise.resolve({ status: 'unavailable', reason: 'no-state' }),
    preview: () => Promise.resolve({ status: 'unavailable', reason: 'no-state' }),
    commitStep: () => Promise.resolve({ status: 'unavailable', reason: 'no-state' }),
    insertStep: () => Promise.resolve({ status: 'unavailable', reason: 'no-state' }),
    confirmInsert: () => false,
    cancelInsert: () => false,
    cancel: () => undefined,
    withState: () => Promise.resolve({ status: 'unavailable', reason: 'no-state' }),
    withNode: () => Promise.resolve({ status: 'unavailable', reason: 'no-state' }),
    withCursor: () => Promise.resolve({ status: 'unavailable', reason: 'no-state' }),
    query: () => Promise.resolve({ status: 'unavailable', reason: 'no-state' }),
    peek: () => null,
    resolveOrders: () => Promise.resolve({ status: 'unavailable', reason: 'no-state' }),
    axiomRoots: () => Promise.resolve({ status: 'unavailable', reason: 'no-state' }),
    retry: () => undefined,
  };
  const snapshot = {
    readOnly: false,
    cursor: null,
    sequence: null,
    sheet: node,
    nodes: new Map(),
    activePath: [],
    pending: { status: 'idle' as const },
    insert: { status: 'idle' as const },
  };
  return { node, surface, snapshot };
});

vi.mock('../../../fold/session/useFoldSession', () => ({
  useFoldSession: () => session.surface,
  useFoldSessionState: (selector: (snapshot: unknown) => unknown) => selector(session.snapshot),
  useFoldCursor: () => session.node,
  useFoldNode: () => null,
  useFoldNodeQuery: () => null,
  useFoldStateQuery: () => null,
}));

/**
 * Whether each render offers Adjust spread's drag (`useFoldReveal`'s
 * `enabled`), the real hook answering; the spread it shows set by a test (the
 * step's spread, which the session-less harness has none of).
 */
const reveal = vi.hoisted(() => ({ enabled: [] as boolean[], shown: null as unknown }));
vi.mock('../../../fold/canvas/useFoldReveal', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../fold/canvas/useFoldReveal')>();
  return {
    ...actual,
    useFoldReveal: (...args: Parameters<typeof actual.useFoldReveal>) => {
      reveal.enabled.push(args[2]);
      const real = actual.useFoldReveal(...args);
      return reveal.shown ? { ...real, shown: reveal.shown as typeof real.shown } : real;
    },
  };
});

/** What a test lays over the tools' preview, a fold located: the worker-less session locates none. */
const toolPreview = vi.hoisted(() => ({ over: {} as Record<string, unknown> }));
vi.mock('../../../fold/canvas/useFoldToolPreview', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../fold/canvas/useFoldToolPreview')>();
  return {
    ...actual,
    useFoldToolPreview: (...args: Parameters<typeof actual.useFoldToolPreview>) => ({
      ...actual.useFoldToolPreview(...args),
      ...toolPreview.over,
    }),
  };
});

/**
 * The folded pane's picture laid over the posed preview's answer when a test
 * sets one: a fold short of flat's posed result over whatever state the
 * tools pick on, the answer re-posed under a drag (`anchor`) when it says so.
 */
const posedPicture = vi.hoisted(() => ({ posed: false, anchor: null as unknown }));
vi.mock('../../../fold/canvas/placed/useFoldPosedPreview', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../../fold/canvas/placed/useFoldPosedPreview')>();
  return {
    ...actual,
    useFoldPosedPreview: (...args: Parameters<typeof actual.useFoldPosedPreview>) => {
      const real = actual.useFoldPosedPreview(...args);
      const { posed, anchor } = posedPicture;
      return posed
        ? {
            ...real,
            view: { ...real.view, placed: true },
            anchor: anchor as typeof real.anchor,
            posed,
          }
        : real;
    },
  };
});

/** What the canvas hands the fold's arrow and letters layer each render, the real layer drawing it. */
const actionLayers = vi.hoisted(() => [] as Record<string, unknown>[]);
vi.mock('./FoldActionLayer', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./FoldActionLayer')>();
  return {
    ...actual,
    FoldActionLayer: (props: Parameters<typeof actual.FoldActionLayer>[0]) => {
      actionLayers.push(props as unknown as Record<string, unknown>);
      return actual.FoldActionLayer(props);
    },
  };
});

/** The state view as the session gives it, made 3D when a test says so (the predicate's answer). */
const stateView = vi.hoisted(() => ({ placed: false }));
vi.mock('../../../fold/canvas/useFoldStateView', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../fold/canvas/useFoldStateView')>();
  return {
    ...actual,
    useFoldStateView: () => {
      const view = actual.useFoldStateView();
      return stateView.placed ? { ...view, placed: true } : view;
    },
  };
});

/** The step on screen landed 3D when a test says so (the predicate's answer), what puts a flat-paper tool down. */
const landed3d = vi.hoisted(() => ({ placed: false }));
vi.mock('../../../fold/canvas/placed/foldNodePlaced', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../../fold/canvas/placed/foldNodePlaced')>();
  return {
    ...actual,
    foldCursorLandedPlaced: (...args: Parameters<typeof actual.foldCursorLandedPlaced>) =>
      landed3d.placed || actual.foldCursorLandedPlaced(...args),
  };
});

/** The 3D side's layer spread, said unavailable when a test says so (the skins fallback), the real hook answering. */
const placedSpread = vi.hoisted(() => ({ status: null as null | 'unavailable' }));

/**
 * The folded pane's layers drawn at a stand-in camera when a test asks: jsdom
 * lays nothing out, so the real pane has no camera to draw them at.
 */
const paneLayers = vi.hoisted(() => ({ drawn: false }));
vi.mock('../../../cp-workspace/surface/PaperPane', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../cp-workspace/surface/PaperPane')>();
  const camera = { origin: [0, 0], ex: [1, 0], ey: [0, 1], widthBoost: 1 };
  return {
    ...actual,
    PaperPane: (props: Parameters<typeof actual.PaperPane>[0]) => (
      <>
        <actual.PaperPane {...props} />
        {paneLayers.drawn && props.layers?.(camera as never)}
      </>
    ),
  };
});

/** The model each render hands the tool window, the real window rendering it. */
const toolWindowModels = vi.hoisted(() => [] as unknown[]);
vi.mock('../FoldToolWindow', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../FoldToolWindow')>();
  return {
    FoldToolWindow: (props: Parameters<typeof actual.FoldToolWindow>[0]) => {
      toolWindowModels.push(props.model);
      return actual.FoldToolWindow(props);
    },
  };
});

/**
 * A 3D state's picks as the canvas wires them, each hook the real one with
 * what a test sets laid over its answer: the picking the panes hit-test
 * through, the overlays, and whether the model is turning. What the canvas
 * hands on is recorded: the verbs' picking, the 3D pane's input, each pane's props.
 */
const placed3d = vi.hoisted(() => ({
  picking: null as unknown,
  overlays: null as Record<string, unknown> | null,
  pane: null as Record<string, unknown> | null,
  verbsPicking: [] as unknown[],
  paneInputs: [] as Record<string, unknown>[],
  paneProps: [] as Record<string, unknown>[],
}));
vi.mock('../../../fold/canvas/placed/useFoldPlacedTools', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../../fold/canvas/placed/useFoldPlacedTools')>();
  return {
    ...actual,
    useFoldPlacedTools: (...args: Parameters<typeof actual.useFoldPlacedTools>) => {
      const real = actual.useFoldPlacedTools(...args);
      return placed3d.picking
        ? { ...real, picking: placed3d.picking as typeof real.picking }
        : real;
    },
  };
});
vi.mock('../../../fold/canvas/placed/useFoldPlacedOverlays', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../../fold/canvas/placed/useFoldPlacedOverlays')>();
  return {
    ...actual,
    useFoldPlacedOverlays: (...args: Parameters<typeof actual.useFoldPlacedOverlays>) => {
      const real = actual.useFoldPlacedOverlays(...args);
      return placed3d.overlays ? { ...real, ...placed3d.overlays } : real;
    },
  };
});
// One mock for the 3D side: its input recorded, its spread status and turning laid over the real answer.
vi.mock('../../../fold/canvas/placed/useFoldPlacedPane', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../../fold/canvas/placed/useFoldPlacedPane')>();
  return {
    ...actual,
    useFoldPlacedPane: (...args: Parameters<typeof actual.useFoldPlacedPane>) => {
      placed3d.paneInputs.push(args[0] as unknown as Record<string, unknown>);
      const real = actual.useFoldPlacedPane(...args);
      const spread = placedSpread.status ? { ...real, spreadStatus: placedSpread.status } : real;
      return placed3d.pane ? { ...spread, ...placed3d.pane } : spread;
    },
  };
});
vi.mock('../../../fold/canvas/useFoldCanvasVerbs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../fold/canvas/useFoldCanvasVerbs')>();
  return {
    ...actual,
    useFoldCanvasVerbs: (...args: Parameters<typeof actual.useFoldCanvasVerbs>) => {
      placed3d.verbsPicking.push(args[5]);
      return actual.useFoldCanvasVerbs(...args);
    },
  };
});
vi.mock('./FoldPane', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./FoldPane')>();
  const { createElement, forwardRef } = await import('react');
  return {
    ...actual,
    FoldPane: forwardRef<unknown, Record<string, unknown>>(function RecordedFoldPane(props, ref) {
      placed3d.paneProps.push(props);
      return createElement(actual.FoldPane as never, { ...props, ref });
    }),
  };
});

import {
  isFoldAltLatched,
  resetFoldAltLatch,
  setFoldAltLatched,
} from '../../../fold/canvas/foldAltLatch';
import { foldPaneDisplay, resetFoldPaneDisplay } from '../../../fold/canvas/foldPaneDisplay';
import {
  FoldPreviewArrowsContext,
  type LayFoldPreviewArrows,
} from '../../../fold/canvas/foldPreviewArrows';
import { sequenceOf, step, valleyAt } from '../../../fold/document/foldSequence.fixtures';
import {
  resetFoldToolFavorites,
  toggleFoldToolFavorite,
} from '../../../fold/tools/foldToolFavorites';
import { foldTools } from '../../../fold/tools/foldToolState';
import {
  clearHeldModifiers,
  readHeldModifiers,
  syncHeldModifiersFromEvent,
} from '../../../keyboard/heldModifiers';
import { PHONE_MEDIA_QUERY } from '../../../platform/phoneLayout';
import { TooltipProvider } from '../../ui/Tooltip';
import { FoldCanvas } from './FoldCanvas';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

/** The canvas, its arrows laid by `lay`. */
function mount(lay: LayFoldPreviewArrows | null = null): HTMLDivElement {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() =>
    root?.render(
      <TooltipProvider delayDuration={0}>
        <FoldPreviewArrowsContext value={lay}>
          <FoldCanvas sendToEdit={<button type="button">Send to Edit</button>} />
        </FoldPreviewArrowsContext>
      </TooltipProvider>
    )
  );
  return host;
}

beforeEach(() => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
  );
  foldTools().selectTool('valley');
  foldTools().selectLineMode('axiom-2');
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
  vi.unstubAllGlobals();
  // The switches are the view's, shared with the step strip: put them back.
  resetFoldPaneDisplay();
  resetFoldToolFavorites();
  stateView.placed = false;
  landed3d.placed = false;
  reveal.enabled.length = 0;
  reveal.shown = null;
  toolPreview.over = {};
  posedPicture.posed = false;
  posedPicture.anchor = null;
  actionLayers.length = 0;
  foldTools().clear();
  placedSpread.status = null;
  paneLayers.drawn = false;
  placed3d.picking = null;
  placed3d.overlays = null;
  placed3d.pane = null;
  placed3d.verbsPicking.length = 0;
  placed3d.paneInputs.length = 0;
  placed3d.paneProps.length = 0;
});

/** The last props a pane was rendered with. */
const lastPane = (pane: 'folded' | 'crease-pattern') =>
  placed3d.paneProps.filter((props) => props.pane === pane).at(-1)!;
type Overlay = {
  points: { center: Float32Array; count: number } | null;
  strokes: { a: Float32Array; b: Float32Array; color: Float32Array; count: number } | null;
};
const overlayOf = (pane: 'folded' | 'crease-pattern') =>
  (lastPane(pane).overlay as (hovered: null) => Overlay)(null);
const strokesOf = (overlay: Overlay) =>
  Array.from({ length: overlay.strokes?.count ?? 0 }, (_, k) => ({
    a: [overlay.strokes!.a[k * 2], overlay.strokes!.a[k * 2 + 1]],
    b: [overlay.strokes!.b[k * 2], overlay.strokes!.b[k * 2 + 1]],
    color: Array.from(overlay.strokes!.color.subarray(k * 4, k * 4 + 4)),
  }));

describe("the Fold canvas's picks on a 3D state", () => {
  it("hands the verbs the 3D picking, the 3D pane the overlays' face fills, and each pane the echo, located line and held crease", () => {
    stateView.placed = true;
    const picking = { map: {}, index: () => null };
    placed3d.picking = picking;
    const fills = [{ faces: [0], color: [1, 0, 0], mix: 0.5 }];
    const red = [1, 0, 0, 1];
    placed3d.overlays = {
      faceFills: fills,
      echo: {
        kind: 'point',
        provenance: 'vertex',
        sheet: [0.3, 0.4],
        mark: null,
        scene: { x: 0.3, y: 0.4 },
      },
      located: [
        [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
        ],
      ],
      locatedInk: red,
      held: {
        folded: {
          lines: [
            [
              { x: 0, y: 1 },
              { x: 1, y: 1 },
            ],
          ],
          ink: red,
        },
        'crease-pattern': {
          lines: [
            [
              { x: 0.5, y: 0 },
              { x: 0.5, y: 1 },
            ],
          ],
          ink: red,
        },
      },
    };
    mount();
    expect(placed3d.verbsPicking.at(-1)).toBe(picking);
    expect(placed3d.paneInputs.at(-1)).toMatchObject({ faceFills: fills });
    const folded = overlayOf('folded');
    // The crease pattern's echo, marked on the folded pane where it lies.
    const dots = Array.from({ length: folded.points?.count ?? 0 }, (_, k) => [
      folded.points!.center[k * 2],
      folded.points!.center[k * 2 + 1],
    ]);
    expect(dots.some(([x, y]) => Math.abs(x! - 0.3) < 1e-6 && Math.abs(y! - 0.4) < 1e-6)).toBe(
      true
    );
    // The located line in refused ink, and the held crease, on the folded pane.
    const foldedStrokes = strokesOf(folded);
    expect(foldedStrokes).toContainEqual({ a: [0, 0], b: [1, 0], color: red });
    expect(foldedStrokes).toContainEqual(
      expect.objectContaining({ a: [0, 1], b: [1, 1], color: red })
    );
    // The held crease on the crease pattern too.
    expect(strokesOf(overlayOf('crease-pattern'))).toContainEqual(
      expect.objectContaining({ a: [0.5, 0], b: [0.5, 1], color: red })
    );
  });

  it('hands the verbs no 3D picking on a flat state', () => {
    mount();
    expect(placed3d.verbsPicking.at(-1)).toBeNull();
  });

  it.each([
    ['a drag turns it', { orbiting: true, turning: false }],
    ['it turns on its own', { orbiting: false, turning: true }],
  ])(
    "hides the folded pane's overlays and layers while %s, and shows them once it settles",
    (_, turning) => {
      stateView.placed = true;
      placed3d.overlays = {
        echo: {
          kind: 'point',
          provenance: 'vertex',
          sheet: [0.3, 0.4],
          mark: null,
          scene: { x: 0.3, y: 0.4 },
        },
      };
      placed3d.pane = turning;
      mount();
      expect(lastPane('folded').layers).toBeUndefined();
      expect(overlayOf('folded')).toEqual({ points: null, strokes: null });
      act(() => root?.unmount());
      host?.remove();
      placed3d.pane = { orbiting: false, turning: false };
      mount();
      expect(lastPane('folded').layers).toBeTypeOf('function');
      expect(overlayOf('folded').points?.count).toBeGreaterThan(0);
    }
  );
});

describe('the Fold canvas on a 3D state', () => {
  it("offers Adjust spread's drag on a flat state and never on a 3D one, where a plain drag turns the model (D9, D17)", () => {
    mount();
    expect(reveal.enabled.at(-1)).toBe(true);
    act(() => root?.unmount());
    host?.remove();
    stateView.placed = true;
    mount();
    expect(reveal.enabled.at(-1)).toBe(false);
  });

  it('puts down a tool that needs flat paper once the step on screen has landed 3D, and keeps one that works there (D6)', () => {
    foldTools().selectTool('collapse');
    mount();
    expect(foldTools().store.getState().tool).toBe('collapse');
    act(() => root?.unmount());
    host?.remove();
    landed3d.placed = true;
    mount();
    expect(foldTools().store.getState().tool).toBe('valley');
    act(() => foldTools().selectTool('petal'));
    expect(foldTools().store.getState().tool).toBe('petal');
  });

  it('says a 3D state cannot spread when the skins fallback draws it (D17)', () => {
    const readout = (canvas: HTMLElement) =>
      canvas.textContent?.includes('Spread unavailable for this state') ?? false;
    paneLayers.drawn = true;
    stateView.placed = true;
    expect(readout(mount())).toBe(false);
    act(() => root?.unmount());
    host?.remove();
    placedSpread.status = 'unavailable';
    expect(readout(mount())).toBe(true);
  });
});

/** A point pick on the flat sheet, the first of Axiom 2's. */
const POINT_PICK = {
  kind: 'point',
  provenance: 'vertex',
  sheet: [0, 0],
  mark: null,
  scene: { x: 0, y: 0 },
} as const;
/** A valley located: the flat frame's line and grip, and no plane (a flat state's picture). */
const LOCATED = {
  kind: 'fold',
  direction: 'valley',
  line: [
    { x: 0, y: 0.5 },
    { x: 1, y: 0.5 },
  ],
  spans: [],
  moving: [0],
  grip: { at: { x: 0.5, y: 0.75 }, image: { x: 0.5, y: 0.25 }, hidden_at: 0, hidden_image: null },
};
/** The last props the fold's arrow and letters layer was handed. */
const lastActionLayer = () => actionLayers.at(-1)!;

describe("the Fold canvas's spread and arrow on a 3D picture", () => {
  it("keeps a 3D state's spread while a pick is in hand or a fold located, as the strip's card draws it; a re-posed result rests", async () => {
    const { DEFAULT_FOLD_CONNECTED_SPREAD } =
      await import('../../../fold/document/foldSpreadDefaults');
    const { foldPlacedSpreadAmount } = await import('../../../fold/canvas/placed/foldPlacedSpread');
    const spread = foldPlacedSpreadAmount(DEFAULT_FOLD_CONNECTED_SPREAD);
    expect(spread).toBeGreaterThan(0);
    stateView.placed = true;
    reveal.shown = DEFAULT_FOLD_CONNECTED_SPREAD;
    mount();
    expect(placed3d.paneInputs.at(-1)).toMatchObject({ spread });
    // A pick in hand: the 3D pane keeps the spread; the marks are placed on the paper as it is drawn.
    act(() => {
      expect(foldTools().pick(POINT_PICK)).toBe(true);
    });
    expect(foldTools().store.getState().picks).toHaveLength(1);
    expect(placed3d.paneInputs.at(-1)).toMatchObject({ spread });
    act(() => foldTools().clear());
    expect(placed3d.paneInputs.at(-1)).toMatchObject({ spread });
    // A fold located, its line and tint on screen: spread too.
    act(() => root?.unmount());
    host?.remove();
    toolPreview.over = { action: LOCATED };
    mount();
    expect(placed3d.paneInputs.at(-1)).toMatchObject({ spread });
    // A posed result: the engine's answer takes the spread; re-posed under a drag, it rests until the next answer.
    act(() => root?.unmount());
    host?.remove();
    stateView.placed = false;
    posedPicture.posed = true;
    mount();
    expect(placed3d.paneInputs.at(-1)).toMatchObject({ spread });
    act(() => root?.unmount());
    host?.remove();
    posedPicture.anchor = { id: 'the answer re-posed' };
    mount();
    expect(placed3d.paneInputs.at(-1)).toMatchObject({ spread: 0 });
  });

  it("puts the tool's tint on the 3D model, never over it: on either drawer, still or turning", () => {
    const fills = [{ faces: [0], color: [0, 0, 1], mix: 0.3, clip: [1, 0, 0, 0] }];
    stateView.placed = true;
    placed3d.overlays = { faceFills: fills };
    // The model drawn by the worker's GPU (or not yet drawn), then the pane's own main-thread picture, still
    // and turning: the tint goes to the model as its face fills, and nothing is drawn over the picture.
    const cpuLayer = {
      drawer: 'cpu',
      canvasRef: { current: null },
      cpu: { subscribe: () => () => undefined, shown: () => null },
      fills: null,
      floor: { subscribe: () => () => undefined, shown: () => null },
      mesh: {},
      onFrame: () => undefined,
    };
    for (const pane of [
      null,
      { layer: cpuLayer, orbiting: false, turning: false },
      { layer: cpuLayer, orbiting: true, turning: false },
    ]) {
      placed3d.pane = pane;
      mount();
      expect(placed3d.paneInputs.at(-1)).toMatchObject({ faceFills: fills });
      expect(lastPane('folded').tint).toBeNull();
      act(() => root?.unmount());
      host?.remove();
    }
  });

  it("hands the arrow layer the 3D picture's arrow over a flat state's fold short of flat, never the flat frame's, and no letters", () => {
    paneLayers.drawn = true;
    const arrowStep = { op: { kind: 'valley' } };
    toolPreview.over = { action: LOCATED, arrowStep };
    const laid = {
      space: { origin: { x: 0, y: 0 }, unit: 1 },
      drawnAt: () => ({ primitives: [], arrows: [] }),
    };
    const lay = vi.fn(() => laid);
    // A flat state, its fold located: the layer draws the arrows laid for the step, on the sheet's none made, and the letters.
    mount(lay);
    expect(lay.mock.calls).toEqual([[arrowStep, []]]);
    expect(lastActionLayer().arrows).toBe(laid);
    expect(lastActionLayer().action).toBe(LOCATED);
    expect(lastActionLayer().placed).toBeUndefined();
    expect(lastActionLayer().letters).toBeInstanceOf(Array);
    expect(host?.querySelector('[data-fold-action]')).not.toBeNull();
    act(() => root?.unmount());
    host?.remove();
    // With nothing to lay them, none.
    mount();
    expect(lastActionLayer().arrows).toBeNull();
    act(() => root?.unmount());
    host?.remove();
    // Its posed result on screen, the tools still on the flat state: the arrow is the 3D picture's (none until its
    // frame is drawn), the flat one nowhere, and the letters, placed in the flat frame, are not drawn over it.
    posedPicture.posed = true;
    mount(lay);
    expect(lastActionLayer().placed).toBeNull();
    expect(lastActionLayer().arrows).toBeNull();
    expect(lastActionLayer().letters).toBeUndefined();
    expect(host?.querySelector('[data-fold-action]')).toBeNull();
  });
});

describe('the Fold canvas', () => {
  it('mounts both panes and the toolbar with its display switches and the Send to Edit slot', () => {
    const canvas = mount();
    expect(canvas.querySelector('[data-fold-pane="folded"]')).not.toBeNull();
    expect(canvas.querySelector('[data-fold-pane="crease-pattern"]')).not.toBeNull();
    // The rail is the panel's, down its whole side (`FoldWorkspaceRail`).
    expect(canvas.querySelector('aside[aria-label="Fold tools"]')).toBeNull();
    // Both display switches start on; each is a toggle of its own.
    const toggle = (label: string) =>
      canvas.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
    expect(toggle('Step creases')?.hasAttribute('data-active')).toBe(true);
    expect(toggle('Flat creases')?.hasAttribute('data-active')).toBe(true);
    act(() => toggle('Flat creases')?.click());
    expect(toggle('Flat creases')?.hasAttribute('data-active')).toBe(false);
    expect(toggle('Step creases')?.hasAttribute('data-active')).toBe(true);
    // Flat creases and Spread layers are told apart at a glance: different icons.
    const glyph = (label: string) => toggle(label)?.querySelector('svg')?.innerHTML;
    expect(glyph('Flat creases')).not.toBe(glyph('Spread layers'));
    // The switches are shared: the step strip's cards read the same ones.
    expect(foldPaneDisplay()).toEqual({ stepCreases: true, precreases: false });
    expect(
      [...canvas.querySelectorAll('button')].some((button) => button.textContent === 'Send to Edit')
    ).toBe(true);
  });

  it('leads a phone’s bar with the tools and the pane switch, the display switches in its menu', async () => {
    const { PHONE_MEDIA_QUERY } = await import('../../../platform/phoneLayout');
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === PHONE_MEDIA_QUERY || query.includes('pointer: coarse'),
        addEventListener: () => {},
        removeEventListener: () => {},
      }))
    );
    const canvas = mount();
    const bar = canvas.querySelector<HTMLElement>('[data-viewport-toolbar]');
    const names = [...(bar?.querySelectorAll('button') ?? [])].map(
      (button) => button.getAttribute('aria-label') ?? button.textContent
    );
    // The starred tools, the one in hand pressed, then the pane the switch
    // shows next; the menu. The Tools pill is the header's, not the bar's.
    expect(names.slice(0, 5)).toEqual([
      'Valley fold',
      'Mountain fold',
      'Precrease',
      'Turn over',
      'Crease pattern',
    ]);
    expect(names).not.toContain('Tools');
    expect(names).not.toContain('Step creases');
    expect(names).not.toContain('Flat creases');
    const button = (label: string) =>
      bar?.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
    expect(button('Valley fold')?.hasAttribute('data-active')).toBe(true);
    expect(button('Mountain fold')?.hasAttribute('data-active')).toBe(false);
    // A favorite on the bar takes its tool in hand.
    act(() => button('Mountain fold')?.click());
    expect(foldTools().store.getState().tool).toBe('mountain');
    expect(button('Mountain fold')?.hasAttribute('data-active')).toBe(true);
    // A star in the sheet reaches the bar, in the user's order, up to its four.
    act(() => {
      toggleFoldToolFavorite('turn-over');
      toggleFoldToolFavorite('squash');
    });
    expect(button('Turn over')).toBeNull();
    expect(button('Squash fold')).not.toBeNull();
    act(() => toggleFoldToolFavorite('petal'));
    expect(button('Petal fold')).toBeNull();
    // One pane at a time, the folded form first; the switch shows the other.
    expect(canvas.querySelector('[data-fold-pane="crease-pattern"]')).toBeNull();
    act(() => button('Crease pattern')?.click());
    expect(canvas.querySelector('[data-fold-pane="crease-pattern"]')).not.toBeNull();
    expect(canvas.querySelector('[data-fold-pane="folded"]')).toBeNull();
    act(() => button('Folded')?.click());
  });

  it("shows a touch phone's free-point latch on the bar while it is on, and lets it go from there", () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === PHONE_MEDIA_QUERY || query.includes('pointer: coarse'),
        addEventListener: () => {},
        removeEventListener: () => {},
      }))
    );
    try {
      const canvas = mount();
      const latch = () => canvas.querySelector<HTMLButtonElement>('[data-fold-alt-latch-bar]');
      // Off, it is the sheet's alone.
      expect(latch()).toBeNull();
      act(() => setFoldAltLatched(true));
      expect(latch()?.getAttribute('aria-label')).toBe('Free point');
      expect(latch()?.getAttribute('aria-pressed')).toBe('true');
      // After the starred tools, in the last one's place, so the bar stays one row.
      const names = [
        ...(canvas.querySelector('[data-viewport-toolbar]')?.querySelectorAll('button') ?? []),
      ].map((button) => button.getAttribute('aria-label'));
      expect(names.slice(0, 5)).toEqual([
        'Valley fold',
        'Mountain fold',
        'Precrease',
        'Free point',
        'Crease pattern',
      ]);
      act(() => latch()?.click());
      expect(isFoldAltLatched()).toBe(false);
      expect(latch()).toBeNull();
    } finally {
      resetFoldAltLatch();
    }
  });

  it('puts no step transport on the bar: a step is shown, never played', () => {
    const canvas = mount();
    expect(canvas.querySelector('[role="group"][aria-label="Step playback"]')).toBeNull();
    expect(canvas.querySelector('button[aria-label="Play step"]')).toBeNull();
  });

  it('reads the keys held off every pointer event over a pane, so a modifier whose key-up was missed lets go', () => {
    const canvas = mount();
    const pane = canvas.querySelector('[data-fold-pane="folded"]');
    if (!pane) throw new Error('no folded pane');
    const press = (type: string, altKey: boolean) =>
      act(() => {
        pane.dispatchEvent(new MouseEvent(type, { bubbles: true, altKey }));
      });
    for (const type of ['pointermove', 'pointerdown', 'pointerup']) {
      // Alt down, its key-up landed in another window: held, as far as the app knows.
      syncHeldModifiersFromEvent({ ctrlKey: false, altKey: true, shiftKey: false, metaKey: false });
      press(type, false);
      expect(readHeldModifiers().alt, type).toBe(false);
      // Held for real: a press with it down says so.
      press(type, true);
      expect(readHeldModifiers().alt, type).toBe(true);
      clearHeldModifiers();
    }
  });

  it('puts no status chip over either pane: the tool window says what to click', () => {
    const canvas = mount();
    expect(canvas.querySelector('[data-fold-pane="folded"]')).not.toBeNull();
    expect(canvas.querySelector('[data-viewport-status-readout]')).toBeNull();
  });

  it('draws Unfold to step and Repeat in the tool window as any tool, on a phone and off one', () => {
    type Model = {
      title: string;
      footer: { commit: { label: string; disabled: boolean } } | null;
    } | null;
    const shown = () => toolWindowModels.at(-1) as Model;
    try {
      for (const phone of [false, true]) {
        vi.stubGlobal(
          'matchMedia',
          vi.fn((query: string) => ({
            matches: phone && query === PHONE_MEDIA_QUERY,
            addEventListener: () => {},
            removeEventListener: () => {},
          }))
        );
        mount();
        act(() => foldTools().selectTool('unfold-to'));
        // The flat sheet on screen: nothing to return from, so nothing to commit.
        expect(shown()).toMatchObject({
          title: 'Unfold to step',
          footer: { commit: { label: 'Unfold to step', disabled: true } },
        });
        act(() => foldTools().selectTool('repeat'));
        expect(shown()).toMatchObject({
          title: 'Repeat',
          footer: { commit: { label: 'Repeat', disabled: true } },
        });
        // Put down, the tool they were taken up from is back in hand.
        act(() => {
          foldTools().putDown();
        });
        expect(foldTools().store.getState().tool).toBe('valley');
        act(() => root?.unmount());
        root = null;
        host?.remove();
        host = null;
      }
    } finally {
      foldTools().putDown();
    }
  });

  it('offers a precrease and a valley part way through alike, nothing in the way, before the step is built (fold-insert-step D8)', () => {
    type Model = {
      phase: string;
      footer: { commit: { disabled?: boolean } } | null;
      refusal: { code: string; tone?: string; actions: { id: string }[] } | null;
    } | null;
    const shown = () => toolWindowModels.at(-1) as Model;
    // Steps a and b on the path, a on screen: a precrease after it can go in before b.
    const snapshot = session.snapshot as Record<string, unknown>;
    const was = { ...snapshot };
    Object.assign(snapshot, {
      sequence: sequenceOf([step('a', null, valleyAt(0.5)), step('b', 'a', valleyAt(0.25))]),
      activePath: ['a', 'b'],
      cursor: 'a',
    });
    try {
      mount();
      act(() => {
        foldTools().selectTool('precrease');
        expect(foldTools().pick(POINT_PICK)).toBe(true);
        expect(foldTools().pick({ ...POINT_PICK, sheet: [1, 1], scene: { x: 1, y: 1 } })).toBe(
          true
        );
      });
      // Located, with no step built yet (the worker-less session folds nothing, as while an
      // extent's points are clicked or the top flap is found): the footer, nothing in the way.
      expect(shown()).toMatchObject({ phase: 'preview', refusal: null });
      expect(shown()?.footer).not.toHaveProperty('placement');
      // Valley in hand instead, along the same line, its step no more built: any one step tries
      // the insert part way, so nothing stands in its way either.
      act(() => foldTools().selectTool('valley'));
      expect(shown()).toMatchObject({ phase: 'preview', refusal: null });
      expect(shown()?.footer).not.toHaveProperty('placement');
    } finally {
      Object.assign(snapshot, was);
    }
  });
});
