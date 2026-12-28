import {
  patchBoxPleatDesign,
  singleBoxPleatDesignTab,
} from '../../store/workspaceStore/designTabs';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OristudioBpDocumentState } from '../../engine/oristudioBpTypes';
import { handleShortcutRuntimeKeyDown } from '../../keyboard/shortcutRuntime';
import { bpTreePointToSvg } from '../../lib/bpTreeViewport';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { TooltipProvider } from '../ui/Tooltip';
import { BpTreePanel } from './BpTreePanel';

/**
 * The BP tree pane's *interaction rules* — the layer where this pane's
 * user-reported bugs actually lived, and which unit tests over pure helpers
 * could not see:
 *
 * - a canvas click adds a leaf to the selected vertex, and to nothing else;
 * - the hover ghost previews exactly what that click would do;
 * - Escape means "nothing selected", which also disarms adding;
 * - adding keeps the parent anchored and doesn't grab focus.
 *
 * Deliberately written against behaviour, not markup internals, so the Phase 4
 * viewport extraction (and further decomposition) can't invalidate them.
 */

vi.mock('react-zoom-pan-pinch', async () => {
  const React = await import('react');
  type MockProps = {
    children: React.ReactNode;
    onInit?: (ref: unknown) => void;
    onTransformed?: (ref: unknown, state: { scale: number }) => void;
  };
  const api = {
    centerView: vi.fn(),
    setTransform: vi.fn(),
    zoomIn: vi.fn(),
    zoomOut: vi.fn(),
  };
  return {
    TransformWrapper: React.forwardRef<unknown, MockProps>(function MockTransformWrapper(
      { children, onInit, onTransformed },
      ref
    ) {
      const didInit = React.useRef(false);
      React.useImperativeHandle(ref, () => api, []);
      React.useEffect(() => {
        if (didInit.current) return;
        didInit.current = true;
        onInit?.(api);
        transformed.fn = onTransformed ?? null;
        onTransformed?.(api, { scale: 1 });
      }, [onInit, onTransformed]);
      return React.createElement('div', null, children);
    }),
    TransformComponent: ({ children }: { children: React.ReactNode }) =>
      React.createElement('div', null, children),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Last `onTransformed` the panel handed the pan/zoom wrapper. */
const transformed: { fn: ((ref: unknown, state: { scale: number }) => void) | null } = {
  fn: null,
};

// jsdom has no Pointer Events capture API; the pane captures the pointer when a
// vertex drag starts. Stub it so a synthesized press reaches the real handler.
for (const proto of [Element.prototype] as Element[]) {
  Object.assign(proto, {
    setPointerCapture: () => undefined,
    releasePointerCapture: () => undefined,
    hasPointerCapture: () => false,
  });
}

const SHEET = {
  kind: 'rectangular' as const,
  width: 20,
  height: 20,
  grid: { kind: 'rectangular' as const, interval: 1, snap: true },
};

//   0 (root) ── 1 (leaf)
//            └─ 2 (leaf)
function bpDocument(): OristudioBpDocumentState {
  const sheet = SHEET;
  const vertex = (id: number, x: number, y: number, isRoot: boolean, isLeaf: boolean) => ({
    id,
    name: '',
    loc: { x, y },
    isRoot,
    isLeaf,
    degree: isRoot ? 2 : 1,
    dist: isRoot ? 0 : 1,
    height: isRoot ? 1 : 0,
    maxHeight: null,
    maxNewLeafLength: null,
    dualFlapId: isLeaf ? id : null,
  });
  return {
    workflowTarget: 'box-pleat',
    kind: 'box-pleat-project',
    handle: 1,
    source: { format: 'generated', filename: 'Untitled.bps', path: null },
    activeSurface: 'tree',
    dirty: false,
    history: { pastCount: 0, futureCount: 0, activeLabel: null },
    optimizer: {
      running: false,
      options: {
        openNew: false,
        useDimension: true,
        layoutMode: 'view',
        useBasinHopping: true,
        respectSymmetry: true,
        randomCandidateCount: 100,
        seed: null,
      },
      progress: {
        stage: 'idle',
        label: 'Idle',
        current: null,
        total: null,
        canSkip: false,
        canCancel: false,
        message: null,
      },
      lastError: null,
      lastResultValid: null,
    },
    exportStatus: { busy: false, lastFormat: null, lastError: null },
    snapshot: {
      summary: {
        title: 'Untitled',
        description: null,
        upstreamVersion: null,
        treeVertices: 3,
        treeEdges: 2,
        leafVertices: 2,
        flaps: 2,
        rivers: 0,
        stretches: 0,
        devices: 0,
        invalidJunctions: 0,
        packingValidity: 'unknown',
      },
      tree: {
        rootVertexId: 0,
        sheet,
        maxTreeHeight: null,
        vertices: [
          vertex(0, 10, 10, true, false),
          vertex(1, 10, 9, false, true),
          vertex(2, 10, 11, false, true),
        ],
        edges: [
          {
            id: 1,
            vertices: [0, 1] as [number, number],
            length: 1,
            maxLength: null,
            isLeafEdge: true,
            dualRiverId: null,
          },
          {
            id: 2,
            vertices: [0, 2] as [number, number],
            length: 1,
            maxLength: null,
            isLeafEdge: true,
            dualRiverId: null,
          },
        ],
      },
      packing: {
        sheet,
        flaps: [],
        rivers: [],
        coverage: [],
        invalidJunctions: [],
        stretches: [],
        devices: [],
        graphics: [],
        validity: 'unknown',
      },
      diagnostics: [],
      stale: { packing: false, creasePattern: true, exports: true, reasons: [] },
    },
  } satisfies OristudioBpDocumentState;
}

const actions = {
  addOristudioBpTreeLeaf: vi.fn(async (_parentId: number, _loc?: unknown) => true),
  addOristudioBpTreeLeafWithSymmetry: vi.fn(
    async (_parentId: number, _loc?: unknown, _tolerance?: number) => true
  ),
  selectOristudioBp: vi.fn(),
  clearOristudioBpSelection: vi.fn(),
  setOristudioBpActiveSurface: vi.fn(),
  moveOristudioBpTreeVertices: vi.fn(async () => true),
  moveOristudioBpTreeVerticesWithSymmetry: vi.fn(async () => true),
  setOristudioBpTreeEdgeLength: vi.fn(async () => true),
  renameOristudioBpVertex: vi.fn(async () => true),
};

let root: Root | null = null;
let container: HTMLDivElement | null = null;
let document_: OristudioBpDocumentState;

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  for (const fn of Object.values(actions)) fn.mockClear();
  document_ = bpDocument();
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.unstubAllGlobals();
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});

function render(selectedVertexId: number | null, symmetryEnabled = false) {
  useWorkspaceStore.setState(
    {
      ...useWorkspaceStore.getInitialState(),
      ...singleBoxPleatDesignTab({
        document: document_,
        selection:
          selectedVertexId === null
            ? { kind: 'bp-none' }
            : { kind: 'bp-vertex', id: selectedVertexId },
        symmetry: {
          enabled: symmetryEnabled,
          fold: 'book',
          quarterTurn: false,
          sidesSwapped: false,
          angle: 90,
          loc: { x: 10, y: 10 },
          pairs: [],
        },
      }),
      ...actions,
    },
    true
  );

  container = window.document.createElement('div');
  window.document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <TooltipProvider>
        <BpTreePanel document={document_} />
      </TooltipProvider>
    );
  });

  const body = container.querySelector<HTMLElement>('.bp-tree-panel__body');
  if (!body) throw new Error('BP tree panel body did not render');
  Object.defineProperty(body, 'clientWidth', { configurable: true, value: 900 });
  Object.defineProperty(body, 'clientHeight', { configurable: true, value: 720 });
  // jsdom measures every element as zero-sized, and a zero-sized canvas maps
  // *every* client point to the same tree point — so without this a "drag"
  // travels nowhere and the gestures below would pass against a canvas that
  // cannot tell one pointer position from another.
  const canvas = container.querySelector('svg.bp-tree-canvas');
  if (canvas) {
    canvas.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 900,
        height: 720,
        right: 900,
        bottom: 720,
        x: 0,
        y: 0,
      }) as DOMRect;
  }
  return body;
}

