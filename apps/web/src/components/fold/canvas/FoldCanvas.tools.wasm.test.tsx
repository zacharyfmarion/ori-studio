import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cameraUniforms } from '@treemaker/origami-simulator';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { foldPickData, foldPickIndex, sheetToScene } from '../../../fold/canvas/foldPicking';
import { prepareFoldSheetBindings } from '../../../fold/canvas/foldPickPreparation';
import {
  foldHomeOrient,
  foldHomeRotation,
  foldOrbitView,
  foldPlacedCamera,
  type FoldPaneFrame,
} from '../../../fold/canvas/placed/foldPlacedCamera';
import { foldPlacedMap } from '../../../fold/canvas/placed/foldPlacedMap';
import { foldMeshPivot, foldPlacedMesh } from '../../../fold/canvas/placed/foldPlacedMesh';
import { foldStateDefaultView } from '../../../fold/canvas/placed/foldPlacedViews';
import type { FoldPlacedSettled } from '../../../fold/canvas/placed/useFoldPlacedPane';
import type { FoldPickingRequest } from '../../../fold/canvas/useFoldPickPreparation';
import { marksMadeAt } from '../../../fold/canvas/useFoldCanvasVerbs';
import type { FoldToolPreview } from '../../../fold/canvas/useFoldToolPreview';
import { initialFoldReaderState, withFoldCursor } from '../../../fold/document/foldReaderState';
import type {
  FoldModelLine,
  FoldOp,
  FoldSequenceDocument,
  SheetPoint,
} from '../../../fold/document/foldSequenceDocument';
import { readFoldSequences } from '../../../fold/document/foldSequenceFile';
import { flatSceneOf, type FoldPlacedScene } from '../../../fold/engine/foldEngineWire';
import { repeatAxisLinesPlaced } from '../../../fold/repeat/repeatCanvasPlaced';
import { sameRepeatLine } from '../../../fold/repeat/repeatRange';
import {
  createFoldSession,
  type FoldSession,
  type FoldSessionChannel,
  type FoldSessionRuntime,
  type FoldSessionWorker,
} from '../../../fold/session/foldSession';
import { settle } from '../../../fold/session/foldSession.fixtures';
import { foldStepInputKey } from '../../../fold/session/foldSessionEngine';
import type { FoldToolId } from '../../../fold/tools/foldToolCatalog';
import { runFoldKey } from '../../../fold/sequence/foldKeys';
import { FOLD_TOOL_INITIAL, foldTools, type FoldTools } from '../../../fold/tools/foldToolState';
import { parseNativeProjectFile } from '../../../lib/nativeProjectFile';
import { foldSessionDocumentSource } from '../../../store/workspaceStore/foldSession';
import { useWorkspaceStore } from '../../../store/workspaceStore/store';
import { TooltipProvider } from '../../ui/Tooltip';

/**
 * Every Fold tool taken up on the real canvas, over the real engine, its
 * picks made as a click makes them, until the engine has answered it. Then
 * the canvas renders again with nothing changed: it must settle, and hand
 * the folded pane the same picture and view it did. On a tool with a side
 * to swap, Swap is pressed and the same must hold of what it shows then.
 *
 * The canvas's hooks kept their last value by setting state while rendering,
 * which settles only if what they are handed keeps its identity. A value
 * rebuilt on every render looped the canvas ("Too many re-renders") the
 * moment Collapse set a crease (#734); nothing caught it, as no test mounted
 * the canvas with a state and a tool in hand. They keep it at commit now
 * (`hooks/useKeptAtCommit`), where such a value costs work rather than a
 * loop; the sets left while rendering are guarded (`hooks/useRenderLoopGuard`).
 *
 * What is real: the canvas and every hook under it, the Fold session, the
 * worker's own module (`foldSequenceWorker`, run in process with its
 * `expose` caught), and the pick index's worker body. What is not: jsdom
 * lays nothing out and has no WebGL, so nothing is drawn and the panes have
 * no camera; clicks go through the pane's own `hitTest` and `onPick`.
 *
 * Skipped when the Fold bridge has not been built (a fresh worktree before
 * `build:wasm`); CI builds it before the web tests run.
 */

const harness = vi.hoisted(() => ({
  session: null as unknown,
  worker: null as unknown,
  /** The folded pane's input (`useFoldPlacedPane`), each render. */
  paneInputs: [] as Record<string, unknown>[],
  /** Each pane's props, each render: its hit test and pick are a click's. */
  paneProps: [] as Record<string, unknown>[],
  /** The tools' preview, each render. */
  previews: [] as unknown[],
  /** Errors a surface caught and reported rather than threw. */
  reported: [] as { error: string; surface: string }[],
}));

