import { act, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { expect } from 'vitest';
import type { CreasePatternWebglCanvasProps } from '../../cp-workspace/CreasePatternWebglCanvas';
import type {
  OristudioCpCommandPayload,
  OristudioCpCommandPreview,
  OristudioCpDocumentSnapshot,
  OristudioCpDocumentState,
  OristudioCpLineSegment,
} from '../../engine/oristudioCpTypes';
import { installAppKeyboardListener } from '../../lib/appKeyboard';
import { writeCpToolOptions } from '../../lib/cpToolOptionPersistence';
import { emptyOristudioCpSelection } from '../../lib/creasePatternViewport';
import type { Point } from '../../lib/geometry';
import { cpActionByOperation } from '../../lib/oristudioCpActions';
import type { OristudioCpOperationId } from '../../lib/oristudioCpCommands';
import { createStarterOristudioCpDocument } from '../../lib/oristudioCpStarterDocument';
import {
  DEFAULT_ORISTUDIO_CP_TOOL_OPTIONS,
  type OristudioCpToolOptions,
} from '../../lib/oristudioCpToolSettings';
import { installHeldModifierTracker } from '../../keyboard/heldModifiers';
import { useShortcutStore } from '../../store/shortcutStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { selectSelection } from '../../store/workspaceStore/designTabs';
import { byRole, queryByRole } from '../../test/roleQueries';
import { TooltipProvider } from '../ui/Tooltip';

/**
 * What every crease-pattern tool sends the kernel, as a table, and what mounts
 * a surface to hold it to.
 *
 * The values are written out rather than worked out, so a row still says what
 * the tool sends after the code that sends it has moved. A row that fails is a
 * tool that sends something else: change the row only when that is the point of
 * the change.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// ---------------------------------------------------------------------------
// The pattern the tools are tried on

export function crease(a: Point, b: Point, color: OristudioCpLineSegment['color']) {
  const [border] = createStarterOristudioCpDocument().crease_pattern.line_segments;
  return { ...border, a, b, color } as OristudioCpLineSegment;
}

/** The square's border is creases 1 to 4; these are 5 to 8. */
export const MOUNTAIN_LINE = 5;
export const VALLEY_LINE = 6;
export const SECOND_MOUNTAIN_LINE = 7;

export function contractDocument(gridSize: number): OristudioCpDocumentSnapshot {
  const starter = createStarterOristudioCpDocument();
  const circle = { r: 20, color: 'Cyan3', customized: 0 };
  return {
    ...starter,
    crease_pattern: {
      ...starter.crease_pattern,
      line_segments: [
        ...starter.crease_pattern.line_segments,
        crease({ x: -100, y: 0 }, { x: 100, y: 0 }, 'Red1'),
        crease({ x: 0, y: -100 }, { x: 0, y: 100 }, 'Blue2'),
        crease({ x: -100, y: -100 }, { x: 100, y: 100 }, 'Red1'),
        crease({ x: -100, y: 100 }, { x: 0, y: 150 }, 'None'),
      ],
      circles: [1, 2, 3, 4, 5, 6].map((n) => ({
        ...circle,
        x: n * 10,
        y: 0,
        customized_color: { red: 0, green: 0, blue: 0 },
      })),
      grid: { ...starter.crease_pattern.grid, grid_size: gridSize },
    },
  };
}

// ---------------------------------------------------------------------------
// The kernel, as the surface sees it

export interface KernelCall {
  kind: 'runs' | 'previews';
  operation: OristudioCpOperationId;
  payload: OristudioCpCommandPayload;
}

/** An answer to a preview with nothing in it. */
export const EMPTY_PREVIEW: OristudioCpCommandPreview = {
  segments: [],
  circles: [],
  points: [],
  diagnostics: [],
};

/** Every command and preview the surface asks for, in order, with the answers a test gives. */
export class KernelRecorder {
  calls: KernelCall[] = [];
  /** Whether a command succeeds. */
  accepts = true;
  answerPreview: (
    operation: OristudioCpOperationId,
    payload: OristudioCpCommandPayload
  ) => Promise<OristudioCpCommandPreview | null> = async () => null;

  readonly execute = async (
    operation: OristudioCpOperationId,
    payload: OristudioCpCommandPayload = {}
  ): Promise<boolean> => {
    this.calls.push({ kind: 'runs', operation, payload });
    return this.accepts;
  };

  readonly preview = (
    operation: OristudioCpOperationId,
    payload: OristudioCpCommandPayload = {}
  ): Promise<OristudioCpCommandPreview | null> => {
    this.calls.push({ kind: 'previews', operation, payload });
    return this.answerPreview(operation, payload);
  };

  /** What was asked for since the last time, forgetting it. */
  take(): KernelCall[] {
    return this.calls.splice(0);
  }
}

// ---------------------------------------------------------------------------
// The surface under test

/**
 * The canvas, without WebGL: it draws nothing and keeps the props it was given,
 * so a test can hand the surface what the real one would report.
 */
let canvasProps: CreasePatternWebglCanvasProps | null = null;
const keepCanvasProps = (props: CreasePatternWebglCanvasProps | null) => (canvasProps = props);

export function CanvasStub(props: CreasePatternWebglCanvasProps) {
  keepCanvasProps(props);
  return <div data-testid="canvas-stub" />;
}

export function canvas(): CreasePatternWebglCanvasProps {
  if (!canvasProps) throw new Error('The surface mounted no canvas');
  return canvasProps;
}

export interface MountOptions {
  /** Tool options the user had set before. */
  toolOptions?: Partial<OristudioCpToolOptions>;
  /** The tool that was in hand when the surface was last left. */
  savedTool?: OristudioCpOperationId;
  /** The tool an Oriedita file was saved with, by the name it uses. */
  fileMouseMode?: string;
}

/**
 * A place with the crease-pattern tools in it. The table is run on one of
 * these, and says nothing about where the tool state or the selection live.
 */
export interface CpToolContractSurface {
  kernel: KernelRecorder;
  mount(options?: MountOptions): Promise<void>;
  unmount(): void;
  /** What an earlier choice says is selected, as one-based ids. */
  select(selection: { lines?: number[]; circles?: number[] }): void;
  selectedLines(): number[];
  setGridSize(size: number): void;
  setSnapToGrid(on: boolean): void;
  /** One more mountain crease, last in the pattern, as an edit made elsewhere leaves it. */
  addCrease(a: Point, b: Point): void;
  /** Pick a tool by what it runs: how a menu does it, for a tool with no button. */
  armByName(operation: OristudioCpOperationId): Promise<void>;
}

// jsdom has neither, and a floating toolbar and a select list each ask for one.
class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as typeof ResizeObserver;
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => undefined;
Element.prototype.scrollIntoView ??= () => undefined;

const VIEWPORT_RECT = { x: 0, y: 0, left: 0, top: 0, right: 800, bottom: 600 };

/**
 * The Edit workspace's panel, over the workspace store. The panel is handed in:
 * it imports the canvas, which the tests stub from this file.
 */
export function createEditSurface(Panel: ComponentType): CpToolContractSurface {
  const kernel = new KernelRecorder();
  const measure = Element.prototype.getBoundingClientRect;
  let root: Root | null = null;
  let container: HTMLDivElement | null = null;
  let uninstall: (() => void)[] = [];

  const state = () => useWorkspaceStore.getState();
  const setDocument = (document: OristudioCpDocumentSnapshot) =>
    useWorkspaceStore.setState({
      oristudioCpDocument: {
        handle: 4,
        loadSerial: 1,
        document,
        geometry: null,
        summary: null,
        source: { format: 'cp', filename: 'Untitled.cp', path: null },
      } as unknown as OristudioCpDocumentState,
    });

  return {
    kernel,
    async mount({ toolOptions, savedTool, fileMouseMode } = {}) {
      keepCanvasProps(null);
      kernel.calls = [];
      kernel.accepts = true;
      kernel.answerPreview = async () => null;
      localStorage.clear();
      writeCpToolOptions({ ...DEFAULT_ORISTUDIO_CP_TOOL_OPTIONS, ...toolOptions });
      // The tool window does not open on a 0x0 rect, which is every rect in jsdom.
      Element.prototype.getBoundingClientRect = () =>
        ({ ...VIEWPORT_RECT, width: 800, height: 600, toJSON: () => ({}) }) as DOMRect;
      useWorkspaceStore.setState({
        activePanelId: 'crease-pattern',
        activeEditingContext: 'crease-pattern',
        oristudioCpSelection: emptyOristudioCpSelection(),
        oristudioCpActiveToolId: savedTool ? cpActionByOperation(savedTool)!.id : null,
        executeOristudioCpCommand: kernel.execute,
        previewOristudioCpCommand: kernel.preview,
      });
      const metadata = fileMouseMode
        ? { 'oriedita:ori:canvasModel': { mouseMode: fileMouseMode } }
        : {};
      setDocument({ ...contractDocument(8), metadata });
      container = document.createElement('div');
      document.body.append(container);
      root = createRoot(container);
      act(() =>
        root?.render(
          <TooltipProvider>
            <Panel />
          </TooltipProvider>
        )
      );
      uninstall = [
        installHeldModifierTracker(),
        installAppKeyboardListener({
          getActiveEditingContext: () => 'crease-pattern',
          getSelection: () => selectSelection(state()),
          handleMenuAction: () => undefined,
          selectNone: () => undefined,
          getShortcutOverrides: () => useShortcutStore.getState().overrides,
        }),
      ];
      await act(async () => {});
    },
    unmount() {
      act(() => root?.unmount());
      container?.remove();
      for (const each of uninstall) each();
      Element.prototype.getBoundingClientRect = measure;
      useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
      root = container = null;
      uninstall = [];
    },
    select({ lines = [], circles = [] }) {
      act(() =>
        useWorkspaceStore.setState({
          oristudioCpSelection: { ...emptyOristudioCpSelection(), lines, circles },
        })
      );
    },
    selectedLines: () => state().oristudioCpSelection.lines,
    setGridSize(size) {
      const { document } = state().oristudioCpDocument!;
      const { grid } = document.crease_pattern;
      act(() =>
        setDocument({
          ...document,
          crease_pattern: { ...document.crease_pattern, grid: { ...grid, grid_size: size } },
        })
      );
    },
    setSnapToGrid(on) {
      act(() => state().setOristudioCpViewportOption('snapToGrid', on));
    },
    addCrease(a, b) {
      const { document } = state().oristudioCpDocument!;
      const { line_segments } = document.crease_pattern;
      act(() =>
        setDocument({
          ...document,
          crease_pattern: {
            ...document.crease_pattern,
            line_segments: [...line_segments, crease(a, b, 'Red1')],
          },
        })
      );
    },
    async armByName(operation) {
      await act(async () => state().requestOristudioCpAction(operation));
    },
  };
}

// ---------------------------------------------------------------------------
// The hand: the rail, the tool window, the keyboard

export function toolRail(): HTMLElement {
  return byRole(document, 'complementary', 'Crease pattern tools');
}

export async function press(element: HTMLElement): Promise<void> {
  await act(async () => element.click());
}

/** Press a tool's button on the rail, opening its group first when it is shut. */
export async function pickOnRail(operation: OristudioCpOperationId): Promise<void> {
  const action = cpActionByOperation(operation);
  if (!action) throw new Error(`No action runs ${operation}`);
  if (!queryByRole(toolRail(), 'button', action.label)) {
    for (const group of toolRail().querySelectorAll<HTMLElement>('button[aria-expanded="false"]')) {
      await press(group);
    }
  }
  await press(byRole(toolRail(), 'button', action.label));
}

export async function pickLineType(label: string): Promise<void> {
  await press(byRole(toolRail(), 'button', label));
}

export async function pressKey(init: KeyboardEventInit, target: EventTarget = document) {
  await act(async () => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
    );
  });
}