/** A click on empty canvas: press and release at the same point. */
function clickCanvas(body: HTMLElement, at = { clientX: 400, clientY: 300 }) {
  act(() => {
    body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, ...at }));
    body.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0, ...at }));
  });
}

describe('BP tree pane — adding is anchored to the selection', () => {
  it('adds nothing when nothing is selected', () => {
    const body = render(null);
    clickCanvas(body);
    expect(actions.addOristudioBpTreeLeaf).not.toHaveBeenCalled();
    expect(actions.addOristudioBpTreeLeafWithSymmetry).not.toHaveBeenCalled();
  });

  it('adds to the selected vertex when one is selected', () => {
    const body = render(1);
    clickCanvas(body);
    expect(actions.addOristudioBpTreeLeaf).toHaveBeenCalledTimes(1);
    // ...anchored to the selected vertex, not the root.
    expect(actions.addOristudioBpTreeLeaf).toHaveBeenCalledWith(1, expect.anything());
  });

  it('never falls back to the root when the selection is empty', () => {
    // The regression this pane shipped: clearing the selection silently
    // re-anchored adding to the root, so a click still created a leaf there.
    const body = render(null);
    clickCanvas(body);
    clickCanvas(body, { clientX: 200, clientY: 500 });
    expect(actions.addOristudioBpTreeLeaf).not.toHaveBeenCalled();
  });

  it('routes through the symmetry-aware add when mirror-draw is on', () => {
    const body = render(1, true);
    clickCanvas(body);
    expect(actions.addOristudioBpTreeLeafWithSymmetry).toHaveBeenCalledTimes(1);
    expect(actions.addOristudioBpTreeLeaf).not.toHaveBeenCalled();
  });

  it('does not add on a drag, only on a click', () => {
    const body = render(1);
    act(() => {
      body.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 400, clientY: 300 })
      );
      body.dispatchEvent(
        new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 460, clientY: 360 })
      );
    });
    expect(actions.addOristudioBpTreeLeaf).not.toHaveBeenCalled();
  });
});