vi.mock('../../../store/workspaceStore/foldSession', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../store/workspaceStore/foldSession')>();
  return { ...actual, foldSession: () => harness.session };
});
// The Fold worker's own module, run in process: what it exposes is what the session calls.
vi.mock('comlink', async (importOriginal) => ({
  ...(await importOriginal<typeof import('comlink')>()),
  expose: (api: unknown) => {
    harness.worker = api;
  },
}));
vi.mock('../../../generated/oristudio-fold-wasm/oristudio_fold_wasm', async (importOriginal) => {
  const real =
    await importOriginal<
      typeof import('../../../generated/oristudio-fold-wasm/oristudio_fold_wasm')
    >();
  const { readFileSync: read } = await import('node:fs');
  const { resolve: resolvePath } = await import('node:path');
  const bytes = read(
    resolvePath(process.cwd(), 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm')
  );
  return { ...real, default: async () => real.initSync({ module: bytes }) };
});
vi.mock('../../../monitoring', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../monitoring')>();
  return {
    ...actual,
    reportError: (error: unknown, context?: { surface?: string }) => {
      harness.reported.push({
        error: error instanceof Error ? error.message : JSON.stringify(error),
        surface: context?.surface ?? '',
      });
    },
  };
});
vi.mock('../../../fold/canvas/placed/useFoldPlacedPane', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../../fold/canvas/placed/useFoldPlacedPane')>();
  return {
    ...actual,
    useFoldPlacedPane: (...args: Parameters<typeof actual.useFoldPlacedPane>) => {
      harness.paneInputs.push(args[0] as unknown as Record<string, unknown>);
      return actual.useFoldPlacedPane(...args);
    },
  };
});
vi.mock('../../../fold/canvas/useFoldToolPreview', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../fold/canvas/useFoldToolPreview')>();
  return {
    ...actual,
    useFoldToolPreview: (...args: Parameters<typeof actual.useFoldToolPreview>) => {
      const preview = actual.useFoldToolPreview(...args);
      harness.previews.push(preview);
      return preview;
    },
  };
});
vi.mock('./FoldPane', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./FoldPane')>();
  const { createElement, forwardRef } = await import('react');
  return {
    ...actual,
    FoldPane: forwardRef<unknown, Record<string, unknown>>(function RecordedFoldPane(props, ref) {
      harness.paneProps.push(props);
      return createElement(actual.FoldPane as never, { ...props, ref });
    }),
  };
});

import { FoldCanvas } from './FoldCanvas';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const WASM = resolve(
  process.cwd(),
  'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm'
);
const EXAMPLES = resolve(process.cwd(), '../../tests/fixtures/fold-examples');
const available = existsSync(WASM) && existsSync(EXAMPLES);

/**
 * The browser's workers, as far as the canvas needs one: the pick index's
 * (`picking.worker.ts`) runs in process, its body as it is there. Any other
 * is missing, as jsdom has none, and the canvas goes on without it.
 */
class InProcessWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  private live = true;

  constructor(url: URL | string) {
    if (!String(url).includes('picking.worker')) throw new ReferenceError('Worker is not defined');
  }

  postMessage(data: FoldPickingRequest) {
    setTimeout(() => {
      if (!this.live) return;
      const index = foldPickData(foldPickIndex(data.scene, data.landmarks, data.marks));
      const bindings = prepareFoldSheetBindings(data.scene, data.landmarks);
      this.onmessage?.({ data: { kind: 'ready', index, bindings } });
    });
  }

  terminate() {
    this.live = false;
  }
}

let worker: FoldSessionWorker;

/** The session's engine: the worker's calls, answered in process, never lost. */
function workerRuntime(): FoldSessionRuntime {
  const ask = <T,>(call: (engine: FoldSessionWorker) => Promise<T>) => call(worker);
  const createChannel = (): FoldSessionChannel => {
    let latest = 0;
    return {
      request: (call, discard) => {
        const ticket = ++latest;
        return ask(call).then(
          (value) => {
            if (ticket === latest) return { status: 'answered' as const, value };
            discard?.(value);
            return { status: 'superseded' as const };
          },
          (error: unknown) => {
            if (ticket === latest) throw error;
            return { status: 'superseded' as const };
          }
        );
      },
      cancel: () => {
        latest += 1;
      },
    };
  };
  return {
    retain: () => undefined,
    release: () => undefined,
    generation: () => 0,
    onLost: () => () => undefined,
    ask,
    createChannel,
    source: {
      generation: () => 0,
      sheet: (paper) => ask((engine) => engine.sheet(paper)),
      step: (state, op, choices) => ask((engine) => engine.step(state, op, choices)),
      returnTo: (current, target, history) =>
        ask((engine) => engine.returnTo(current, target, history)),
      release: (states) => ask((engine) => engine.release([...states])),
    },
  };
}

// ---------------------------------------------------------------------------
// What a recipe is made of

/**
 * A click on a pane: at a point of the folded pane's scene frame, at a
 * point of the crease pattern's sheet, or on the folded pane where it shows
 * a point of the sheet (the top layer there).
 */
