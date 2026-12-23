/**
 * Edit's canvas, bar and tool window over a pattern that is not Edit's. A part
 * that still read Edit's store would work here and change what is open in Edit,
 * so each way a tool takes its input is worked on the real canvas, and Edit's
 * store must be the same object afterwards.
 */
import { act, useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CpEditorVerbs } from '../../cp-editor/cpEditorController';
import type { FakeCpEditor } from '../../cp-editor/cpEditorController.testSupport';
import { useCpEditor } from '../../cp-editor/CpEditorContext';
import { CpContextToolPanel } from '../../components/panels/CpContextToolPanel';
import { TooltipProvider } from '../../components/ui/Tooltip';
import { emptyOristudioCpSelection } from '../../lib/creasePatternViewport';
import type { Point } from '../../lib/geometry';
import type { OristudioCpOperationId } from '../../lib/oristudioCpCommands';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { overlayModelToCss } from '../annotations/annotationTransform';
import { cpOverlayViewStore } from '../cpOverlayViewStore';
import { heldFacePick } from '../held/heldFacePick';
import type { ActiveToolMode } from '../tools/pointerRelease';
import { MOUNTAIN, patternOpen, toolInHand, VALLEY, type Hand } from './canvasInput.testSupport';
import { CpCanvasBar } from './CpCanvasBar';
import { CpEditingSurface, type CpCanvasExtras } from './CpEditingSurface';
import { useCpCanvasView } from './useCpCanvasView';
import type { CpEditingSession } from './useCpEditingSession';
import { useCpPatternContextMenu } from './useCpPatternContextMenu';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('../renderer/reglRenderer', () => ({
  createReglRenderer: () => new Proxy({}, { get: () => () => {} }),
}));

const commitWebSide = vi.fn();

function Screen({ session, extras }: { session: CpEditingSession; extras: CpCanvasExtras | null }) {
  const view = useCpCanvasView();
  const menu = useCpPatternContextMenu({ surface: 'crease-pattern', pasteAt: () => {} });
  const [creaseAngleOpen, setCreaseAngleOpen] = useState(false);
  const [stage, setStage] = useState<HTMLElement | null>(null);
  const boundaryRef = useRef<HTMLElement | null>(null);
  const { tool, measure, input } = session;
  const selection = useCpEditor((state) => state.selection);
  return (
    <div ref={setStage}>
      <CpEditingSurface session={session} view={view} menu={menu} extras={extras} />
      <CpCanvasBar
        session={session}
        view={view}
        creaseAngleOpen={creaseAngleOpen}
        onCreaseAngleOpenChange={setCreaseAngleOpen}
        boundaryRef={boundaryRef}
      />
      {tool.activeCommand && (
        <CpContextToolPanel
          container={stage}
          action={tool.activeAction}
          command={tool.activeCommand}
          options={tool.options}
          setOptions={tool.setOptions}
          activeLineColor={tool.lineColor}
          selection={selection}
          {...measure.window}
          {...input.window}
          inside
        />
      )}
    </div>
  );
}

let hand: Hand | null = null;
let editor: FakeCpEditor;

function open(extras: CpCanvasExtras | null = null): Hand {
  const opened = toolInHand({}, { commitWebSide }, (session) => {
    return (
      <TooltipProvider>
        <Screen session={session} extras={extras} />
      </TooltipProvider>
    );
  });
  document.body.appendChild(opened.container);
  editor = opened.editor;
  return (hand = opened);
}

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  // As in CreasePatternWebglCanvas.press.test.tsx: jsdom has neither WebGL nor a layout.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    getExtension: () => ({ loseContext: () => {} }),
  } as unknown as RenderingContext);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 800));
  commitWebSide.mockClear();
  // With nothing open Edit's verbs do nothing, and a call that went astray would not show.
  useWorkspaceStore.setState({
    oristudioCpDocument: patternOpen(9),
    oristudioCpSelection: { ...emptyOristudioCpSelection(), lines: [1] },
  });
});