describe('BP tree pane — a vertex on the mirror line slides along it', () => {
  // Every vertex in the fixture sits at x = 10, which is the mirror line: the
  // root at (10,10) with a leaf a unit above and a unit below.
  //
  // Such a vertex is its own reflection, and used to be refused a drag entirely
  // to protect that — which read to the user as a node that could not be
  // resized. It moves now, but only along the line.
  function press(body: HTMLElement, to: { clientX: number; clientY: number }) {
    const dot = body.querySelector('circle[data-tree-anchor="node"][data-tree-p1="1"]');
    if (!dot) throw new Error('vertex dot did not render');
    act(() => {
      dot.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 400, clientY: 300 })
      );
      body.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, button: 0, ...to }));
      body.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0, ...to }));
    });
  }

  /** Every vertex position any of the move paths was asked to commit. */
  function committedLocations() {
    type Update = { loc: { x: number; y: number } };
    const fromMoves = (
      actions.moveOristudioBpTreeVerticesWithSymmetry.mock.calls as unknown as [Update[]][]
    ).flatMap((call) => call[0] ?? []);
    // `setOristudioBpTreeEdgeLength(edgeIds, length, updates)` — the positions
    // are its third argument, not its second.
    const fromLengths = (
      actions.setOristudioBpTreeEdgeLength.mock.calls as unknown as [
        unknown,
        unknown,
        Update[] | undefined,
      ][]
    ).flatMap((call) => call[2] ?? []);
    return [...fromMoves, ...fromLengths].map((update) => update.loc);
  }

  it('selects it without adding a leaf, mirror or otherwise', () => {
    const body = render(1, true);
    const dot = body.querySelectorAll<SVGCircleElement>('.bp-tree-node')[1];
    const at = { clientX: 400, clientY: 300 };
    act(() => {
      dot.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, ...at }));
      dot.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0, ...at }));
    });
    expect(actions.selectOristudioBp).toHaveBeenCalledWith({ kind: 'bp-vertex', id: 1 });
    // The press must not fall through to the canvas, which would add a leaf plus
    // its mirror on top of the vertex.
    expect(actions.addOristudioBpTreeLeafWithSymmetry).not.toHaveBeenCalled();
    expect(actions.addOristudioBpTreeLeaf).not.toHaveBeenCalled();
  });

  it('moves when dragged along the line', () => {
    const body = render(1, true);
    press(body, { clientX: 400, clientY: 460 });
    const mirrored =
      actions.moveOristudioBpTreeVerticesWithSymmetry.mock.calls.length +
      actions.setOristudioBpTreeEdgeLength.mock.calls.length;
    expect(mirrored).toBe(1);
  });

  it('never leaves the line, however far sideways it is dragged', () => {
    const body = render(1, true);
    press(body, { clientX: 900, clientY: 300 });
    // The invariant the old refusal was protecting, now stated directly: the
    // gesture may slide the vertex, and may commit nothing at all, but whatever
    // it commits is still on x = 10.
    const committed = committedLocations();
    expect(committed.length).toBeGreaterThan(0);
    for (const loc of committed) expect(loc.x).toBeCloseTo(10, 9);
    expect(actions.moveOristudioBpTreeVertices).not.toHaveBeenCalled();
  });
});