type Click =
  { on: 'folded' | 'crease-pattern'; at: SheetPoint } | { on: 'folded'; paper: SheetPoint };
const folded = (x: number, y: number): Click => ({ on: 'folded', at: [x, y] });
const sheet = (x: number, y: number): Click => ({ on: 'crease-pattern', at: [x, y] });
const paper = (x: number, y: number): Click => ({ on: 'folded', paper: [x, y] });

interface Shown {
  session: FoldSession;
  preview: FoldToolPreview;
  tools: ReturnType<FoldTools['store']['getState']>;
}

interface Recipe {
  /** The state the tool is taken up on: an example project's first `steps` and folds made after them, or folds made from the blank sheet. */
  from?: { example: string; steps: number; then?: readonly FoldOp[] } | readonly FoldOp[];
  /** The tool taken up and set, as its window sets it. */
  take: (tools: FoldTools, document: FoldSequenceDocument | null) => void;
  clicks?: readonly Click[];
  /**
   * What Swap does once the step has landed, on a tool with a side to swap:
   * the other side's step lands, or the tool builds none for it on this state
   * and says why. Left out, the tool must have no side to swap.
   */
  swap?: 'lands' | 'refuses';
  /** The engine has answered what the tool asked: by default, the step it previews landed (a refusal shows none of the picture this tests). */
  answered?: (shown: Shown) => boolean;
  /**
   * Once answered, the tool asked again — a hover, a click — until another
   * step it previews lands; `settle` first settles the 3D pane's frame.
   */
  next?: { settle?: boolean; act?: (shown: Shown) => void; clicks?: readonly Click[] };
}

/**
 * The step the tool in hand previews has landed, matched as the canvas
 * matches them (`useFoldToolPreview`): another tool's preview, left pending,
 * is not its answer.
 */
const landed = ({ session, preview }: Shown) => {
  const pending = session.store.getState().pending;
  return (
    pending.status === 'landed' &&
    preview.step !== null &&
    foldStepInputKey(pending.request) === preview.step.key
  );
};

/** The square folded in half, its top half down onto the bottom: two layers joined along y = ½. */
const BOOK: FoldOp = {
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0, 0.5],
      [1, 0.5],
    ],
  },
  moving: [0.5, 0.9],
  seed: { scope: 'all' },
};
/** The diagonal precreased: a crease to collapse along. */
const DIAGONAL_PRECREASE: FoldOp = {
  kind: 'precrease',
  direction: 'valley',
  line: {
    via: 'free',
    through: [
      [0, 0],
      [1, 1],
    ],
  },
  moving: [0.75, 0.25],
  seed: { scope: 'all' },
};

/** The top right corner folded down flat: a step Repeat can mirror, and T12's first step. */
const CORNER: FoldOp = {
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0.6, 1],
      [1, 0.6],
    ],
  },
  moving: [0.95, 0.95],
  seed: { scope: 'all' },
};

/** The preliminary base's point open-sunk, as the Open sink recipe below previews it. */
const OPEN_SINK: FoldOp = {
  kind: 'open-sink',
  line: {
    via: 'free',
    through: [
      [0.485, 0.785],
      [0.215, 0.515],
    ],
  },
  moving: [0.45, 0.65],
  seed: { scope: 'all' },
};

const freeLines = (tools: FoldTools) => {
  tools.selectLineMode('free');
  tools.setFreeLineSnap(false);
};

/** The plan's `raise(c, p, θ)` (`implementation-plans/fold-3d-repeat.md`, Cases): a valley along x = c to θ, `moving = on = p`. */
const raise = (c: number, p: SheetPoint, angle: number): FoldOp => ({
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [c, 0],
      [c, 1],
    ],
  },
  moving: p,
  seed: { scope: 'all' },
  angle,
  on: p,
});
/** T5's second step: the wing raised at x = ¾ folded on down flat. */
const WING_DOWN: FoldOp = {
  kind: 'valley',
  line: { via: 'crease', at: [0.75, 0.5] },
  moving: [0.9, 0.5],
  seed: { scope: 'all' },
  angle: 180,
  on: [0.9, 0.5],
};
/** T6's second step: the rest folded up flat against the standing wing, which lays the model flat where the wing stood (re-based). */
const REST_UP: FoldOp = {
  kind: 'valley',
  line: { via: 'crease', at: [0.75, 0.5] },
  moving: [0.3, 0.5],
  seed: { scope: 'all' },
  angle: 180,
  on: [0.3, 0.5],
  up: 'front',
};
const X_HALF: FoldModelLine = { n: [1, 0], d: 0.5 };
const Y_HALF: FoldModelLine = { n: [0, 1], d: 0.5 };

/** Repeat taken up across `axis`, its range the document's steps `first` through `last`, by their place in it. */
const repeatAcross =
  (axis: FoldModelLine, first: number, last = first) =>
  (tools: FoldTools, document: FoldSequenceDocument | null) => {
    tools.selectTool('repeat');
    tools.setRepeatAxis(axis);
    tools.setRepeatFirst(document!.steps[first]!.id);
    tools.setRepeatLast(document!.steps[last]!.id);
  };
