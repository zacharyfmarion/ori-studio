import { act, createRef, useLayoutEffect, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Point } from '../../lib/geometry';
import { DEFAULT_PAPER_STYLE } from '../../lib/paper/paperStyle';
import { PAPER_STYLE_POLICIES } from '../../lib/paper/paperStyleResolve';
import { face, line, sceneOf, SQUARE, FIXTURE_SHEET_PX } from '../../lib/paper/paperScene.fixtures';
import { paperSceneToFoldedGeometry } from '../adapters/cpFoldedToScene';
import { StackHitIndex, type StackHit } from '../picking/stackHitIndex';
import { joinFills } from '../renderer/fillTint';
import {
  MARKER_SHAPE,
  type FillGeometry,
  type FoldedGeometry,
  type MarkerGeometry,
  type PointGeometry,
  type StrokeGeometry,
  type WedgeGeometry,
} from '../renderer/types';
import type { CpSurfaceControls, CpSurfaceHitRadii } from './useCpSurface';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * The renderer is stubbed whole, keeping what each channel was last handed:
 * the pane is about which channel carries what, in which frame, not about
 * pixels (the browser check, `scripts/layer-order-dialog-check.mjs`, has those).
 */
const channels = vi.hoisted(() => ({
  last: new Map<string, unknown>(),
  calls: new Map<string, number>(),
}));
vi.mock('../renderer/reglRenderer', () => ({
  createReglRenderer: () =>
    new Proxy(
      {},
      {
        get: (_target, key: string) => (value: unknown) => {
          channels.last.set(key, value);
          channels.calls.set(key, (channels.calls.get(key) ?? 0) + 1);
        },
      }
    ),
}));

const { PaperPane } = await import('./PaperPane');
type PaperPaneProps<Hit> = import('./PaperPane').PaperPaneProps<Hit>;

/** The canvas box: 400 × 400 CSS px. */
const VIEWPORT = { left: 0, top: 0, width: 400, height: 400 };

/**
 * The pane's frame is the unit square, y up; user space is 100 px to the
 * unit, y down, shifted: a frame of its own, as Fold's is.
 */
const modelToSvg = (point: Point): Point => ({
  x: 10 + point.x * FIXTURE_SHEET_PX,
  y: 10 + (1 - point.y) * FIXTURE_SHEET_PX,
});

/** Two cells over the frame's square: the left half holds faces 2 over 1, the right half face 1. */
const CELLS = [
  {
    polygon: [
      { x: 0, y: 0 },
      { x: 0.5, y: 0 },
      { x: 0.5, y: 1 },
      { x: 0, y: 1 },
    ],
    faces_top_to_bottom: [2, 1],
  },
  {
    polygon: [
      { x: 0.5, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0.5, y: 1 },
    ],
    faces_top_to_bottom: [1],
  },
];

/** A hit: the stack under the point, as the dialog's folded pane would take it. */
interface CellHit {
  cell: number | null;
  face: number | null;
}

const fill = (count: number, alpha: number): FillGeometry => ({
  position: new Float32Array(count * 2),
  color: new Float32Array(count * 4).fill(alpha),
  count,
});

const stroke = (count: number): StrokeGeometry => ({
  a: new Float32Array(count * 2),
  b: new Float32Array(count * 2).fill(1),
  color: new Float32Array(count * 4),
  widthMul: new Float32Array(count).fill(1),
  count,
});

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function mount(
  props: Partial<PaperPaneProps<CellHit>> = {},
  /** Mounted after the pane, beside it. */
  after: ReactNode = null
): HTMLCanvasElement {
  const all: PaperPaneProps<CellHit> = {
    scene: null,
    look: { style: DEFAULT_PAPER_STYLE, policy: PAPER_STYLE_POLICIES.fold },
    modelToSvg,
    contentBounds: { minX: 10, minY: 10, maxX: 110, maxY: 110 },
    framingKey: 'sheet',
    wheelGesture: 'zoom',
    snapRadius: 4,
    strokeWidthPx: ({ ratio }) => ratio,
    hitTest: (_at, _radii, stack) => ({ cell: stack?.cell ?? null, face: stack?.faces[0] ?? null }),
    sameHit: (a, b) => a.cell === b.cell && a.face === b.face,
    onPick: () => undefined,
    ariaLabel: 'The folded form',
    testId: 'paper-canvas',
    markers: { 'data-paper-test-pane': 'folded' },
    errorSurface: 'test:paper-webgl',
    ...props,
  };
  act(() =>
    root?.render(
      <>
        <PaperPane<CellHit> {...all} />
        {after}
      </>
    )
  );
  const canvas = host?.querySelector<HTMLCanvasElement>('[data-testid="paper-canvas"]') ?? null;
  if (!canvas) throw new Error('no canvas');
  return canvas;
}