describe('BP tree pane — the hover ghost previews the click', () => {
  const ghost = () => container?.querySelector('.symmetry-ghost');

  it('shows no ghost with nothing selected, matching a click that does nothing', () => {
    const body = render(null, true);
    act(() => {
      body.dispatchEvent(
        new MouseEvent('pointermove', { bubbles: true, clientX: 400, clientY: 300 })
      );
    });
    expect(ghost()).toBeNull();
  });

  it('shows a ghost once a vertex is selected, matching a click that adds', () => {
    const body = render(1, true);
    act(() => {
      body.dispatchEvent(
        new MouseEvent('pointermove', { bubbles: true, clientX: 400, clientY: 300 })
      );
    });
    expect(ghost()).not.toBeNull();
  });
});

describe('BP tree pane — selecting an edge highlights the edge', () => {
  it('draws the selection on the edge line itself', () => {
    useWorkspaceStore.setState(
      {
        ...useWorkspaceStore.getInitialState(),
        ...singleBoxPleatDesignTab({
          document: document_,
          selection: { kind: 'bp-edge', id: 1 },
          symmetry: {
            enabled: false,
            fold: 'book',
            quarterTurn: false,
            sidesSwapped: false,
            angle: 90,
            loc: { x: 10, y: 10 },
            pairs: [],
          },
        }),
        ...actions,
      },
      true
    );
    container = window.document.createElement('div');
    window.document.body.append(container);
    root = createRoot(container);
    act(() => {
      root?.render(
        <TooltipProvider>
          <BpTreePanel document={document_} />
        </TooltipProvider>
      );
    });

    const selected = container.querySelectorAll('.bp-tree-edge.tree-edge--selected');
    expect(selected).toHaveLength(1);
    expect(selected[0].tagName.toLowerCase()).toBe('line');
  });

  it('draws the sheet, so the edge a drag stops at is visible', () => {
    // The sheet is what `frame.contains` enforces here, and until it was drawn
    // the pane showed nothing at all outside the tree itself — a node dragged to
    // the paper's edge simply stopped, with no mark to say why.
    const body = render(null);
    const bounds = body.querySelector<SVGRectElement>('.tree-bounds.bp-tree-bounds');
    expect(bounds).not.toBeNull();

    // A corner of the sheet in tree coordinates has to land on a corner of the
    // drawn rect, or the mark is somewhere the rule is not.
    const corner = bpTreePointToSvg({ x: 20, y: 0 }, SHEET);
    expect(Number(bounds!.getAttribute('x')) + Number(bounds!.getAttribute('width'))).toBeCloseTo(
      corner.x,
      9
    );
    expect(Number(bounds!.getAttribute('y')) + Number(bounds!.getAttribute('height'))).toBeCloseTo(
      corner.y,
      9
    );
  });

  it('keeps the whole canvas out of the focus order, so no ring covers it', () => {
    // Anything focusable inside the canvas gets the browser's own ring drawn
    // over the geometry the user is trying to grab or read.
    const body = render(null);
    expect(body.querySelectorAll('.bp-tree-canvas [tabindex]')).toHaveLength(0);
    expect(body.querySelectorAll('.bp-tree-canvas [role="button"]')).toHaveLength(0);
  });

  it('keeps edges out of the focus order, so no focus ring wraps them', () => {
    // A focusable <g> gets the browser's own ring around its box — which spans
    // the edge and its length label — reading as a capsule around the edge
    // rather than a highlight on it.
    const body = render(null);
    const edgeGroups = body.querySelectorAll('.bp-tree-canvas > g');
    expect(edgeGroups.length).toBeGreaterThan(0);
    for (const group of edgeGroups) {
      expect(group.hasAttribute('tabindex')).toBe(false);
      expect(group.getAttribute('role')).not.toBe('button');
    }
  });
});