/** Repeat's axis `axis` hovered, as the pointer over it on either pane hovers it: one offered, and not refused. */
const hoverAxis =
  (axis: FoldModelLine) =>
  ({ preview }: Shown) => {
    const repeat = preview.repeat!;
    const k = (repeat.view.axes ?? []).findIndex((each) => sameRepeatLine(each.sheet, axis));
    expect(
      k,
      `the axis hovered is offered: ${JSON.stringify(repeat.view.axes?.map((each) => each.sheet))}`
    ).toBeGreaterThanOrEqual(0);
    expect(
      repeat.view.states?.[k]?.kind,
      `the axis hovered is a choice: ${JSON.stringify(repeat.view.states)}`
    ).not.toBe('refused');
    repeat.verbs.hoverAxis(k);
  };
/** Repeat's axis `axis` hovered on the 3D pane: the pointer on its paper where the settled frame draws it (`repeatAxisAtPlaced`). */
const hoverAxisOnPaper =
  (axis: FoldModelLine) =>
  ({ preview }: Shown) => {
    const repeat = preview.repeat!;
    const frame = settledFrame!;
    const map = foldPlacedMap(frame.scene.spatial, frame.built, frame)!;
    const strokes = repeatAxisLinesPlaced(map, axis);
    expect(strokes.length, 'the axis is drawn on the 3D paper').toBeGreaterThan(0);
    const span = ([a, b]: (typeof strokes)[number]) => Math.hypot(b.x - a.x, b.y - a.y);
    const [a, b] = strokes.reduce((longest, each) => (span(each) > span(longest) ? each : longest));
    const at = { x: a.x + (b.x - a.x) * 0.3, y: a.y + (b.y - a.y) * 0.3 };
    const k = repeat.axisAt('folded', at, 0.03);
    expect(k, 'the axis under the pointer on the 3D paper').toBe(
      (repeat.view.axes ?? []).findIndex((each) => sameRepeatLine(each.sheet, axis))
    );
    repeat.verbs.hoverAxis(k!);
  };

/** The 2D camera the 3D pane is settled at: `foldPlacedPicks.fixtures`' frame. */
const PANE_FRAME: FoldPaneFrame = {
  view: { origin: [180, 520], ex: [430, 0], ey: [0, -430] },
  viewport: { width: 900, height: 640, dpr: 2 },
};

/** The frame the 3D pane would settle on, at the state's default view, as its GPU frame does: jsdom draws none. */
function settledAt(scene: FoldPlacedScene): FoldPlacedSettled {
  const built = foldPlacedMesh(scene.spatial);
  if (!built) throw new Error('the 3D state on screen builds no mesh');
  const home = foldHomeRotation(scene.view);
  const pivot = foldMeshPivot(built, home);
  const request = foldPlacedCamera(
    PANE_FRAME,
    pivot,
    foldOrbitView(foldStateDefaultView(scene, home), foldHomeOrient(home, built.kernel))
  );
  const camera = cameraUniforms(
    request.view,
    [0, 0, 0],
    built.mesh.radius,
    request.width,
    request.height,
    request.principal
  );
  return {
    camera,
    pivot,
    turn: Math.atan2(PANE_FRAME.view.ex[1], PANE_FRAME.view.ex[0]),
    mesh: built.mesh,
    scene,
    built,
  };
}

/** The frame last settled by `settlePane`. */
let settledFrame: FoldPlacedSettled | null = null;

/** The 3D pane's frame settled on the picture it shows, as its first GPU frame settles it; null while it shows a flat one. */
function settlePane(): FoldPlacedSettled | null {
  const input = harness.paneInputs.at(-1) as
    | {
        view: { placedShown?: boolean; placedScene?: FoldPlacedScene | null };
        onSettled?: (frame: FoldPlacedSettled) => void;
      }
    | undefined;
  const scene = input?.view.placedShown ? (input.view.placedScene ?? null) : null;
  if (scene && input?.onSettled && settledFrame?.scene === scene) return settledFrame;
  settledFrame = scene && input?.onSettled ? settledAt(scene) : null;
  if (settledFrame) act(() => input!.onSettled!(settledFrame!));
  return settledFrame;
}

/**
 * One recipe per tool, the catalog's every tool: a tool added without one
 * does not compile. Each reaches the engine's answer the way a folder would,
 * on the smallest state the tool works on.
 */