const at = (x: number, y: number) => ({
  pointerId: 1,
  pointerType: 'mouse',
  button: 0,
  clientX: x,
  clientY: y,
  bubbles: true,
});

function click(canvas: HTMLCanvasElement, clientX: number, clientY: number): void {
  act(() => {
    canvas.dispatchEvent(new PointerEvent('pointerdown', at(clientX, clientY)));
    canvas.dispatchEvent(new PointerEvent('pointerup', at(clientX, clientY)));
  });
}

/** Animation frames asked for, run when a test says a frame has passed. */
const frames: FrameRequestCallback[] = [];

/** A pointer passing over the canvas, and the frame its hover probe waits for. */
function hover(canvas: HTMLCanvasElement, clientX: number, clientY: number): void {
  act(() => {
    canvas.dispatchEvent(new PointerEvent('pointermove', at(clientX, clientY)));
    for (let frame = frames.shift(); frame; frame = frames.shift()) frame(0);
  });
}

/** Where a point of the pane's frame lands on the canvas, CSS px, once the camera has fitted the content. */
function onCanvas(point: Point): { x: number; y: number } {
  const user = modelToSvg(point);
  // The fit centres the 100 px content in the 400 px box at 0.7 of it.
  const scale = (VIEWPORT.width * 0.7) / 100;
  return {
    x: VIEWPORT.width / 2 + (user.x - 60) * scale,
    y: VIEWPORT.height / 2 + (user.y - 60) * scale,
  };
}

beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    getExtension: () => ({ loseContext: () => {} }),
    isContextLost: () => false,
  } as unknown as RenderingContext);
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({
    ...VIEWPORT,
    right: VIEWPORT.width,
    bottom: VIEWPORT.height,
    x: VIEWPORT.left,
    y: VIEWPORT.top,
    toJSON: () => ({}),
  } as DOMRect);
  if (!HTMLElement.prototype.setPointerCapture) {
    HTMLElement.prototype.setPointerCapture = () => undefined;
    HTMLElement.prototype.releasePointerCapture = () => undefined;
  }
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
  channels.last.clear();
  channels.calls.clear();
  frames.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a paper pane', () => {
  it('names its canvas, marks its box with the host’s attributes, and hands the host its camera', () => {
    const ref = createRef<CpSurfaceControls>();
    const onActivate = vi.fn();
    const canvas = mount({ ref, onActivate });
    expect(canvas.getAttribute('role')).toBe('img');
    expect(canvas.getAttribute('aria-label')).toBe('The folded form');
    const pane = host?.querySelector<HTMLElement>('[data-paper-test-pane="folded"]');
    expect(pane?.contains(canvas)).toBe(true);
    expect(ref.current).toMatchObject({ zoomIn: expect.any(Function), fit: expect.any(Function) });
    // A press focuses the pane and says so.
    act(() => {
      canvas.dispatchEvent(new PointerEvent('pointerdown', at(200, 200)));
    });
    expect(document.activeElement).toBe(pane);
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it('shows its picture moved on a layer of its own for a host that turns or fades it, the canvas presses land on never moving', () => {
    const copied = { drawImage: vi.fn(), clearRect: vi.fn() };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
      kind === '2d'
        ? copied
        : {
            getExtension: () => ({ loseContext: () => {} }),
            isContextLost: () => false,
          }) as unknown as typeof HTMLCanvasElement.prototype.getContext);
    let show: ((shown: { transform: string; opacity: number } | null) => void) | null = null;
    const told: unknown[] = [];
    const ref = createRef<CpSurfaceControls>();
    const canvas = mount({
      ref,
      picture: { onFrame: (frame) => told.push(frame), bind: (next) => (show = next) },
    });
    // The host is handed what moves the picture, and told the camera of each frame, with no external paper.
    expect(show).toBeTypeOf('function');
    expect(told.length).toBeGreaterThan(0);
    const layer = host!.querySelector<HTMLElement>('[data-paper-picture]')!;
    const copy = layer.querySelector('canvas')!;
    expect(layer.hasAttribute('data-shown')).toBe(false);
    // Over an opaque canvas the copy carries the ground.
    expect(layer.hasAttribute('data-ground')).toBe(true);

    const turned = 'matrix3d(1, 0, 0, 0, 0, 0.5, 0, 0.001, 0, 0, 1, 0, 0, 0, 0, 1)';
    act(() => show!({ transform: turned, opacity: 0.5 }));
    // The canvas stays where it is, unseen: presses and the camera's measure are unchanged.
    expect(canvas.style.transform).toBe('');
    expect(canvas.style.opacity).toBe('');
    expect(canvas.hasAttribute('data-picture-moved')).toBe(true);
    expect(layer.hasAttribute('data-shown')).toBe(true);
    expect(copy.style.transform).toBe(turned);
    expect(copy.style.opacity).toBe('0.5');
    expect(copied.drawImage).toHaveBeenLastCalledWith(canvas, 0, 0);
    // Each frame drawn after is copied again.
    const copies = copied.drawImage.mock.calls.length;
    act(() => {
      ref.current!.zoomIn();
      for (let frame = frames.shift(); frame; frame = frames.shift()) frame(0);
    });
    expect(copied.drawImage.mock.calls.length).toBeGreaterThan(copies);

    act(() => show!(null));
    expect(canvas.hasAttribute('data-picture-moved')).toBe(false);
    expect(layer.hasAttribute('data-shown')).toBe(false);
    expect(copy.style.transform).toBe('');
    // As drawn, nothing is copied.
    const settled = copied.drawImage.mock.calls.length;
    act(() => {
      ref.current!.zoomOut();
      for (let frame = frames.shift(); frame; frame = frames.shift()) frame(0);
    });
    expect(copied.drawImage.mock.calls.length).toBe(settled);
  });

  it('carries an external paper that is part of its picture in the moved copy, under its own drawing, on the copy’s ground', () => {
    const copied = { drawImage: vi.fn(), clearRect: vi.fn() };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
      kind === '2d'
        ? copied
        : {
            getExtension: () => ({ loseContext: () => {} }),
            isContextLost: () => false,
          }) as unknown as typeof HTMLCanvasElement.prototype.getContext);
    let show: ((shown: { transform: string; opacity: number } | null) => void) | null = null;
    const paper = document.createElement('canvas');
    const external = {
      onFrame: () => undefined,
      presentedFrame: () => null,
      registerRedraw: () => () => {},
    };
    const picture = { onFrame: () => undefined, bind: (next: typeof show) => (show = next) };
    // The spread paper under the tools: the hand-off from 3D turns it with them.
    const canvas = mount({
      externalPaper: { ...external, layer: <div />, picture: () => paper },
      picture,
    });
    const layer = host!.querySelector<HTMLElement>('[data-paper-picture]')!;
    expect(layer.hasAttribute('data-ground')).toBe(true);
    act(() =>
      show!({ transform: 'matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)', opacity: 1 })
    );
    const copy = layer.querySelector('canvas')!;
    const drawn = copied.drawImage.mock.calls.map((call) => call[0]);
    expect(drawn.slice(-2)).toEqual([paper, canvas]);
    expect(copied.drawImage.mock.calls.at(-2)).toEqual([paper, 0, 0, copy.width, copy.height]);
    act(() => show!(null));
    // An external layer that is not the picture's (a 3D layer the copy fades over) shows through, and is not copied.
    copied.drawImage.mockClear();
    mount({ externalPaper: { ...external, layer: <div /> }, picture });
    expect(
      host!.querySelector<HTMLElement>('[data-paper-picture]')!.hasAttribute('data-ground')
    ).toBe(false);
    act(() => show!({ transform: 'none', opacity: 0.5 }));
    expect(copied.drawImage.mock.calls.map((call) => call[0])).toEqual([canvas]);
    act(() => show!(null));
    // A layer that carries the ground (Fold's floor on the way back to 2D) shows around the copy, even one
    // whose paper the copy carries: the copy has no ground of its own, and the layer covers its own paper.
    copied.drawImage.mockClear();
    mount({
      externalPaper: { ...external, layer: <div />, picture: () => paper, ground: true },
      picture,
    });
    expect(
      host!.querySelector<HTMLElement>('[data-paper-picture]')!.hasAttribute('data-ground')
    ).toBe(false);
    act(() => show!({ transform: 'none', opacity: 1 }));
    expect(copied.drawImage.mock.calls.map((call) => call[0])).toEqual([paper, canvas]);
  });

  it('draws its canvas again in the commit that adds or takes an external layer, on the ground it has then', () => {
    // What the canvas last drew, read as each commit lays out: before any effect after it runs.
    const read: unknown[] = [];
    function LaidOut() {
      useLayoutEffect(() => {
        read.push(channels.last.get('render'));
      });
      return null;
    }
    const external = {
      layer: <div />,
      onFrame: () => undefined,
      presentedFrame: () => null,
      registerRedraw: () => () => {},
    };
    mount({ externalPaper: external }, <LaidOut />);
    expect(channels.last.get('render')).toMatchObject({ clearColor: [0, 0, 0, 0] });
    // The layer goes: the canvas is on the pane's ground in that very commit, not clear over nothing.
    mount({}, <LaidOut />);
    expect((read.at(-1) as { clearColor: number[] }).clearColor[3]).toBe(1);
    // The layer comes back: the canvas is clear over it in that commit.
    mount({ externalPaper: external }, <LaidOut />);
    expect(read.at(-1)).toMatchObject({ clearColor: [0, 0, 0, 0] });
  });

  it('paints its scene through the shared painter in the look it is handed, the policy as given', () => {
    const scene = sceneOf([
      face([SQUARE]),
      line('mountain', [0, FIXTURE_SHEET_PX / 2], [FIXTURE_SHEET_PX, FIXTURE_SHEET_PX / 2], {
        face: 0,
      }),
    ]);
    const look = { style: DEFAULT_PAPER_STYLE, policy: PAPER_STYLE_POLICIES.fold };
    mount({ scene, look });
    const painted = channels.last.get('setFolded') as FoldedGeometry;
    expect(painted).toEqual(paperSceneToFoldedGeometry(scene, look.style, { policy: look.policy }));
    // Read as a step diagram, not as the painter's default 3D figure, whose folds are edges.
    const asFigure = paperSceneToFoldedGeometry(scene, look.style, {
      policy: PAPER_STYLE_POLICIES['folded-3d'],
    });
    expect([...painted.strokes.color]).not.toEqual([...asFigure.strokes.color]);
    // No scene, no paper.
    mount({ scene: null, look });
    expect((channels.last.get('setFolded') as FoldedGeometry).fills.count).toBe(0);
  });

  it('draws X-ray: a face alpha under 1 shows the buried faces the scene kept, at that alpha', () => {
    const scene = sceneOf([face([SQUARE], { face: 1, hidden: true }), face([SQUARE], { face: 2 })]);
    const opaque = { style: DEFAULT_PAPER_STYLE, policy: PAPER_STYLE_POLICIES.fold };
    mount({ scene, look: opaque });
    const shown = (channels.last.get('setFolded') as FoldedGeometry).fills;
    mount({ scene, look: { ...opaque, faceAlpha: 0.4 } });
    const xray = (channels.last.get('setFolded') as FoldedGeometry).fills;
    expect(xray.count).toBe(shown.count * 2);
    expect(xray.color[3]).toBeCloseTo(0.4, 6);
  });

  it('puts each channel where it belongs: creases, fills under and over, strokes over all, the pointer’s on top', () => {
    const creases = stroke(3);
    const underFills = fill(3, 0.16);
    const fills = fill(6, 0.42);
    const strokes = stroke(1);
    const hoverFills = fill(3, 0.26);
    const hoverStrokes = stroke(2);
    const hoverPoints: PointGeometry = {
      center: new Float32Array(2),
      radius: new Float32Array(1),
      screenSpace: new Float32Array(1),
      fill: new Float32Array(4),
      stroke: new Float32Array(4),
      count: 1,
    };
    const hoverUnder = fill(3, 0.16);
    const overlay = vi.fn((hovered: CellHit | null) =>
      hovered
        ? { underFills: hoverUnder, fills: hoverFills, strokes: hoverStrokes, points: hoverPoints }
        : {}
    );
    const canvas = mount({
      creases,
      underFills,
      fills,
      strokes,
      overlay,
      stacks: new StackHitIndex(CELLS),
    });
    expect(channels.last.get('setStrokes')).toBe(creases);
    expect(channels.last.get('setSheetFill')).toBe(underFills);
    expect(channels.last.get('setDiagnosticFills')).toBe(fills);
    expect(channels.last.get('setPreview')).toBe(strokes);
    expect(channels.last.get('setOverlayPoints')).toBeNull();
    expect(channels.last.get('setSheetMarks')).toBeNull();
    // Over a cell: the pointer's fills under the creases and over the pane's, its strokes over the pane's, its points.
    const right = onCanvas({ x: 0.75, y: 0.5 });
    hover(canvas, right.x, right.y);
    expect(overlay).toHaveBeenLastCalledWith({ cell: 1, face: 1 });
    expect(channels.last.get('setDiagnosticFills')).toEqual(joinFills(fills, hoverFills));
    // Its own channel, under the creases, the pane's under-fills left as they were.
    expect(channels.last.get('setSheetMarks')).toBe(hoverUnder);
    expect(channels.last.get('setSheetFill')).toBe(underFills);
    expect((channels.last.get('setPreview') as StrokeGeometry).count).toBe(3);
    expect(channels.last.get('setOverlayPoints')).toBe(hoverPoints);
  });

  it('hands Edit’s foldability markers and big-little-big wedges to the renderer as they are, and nothing to draw as none', () => {
    const markers: MarkerGeometry = {
      center: new Float32Array([0.25, 0.5]),
      size: new Float32Array([10]),
      shape: new Float32Array([MARKER_SHAPE.triangle]),
      fill: new Float32Array(4).fill(0.2),
      stroke: new Float32Array(4).fill(0.7),
      count: 1,
    };
    const wedges: WedgeGeometry = {
      center: new Float32Array([0.25, 0.5, 0.25, 0.5]),
      dir0: new Float32Array([1, 0, 0, 1]),
      dir1: new Float32Array([0, 1, -1, 0]),
      radiusPx: new Float32Array([22, 22]),
      color: new Float32Array(8).fill(0.3),
      count: 2,
    };
    // A pane without them draws none.
    mount();
    expect(channels.last.get('setDiagnosticMarkers')).toBeNull();
    expect(channels.last.get('setDiagnosticWedges')).toBeNull();
    const canvas = mount({
      diagnosticMarkers: markers,
      diagnosticWedges: wedges,
      stacks: new StackHitIndex(CELLS),
    });
    expect(channels.last.get('setDiagnosticMarkers')).toBe(markers);
    expect(channels.last.get('setDiagnosticWedges')).toBe(wedges);
    // A hover moves the pointer's own channels only: the markers are not handed over again.
    channels.calls.clear();
    const right = onCanvas({ x: 0.75, y: 0.5 });
    hover(canvas, right.x, right.y);
    for (const channel of ['setDiagnosticMarkers', 'setDiagnosticWedges'])
      expect(channels.calls.get(channel), channel).toBeUndefined();
    // Empty geometry, as a refusal with nothing to mark builds it, is none.
    mount({
      diagnosticMarkers: { ...markers, count: 0 },
      diagnosticWedges: { ...wedges, count: 0 },
    });
    expect(channels.last.get('setDiagnosticMarkers')).toBeNull();
    expect(channels.last.get('setDiagnosticWedges')).toBeNull();
  });

  it('draws one frame for a hover that moves the pointer’s fills, strokes and points, and hands over nothing else', () => {
    const fills = fill(6, 0.42);
    const hoverFills = fill(3, 0.26);
    const overlay = (hovered: CellHit | null) =>
      hovered ? { fills: hoverFills, strokes: stroke(2) } : {};
    const canvas = mount({
      creases: stroke(3),
      underFills: fill(3, 0.16),
      fills,
      overlay,
      stacks: new StackHitIndex(CELLS),
    });
    channels.calls.clear();
    const right = onCanvas({ x: 0.75, y: 0.5 });
    hover(canvas, right.x, right.y);
    expect(channels.last.get('setDiagnosticFills')).toEqual(joinFills(fills, hoverFills));
    expect(channels.calls.get('render')).toBe(1);
    // The paper, the creases and the fills under them are not handed over again.
    for (const channel of ['setFolded', 'setStrokes', 'setSheetFill'])
      expect(channels.calls.get(channel), channel).toBeUndefined();
  });

  it('asks its hit test at the point under the pointer in its own frame, with the stack there and radii in its units', () => {
    const hitTest = vi.fn((_at: Point, _radii: CpSurfaceHitRadii, stack: StackHit | null) => ({
      cell: stack?.cell ?? null,
      face: stack?.faces[0] ?? null,
    }));
    const onPick = vi.fn();
    const onHover = vi.fn();
    const canvas = mount({ hitTest, onPick, onHover, stacks: new StackHitIndex(CELLS) });
    // The left half, through the frame's own map: faces 2 over 1.
    const left = onCanvas({ x: 0.25, y: 0.75 });
    click(canvas, left.x, left.y);
    expect(onPick).toHaveBeenLastCalledWith({ cell: 0, face: 2 });
    const [point, radii, stack] = hitTest.mock.calls.at(-1)!;
    expect(point.x).toBeCloseTo(0.25, 6);
    expect(point.y).toBeCloseTo(0.75, 6);
    expect(stack).toEqual({ cell: 0, faces: [2, 1] });
    // Off the paper: no stack.
    click(canvas, 5, 5);
    expect(onPick).toHaveBeenLastCalledWith({ cell: null, face: null });
    // The host is told what is under the pointer, once per thing.
    const right = onCanvas({ x: 0.75, y: 0.25 });
    hover(canvas, right.x, right.y);
    hover(canvas, right.x + 1, right.y + 1);
    expect(onHover.mock.calls.filter(([hit]) => hit?.cell === 1)).toHaveLength(1);

    // Radii in the pane's units: Edit's, times its scale.
    hitTest.mockClear();
    act(() => root?.unmount());
    root = host ? createRoot(host) : null;
    const scaled = mount({ hitTest, stacks: new StackHitIndex(CELLS), radiusScale: 0.25 });
    click(scaled, left.x, left.y);
    const [, quarter] = hitTest.mock.calls.at(-1)!;
    expect(quarter.point).toBeCloseTo(radii.point * 0.25, 9);
    expect(quarter.line).toBeCloseTo(radii.line * 0.25, 9);
  });

  it('hands the hit test no stack without an index', () => {
    const hitTest = vi.fn((_at: Point, _radii: CpSurfaceHitRadii, _stack: StackHit | null) => null);
    const canvas = mount({ hitTest });
    const left = onCanvas({ x: 0.25, y: 0.75 });
    click(canvas, left.x, left.y);
    expect(hitTest.mock.calls.at(-1)?.[2]).toBeNull();
  });

  it('shows the pointer over what a click would take, and only that', () => {
    const canvas = mount({ stacks: new StackHitIndex(CELLS), isTarget: (hit) => hit.face === 2 });
    const left = onCanvas({ x: 0.25, y: 0.5 });
    hover(canvas, left.x, left.y);
    expect(canvas.style.cursor).toBe('pointer');
    const right = onCanvas({ x: 0.75, y: 0.5 });
    hover(canvas, right.x, right.y);
    expect(canvas.style.cursor).toBe('');
  });
});