describe('BP tree pane — the selected node is the loudest dot', () => {
  const dots = (body: HTMLElement) => [...body.querySelectorAll<SVGCircleElement>('.bp-tree-node')];
  const radius = (dot: SVGCircleElement) => Number(dot.getAttribute('r'));
  const ring = (dot: SVGCircleElement) => Number(dot.style.strokeWidth);

  /**
   * Size and weight, not colour. Colour lives in theme.css, where the selection
   * used to lose outright: `.tree-node[data-leaf]` (0-2-0) outranks
   * `.tree-node--selected` (0-1-0), so picking a flap tip left its fill exactly
   * as it was and every unselected leaf went on wearing the accent.
   */
  it('draws the selected dot larger and heavier than every other dot', () => {
    const body = render(1);
    const selected = dots(body).filter((dot) => dot.classList.contains('tree-node--selected'));
    const rest = dots(body).filter((dot) => !dot.classList.contains('tree-node--selected'));
    expect(selected).toHaveLength(1);
    expect(rest.length).toBeGreaterThan(0);
    for (const other of rest) {
      expect(radius(selected[0])).toBeGreaterThan(radius(other));
      expect(ring(selected[0])).toBeGreaterThan(ring(other));
    }
  });

  it('emphasises a selected river vertex the same way as a flap tip', () => {
    // Vertex 0 is the root, and dots that carried a fill of their own — the root,
    // and every leaf — are exactly the ones whose selection used to go missing.
    // Vertices render in tree order, so the root is the first dot.
    const idle = radius(dots(render(null))[0]);
    act(() => root?.unmount());
    container?.remove();

    const picked = dots(render(0))[0];
    expect(picked.classList.contains('tree-node--selected')).toBe(true);
    expect(radius(picked)).toBeGreaterThan(idle);
  });

  it('keeps the selection emphasis proportional as the camera zooms', () => {
    const body = render(1);
    const selected = () => dots(body).find((dot) => dot.classList.contains('tree-node--selected'))!;
    const atRest = radius(selected());
    act(() => {
      transformed.fn?.({}, { scale: 4 });
    });
    // Counter-scaled like every other mark, so the picked dot keeps one on-screen
    // size instead of ballooning with the camera.
    expect(radius(selected())).toBeCloseTo(atRest / 4, 6);
  });
});