const RECIPES: Record<FoldToolId, Recipe> = {
  valley: {
    take: (tools) => (tools.selectTool('valley'), tools.selectLineMode('axiom-2')),
    clicks: [sheet(0, 0), sheet(1, 1)],
    swap: 'lands',
  },
  mountain: {
    take: (tools) => (tools.selectTool('mountain'), tools.selectLineMode('axiom-2')),
    clicks: [sheet(0, 0), sheet(1, 1)],
    swap: 'lands',
  },
  precrease: {
    take: (tools) => (tools.selectTool('precrease'), tools.selectLineMode('axiom-2')),
    clicks: [sheet(0, 0), sheet(1, 1)],
    swap: 'lands',
  },
  'inside-reverse': {
    from: { example: 'swivel-on-edge.osf', steps: 2 },
    take: (tools) => (tools.selectTool('inside-reverse'), tools.selectLineMode('axiom-2')),
    clicks: [sheet(1, 0), sheet(0, 0)],
    swap: 'lands',
  },
  crimp: {
    from: [BOOK],
    take: (tools) => (tools.selectTool('crimp'), freeLines(tools)),
    clicks: [folded(0.6, 0), folded(0.7, 0.5), folded(0.7, 0), folded(0.8, 0.5)],
    // The other end turning, the second line crosses none of it: "The second line misses the flap".
    swap: 'refuses',
  },
  tuck: {
    from: { example: 'tuck-under-two-flaps.osf', steps: 2 },
    take: (tools) => (tools.selectTool('tuck'), freeLines(tools)),
    clicks: [folded(0.15, 0.64), folded(0.85, 0.64)],
    swap: 'refuses',
  },
  pleat: {
    from: [BOOK],
    take: (tools) => (tools.selectTool('pleat'), tools.setFreeLineSnap(false)),
    clicks: [folded(0.3, 0.2), folded(0.7, 0.2), folded(0.3, 0.35), folded(0.7, 0.35)],
    swap: 'lands',
  },
  // The example's own clicks (`tests/fixtures/fold-examples/README.md`), at the points its next step stores.
  squash: {
    from: { example: 'petal-fold.osf', steps: 2 },
    take: (tools) => tools.selectTool('squash'),
    clicks: [paper(0.5, 0.1)],
  },
  petal: {
    from: { example: 'petal-fold.osf', steps: 7 },
    take: (tools) => (tools.selectTool('petal'), tools.setPetalHinge('points')),
    clicks: [paper(0.2071067811865481, 0.5), paper(0.5, 0.7928932188134531), paper(0.2, 0.74)],
  },
  'rabbit-ear': {
    from: { example: 'rabbit-ear-precreased.osf', steps: 5 },
    take: (tools) => tools.selectTool('rabbit-ear'),
    // The triangle's three corners, then the paper that becomes the ear.
    clicks: [sheet(0, 0), sheet(1, 0), sheet(1, 1), sheet(0.8, 0.12)],
  },
  swivel: {
    from: { example: 'swivel-on-edge.osf', steps: 6 },
    take: (tools) => (tools.selectTool('swivel'), tools.setSwivelInput('edge')),
    clicks: [
      paper(0.7250000003221826, 0.5931980516673988),
      paper(1, 0.8535533905932738),
      paper(0.75, 0.5),
    ],
  },
  'divide-line': {
    from: [BOOK],
    take: (tools) => tools.selectTool('divide-line'),
    clicks: [sheet(0.5, 0)],
    answered: ({ session }) =>
      marksMadeAt(
        useWorkspaceStore.getState().foldSequences[0]?.document ?? null,
        session.store.getState().cursor
      ).length > 0,
  },
  // The preliminary base's point sunk along a line square to it, as the sink tools' own test sinks it.
  'open-sink': {
    from: { example: 'petal-fold.osf', steps: 5 },
    take: (tools) => (tools.selectTool('open-sink'), freeLines(tools)),
    clicks: [paper(0.35, 0.35), paper(0.2, 0.5)],
    swap: 'refuses',
  },
  'closed-sink': {
    from: { example: 'petal-fold.osf', steps: 5 },
    take: (tools) => (tools.selectTool('closed-sink'), freeLines(tools)),
    clicks: [paper(0.35, 0.35), paper(0.2, 0.5)],
    swap: 'refuses',
  },
  unsink: {
    from: { example: 'petal-fold.osf', steps: 5, then: [OPEN_SINK] },
    take: (tools) => (tools.selectTool('unsink'), freeLines(tools)),
    // On the sink's own line, which the sink leaves where it was.
    clicks: [paper(0.485, 0.785), paper(0.215, 0.515)],
    swap: 'refuses',
  },
  rotate: {
    from: [BOOK],
    take: (tools) => (
      tools.selectTool('rotate'),
      tools.setRotation({ amount: 'eighth', direction: 'ccw' })
    ),
  },
  'adjust-order': {
    from: [BOOK],
    take: (tools) => tools.selectTool('adjust-order'),
    answered: ({ preview }) => preview.adjustOrder?.view.checking === false,
  },
  collapse: {
    from: [DIAGONAL_PRECREASE],
    take: (tools) => tools.selectTool('collapse'),
    clicks: [sheet(0.5, 0.5)],
  },
  'unfold-to': {
    from: [DIAGONAL_PRECREASE, BOOK],
    take: (tools, document) => (
      tools.selectTool('unfold-to'),
      tools.setUnfoldTarget(document?.steps[0]?.id ?? null)
    ),
  },
  // Not the book: Repeat refuses its one fold across every axis it offers, so it would preview nothing.
  repeat: {
    from: [CORNER],
    take: (tools, document) => {
      tools.selectTool('repeat');
      tools.setRepeatFirst(document!.steps[0]!.id);
      tools.setRepeatLast(document!.steps[0]!.id);
    },
  },
};