it('composes external paper with transparent overlays and releases its redraw callback', () => {
  const unregister = vi.fn();
  const onFrame = vi.fn();
  const registerRedraw = vi.fn(() => unregister);
  mount({
    externalPaper: {
      layer: <div data-testid="external-paper" />,
      onFrame,
      presentedFrame: () => null,
      registerRedraw,
    },
  });
  expect(host?.querySelector('[data-testid="external-paper"]')).not.toBeNull();
  expect(onFrame).toHaveBeenCalled();
  expect(channels.last.get('render')).toMatchObject({ clearColor: [0, 0, 0, 0] });
  act(() => root?.unmount());
  root = null;
  expect(unregister).toHaveBeenCalledOnce();
});

it('withholds picking and host gestures while preparation blocks the pane', () => {
  const onPick = vi.fn();
  const down = vi.fn(() => false);
  const canvas = mount({
    blocked: true,
    onPick,
    gesture: { down, move: () => false, end: () => false },
  });
  click(canvas, 200, 200);
  expect(down).not.toHaveBeenCalled();
  expect(onPick).not.toHaveBeenCalled();
});

it('requests the first external paper frame when async preparation becomes ready', () => {
  mount();
  const onFrame = vi.fn();
  mount({
    externalPaper: {
      layer: <div />,
      onFrame,
      presentedFrame: () => null,
      registerRedraw: () => () => {},
    },
  });
  expect(onFrame).toHaveBeenCalled();
  expect(channels.last.get('render')).toMatchObject({ clearColor: [0, 0, 0, 0] });
});