describe('BP tree pane — the drawing keeps its proportions when zoomed', () => {
  it('counter-scales stroke widths, as it already does dots and labels', () => {
    const body = render(1);
    const edge = body.querySelector('.bp-tree-edge');
    const node = body.querySelector('.bp-tree-node');
    expect(edge).not.toBeNull();
    expect(node).not.toBeNull();
    // `non-scaling-stroke` only defends against the SVG's own viewBox — the
    // pan/zoom wrapper scales with a CSS transform, which it cannot see. So the
    // widths have to be counter-scaled explicitly, like the dot radii.
    // Read the *effective* width: an SVG presentation attribute loses to author
    // CSS (theme.css styles these classes), so only an inline style takes hold.
    expect(Number((edge as SVGElement).style.strokeWidth)).toBeGreaterThan(0);
    expect(Number((node as SVGElement).style.strokeWidth)).toBeGreaterThan(0);
    expect(edge!.getAttribute('stroke-width')).toBeNull();
    expect(edge!.getAttribute('vector-effect')).toBeNull();
  });

  it('thins the stroke in proportion as the camera zooms in', () => {
    const body = render(1);
    const widthAt = () =>
      Number((body.querySelector('.bp-tree-edge') as SVGElement).style.strokeWidth);
    const atRest = widthAt();
    expect(atRest).toBeGreaterThan(0);

    act(() => {
      transformed.fn?.({}, { scale: 4 });
    });
    // Four times the camera scale means a quarter of the width in world units —
    // the two cancel, so the line keeps the same weight on screen.
    expect(widthAt()).toBeCloseTo(atRest / 4, 6);
  });

  it('counter-scales every mark in the canvas, not just the lines', () => {
    const body = render(1, true);
    const svg = body.querySelector('.bp-tree-canvas')!;
    // Anything the camera would otherwise inflate: stroke widths (including the
    // labels' halo, which is a stroke) and font sizes. A presentation attribute
    // here would be overridden by theme.css, so each must be an inline style.
    // theme.css gives all of these a stroke, and text a font size; both are
    // inflated by the camera unless counter-scaled. A presentation attribute
    // would lose to that CSS, so each must carry an inline style.
    const marks = [...svg.querySelectorAll<SVGElement>('line, circle, text')];
    expect(marks.length).toBeGreaterThan(3);
    for (const mark of marks) {
      expect(mark.style.strokeWidth).not.toBe('');
      expect(mark.getAttribute('stroke-width')).toBeNull();
      if (mark.tagName.toLowerCase() === 'text') expect(mark.style.fontSize).not.toBe('');
    }
  });

  it('keeps line weight proportional to dot size at any zoom', () => {
    const body = render(1);
    const edge = Number((body.querySelector('.bp-tree-edge') as SVGElement).style.strokeWidth);
    const dot = Number(body.querySelector('.bp-tree-node')!.getAttribute('r'));
    // Both derive from the same counter-scale, so their ratio is fixed — which
    // is what stops lines fattening while dots stay put.
    expect(edge / dot).toBeGreaterThan(0.5);
    expect(edge / dot).toBeLessThan(2);
  });
});

describe('BP tree pane — Escape', () => {
  it('clears the selection wherever focus happens to be', () => {
    // Driven through the shortcut runtime, which is where Escape now lives. It
    // used to be a `keydown` on the pane container, and so did nothing the
    // moment a name field, the toolbar or a neighbouring pane held focus —
    // exactly the focus dependence AGENTS.md forbids of a shortcut.
    render(1);
    act(() => {
      handleShortcutRuntimeKeyDown(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape' }),
        { context: { activeEditingContext: 'bp-tree' }, menu: vi.fn() }
      );
    });
    expect(actions.clearOristudioBpSelection).toHaveBeenCalled();
  });

  it('clears the selection from the flap name field, in one press', () => {
    render(1);
    const input = container?.querySelector<HTMLInputElement>(
      '[role="group"][aria-label^="Name of flap"] input'
    );
    expect(input).toBeTruthy();
    act(() => {
      input?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));
    });
    expect(actions.clearOristudioBpSelection).toHaveBeenCalled();
  });
});