/**
 * A tool again, on a state its recipe above does not reach: a case for each
 * crash report whose state no recipe covered, named for what was on screen.
 */
const MORE: Record<string, Recipe> = {
  // Collapse drawing a new crease across the book through all layers, from off the paper to past
  // the fold: its lines drawn on both panes, and the paper in quarters previewed.
  'collapse drawing a new crease through all layers': {
    from: [BOOK],
    take: (tools) => {
      tools.selectTool('collapse');
      tools.setCollapseMode('new');
      tools.setCollapseThroughAll(true);
    },
    clicks: [folded(0.5, -0.1), folded(0.5, 0.6)],
  },
  // 0.12.1 (#736): Pleat taken up on the flat sheet, as it opens, snapping on.
  'pleat on the flat sheet': {
    take: (tools) => tools.selectTool('pleat'),
    clicks: [paper(0.3, 0.4), paper(0.7, 0.4), paper(0.3, 0.6), paper(0.7, 0.6)],
    swap: 'lands',
  },
  // #740 (Repeat on 3D folded figures): every state below is one Repeat could not be taken up on before it.
  // T1: a 3D step on screen, its preview 3D.
  'repeat on a 3D state, landing 3D (T1)': {
    from: [raise(0.75, [0.9, 0.5], 90)],
    take: repeatAcross(X_HALF, 0),
  },
  // T12, then x = ½ hovered: another preview of the corner, landing 3D on the 3D step on screen.
  'repeat on a 3D state, another axis hovered (T12, x = ½)': {
    from: [CORNER, raise(0.5, [0.25, 0.5], 90)],
    take: repeatAcross(Y_HALF, 0),
    next: { act: hoverAxis(X_HALF) },
  },
  // T12, then x = ½ taken by a click on the crease pattern, where no index is needed on a 3D state (`repeatAxisHit`).
  'repeat on a 3D state, another axis clicked on the crease pattern (T12, x = ½)': {
    from: [CORNER, raise(0.5, [0.25, 0.5], 90)],
    take: repeatAcross(Y_HALF, 0),
    next: { clicks: [sheet(0.5, 0.2)] },
  },
  // T12, then x = ½ hovered on the 3D pane: on its paper, through the settled frame's map (`repeatAxisAtPlaced`).
  'repeat on a 3D state, another axis hovered on the 3D pane (T12, x = ½)': {
    from: [CORNER, raise(0.5, [0.25, 0.5], 90)],
    take: repeatAcross(Y_HALF, 0),
    next: { settle: true, act: hoverAxisOnPaper(X_HALF) },
  },
  // T10 at 90°: a 3D step on screen, its preview flat and re-based (asked again with `up`).
  'repeat on a 3D state, landing flat off the table (T10)': {
    from: [raise(0.5, [0.75, 0.5], 90)],
    take: repeatAcross(X_HALF, 0),
  },
  // T5: a flat step on screen, its range through 3D.
  'repeat through a 3D step and back flat (T5)': {
    from: [raise(0.75, [0.9, 0.5], 90), WING_DOWN],
    take: repeatAcross(X_HALF, 0, 1),
  },
  // T6: a flat step on screen that a re-base laid flat, its range through 3D.
  'repeat back flat through a re-base (T6)': {
    from: [raise(0.75, [0.9, 0.5], 90), REST_UP],
    take: repeatAcross(X_HALF, 0, 1),
  },
  // T12: a flat fold repeated onto a 3D step on screen.
  'repeat of a flat fold onto a 3D state (T12)': {
    from: [CORNER, raise(0.5, [0.25, 0.5], 90)],
    take: repeatAcross(Y_HALF, 0),
  },
  // The example's two flaps standing (its own step on screen when it opens): the corner raised beside the half, repeated.
  'repeat on the two flaps standing (raise-flap-3d)': {
    from: { example: 'raise-flap-3d.osf', steps: 4 },
    take: repeatAcross(Y_HALF, 3),
  },
  // A control: a 3D state at rest, Valley in hand. No click: jsdom's 3D pane settles no frame of its own, so no pick is made on it.
  'valley in hand on a 3D state, at rest (control)': {
    from: [raise(0.75, [0.9, 0.5], 90)],
    take: (tools) => (tools.selectTool('valley'), tools.selectLineMode('axiom-2')),
    answered: () => true,
  },
};