afterEach(() => {
  hand?.letGo();
  hand?.container.remove();
  hand = null;
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** `point` of the pattern, where the canvas now has it. */
function clientOf(point: Point) {
  const { x, y } = overlayModelToCss(cpOverlayViewStore.get()!.model, point);
  return { clientX: x, clientY: y };
}

function send(type: string, point: Point, init: PointerEventInit = {}) {
  const canvas = hand!.container.querySelector('canvas')!;
  // The canvas captures the pointer; jsdom has no active pointer to capture.
  canvas.setPointerCapture = () => {};
  canvas.releasePointerCapture = () => {};
  canvas.hasPointerCapture = () => true;
  return act(async () => {
    canvas.dispatchEvent(
      new PointerEvent(type, {
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        bubbles: true,
        ...clientOf(point),
        ...init,
      })
    );
  });
}

/** Press at the first point, go through the rest and let go at the last: with one, a click. */
async function gesture(path: readonly Point[], button = 0) {
  await send('pointermove', path[0]);
  await send('pointerdown', path[0], { button, buttons: button === 2 ? 2 : 1 });
  for (const point of path.slice(1)) await send('pointermove', point, { buttons: 1 });
  await send('pointerup', path.at(-1)!, { button });
}

const press = (name: RegExp) =>
  act(async () => {
    const button = [...document.querySelectorAll<HTMLElement>('button, [role="menuitem"]')].find(
      (candidate) => name.test(candidate.getAttribute('aria-label') ?? candidate.textContent ?? '')
    );
    if (!button) throw new Error(`no button ${name}`);
    // Radix opens a menu on the press, not on the click.
    button.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    button.click();
  });

const p = (x: number, y: number): Point => ({ x, y });
const points = (...at: Point[]) => ({
  points: at.map(({ x, y }) => ({ x: expect.closeTo(x, 4), y: expect.closeTo(y, 4) })),
});

interface Worked {
  readonly operation: OristudioCpOperationId;
  readonly gestures: readonly (readonly Point[])[];
  /** What the pattern's own editor is asked, or null for a tool that asks it nothing. */
  readonly asks: readonly [verb: keyof CpEditorVerbs, payload: object] | null;
}

/** By mode, so that a new one has to be tried here too. */
const WORKED: Record<ActiveToolMode, Worked> = {
  'drag-box': {
    operation: 'CreaseSelect',
    gestures: [[p(-150, -150), p(150, 150)]],
    asks: ['runCommand', points(p(-150, -150), p(-150, 150), p(150, 150), p(150, -150))],
  },
  'drag-line': {
    operation: 'DrawCreaseFree',
    gestures: [[p(-150, -150), p(150, 150)]],
    asks: ['runCommand', points(p(-150, -150), p(150, 150))],
  },
  'drag-path': {
    operation: 'SelectLasso',
    gestures: [[p(-150, -150), p(150, -150), p(150, 150), p(-150, 150)]],
    asks: ['runCommand', points(p(-150, -150), p(150, -150), p(150, 150), p(-150, 150))],
  },
  'drag-vertex': {
    operation: 'VertexMove',
    gestures: [[p(100, 0), p(150, 100)]],
    asks: ['runCommand', points(p(100, 0), p(150, 100))],
  },
  'pick-vertex': { operation: 'VertexPin', gestures: [[p(100, 0)]], asks: null },
  sequence: {
    operation: 'ParallelDraw',
    gestures: [[p(100, 0)], [p(0, 0)], [p(0, 100)]],
    asks: ['runCommand', points(p(100, 0), p(0, 0), p(0, 100))],
  },
  'line-entity': {
    operation: 'VertexSolveFoldAngles',
    gestures: [[p(50, 0)], [p(0, 50)], [p(-200, 50)]],
    asks: ['previewCommand', { line_ids: [MOUNTAIN, VALLEY, 4] }],
  },
  lengthen: {
    operation: 'LengthenCrease',
    gestures: [[p(50, -30), p(50, 30)], [p(200, 50)]],
    asks: ['runCommand', points(p(50, -30), p(50, 30), p(200, 50))],
  },
  'angle-drag': {
    operation: 'DrawCreaseAngleRestricted5',
    gestures: [[p(0, 100), p(100, 150)]],
    asks: ['runCommand', points(p(0, 100), p(100, 150))],
  },
  text: { operation: 'Text', gestures: [[p(60, 60)]], asks: null },
};

describe('the crease-pattern tools over a pattern that is not Edit’s', () => {
  it.each(Object.entries(WORKED))(
    'work it with %s input, and leave Edit’s store alone',
    async (mode, { operation, gestures, asks }) => {
      const { input, pick } = open();
      const edit = useWorkspaceStore.getState();
      expect(input.canvas.activeToolInputMode).toBe('drag-box');

      await pick(operation);
      expect(hand!.input.canvas.activeToolInputMode).toBe(mode);
      for (const path of gestures) await gesture(path);

      if (asks) {
        const [verb, payload] = asks;
        expect(editor[verb]).toHaveBeenCalledWith(operation, expect.objectContaining(payload));
      } else {
        expect(editor.runCommand).not.toHaveBeenCalled();
      }
      expect(commitWebSide).toHaveBeenCalledTimes(mode === 'pick-vertex' ? 1 : 0);
      expect(useWorkspaceStore.getState()).toBe(edit);
    }
  );

  it('select and erase with no tool picked, and leave Edit’s store alone', async () => {
    open();
    const edit = useWorkspaceStore.getState();
    await gesture([p(50, 0)]);
    expect(editor.toggleLine).toHaveBeenCalledExactlyOnceWith(MOUNTAIN, false);
    await gesture([p(60, 60)]);
    expect(editor.clearSelection).toHaveBeenCalledOnce();
    await gesture([p(-50, -50), p(50, 50)], 2);
    expect(editor.runCommand).toHaveBeenCalledWith('LineSegmentDelete', expect.anything());
    expect(useWorkspaceStore.getState()).toBe(edit);
  });

  it('are looked at, turned and put down from the bar, and leave Edit’s store alone', async () => {
    open();
    const edit = useWorkspaceStore.getState();
    const { ex } = cpOverlayViewStore.get()!.model;

    await press(/^Zoom In/);
    expect(cpOverlayViewStore.get()!.model.ex[0]).toBeGreaterThan(ex[0]);
    await press(/^Rotate/);
    expect(cpOverlayViewStore.get()!.model.ex[1]).not.toBeCloseTo(ex[1]);
    await press(/^Pan/);
    expect(hand!.session.panToolActive).toBe(true);

    await vi.waitFor(() => expect(editor.setCamera).toHaveBeenCalled());
    expect(useWorkspaceStore.getState()).toBe(edit);
  });

  it.each([
    ['its field', false, [/^Crease angle/]],
    [
      'a row of the menu, where a finger could not use the field',
      true,
      [/^More view/, /^Crease angle/],
    ],
  ])('take the angle to draw at from the window behind %s', async (_from, coarse, way) => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: coarse && query.includes('pointer: coarse'),
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    open();
    const edit = useWorkspaceStore.getState();
    for (const name of way) await press(name);
    await press(/^90°$|^Fold 90 degrees/);
    expect(hand!.tool.creaseAngle).toBe(90);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(useWorkspaceStore.getState()).toBe(edit);
  });

  it('have their menu, and leave Edit’s store alone', async () => {
    open();
    const edit = useWorkspaceStore.getState();
    await gesture([p(60, 60)], 2);
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    expect(useWorkspaceStore.getState()).toBe(edit);
  });
});

describe('what only Edit’s canvas takes', () => {
  const onTextCreate = vi.fn();
  const extras: CpCanvasExtras = {
    cpDocumentHandle: null,
    images: [],
    regions: [],
    overlayBoxes: [],
    foldedOrbit: {
      focusedId: null,
      claimsPress: () => false,
      begin: () => false,
      advance: () => {},
      commit: () => {},
      claimsWheel: () => false,
      zoom: () => {},
    },
    foldedFigures: [],
    staleFoldedFigureIds: new Set(),
    windowedFoldedFigureIds: new Set(),
    importedForms: null,
    pinnedVertices: [],
    facePick: heldFacePick,
    onTextCreate,
    onTextCreateBox: vi.fn(),
  };

  it('is a text where the Text tool clicks, and with no other tool in hand', async () => {
    const { pick } = open(extras);
    await gesture([p(60, 60)]);
    expect(onTextCreate).not.toHaveBeenCalled();
    await pick('Text');
    await gesture([p(60, 60)]);
    expect(onTextCreate).toHaveBeenCalledExactlyOnceWith({
      x: expect.closeTo(60, 4),
      y: expect.closeTo(60, 4),
    });
  });
});

it('has no canvas, and no crease angle on its bar, with nothing open', () => {
  open();
  const angle = () => document.querySelector('input[aria-label*="crease angle" i]');
  expect(angle()).not.toBeNull();
  act(() => editor.setState({ document: null }));
  expect(hand!.container.querySelector('canvas')).toBeNull();
  expect(angle()).toBeNull();
});