describe('BP tree pane — the name field never steals focus', () => {
  it('shows the name field on selection without focusing it', () => {
    render(1);
    const input = container?.querySelector<HTMLInputElement>(
      '[role="group"][aria-label^="Name of flap"] input'
    );
    // While the field holds focus it owns the keyboard: Delete edits the name
    // instead of deleting the node, and undo undoes the field's text.
    expect(input).toBeTruthy();
    expect(window.document.activeElement).not.toBe(input);
  });

  it('does not focus a name field that appears as a result of adding', () => {
    const body = render(1);
    clickCanvas(body);
    // Whatever the add leaves selected, the field must not take focus: while it
    // holds focus the browser undoes the field's text instead of the add.
    act(() => {
      useWorkspaceStore.setState({
        ...patchBoxPleatDesign(useWorkspaceStore.getState(), {
          selection: { kind: 'bp-vertex', id: 2 },
        }),
      });
    });
    const input = container?.querySelector<HTMLInputElement>(
      '[role="group"][aria-label^="Name of flap"] input'
    );
    expect(input).toBeTruthy();
    expect(window.document.activeElement).not.toBe(input);
  });

  it('does not focus the field when the user picks a different leaf', () => {
    render(1);
    act(() => {
      const dot = container?.querySelectorAll<SVGCircleElement>('.bp-tree-node')[2];
      dot?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
      useWorkspaceStore.setState({
        ...patchBoxPleatDesign(useWorkspaceStore.getState(), {
          selection: { kind: 'bp-vertex', id: 2 },
        }),
      });
    });
    const input = container?.querySelector<HTMLInputElement>(
      '[role="group"][aria-label^="Name of flap"] input'
    );
    expect(input).toBeTruthy();
    expect(window.document.activeElement).not.toBe(input);
  });

  it('leaves keystrokes to the canvas, so Delete reaches the tree', () => {
    const body = render(1);
    // Nothing in the pane may hold focus on selection — that is what let the
    // name field swallow Delete.
    const focused = window.document.activeElement;
    expect(focused === body || focused === window.document.body).toBe(true);
  });
});

/**
 * Delete, through the real dispatcher and the real executor this pane registers.
 *
 * The focus test above checked only the precondition, and the pane passed it
 * while Delete still did nothing: this pane's viewport executor handles the
 * camera and nothing else, but `viewport.delete` is bound in viewport scope, so
 * the executor is *asked* about the press. It answered with a bare `undefined`,
 * which the dispatcher read as a claim, and `edit.delete` — the verb that
 * removes the node — never ran. Asserting the outcome rather than the setup is
 * the difference between these tests and that one.
 */
describe('BP tree pane — Delete reaches the node delete', () => {
  function pressDelete(): ReturnType<typeof vi.fn> {
    const menu = vi.fn();
    act(() => {
      handleShortcutRuntimeKeyDown(
        new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }),
        { context: { activeEditingContext: 'bp-tree' }, menu }
      );
    });
    return menu;
  }

  it('hands Delete to edit.delete with a vertex selected', () => {
    render(1);
    expect(pressDelete()).toHaveBeenCalledWith('edit.delete');
  });

  it('hands Backspace to edit.delete as well', () => {
    render(1);
    const menu = vi.fn();
    act(() => {
      handleShortcutRuntimeKeyDown(
        new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }),
        { context: { activeEditingContext: 'bp-tree' }, menu }
      );
    });
    expect(menu).toHaveBeenCalledWith('edit.delete');
  });

  it('still keeps the camera shortcuts for itself', () => {
    render(1);
    const menu = vi.fn();
    act(() => {
      handleShortcutRuntimeKeyDown(
        new KeyboardEvent('keydown', { key: '=', metaKey: true, bubbles: true, cancelable: true }),
        { context: { activeEditingContext: 'bp-tree' }, menu }
      );
    });
    // Declining Delete must not turn into declining everything.
    expect(menu).not.toHaveBeenCalled();
  });
});

/**
 * A pairing outlives mirror draw.
 *
 * The toggle decides one thing: whether the *next* node is drawn with a twin.
 * Everything a pair already implies — that it is drawn as a pair, and that moving
 * one member carries the other — is part of the design and has to survive the
 * user switching the toggle off. Conflating the two made the whole feature
 * disappear the moment they did.
 */