// ---------------------------------------------------------------------------
// The canvas

let session: FoldSession;
let root: Root | null = null;
let host: HTMLDivElement | null = null;
/** Errors thrown out of a render: caught by no boundary in this tree, so each is the canvas's. */
const thrown: unknown[] = [];

const tree = () => (
  <TooltipProvider delayDuration={0}>
    <FoldCanvas sendToEdit={<button type="button">Send to Edit</button>} />
  </TooltipProvider>
);

async function tick(ms = 0) {
  await act(async () => {
    await new Promise((done) => setTimeout(done, ms));
    await settle(2);
  });
}

/** Waits a task at a time until `done` holds, or `ms` pass. */
async function until(done: () => boolean, ms = 2000) {
  const end = Date.now() + ms;
  while (!done() && Date.now() < end) await tick(5);
  return done();
}

const shown = (): Shown => ({
  session,
  preview: harness.previews.at(-1) as FoldToolPreview,
  tools: foldTools().store.getState(),
});
const lastPane = (pane: Click['on']) =>
  harness.paneProps.filter((props) => props.pane === pane).at(-1) as {
    hitTest: (
      at: { x: number; y: number },
      radii: { point: number; line: number }
    ) => { pick: unknown } | null;
    onPick: (hit: unknown) => void;
  };
const RADII = { point: 0.03, line: 0.03 };

/** The sequence `name` holds, its spread off: the spread folded pane picks through a worker jsdom does not run. */
function example(name: string, steps: number): FoldSequenceDocument {
  const project = parseNativeProjectFile(readFileSync(resolve(EXAMPLES, name), 'utf8'));
  const document = readFoldSequences(project.workspace.foldSequences)[0]!.document;
  return {
    ...document,
    defaultSpread: 'off',
    steps: document.steps
      .slice(0, steps)
      .map((step) => ({ ...step, spread: undefined }) as typeof step),
  };
}

/** The step on screen has its state. */
function cursorReady() {
  const state = session.store.getState();
  const node = state.cursor === null ? state.sheet : state.nodes.get(state.cursor);
  return node?.status === 'ok';
}

/** The recipe's state on screen. */
async function open(from: Recipe['from']): Promise<FoldSequenceDocument | null> {
  if (from && 'example' in from) {
    const document = example(from.example, from.steps);
    const last = document.steps.at(-1)!.id;
    useWorkspaceStore
      .getState()
      .installFoldSequences(
        [{ document, readOnlyRaw: null }],
        withFoldCursor(initialFoldReaderState(document.id), document, last)
      );
    expect(await until(() => session.store.getState().cursor === last && cursorReady())).toBe(true);
    for (const op of from.then ?? [])
      expect((await session.commitStep(op)).status).toBe('committed');
  } else {
    for (const op of from ?? []) expect((await session.commitStep(op)).status).toBe('committed');
  }
  expect(await until(cursorReady)).toBe(true);
  return useWorkspaceStore.getState().foldSequences[0]?.document ?? null;
}

async function click(made: Click) {
  const { on } = made;
  let [x, y] = 'at' in made ? made.at : [NaN, NaN];
  if ('paper' in made) {
    const scene = await session.withCursor((engine, at) => engine.scene(at));
    const shown = scene.status === 'answered' ? flatSceneOf(scene.value) : null;
    const point = shown ? sheetToScene(shown, made.paper) : null;
    expect(point, `${made.paper.join(', ')} is not on the paper on screen`).toBeTruthy();
    ({ x, y } = point!);
  }
  const pane = lastPane(on);
  const hit = pane.hitTest({ x, y }, RADII);
  expect(hit?.pick ?? hit, `a click at (${x}, ${y}) on the ${on} pane takes nothing`).toBeTruthy();
  act(() => pane.onPick(hit));
  await tick();
}

/** The fields of `after` that are not the very values `before` held. */
function changed(before: unknown, after: unknown): string[] {
  const a = before as Record<string, unknown>;
  const b = after as Record<string, unknown>;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((key) => a[key] !== b[key]);
}

/**
 * The canvas rendered again with nothing changed, twice, as a parent's render,
 * a hover or a timer renders it: nothing thrown or reported, and the folded
 * pane handed the same inputs.
 */
function expectRenderChangesNothing(stage: string) {
  act(() => root!.render(tree()));
  act(() => root!.render(tree()));
  const [before, after] = harness.paneInputs.slice(-2);
  expect(thrown.map(String), stage).toEqual([]);
  expect(harness.reported, stage).toEqual([]);
  // The view is made afresh each render, and read by its fields: those are what must hold.
  expect(
    changed(before!.view, after!.view),
    `${stage}: the folded pane's view: fields rebuilt by a render that changed nothing`
  ).toEqual([]);
  for (const key of ['flatScene', 'faceFills', 'style'] as const) {
    expect(
      after![key],
      `${stage}: the folded pane's ${key}, rebuilt by a render that changed nothing`
    ).toBe(before![key]);
  }
}