export async function releaseKey(init: KeyboardEventInit) {
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, ...init }));
  });
}

/** The window that shows the armed tool's options, or null while it shows none. */
export function toolWindow(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[aria-label="Crease pattern tool options"]');
}

function inToolWindow(selector: string): HTMLElement {
  const found = toolWindow()?.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`The tool window has no ${selector}`);
  return found;
}

export async function pressInToolWindow(name: string): Promise<void> {
  await press(byRole(toolWindow()!, 'button', name));
}

async function typeInto(field: HTMLInputElement, value: string): Promise<void> {
  await act(async () => {
    field.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => field.blur());
}

async function typeOption(label: string, value: string): Promise<void> {
  await typeInto(inToolWindow(`input[aria-label="${label}"]`) as HTMLInputElement, value);
}

async function tickOption(label: string): Promise<void> {
  await press(inToolWindow(`input[type="checkbox"][aria-label="${label}"]`));
}

export async function pressOption(group: string, label: string): Promise<void> {
  await press(byRole(inToolWindow(`[role="group"][aria-label="${group}"]`), 'button', label));
}

export async function chooseOption(select: string, label: string): Promise<void> {
  await pressKey({ key: 'Enter' }, inToolWindow(`button[aria-label="${select}"]`));
  await pressKey({ key: 'Enter' }, byRole(document, 'option', label));
}

export async function typeCreaseAngle(degrees: string): Promise<void> {
  const field = document.querySelector<HTMLInputElement>(
    'input[aria-label="Crease angle in degrees"]'
  );
  if (!field) throw new Error('No crease angle field');
  await typeInto(field, degrees);
}

// ---------------------------------------------------------------------------
// What the canvas is told about a tool

/** The input mode and what goes with it; what a tool does not use is left out. */
export interface CanvasToolInput {
  mode?: CreasePatternWebglCanvasProps['activeToolInputMode'];
  /** What each step of a sequence snaps to. */
  steps?: readonly string[];
  /** How many creases a line pick collects. */
  picks?: number;
  /** What a click with no drag does. */
  click?: string;
  transform?: { kind: 'move' | 'copy'; pointCount: number };
  dualMirror?: true;
  converging?: true;
  squareBisector?: true;
  voronoi?: true;
  measuresACrease?: true;
  dashed?: true;
  requiresSnap?: true;
  commitsLoneCandidate?: true;
}

/** What the canvas is told now, in a row's words. */
export function canvasToolInput(): CanvasToolInput {
  const props = canvas();
  const told = {
    mode: props.activeToolInputMode,
    steps: props.activeToolStepKinds.length > 0 ? props.activeToolStepKinds : null,
    picks: props.activeToolLineCount,
    click: props.activeToolClickAction,
    transform: props.activeToolTransform,
    dualMirror: props.activeToolDualMirror,
    converging: props.activeToolConverging,
    squareBisector: props.activeToolSquareBisector,
    voronoi: props.activeToolVoronoi,
    measuresACrease: props.activeToolMeasureCreasePick,
    dashed: props.activeToolDashedPreview,
    requiresSnap: props.activeToolRequireSnap,
    commitsLoneCandidate: props.activeToolCommitsLoneCandidate,
  };
  return Object.fromEntries(Object.entries(told).filter(([, value]) => value)) as CanvasToolInput;
}

// ---------------------------------------------------------------------------
// The table

/** What is true around a tool when it commits; each change below moves one of these. */
export interface World {
  lines: number[];
  circles: number[];
  snapDistance: number;
  gridWidth: number;
  snap: { grid: 'Full' | 'Hidden'; vertices: boolean };
  lineColor: 'Red1' | 'Blue2';
  /** Undefined while the crease angle is 180. */
  creaseAngle: number | undefined;
  optionChanged: boolean;
}

export const WORLD_BEFORE: World = {
  lines: [MOUNTAIN_LINE],
  circles: [1, 2, 3],
  snapDistance: 3.25,
  gridWidth: 50,
  snap: { grid: 'Full', vertices: true },
  lineColor: 'Red1',
  creaseAngle: undefined,
  optionChanged: false,
};

/** One value a payload carries, and where it comes from. */
const SENDS = {
  snapDistance: (world: World) => ({ selection_distance: world.snapDistance }),
  selectedLines: (world: World) => ({ line_ids: world.lines }),
  /** An empty list rather than none: the kernel would act on the lines instead of the points. */
  noLines: () => ({ line_ids: [] }),
  selectedCircles: (world: World) => ({ circle_ids: world.circles }),
  lineColor: (world: World) => ({ line_color: world.lineColor }),
  creaseAngle: (world: World) => ({ active_fold_magnitude_degrees: world.creaseAngle }),
  gridWidth: (world: World) => ({ grid_width: world.gridWidth }),
  snapping: (world: World) => ({ snap_candidates: world.snap }),
  stopsOnAuxiliary: (world: World) => ({ stop_on_auxiliary: world.optionChanged }),
  replacesSelection: () => ({ replace_selection: true }),
} satisfies Record<string, (world: World) => OristudioCpCommandPayload>;

export type Sent = keyof typeof SENDS;

/**
 * What committing does.
 * - `runs`: the canvas's commit runs the command.
 * - `solves`: it asks the kernel for answers to choose from and runs nothing.
 * - `measures`: it asks the kernel for a number and runs nothing.
 * - `applies`: the tool window's button runs it.
 * - `at once`: picking the tool runs it, and it does not become the tool in hand.
 * - `in its window`: the value is picked in the tool window.
 * - `in the app`: the kernel is never asked.
 */
export type CommitKind =
  'runs' | 'solves' | 'measures' | 'applies' | 'at once' | 'in its window' | 'in the app';

export interface CpToolContractRow {
  name: string;
  /** The tool whose rail button this is, or what its key or name picks. */
  tool: OristudioCpOperationId;
  /** What the kernel is asked for, when a mode of the tool changes it. */
  operation?: OristudioCpOperationId;
  /** How it is picked: its button, its key, or its name for a tool with neither. */
  pick: 'button' | 'name' | { key: KeyboardEventInit };
  toolOptions?: Partial<OristudioCpToolOptions>;
  input: CanvasToolInput;
  commit: CommitKind;
  /** What the canvas hands over; also what it previews with. */
  gesture?: { points?: readonly Point[]; lineIds?: readonly number[] };
  /** Whether a pointer move asks the kernel for a preview. */
  previews: boolean;
  sends: readonly Sent[];
  /** What only this tool sends. */
  own?: (world: World) => OristudioCpCommandPayload;
  /** One of its options, changed in the tool window with the tool in hand. */
  option?: {
    change: () => Promise<void>;
    /** Set when the option changes which command runs. */
    operation?: OristudioCpOperationId;
    sends?: readonly Sent[];
  };
  /** Set for a tool that only Edit has: on any other surface nothing takes it in hand. */
  onlyInEdit?: true;
}

const POINTS: readonly Point[] = [
  { x: -100, y: -50 },
  { x: 50, y: 25 },
  { x: 75, y: 100 },
  { x: -25, y: 150 },
];
const points = (count: number) => ({ points: POINTS.slice(0, count) });

/** What a command that acts on the canvas's points carries, whichever tool it is. */
const POINT_TOOL = ['snapDistance', 'selectedLines', 'selectedCircles'] as const;
/** The same for one that draws creases in the active line type and angle. */
const DRAWS = [...POINT_TOOL, 'lineColor', 'creaseAngle'] as const;
/** The same for one whose creases fold flat whatever the angle is. */
const DRAWS_FLAT = [...POINT_TOOL, 'lineColor'] as const;
/** The kernel finds the lines from the points, so the selection must not get in the way. */
const FINDS_LINES = ['snapDistance', 'noLines', 'selectedCircles'] as const;

const ANGLE_SYSTEM = [40, 60, 80, 30, 50, 100] as [number, number, number, number, number, number];

const angleSystem = (world: World): OristudioCpCommandPayload => ({
  angles: ANGLE_SYSTEM,
  ...(world.optionChanged
    ? { angle_system_divider: 12, candidate_index: 0 }
    : { angle_system_divider: 8 }),
});

const changeAngleSystem = async () => {
  await typeOption('Angle system divider', '12');
  await tickOption('Use nearest candidate');
};

const stopAtAuxiliary = {
  change: () => tickOption('Let a suggested crease stop at an auxiliary line'),
};

/** Two free points on the canvas, drawn as creases in the active line type. */
const twoPointGenerator = (name: string, tool: OristudioCpOperationId): CpToolContractRow => ({
  name,
  tool,
  pick: 'button',
  input: { mode: 'sequence', steps: ['point', 'point'] },
  gesture: points(2),
  commit: 'runs',
  previews: true,
  sends: DRAWS_FLAT,
});

const circleTool = (
  name: string,
  tool: OristudioCpOperationId,
  pointCount: number
): CpToolContractRow => ({
  name,
  tool,
  pick: 'button',
  input: { mode: 'sequence', steps: Array.from({ length: pointCount }, () => 'point') },
  gesture: points(pointCount),
  commit: 'runs',
  previews: true,
  sends: POINT_TOOL,
});

export const CP_TOOL_CONTRACT: readonly CpToolContractRow[] = [
  // Select
  {
    name: 'Box Select',
    tool: 'CreaseSelect',
    pick: 'button',
    input: { mode: 'drag-box', click: 'select' },
    gesture: points(4),
    commit: 'runs',
    previews: false,
    sends: [...FINDS_LINES, 'replacesSelection'],
  },
  {
    name: 'Lasso Select',
    tool: 'SelectLasso',
    pick: 'button',
    input: { mode: 'drag-path', click: 'select' },
    gesture: points(4),
    commit: 'runs',
    previews: false,
    sends: [...POINT_TOOL, 'replacesSelection'],
  },
  {
    name: 'Polygon Select',
    tool: 'SelectPolygon',
    pick: 'name',
    input: { mode: 'drag-path', click: 'select' },
    gesture: points(4),
    commit: 'runs',
    previews: false,
    sends: [...POINT_TOOL, 'replacesSelection'],
  },
  {
    name: 'Box Deselect',
    tool: 'CreaseUnselect',
    pick: 'button',
    input: { mode: 'drag-box', click: 'select' },
    gesture: points(4),
    commit: 'runs',
    previews: false,
    sends: FINDS_LINES,
  },
  {
    name: 'Lasso Deselect',
    tool: 'UnselectLasso',
    pick: 'button',
    input: { mode: 'drag-path', click: 'select' },
    gesture: points(4),
    commit: 'runs',
    previews: false,
    sends: POINT_TOOL,
  },
  {
    name: 'Polygon Deselect',
    tool: 'UnselectPolygon',
    pick: 'name',
    input: { mode: 'drag-path', click: 'select' },
    gesture: points(4),
    commit: 'runs',
    previews: false,
    sends: POINT_TOOL,
  },

  // Draw
  {
    name: 'Line',
    tool: 'DrawCreaseFree',
    pick: 'button',
    input: { mode: 'drag-line' },
    gesture: points(2),
    commit: 'runs',
    previews: false,
    sends: DRAWS,
  },
  {
    name: 'Grid Restricted Line',
    tool: 'DrawCreaseRestricted',
    pick: 'button',
    input: { mode: 'drag-line', requiresSnap: true },
    gesture: points(2),
    commit: 'runs',
    previews: false,
    sends: DRAWS,
  },
  {
    name: 'Rabbit Ear',
    tool: 'Inward',
    pick: 'button',
    input: { mode: 'sequence', steps: ['point', 'point', 'point'] },
    gesture: points(3),
    commit: 'runs',
    previews: true,
    sends: DRAWS,
  },
  {
    name: 'Foldable Line',
    tool: 'VertexMakeAngularlyFlatFoldable',
    pick: 'button',
    input: { mode: 'sequence', steps: ['point', 'candidate'], commitsLoneCandidate: true },
    gesture: points(2),
    commit: 'runs',
    previews: true,
    sends: [...DRAWS_FLAT, 'gridWidth', 'stopsOnAuxiliary'],
    option: stopAtAuxiliary,
  },
  {
    name: 'Extend Line',
    tool: 'LengthenCrease',
    pick: 'button',
    toolOptions: { lengthenColorMode: 'active' },
    input: { mode: 'lengthen' },
    gesture: points(3),
    commit: 'runs',
    previews: false,
    sends: [...FINDS_LINES, 'lineColor', 'creaseAngle'],
    option: {
      change: () => pressOption('Extend color', 'Same'),
      operation: 'LengthenCreaseSameColor',
      sends: FINDS_LINES,
    },
  },
  {
    name: 'Extend Line by its key, which keeps each crease’s colour',
    tool: 'LengthenCreaseSameColor',
    pick: { key: { key: 'e', code: 'KeyE' } },
    toolOptions: { lengthenColorMode: 'active' },
    input: { mode: 'lengthen' },
    gesture: points(3),
    commit: 'runs',
    previews: false,
    sends: FINDS_LINES,
    option: {
      change: () => pressOption('Extend color', 'Active'),
      operation: 'LengthenCrease',
      sends: [...FINDS_LINES, 'lineColor', 'creaseAngle'],
    },
  },
  {
    name: 'Perpendicular Line',
    tool: 'PerpendicularDraw',
    pick: 'button',
    input: { mode: 'sequence', steps: ['point', 'crease'] },
    gesture: points(2),
    commit: 'runs',
    previews: true,
    sends: DRAWS,
  },
  {
    name: 'Angle Restricted Line',
    tool: 'DrawCreaseAngleRestricted5',
    pick: 'button',
    input: { mode: 'angle-drag' },
    gesture: points(2),
    commit: 'runs',
    previews: true,
    sends: [...DRAWS, 'snapping'],
    own: angleSystem,
    option: { change: changeAngleSystem },
  },
  {
    name: 'Converging Lines',
    tool: 'DrawCreaseAngleRestricted',
    pick: 'button',
    input: { mode: 'sequence', converging: true },
    gesture: points(3),
    commit: 'runs',
    previews: true,
    sends: DRAWS,
    own: angleSystem,
    option: { change: changeAngleSystem },
  },
  {
    name: 'Parallel Line',
    tool: 'ParallelDraw',
    pick: 'button',
    input: { mode: 'sequence', steps: ['point', 'crease', 'crease'] },
    gesture: points(3),
    commit: 'runs',
    previews: true,
    sends: DRAWS,
  },
  {
    name: 'Mirror Line',
    tool: 'SymmetricDraw',
    pick: 'button',
    input: { mode: 'sequence', dualMirror: true },
    gesture: points(3),
    commit: 'runs',
    previews: true,
    sends: DRAWS,
  },
  {
    name: 'Angle Bisector',
    tool: 'SquareBisector',
    pick: 'button',
    input: { mode: 'sequence', squareBisector: true },
    gesture: points(4),
    commit: 'runs',
    previews: true,
    sends: [...FINDS_LINES, 'lineColor', 'creaseAngle'],
  },
  {
    name: 'Angle Bisector between three creases',
    tool: 'SquareBisector',
    pick: 'button',
    input: { mode: 'sequence', squareBisector: true },
    gesture: { lineIds: [MOUNTAIN_LINE, VALLEY_LINE, SECOND_MOUNTAIN_LINE] },
    commit: 'runs',
    previews: true,
    sends: ['snapDistance', 'selectedCircles', 'lineColor', 'creaseAngle'],
    own: () => ({
      line_ids: [MOUNTAIN_LINE, VALLEY_LINE, SECOND_MOUNTAIN_LINE],
      points: [],
    }),
  },
  {
    name: 'Parallel Alternating Lines',
    tool: 'FishBoneDraw',
    pick: 'button',
    input: { mode: 'sequence', steps: ['point', 'point'] },
    gesture: points(2),
    commit: 'runs',
    previews: true,
    sends: [...DRAWS, 'gridWidth'],
  },
  {
    name: 'Reflect Over Line',
    tool: 'DoubleSymmetricDraw',
    pick: 'button',
    input: { mode: 'sequence', steps: ['point', 'point'] },
    gesture: points(2),
    commit: 'runs',
    previews: true,
    sends: DRAWS,
  },
  {
    name: 'Crease Through Layers',
    tool: 'ContinuousSymmetricDraw',
    pick: 'button',
    input: { mode: 'sequence', steps: ['point', 'point'] },
    gesture: points(2),
    commit: 'runs',
    previews: true,
    sends: DRAWS,
  },
  {
    name: 'Divided Line',
    tool: 'LineSegmentDivision',
    pick: 'button',
    toolOptions: { divideMode: 'count' },
    input: { mode: 'drag-line' },
    gesture: points(2),
    commit: 'runs',
    previews: false,
    sends: DRAWS,
    own: (world) => ({ division_count: world.optionChanged ? 3 : 2 }),
    option: { change: () => typeOption('Division count', '3') },
  },
  {
    name: 'Divided Line at a ratio',
    tool: 'LineSegmentDivision',
    operation: 'LineSegmentRatioSet',
    pick: 'button',
    toolOptions: { divideMode: 'ratio' },
    input: { mode: 'drag-line' },
    gesture: points(2),
    commit: 'runs',
    previews: false,
    sends: DRAWS,
    own: (world) => ({ ratio_s: 1, ratio_t: world.optionChanged ? 2 : Math.SQRT2 }),
    option: { change: () => pressInToolWindow('Use 1:2 ratio') },
  },
  {
    name: 'Draw point',
    tool: 'DrawPoint',
    pick: 'button',
    input: { mode: 'sequence', steps: ['point'] },
    gesture: points(1),
    commit: 'runs',
    previews: true,
    sends: POINT_TOOL,
  },
  {
    name: 'Insert vertex',
    tool: 'VertexInsertOnCreases',
    pick: 'button',
    input: { mode: 'sequence', steps: ['point'] },
    gesture: points(1),
    commit: 'runs',
    previews: true,
    sends: POINT_TOOL,
  },

  // Delete
  {
    name: 'Eraser',
    tool: 'LineSegmentDelete',
    pick: 'button',
    input: { mode: 'drag-box', click: 'erase' },
    gesture: points(4),
    commit: 'runs',
    previews: false,
    sends: FINDS_LINES,
    own: (world) => ({ custom_line_type: world.optionChanged ? 'Valley' : 'Any' }),
    option: { change: () => chooseOption('Erase line type', 'Valley') },
  },
  {
    name: 'Delete Point',
    tool: 'DeletePoint',
    pick: 'button',
    input: { mode: 'sequence', steps: ['point'] },
    gesture: points(1),
    commit: 'runs',
    previews: true,
    sends: POINT_TOOL,
  },
  {
    name: 'Delete Extra Vertices',
    tool: 'DeleteExtraVertices',
    pick: 'button',
    input: { mode: 'drag-box', click: 'select' },
    commit: 'at once',
    previews: false,
    sends: ['selectedLines'],
  },
  {
    name: 'Delete Overlapping Lines',
    tool: 'CreaseDeleteIntersecting',
    pick: 'button',
    input: { mode: 'sequence', steps: ['point', 'point'] },
    gesture: points(2),
    commit: 'runs',
    previews: true,
    sends: POINT_TOOL,
  },

  // Transform
  {
    name: 'Reflect selection over line',
    tool: 'DrawCreaseSymmetric',
    pick: 'button',
    input: { mode: 'sequence', steps: ['point', 'point'] },
    gesture: points(2),
    commit: 'runs',
    previews: true,
    sends: DRAWS,
  },
  {
    name: 'Move selected creases',
    tool: 'CreaseMove',
    pick: 'button',
    input: {
      mode: 'sequence',
      steps: ['point', 'point'],
      transform: { kind: 'move', pointCount: 2 },
    },
    gesture: points(2),
    commit: 'runs',
    previews: false,
    sends: POINT_TOOL,
  },
  {
    name: 'Copy selected creases',
    tool: 'CreaseCopy',
    pick: 'button',
    input: {
      mode: 'sequence',
      steps: ['point', 'point'],
      transform: { kind: 'copy', pointCount: 2 },
    },
    gesture: points(2),
    commit: 'runs',
    previews: false,
    sends: POINT_TOOL,
  },
  {
    name: 'Move Vertex',
    tool: 'VertexMove',
    pick: 'button',
    input: { mode: 'drag-vertex' },
    gesture: points(2),
    commit: 'runs',
    previews: false,
    sends: POINT_TOOL,
  },
  {
    name: 'Pin Vertex',
    tool: 'VertexPin',
    pick: 'button',
    input: { mode: 'pick-vertex' },
    gesture: points(1),
    commit: 'in the app',
    previews: false,
    sends: [],
    onlyInEdit: true,
  },
  {
    name: 'Move by four points',
    tool: 'CreaseMove4p',
    pick: 'button',
    input: {
      mode: 'sequence',
      steps: ['point', 'point', 'point', 'point'],
      transform: { kind: 'move', pointCount: 4 },
    },
    gesture: points(4),
    commit: 'runs',
    previews: false,
    sends: POINT_TOOL,
  },
  {
    name: 'Copy by four points',
    tool: 'CreaseCopy4p',
    pick: 'button',
    input: {
      mode: 'sequence',
      steps: ['point', 'point', 'point', 'point'],
      transform: { kind: 'copy', pointCount: 4 },
    },
    gesture: points(4),
    commit: 'runs',
    previews: false,
    sends: POINT_TOOL,
  },

  // Color and fix
  {
    name: 'Make alternating M/V',
    tool: 'CreaseMakeMv',
    pick: 'button',
    input: { mode: 'drag-line' },
    gesture: points(2),
    commit: 'runs',
    previews: false,
    sends: DRAWS,
  },
  {
    name: 'Alternate crossing M/V',
    tool: 'CreasesAlternateMv',
    pick: 'button',
    input: { mode: 'drag-line' },
    gesture: points(2),
    commit: 'runs',
    previews: false,
    sends: DRAWS,
  },
  {
    name: 'Flip Mountain/Valley',
    tool: 'CreaseToggleMv',
    pick: 'button',
    input: { mode: 'drag-box', click: 'crease' },
    gesture: points(4),
    commit: 'runs',
    previews: false,
    sends: FINDS_LINES,
  },
  {
    name: 'Solve Fold Angles',
    tool: 'VertexSolveFoldAngles',
    pick: 'button',
    toolOptions: { solveMode: 'three' },
    input: { mode: 'line-entity', picks: 3 },
    gesture: { lineIds: [MOUNTAIN_LINE, VALLEY_LINE, SECOND_MOUNTAIN_LINE] },
    commit: 'solves',
    previews: false,
    sends: ['snapDistance'],
    own: () => ({
      line_ids: [MOUNTAIN_LINE, VALLEY_LINE, SECOND_MOUNTAIN_LINE],
      points: [],
      candidate_index: 0,
    }),
  },
  {
    name: 'Solve Fold Angles by adding a crease',
    tool: 'VertexSolveFoldAngles',
    operation: 'VertexAddCreaseAdjustFold',
    pick: 'button',
    toolOptions: { solveMode: 'add' },
    input: { mode: 'sequence', steps: ['point', 'crease-required'] },
    gesture: points(2),
    commit: 'solves',
    previews: false,
    sends: ['snapDistance', 'noLines', 'stopsOnAuxiliary'],
    own: () => ({ candidate_index: 0 }),
    option: stopAtAuxiliary,
  },
  {
    name: 'Solve Undecided Creases',
    tool: 'PropagateFoldAngles',
    pick: 'button',
    input: { mode: 'sequence', steps: ['point'] },
    gesture: points(1),
    commit: 'solves',
    previews: false,
    sends: ['snapDistance'],
  },
  {
    name: 'Set fold angle by its key',
    tool: 'CreaseSetFoldAngle',
    pick: { key: { key: 'F', code: 'KeyF', shiftKey: true } },
    input: {},
    commit: 'in its window',
    previews: false,
    sends: ['selectedLines'],
    own: () => ({ fold_magnitude_degrees: 90 }),
  },

  // Annotate
  circleTool('Draw circle', 'CircleDraw', 2),
  {
    name: 'Text annotation',
    tool: 'Text',
    pick: 'button',
    input: { mode: 'text' },
    commit: 'in the app',
    previews: false,
    sends: [],
    onlyInEdit: true,
  },
  {
    name: 'Suppression Region',
    tool: 'CheckSuppressionRegionCreate',
    pick: 'button',
    input: { mode: 'drag-box' },
    gesture: {
      points: [
        { x: 10, y: 20 },
        { x: 10, y: 50 },
        { x: 70, y: 50 },
        { x: 70, y: 20 },
      ],
    },
    commit: 'in the app',
    previews: false,
    sends: [],
    onlyInEdit: true,
  },

  // Generate
  {
    name: 'Square',
    tool: 'SquareGenerate',
    pick: 'button',
    input: { mode: 'sequence', steps: ['point'] },
    gesture: points(1),
    commit: 'runs',
    previews: true,
    sends: [...POINT_TOOL, 'creaseAngle'],
    // An edge of the paper until the option says to draw in the active line type.
    own: (world) => ({
      line_color: world.optionChanged ? world.lineColor : 'Black0',
      square_extent: 4 * world.gridWidth,
      square_orientation: world.optionChanged ? 'Diagonal' : 'Normal',
      square_anchor: 'TopLeft',
    }),
    option: {
      change: async () => {
        await pressOption('Square line type', 'Active');
        await pressOption('Square orientation', 'Diagonal');
      },
    },
  },
  twoPointGenerator('Blintz base', 'DrawBlintz'),
  twoPointGenerator('Fish base', 'DrawFishBase'),
  twoPointGenerator('Dove base', 'DrawDoveBase'),
  twoPointGenerator('Bird base', 'DrawBirdBase'),
  twoPointGenerator('Frog base', 'DrawFrogBase'),
  {
    name: 'Regular Polygon',
    tool: 'PolygonSetNoCorners',
    pick: 'button',
    input: { mode: 'sequence', steps: ['crease', 'crease'] },
    gesture: points(2),
    commit: 'runs',
    previews: true,
    sends: DRAWS,
    own: (world) => ({ polygon_corners: world.optionChanged ? 6 : 5 }),
    option: { change: () => typeOption('Polygon corners', '6') },
  },
  {
    name: 'Voronoi',
    tool: 'VoronoiCreate',
    pick: 'button',
    input: { mode: 'sequence', voronoi: true },
    gesture: points(3),
    commit: 'applies',
    previews: true,
    sends: ['snapDistance', 'selectedLines', 'lineColor', 'creaseAngle'],
  },

  // Measure
  {
    name: 'Measure Length',
    tool: 'DisplayLengthBetweenPoints1',
    pick: 'button',
    input: {
      mode: 'sequence',
      steps: ['point', 'point'],
      measuresACrease: true,
      dashed: true,
    },
    gesture: points(2),
    commit: 'measures',
    previews: true,
    sends: ['snapDistance'],
  },
  {
    name: 'Measure Angle',
    tool: 'DisplayAngleBetweenThreePoints1',
    pick: 'button',
    input: { mode: 'sequence', steps: ['point', 'point', 'point'], dashed: true },
    gesture: points(3),
    commit: 'measures',
    previews: true,
    sends: ['snapDistance'],
  },

  // Advanced
  circleTool('Circle through three points', 'CircleDrawThreePoint', 3),
  circleTool('Separate circle', 'CircleDrawSeparate', 3),
  {
    name: 'Inverted circle',
    tool: 'CircleDrawInverted',
    pick: 'button',
    input: {},
    commit: 'applies',
    previews: false,
    sends: ['selectedLines', 'selectedCircles'],
  },
  circleTool('Free circle', 'CircleDrawFree', 2),
  circleTool('Concentric circle', 'CircleDrawConcentric', 2),
  {
    name: 'Concentric from selection',
    tool: 'CircleDrawConcentricSelect',
    pick: 'button',
    input: {},
    commit: 'applies',
    previews: false,
    sends: ['selectedLines', 'selectedCircles'],
    own: (world) => (world.optionChanged ? { candidate_index: 0 } : {}),
    option: { change: () => tickOption('Use first candidate') },
  },
  {
    name: 'Concentric from two circles',
    tool: 'CircleDrawConcentricTwoCircleSelect',
    pick: 'button',
    input: {},
    commit: 'applies',
    previews: false,
    sends: ['selectedLines', 'selectedCircles'],
  },
];

// ---------------------------------------------------------------------------
// Holding a surface to a row

/** What a commit should ask the kernel for, with the world as it is. */
export function committedCalls(row: CpToolContractRow, world: World): KernelCall[] {
  if (row.commit === 'in the app') return [];
  const changed = world.optionChanged ? row.option : undefined;
  return [
    {
      kind: row.commit === 'solves' || row.commit === 'measures' ? 'previews' : 'runs',
      operation: changed?.operation ?? row.operation ?? row.tool,
      payload: payloadFor(row, changed?.sends ?? row.sends, world),
    },
  ];
}

/** What a pointer move should ask for: the same, with the selection and nothing to replace. */
export function previewedCalls(row: CpToolContractRow, world: World): KernelCall[] {
  if (!row.previews) return [];
  const { replace_selection: _, ...payload } = payloadFor(row, row.sends, world);
  return [
    {
      kind: 'previews',
      operation: row.operation ?? row.tool,
      payload: {
        ...payload,
        line_ids: [...(row.gesture?.lineIds ?? world.lines)],
        circle_ids: world.circles,
      },
    },
  ];
}

function payloadFor(
  row: CpToolContractRow,
  sends: readonly Sent[],
  world: World
): OristudioCpCommandPayload {
  return {
    ...(row.gesture?.points ? { points: [...row.gesture.points] } : {}),
    ...Object.assign({}, ...sends.map((each) => SENDS[each](world))),
    ...row.own?.(world),
  };
}

/** Pick the row's tool the way a hand does. */
export async function pickTool(
  surface: CpToolContractSurface,
  row: CpToolContractRow
): Promise<void> {
  if (row.pick === 'button') await pickOnRail(row.tool);
  else if (row.pick === 'name') await surface.armByName(row.tool);
  else await pressKey(row.pick.key);
}

/** Commit the row's gesture once and answer what the kernel was asked for. */
export async function commitOnce(
  surface: CpToolContractSurface,
  row: CpToolContractRow
): Promise<KernelCall[]> {
  surface.kernel.take();
  if (row.commit === 'at once') await pickTool(surface, row);
  else if (row.commit === 'in its window') await pressInToolWindow('Fold 90 degrees (square)');
  else if (row.commit === 'applies') {
    if (row.gesture?.points) {
      await act(async () => canvas().onVoronoiSeedsChange(row.gesture!.points!));
      surface.kernel.take();
    }
    await pressInToolWindow(row.gesture ? 'Apply Voronoi' : 'Apply circle');
  } else if (row.gesture) {
    await act(async () => canvas().onToolCommit(row.gesture!));
  }
  return surface.kernel.take();
}

/** Move the pointer with the row's points down and answer what the kernel was asked for. */
export async function previewOnce(
  surface: CpToolContractSurface,
  row: CpToolContractRow
): Promise<KernelCall[]> {
  surface.kernel.take();
  const { mode, transform, voronoi } = row.input;
  const picksInSteps = (mode === 'sequence' && !transform) || mode === 'angle-drag';
  // The canvas draws the other gestures itself, and reports only the creases under them.
  const points = picksInSteps ? (row.gesture?.points ?? []) : [];
  const picked = picksInSteps ? row.gesture?.lineIds : undefined;
  await act(async () =>
    voronoi
      ? canvas().onVoronoiSeedsChange(points)
      : canvas().onToolPreviewInput(points, [MOUNTAIN_LINE], picked)
  );
  return surface.kernel.take();
}

export interface WorldChange {
  name: string;
  /** False when the row's tool has nothing of the kind. */
  applies?: (row: CpToolContractRow) => boolean;
  make: (surface: CpToolContractSurface, row: CpToolContractRow) => Promise<void> | void;
  world: Partial<World>;
}

/** One array, so that changing the circles alone leaves the creases the very same. */
const OTHER_LINES = [VALLEY_LINE, SECOND_MOUNTAIN_LINE];

/**
 * One thing at a time, with the tool still in hand and a commit after each: two
 * at once would let a change that is noticed carry one that is not.
 */
export const WORLD_CHANGES: readonly WorldChange[] = [
  {
    name: 'the selected creases',
    make: (surface) => surface.select({ lines: OTHER_LINES, circles: WORLD_BEFORE.circles }),
    world: { lines: OTHER_LINES },
  },
  {
    name: 'the selected circles',
    make: (surface) => surface.select({ lines: OTHER_LINES, circles: [4, 5, 6] }),
    world: { circles: [4, 5, 6] },
  },
  {
    name: 'the zoom',
    make: () => act(() => canvas().onSnapDistanceChange(1.5)),
    world: { snapDistance: 1.5 },
  },
  {
    name: 'the grid',
    make: (surface) => surface.setGridSize(16),
    world: { gridWidth: 25 },
  },
  {
    name: 'the snapping',
    make: (surface) => surface.setSnapToGrid(false),
    world: { snap: { grid: 'Hidden', vertices: true } },
  },
  {
    name: 'an option',
    applies: (row) => row.option !== undefined,
    make: (_surface, row) => row.option?.change(),
    world: { optionChanged: true },
  },
  {
    name: 'the line type',
    make: () => pickLineType('Valley'),
    world: { lineColor: 'Blue2' },
  },
  {
    name: 'the crease angle',
    make: () => typeCreaseAngle('90'),
    world: { creaseAngle: 90 },
  },
];

/**
 * Hold `surface` to `row`. A callback that keeps an old value sends it without
 * anything looking wrong, so the tool commits again after every change around
 * it, with the tool still in hand.
 */
export async function holdToRow(
  surface: CpToolContractSurface,
  row: CpToolContractRow
): Promise<void> {
  await surface.mount({ toolOptions: row.toolOptions });
  await pickTool(surface, row);
  if (row.commit !== 'at once') {
    expect(surface.kernel.take(), 'picking the tool asks the kernel for nothing').toEqual([]);
  }
  expect(canvasToolInput(), 'what the canvas is told').toEqual(row.input);

  let world: World = WORLD_BEFORE;
  surface.select({ lines: world.lines, circles: world.circles });
  act(() => canvas().onSnapDistanceChange(world.snapDistance));

  const check = async (when: string) => {
    const previewed = await previewOnce(surface, row);
    // A mode may run another command with its own preview; the row says what it sends, below.
    if (!(world.optionChanged && row.option?.operation)) {
      expect.soft(previewed, `previewed ${when}`).toEqual(previewedCalls(row, world));
    }
    expect.soft(await commitOnce(surface, row), `sent ${when}`).toEqual(committedCalls(row, world));
    expect.soft(canvasToolInput(), `still in hand ${when}`).toEqual(row.input);
  };

  await check('at first');
  for (const change of WORLD_CHANGES) {
    if (change.applies?.(row) === false) continue;
    await change.make(surface, row);
    world = { ...world, ...change.world };
    await check(`after ${change.name} changed`);
  }
}