describe('BP tree pane — pairings survive mirror draw being off', () => {
  const pairLines = () => container?.querySelectorAll('.symmetry-pair-line').length ?? 0;

  function withPair(symmetryEnabled: boolean) {
    const body = render(1, symmetryEnabled);
    act(() => {
      useWorkspaceStore.setState(
        patchBoxPleatDesign(useWorkspaceStore.getState(), {
          symmetry: {
            enabled: symmetryEnabled,
            fold: 'book',
            quarterTurn: false,
            sidesSwapped: false,
            angle: 90,
            loc: { x: 10, y: 10 },
            pairs: [{ v1: 1, v2: 2 }],
          },
        })
      );
    });
    return body;
  }

  it('draws the segment joining a pair with mirror draw off', () => {
    withPair(false);
    expect(pairLines()).toBe(1);
  });

  it('draws it with mirror draw on too', () => {
    withPair(true);
    expect(pairLines()).toBe(1);
  });

  it('commits a drag through the mirrored move whatever the toggle says', () => {
    const body = withPair(false);
    const dot = body.querySelector('circle[data-tree-anchor="node"][data-tree-p1="1"]');
    if (!dot) throw new Error('vertex dot did not render');
    act(() => {
      dot.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 400, clientY: 300 })
      );
      body.dispatchEvent(
        new MouseEvent('pointermove', { bubbles: true, button: 0, clientX: 460, clientY: 360 })
      );
      body.dispatchEvent(
        new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 460, clientY: 360 })
      );
    });
    // Either mirrored path counts: a drag that also changed the edge's length
    // commits through `setOristudioBpTreeEdgeLength`, which mirrors the length
    // onto the partner edge and reflects its subtree. What must never happen is
    // the *unmirrored* move, whatever the toggle says.
    const mirrored =
      actions.moveOristudioBpTreeVerticesWithSymmetry.mock.calls.length +
      actions.setOristudioBpTreeEdgeLength.mock.calls.length;
    expect(mirrored).toBe(1);
    expect(actions.moveOristudioBpTreeVertices).not.toHaveBeenCalled();
  });
});

describe('BP tree pane — every edge shows its length', () => {
  /**
   * Adds an internal vertex hanging off the root with a leaf of its own, so
   * edge 0–3 has an internal vertex at both ends: a river.
   */
  function addRiver() {
    const tree = document_.snapshot.tree;
    const node = (id: number, x: number, y: number, isLeaf: boolean) => ({
      id,
      name: '',
      loc: { x, y },
      isRoot: false,
      isLeaf,
      degree: isLeaf ? 1 : 2,
      dist: 1,
      height: isLeaf ? 0 : 1,
      maxHeight: null,
      maxNewLeafLength: null,
      dualFlapId: isLeaf ? id : null,
    });
    tree.vertices = [...tree.vertices, node(3, 12, 10, false), node(4, 14, 10, true)];
    tree.edges = [
      ...tree.edges,
      {
        id: 3,
        vertices: [0, 3] as [number, number],
        length: 7,
        maxLength: null,
        isLeafEdge: false,
        dualRiverId: 1,
      },
      {
        id: 4,
        vertices: [3, 4] as [number, number],
        length: 9,
        maxLength: null,
        isLeafEdge: true,
        dualRiverId: null,
      },
    ];
  }

  /**
   * A river's width is this edge's length, and it is edited here — so leaving
   * the label off internal edges hid the number in the pane that sets it. Leaf
   * edges were never the only ones carrying a length worth reading.
   */
  it('labels a river edge, not only the leaf edges', () => {
    addRiver();
    const body = render(null);
    const labels = [...body.querySelectorAll('.bp-tree-edge-label')].map((el) => el.textContent);
    // One per edge — the two unit leaf edges of the base fixture, the river,
    // and the river's own leaf.
    expect(labels.sort()).toEqual(['1', '1', '7', '9']);
  });

  it('still leaves internal vertices unnamed — a river has no name to draw', () => {
    addRiver();
    const body = render(null);
    // Three leaves and two internal vertices; only the leaves are nameable, so
    // showing an edge's length must not have started naming its endpoints.
    expect(body.querySelectorAll('.bp-tree-node-label')).toHaveLength(3);
  });
});