function mount() {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host, { onUncaughtError: (error) => thrown.push(error) });
  act(() => root!.render(tree()));
}

describe.skipIf(!available)('every Fold tool on the canvas, over the real engine', () => {
  beforeAll(async () => {
    await import('../../../workers/foldSequenceWorker');
    worker = harness.worker as FoldSessionWorker;
  });

  beforeEach(async () => {
    vi.stubGlobal('Worker', InProcessWorker);
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
    );
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    // The tools are one store for every case: each starts with none in hand, not the last case's tool and its preview.
    foldTools().store.setState(FOLD_TOOL_INITIAL, true);
    settledFrame = null;
    await worker.clear();
    session = createFoldSession({
      document: foldSessionDocumentSource(useWorkspaceStore),
      runtime: workerRuntime(),
    });
    harness.session = session;
    thrown.length = 0;
    harness.reported.length = 0;
  });

  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
    root = null;
    host = null;
    act(() => foldTools().clear());
    session.dispose();
    vi.unstubAllGlobals();
    harness.paneInputs.length = 0;
    harness.paneProps.length = 0;
    harness.previews.length = 0;
  });

  it.each([...Object.entries(RECIPES), ...Object.entries(MORE)])(
    '%s: answered, and a render that changes nothing changes nothing',
    async (tool, recipe) => {
      session.retain();
      const held = await open(recipe.from);
      mount();
      await until(() => lastPane('crease-pattern')?.hitTest({ x: 0, y: 0 }, RADII) != null);
      act(() => recipe.take(foldTools(), held));
      await tick();
      for (const each of recipe.clicks ?? []) await click(each);
      // Repeat searches every axis of the state before it lands, in about two seconds here: a slower machine gets five times that.
      const answered = await until(() => (recipe.answered ?? landed)(shown()), 10_000);
      const status = {
        tool,
        pending: session.store.getState().pending.status,
        repeat: shown().preview.repeat
          ? {
              phase: shown().preview.repeat!.view.phase,
              states: shown().preview.repeat!.view.states,
            }
          : null,
        build: (shown().preview as { build?: { status?: string; refusal?: unknown } }).build,
        picks: foldTools().store.getState().picks.length,
        reported: harness.reported,
        thrown: thrown.map(String),
      };
      expect(answered, JSON.stringify(status)).toBe(true);
      if (recipe.next) {
        const first = session.store.getState().pending;
        if (recipe.next.settle)
          expect(settlePane(), 'the 3D pane shows a 3D picture to settle on').not.toBeNull();
        if (recipe.next.act) act(() => recipe.next!.act!(shown()));
        for (const each of recipe.next.clicks ?? []) await click(each);
        const again = await until(
          () => session.store.getState().pending !== first && landed(shown()),
          10_000
        );
        expect(
          again,
          JSON.stringify({
            ...status,
            pending: session.store.getState().pending.status,
            thrown: thrown.map(String),
            reported: harness.reported,
          })
        ).toBe(true);
      }
      // A 3D picture's frame settled, as its GPU frame settles it: its paper is read from then on, by the picks and by
      // what is drawn on it. Repeat's, unread until then (null), is read at it.
      const unread = shown().preview.repeat?.axisAt('folded', { x: 0, y: 0 }, 0.03) === null;
      if (settlePane()) {
        await tick(50);
        if (unread) {
          // The worker can deliver a replacement picture after the first frame.
          // A real pane settles that scene too, then the tool can hit-test it.
          const readable = await until(() => {
            settlePane();
            return shown().preview.repeat!.axisAt('folded', { x: 0, y: 0 }, 0.03) !== null;
          });
          expect(readable, "Repeat reads the settled frame's paper").toBe(true);
        }
      }
      expectRenderChangesNothing('answered');

      // Swap, through the canvas's own key handler: X runs it, and the tool window's Swap button calls the same verb.
      const answer = session.store.getState().pending;
      let took = false;
      act(() => {
        took = runFoldKey('fold.swapSide');
      });
      if (!recipe.swap) {
        expect(took, `${tool} has a side to swap: say in its recipe what Swap does`).toBe(false);
        return;
      }
      expect(took, 'Swap took').toBe(true);
      if (recipe.swap === 'lands') {
        const swapped = () => session.store.getState().pending !== answer && landed(shown());
        expect(await until(swapped, 10_000), "the other side's step landed").toBe(true);
      } else {
        expect(
          await until(() => session.store.getState().pending.status === 'idle'),
          'Swap built no step'
        ).toBe(true);
        // The other side's section is asked and answered well within this: the refusal is what stays.
        await tick(100);
        expect(session.store.getState().pending.status, 'Swap still built no step').toBe('idle');
        expect(shown().preview.refused, 'Swap says why it built no step').not.toBeNull();
      }
      expectRenderChangesNothing('swapped');
    },
    20_000
  );
});
