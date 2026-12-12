import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const tracked = vi.hoisted(() => ({ added: vi.fn(), offered: vi.fn(), retried: vi.fn() }));
vi.mock('../../analytics', () => ({
  trackFoldStepAdded: tracked.added,
  trackFoldChoiceOffered: tracked.offered,
  trackFoldLineRetried: tracked.retried,
}));

/** The app's session as the tools' gate reads it: a snapshot a test sets, the real session otherwise. */
const gateSession = vi.hoisted(() => ({ snapshot: null as unknown }));
vi.mock('../../store/workspaceStore/foldSession', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../store/workspaceStore/foldSession')>();
  return {
    ...actual,
    foldSession: () =>
      gateSession.snapshot
        ? ({ store: { getState: () => gateSession.snapshot } } as never)
        : actual.foldSession(),
  };
});

import { toast } from 'sonner';
import { sequenceOf, step, valleyAt } from '../document/foldSequence.fixtures';
import type { FoldOp, FoldRotate3dOp } from '../document/foldSequenceDocument';
import type { FoldEngineRefused, FoldStateSummary } from '../engine/foldEngineWire';
import { FOLD_PENDING_NODE } from '../session/foldSessionState';
import type { FoldSessionSurface } from '../session/useFoldSession';
import {
  createFoldTools,
  FOLD_COMPOUND_CHOICES_INITIAL,
  FOLD_TOOL_INITIAL,
  foldToolInputKey,
  foldToolLineKey,
  type FoldToolState,
  type FoldTools,
} from '../tools/foldToolState';
import { buildReverseStep } from '../tools/reverse/reverseStep';
import { registerFoldTurnVerbs, type FoldTurnVerbs } from '../tools/rotate/foldTurnVerbs';
import { seedForTool } from '../tools/topFlapSeed';
import { flatSquareLandmarks, flatSquareScene } from './foldCanvas.fixtures';
import { foldAlongLine } from './foldAlongLine';
import { foldPickIndex, type FoldPaneId } from './foldPicking';
import {
  compoundListed,
  foldCanvasChoice,
  queuedCommit,
  useFoldCanvasVerbs,
  type FoldCanvasVerbBinding,
} from './useFoldCanvasVerbs';
import type { FoldStateView } from './useFoldStateView';
import type { FoldToolPreview } from './useFoldToolPreview';
import type { FoldVertexAnalysed } from '../engine/foldEngineSquashWire';
import {
  SWIVEL_REACH_ASKING,
  swivelReachView,
  type FoldSwivelLanding,
  type FoldSwivelReachView,
} from '../tools/vertex/swivelReach';
import type { FoldVertexPreview } from './vertex/useFoldVertexStep';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BOOK: FoldOp = {
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0.5, 0],
      [0.5, 1],
    ],
  },
  moving: [0.75, 0.5],
  seed: { scope: 'all' },
};

/** The flat Rotate's default turn: an eighth clockwise. */
const EIGHTH_CW: FoldOp = { kind: 'rotate', rotate: { amount: 'eighth', direction: 'cw' } };

/** A 3D state on screen, as far as the verbs read it. */
const ON_3D = { placed: true } as FoldStateView;

function preview(extra: Partial<FoldToolPreview> = {}): FoldToolPreview {
  return {
    candidates: null,
    build: { status: 'unlocated' },
    seed: { scope: 'all' },
    step: { op: BOOK, key: 'book' },
    analysis: null,
    section: null,
    action: null,
    landed: null,
    refused: null,
    landing: false,
    reverse: null,
    crimp: null,
    tuck: null,
    vertex: null,
    sink: null,
    extent: null,
    turned: null,
    ...extra,
  };
}

function session(commitStep: FoldSessionSurface['commitStep']): FoldSessionSurface {
  return {
    cursor: {
      status: 'ok',
      path: null,
      state: null,
      fingerprint: null,
      summary: null,
      report: null,
      refusal: null,
    },
    cursorId: null,
    readOnly: false,
    pending: { status: 'idle' },
    analysis: { status: 'idle' },
    error: null,
    analyse: vi.fn(),
    preview: vi.fn(),
    commitStep,
    cancel: vi.fn(),
    withState: vi.fn(),
    withNode: vi.fn(),
    withCursor: vi.fn(),
    query: vi.fn(),
    retry: vi.fn(),
  } as unknown as FoldSessionSurface;
}

let host: HTMLDivElement;
let root: Root;
let bound: FoldCanvasVerbBinding | null;

function Harness(props: {
  session: FoldSessionSurface;
  tools: FoldTools;
  preview: FoldToolPreview;
  view?: FoldStateView;
}) {
  const binding = useFoldCanvasVerbs(
    props.session,
    props.tools,
    props.view ?? ({} as FoldStateView),
    props.preview
  );
  useEffect(() => {
    bound = binding;
  });
  return null;
}

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  bound = null;
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('the Fold canvas’s commit', () => {
  it('queues Enter pressed while the preview lands, says so, and commits once it has landed', async () => {
    const commitStep = vi.fn<FoldSessionSurface['commitStep']>(() =>
      Promise.resolve({ status: 'stale' as const })
    );
    const surface = session(commitStep);
    const tools = createFoldTools();
    const render = (shown: FoldToolPreview) =>
      act(() => root.render(<Harness session={surface} tools={tools} preview={shown} />));
    render(preview({ landing: true }));
    // Claimed, never silently dropped: the commit waits.
    let claimed = false;
    act(() => {
      claimed = bound!.verbs.commit();
    });
    expect(claimed).toBe(true);
    expect(bound!.queued).toBe(true);
    expect(commitStep).not.toHaveBeenCalled();
    render(preview({ landing: false }));
    expect(commitStep).toHaveBeenCalledWith(BOOK, undefined);
    expect(bound!.queued).toBe(false);
  });

  it('counts a fold of the default top flap as `top`, a flap the folder picked as `flaps`, and every layer as `all`', async () => {
    const commitStep = vi.fn<FoldSessionSurface['commitStep']>(() =>
      Promise.resolve({
        status: 'committed' as const,
        id: 'fstep-t',
        fingerprint: 'fs1:0',
      } as never)
    );
    const surface = session(commitStep);
    const tools = createFoldTools();
    const topFlap: FoldOp = { ...BOOK, seed: { scope: 'flaps', at: [[0.75, 0.5]] } };
    const commitWith = async (op: FoldOp) => {
      act(() =>
        root.render(
          <Harness
            session={surface}
            tools={tools}
            preview={preview({ step: { op, key: JSON.stringify(op) } })}
          />
        )
      );
      await act(async () => void bound!.verbs.commit());
    };
    // The tools still hold the default: the flap the step names is the top flap.
    await commitWith(topFlap);
    expect(tracked.added).toHaveBeenLastCalledWith('valley', { layerScope: 'top', via: 'free' });
    // The same flap pressed by the folder.
    act(() => tools.setSeed({ scope: 'flaps', flaps: [{ faces: [2], witness: [0.75, 0.5] }] }));
    await commitWith(topFlap);
    expect(tracked.added).toHaveBeenLastCalledWith('valley', { layerScope: 'flaps', via: 'free' });
    // A moving side of one flap: the default is every layer, and reads so.
    await commitWith(BOOK);
    expect(tracked.added).toHaveBeenLastCalledWith('valley', { layerScope: 'all', via: 'free' });
  });

  it('counts a 3D step’s angle, bucketed, and the paper its line was picked on; a flat step says neither', async () => {
    const commitStep = vi.fn<FoldSessionSurface['commitStep']>(() =>
      Promise.resolve({
        status: 'committed' as const,
        id: 'fstep-3d',
        fingerprint: 'fs1:0',
      } as never)
    );
    const surface = session(commitStep);
    const tools = createFoldTools();
    const raised: FoldOp = { ...BOOK, angle: 90, on: [0.75, 0.5] } as FoldOp;
    const commitWith = async (op: FoldOp, view: FoldStateView, plane?: number) => {
      act(() =>
        tools.store.setState({
          picks:
            plane === undefined
              ? []
              : ([{ placed: { plane, on: [0.75, 0.5], seen: 'front' } }] as never),
        })
      );
      act(() =>
        root.render(
          <Harness
            session={surface}
            tools={tools}
            view={view}
            preview={preview({ step: { op, key: JSON.stringify(op) } })}
          />
        )
      );
      await act(async () => void bound!.verbs.commit());
    };
    // Raised from flat paper: on the table.
    await commitWith(raised, {} as FoldStateView);
    expect(tracked.added).toHaveBeenLastCalledWith('valley', {
      layerScope: 'all',
      via: 'free',
      fold3d: { angle: 'deg90', plane: 'table' },
    });
    // On 3D paper, the plane its line was picked on: plane 0 lies on the table, plane 1 stands at x = ½.
    const placedScene = {
      spatial: {
        model_to_kernel: [
          [1, 0, 0, 0],
          [0, 1, 0, 0],
          [0, 0, 1, 0],
        ],
        render: {
          plane_count: 2,
          plane_frames: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0.5, 0, 0, 0, 1, 0, 0, 0, 1],
        },
      },
    };
    const on3d = { placed: true, placedScene } as unknown as FoldStateView;
    await commitWith({ ...raised, angle: 37 } as FoldOp, on3d, 1);
    expect(tracked.added).toHaveBeenLastCalledWith('valley', {
      layerScope: 'all',
      via: 'free',
      fold3d: { angle: 'other', plane: 'raised' },
    });
    await commitWith(raised, on3d, 0);
    expect(tracked.added).toHaveBeenLastCalledWith('valley', {
      layerScope: 'all',
      via: 'free',
      fold3d: { angle: 'deg90', plane: 'table' },
    });
    // Folded flat on 3D paper, with no angle stored: still a 3D step, at 180°.
    await commitWith({ ...BOOK, on: [0.75, 0.5] } as FoldOp, on3d, 1);
    expect(tracked.added).toHaveBeenLastCalledWith('valley', {
      layerScope: 'all',
      via: 'free',
      fold3d: { angle: 'flat', plane: 'raised' },
    });
    // On 3D paper with no pick to read a plane off: the plane goes unsaid.
    await commitWith(raised, on3d);
    expect(tracked.added).toHaveBeenLastCalledWith('valley', {
      layerScope: 'all',
      via: 'free',
      fold3d: { angle: 'deg90' },
    });
    // A flat-only step: nothing new.
    await commitWith(BOOK, {} as FoldStateView);
    expect(tracked.added).toHaveBeenLastCalledWith('valley', { layerScope: 'all', via: 'free' });
    // Which part of the Fold angle row set the angle: the slider, or its exact field.
    act(() => tools.store.setState({ angleInput: 'typed' }));
    await commitWith(raised, {} as FoldStateView);
    expect(tracked.added).toHaveBeenLastCalledWith('valley', {
      layerScope: 'all',
      via: 'free',
      fold3d: { angle: 'deg90', plane: 'table', angleInput: 'typed' },
    });
  });

  it('applies Rotate’s turn as a step, says how far in a bucket, and puts Rotate down; Escape puts it down unapplied', async () => {
    const commitStep = vi.fn<FoldSessionSurface['commitStep']>(() =>
      Promise.resolve({
        status: 'committed' as const,
        id: 'fstep-r',
        fingerprint: 'fs1:0',
      } as never)
    );
    const surface = session(commitStep);
    const tools = createFoldTools();
    act(() => tools.selectTool('precrease'));
    act(() => tools.selectTool('rotate'));
    act(() => tools.setRotation({ amount: 'degrees', degrees: 30, direction: 'cw' }));
    const op: FoldOp = {
      kind: 'rotate',
      rotate: { amount: 'degrees', degrees: 30, direction: 'cw' },
    };
    act(() =>
      root.render(
        <Harness session={surface} tools={tools} preview={preview({ step: { op, key: 'turn' } })} />
      )
    );
    tracked.added.mockClear();
    let applied = false;
    await act(async () => {
      applied = bound!.verbs.commit();
    });
    expect(applied).toBe(true);
    expect(commitStep).toHaveBeenCalledWith(op, undefined);
    // Never the angle: an exact one is `other`.
    expect(tracked.added).toHaveBeenCalledWith('rotate', { amount: 'other' });
    // The tool it was taken up from is back in hand: no second turn previewed on the step just made.
    expect(tools.store.getState().tool).toBe('precrease');

    act(() => tools.selectTool('rotate'));
    let cancelled = false;
    act(() => {
      cancelled = bound!.verbs.cancel();
    });
    expect(cancelled).toBe(true);
    expect(surface.cancel).toHaveBeenCalled();
    expect(tools.store.getState().tool).toBe('precrease');
    // A preset is counted as its preset.
    act(() => tools.selectTool('rotate'));
    const quarter: FoldOp = { kind: 'rotate', rotate: { amount: 'quarter', direction: 'ccw' } };
    act(() =>
      root.render(
        <Harness
          session={surface}
          tools={tools}
          preview={preview({ step: { op: quarter, key: 'quarter' } })}
        />
      )
    );
    await act(async () => void bound!.verbs.commit());
    expect(tracked.added).toHaveBeenLastCalledWith('rotate', { amount: 'quarter' });
  });

  it('hands Rotate’s Enter and Escape on a 3D state to its rings: Apply adds the turn and puts Rotate down once it is added (L30); Escape cancels the turn before it puts Rotate down', async () => {
    const commitStep = vi.fn<FoldSessionSurface['commitStep']>(() =>
      Promise.resolve({
        status: 'committed' as const,
        id: 'fstep-3d',
        fingerprint: 'fs1:0',
      } as never)
    );
    const surface = session(commitStep);
    const tools = createFoldTools();
    act(() => tools.selectTool('precrease'));
    act(() => tools.selectTool('rotate'));
    const op: FoldRotate3dOp = {
      kind: 'rotate-3d',
      turn: { frontBack: 30, leftRight: 0, spin: 0 },
    };
    // The rings' verbs as the pane registers them: one turn pending until it is cancelled, and Apply putting
    // Rotate down once the session has added the step (`applyFoldTurn`).
    let pending = true;
    let added: Promise<void> = Promise.resolve();
    const rings: FoldTurnVerbs = {
      setUpright: vi.fn(() => true),
      cancel: vi.fn(() => {
        const was = pending;
        pending = false;
        return was;
      }),
      apply: vi.fn(
        (add: (turn: FoldRotate3dOp) => Promise<{ status: string }>, putDown: () => void) => {
          added = add(op).then((outcome) => {
            if (outcome.status === 'committed') putDown();
          });
          return true;
        }
      ),
    };
    const unregister = registerFoldTurnVerbs(rings);
    try {
      act(() =>
        root.render(
          <Harness session={surface} tools={tools} view={ON_3D} preview={preview({ step: null })} />
        )
      );
      tracked.added.mockClear();
      let applied = false;
      await act(async () => {
        applied = bound!.verbs.commit();
        await added;
      });
      expect(applied).toBe(true);
      expect(rings.apply).toHaveBeenCalledTimes(1);
      expect(commitStep).toHaveBeenCalledWith(op);
      // Counted by the rings as `fold model turned`, never as a flat Rotate's step.
      expect(tracked.added).not.toHaveBeenCalled();
      // Added: Rotate is put down to the tool in hand before it, as the flat Rotate's Apply does (L30).
      expect(tools.store.getState().tool).toBe('precrease');

      // Escape takes the turn back first, and leaves the session's preview alone.
      act(() => tools.selectTool('rotate'));
      let cancelled = false;
      act(() => {
        cancelled = bound!.verbs.cancel();
      });
      expect(cancelled).toBe(true);
      expect(rings.cancel).toHaveBeenCalledTimes(1);
      expect(surface.cancel).not.toHaveBeenCalled();
      expect(tools.store.getState().tool).toBe('rotate');
      // With nothing left to cancel, the next Escape puts Rotate down as on a flat state.
      act(() => {
        cancelled = bound!.verbs.cancel();
      });
      expect(cancelled).toBe(true);
      expect(surface.cancel).toHaveBeenCalled();
      expect(tools.store.getState().tool).toBe('precrease');

      // Read-only, Enter adds nothing.
      act(() => tools.selectTool('rotate'));
      const reading = { ...session(commitStep), readOnly: true } as FoldSessionSurface;
      act(() =>
        root.render(
          <Harness session={reading} tools={tools} view={ON_3D} preview={preview({ step: null })} />
        )
      );
      commitStep.mockClear();
      act(() => {
        applied = bound!.verbs.commit();
      });
      expect(applied).toBe(false);
      expect(commitStep).not.toHaveBeenCalled();
    } finally {
      unregister();
    }
  });

  it('never takes Rotate’s Enter on a 3D state down the flat path: with no turn verbs it queues nothing, and no flat Rotate is added later', () => {
    const commitStep = vi.fn<FoldSessionSurface['commitStep']>(() =>
      Promise.resolve({ status: 'stale' as const })
    );
    const tools = createFoldTools();
    act(() => tools.selectTool('rotate'));
    // A 3D state before the pane offers the turn (no verbs registered): the flat Rotate has no step here.
    act(() =>
      root.render(
        <Harness
          session={{ ...session(commitStep), cursorId: 'fstep-3d' } as FoldSessionSurface}
          tools={tools}
          view={ON_3D}
          preview={preview({ step: null })}
        />
      )
    );
    let claimed = true;
    act(() => {
      claimed = bound!.verbs.commit();
    });
    expect(claimed).toBe(false);
    expect(bound!.queued).toBe(false);
    // Later a flat state is on screen with Rotate still in hand, and its own Rotate lands: nothing was asked for there.
    act(() =>
      root.render(
        <Harness
          session={{ ...session(commitStep), cursorId: 'fstep-flat' } as FoldSessionSurface}
          tools={tools}
          view={{ placed: false } as FoldStateView}
          preview={preview({ step: { op: EIGHTH_CW, key: 'eighth' } })}
        />
      )
    );
    expect(commitStep).not.toHaveBeenCalled();
    expect(tools.store.getState().tool).toBe('rotate');
  });

  it('lets a commit queued on one step go when another comes on screen, though Rotate’s input outlives the change', () => {
    const commitStep = vi.fn<FoldSessionSurface['commitStep']>(() =>
      Promise.resolve({ status: 'stale' as const })
    );
    const tools = createFoldTools();
    act(() => tools.selectTool('rotate'));
    const at = (cursorId: string, landing: boolean) =>
      act(() =>
        root.render(
          <Harness
            session={{ ...session(commitStep), cursorId } as FoldSessionSurface}
            tools={tools}
            preview={preview({ step: { op: EIGHTH_CW, key: 'eighth' }, landing })}
          />
        )
      );
    at('fstep-2', true);
    act(() => void bound!.verbs.commit());
    expect(bound!.queued).toBe(true);
    const input = foldToolInputKey(tools.store.getState());
    // An undo: the step before is on screen, its own Rotate landed in the same render, the tools' input unchanged.
    at('fstep-1', false);
    expect(foldToolInputKey(tools.store.getState())).toBe(input);
    expect(bound!.queued).toBe(false);
    expect(commitStep).not.toHaveBeenCalled();
    // Back where it was asked, nothing is waiting either.
    at('fstep-2', false);
    expect(commitStep).not.toHaveBeenCalled();
  });

  it('lets a queued commit go when the preview is refused, or the tools are asked for another fold', () => {
    const commitStep = vi.fn<FoldSessionSurface['commitStep']>(() =>
      Promise.resolve({ status: 'stale' as const })
    );
    const surface = session(commitStep);
    const tools = createFoldTools();
    const render = (shown: FoldToolPreview) =>
      act(() => root.render(<Harness session={surface} tools={tools} preview={shown} />));
    render(preview({ landing: true }));
    act(() => void bound!.verbs.commit());
    render(
      preview({
        landing: false,
        refused: {
          status: 'refused',
          refusal: { code: 'layer_order' },
          fixes: [],
          faces: [],
          vertices: [],
        },
      })
    );
    expect(bound!.queued).toBe(false);
    render(preview({ landing: true }));
    act(() => void bound!.verbs.commit());
    act(() => tools.selectTool('mountain'));
    render(preview({ landing: false, step: { op: BOOK, key: 'another' } }));
    expect(commitStep).not.toHaveBeenCalled();
  });

  it('steps a tuck’s listed layers, takes a fix’s layer, and folds it the other way', () => {
    const surface = session(vi.fn());
    const tools = createFoldTools();
    const target = (face: number) => ({ face, at: [0.1, 0.1] as [number, number], feasible: true });
    const tuck = {
      asked: null,
      direction: 'valley' as const,
      targets: [target(3), target(7)],
      target: target(3),
      orders: [],
      order: null,
    };
    act(() => root.render(<Harness session={surface} tools={tools} preview={preview({ tuck })} />));
    act(() => tools.selectTool('tuck'));
    act(() => bound!.verbs.stepTuckTarget(1));
    expect(tools.store.getState().compound.tuckTarget).toBe(7);
    // The canvas's chooser and Shift+arrows step the same list.
    act(() => void bound!.verbs.stepChoice(1));
    expect(tools.store.getState().compound.tuckTarget).toBe(7);
    act(() => bound!.verbs.tuckTarget(3));
    expect(tools.store.getState().compound.tuckTarget).toBe(3);
    act(() => bound!.verbs.foldOtherWay());
    expect(tools.store.getState().tuckDirection).toBe('mountain');
    act(() => bound!.verbs.setSecondLineMode('crease'));
    expect(tools.store.getState().secondLineMode).toBe('crease');
  });

  it('decides a queued commit from the tools’ input it was asked for', () => {
    const shown = preview({ landing: true });
    const refused = {
      status: 'refused' as const,
      refusal: { code: 'layer_order' as const },
      fixes: [],
      faces: [],
      vertices: [],
    };
    expect(queuedCommit(null, shown, false, 'in')).toBe('idle');
    expect(queuedCommit('in', shown, false, 'in')).toBe('wait');
    expect(queuedCommit('in', { ...shown, landing: false }, false, 'in')).toBe('commit');
    expect(queuedCommit('in', { ...shown, landing: false }, true, 'in')).toBe('drop');
    expect(queuedCommit('in', shown, false, 'another')).toBe('drop');
    expect(queuedCommit('in', { ...shown, refused }, false, 'in')).toBe('drop');
    // Its step still being built: it waits for it.
    expect(queuedCommit('in', { ...shown, step: null, landing: false }, false, 'in')).toBe('wait');
    // A fold that stands left at the angle it stands at has nothing to commit, then or later.
    const stands = { value: 90, along: 'bend' as const, reach: null, asking: false };
    expect(
      queuedCommit(
        'in',
        {
          ...shown,
          step: null,
          landing: false,
          angle: { ...stands, hinge: { unchanged: true, made: true } },
        },
        false,
        'in'
      )
    ).toBe('drop');
    expect(
      queuedCommit(
        'in',
        {
          ...shown,
          step: null,
          landing: false,
          angle: { ...stands, hinge: { unchanged: false, made: true } },
        },
        false,
        'in'
      )
    ).toBe('wait');
  });

  /** The reverse tool with a free line located (after mount, which starts the tools over). */
  function locatedReverse(surface: FoldSessionSurface) {
    const tools = createFoldTools({
      ...FOLD_TOOL_INITIAL,
      tool: 'inside-reverse',
      lineMode: 'free',
    });
    const render = (shown: FoldToolPreview) =>
      act(() => root.render(<Harness session={surface} tools={tools} preview={shown} />));
    // The tip still being asked about: no step yet.
    render(preview({ step: null, landing: false }));
    const free = (x: number, y: number) => ({
      kind: 'free' as const,
      pane: 'folded' as const,
      scene: { x, y },
      sheet: [x, y] as [number, number],
    });
    act(() => {
      tools.pick(free(0.5, 0));
      tools.pick(free(0.5, 1));
    });
    render(preview({ step: null, landing: false }));
    return { tools, render };
  }

  it('queues Enter pressed before a located fold’s step is built, and commits it once it is in and landed', () => {
    const commitStep = vi.fn<FoldSessionSurface['commitStep']>(() =>
      Promise.resolve({ status: 'stale' as const })
    );
    const surface = session(commitStep);
    const { render } = locatedReverse(surface);
    let claimed = false;
    act(() => {
      claimed = bound!.verbs.commit();
    });
    expect(claimed).toBe(true);
    expect(bound!.queued).toBe(true);
    render(preview({ landing: true }));
    expect(commitStep).not.toHaveBeenCalled();
    render(preview({ landing: false }));
    expect(commitStep).toHaveBeenCalledWith(BOOK, undefined);
    expect(bound!.queued).toBe(false);
  });

  it('lets a commit queued before its step go when the tools are asked for another fold', () => {
    const commitStep = vi.fn<FoldSessionSurface['commitStep']>(() =>
      Promise.resolve({ status: 'stale' as const })
    );
    const surface = session(commitStep);
    const { tools, render } = locatedReverse(surface);
    act(() => void bound!.verbs.commit());
    expect(bound!.queued).toBe(true);
    act(() => void tools.swapSide());
    render(preview({ landing: false }));
    expect(commitStep).not.toHaveBeenCalled();
    expect(bound!.queued).toBe(false);
  });

  it('does not claim Enter while nothing is located', () => {
    const surface = session(vi.fn());
    const tools = createFoldTools({
      ...FOLD_TOOL_INITIAL,
      tool: 'inside-reverse',
      lineMode: 'free',
    });
    act(() =>
      root.render(<Harness session={surface} tools={tools} preview={preview({ step: null })} />)
    );
    let claimed = true;
    act(() => {
      claimed = bound!.verbs.commit();
    });
    expect(claimed).toBe(false);
    expect(bound!.queued).toBe(false);
  });
});

describe('the canvas’s selectTool on a 3D state (fold-3d-folds D6)', () => {
  /** The session with step `a` on screen, landed 3D or flat by its summary. */
  const onStep = (spatial: boolean) => {
    const summary = {
      step: 1,
      ...(spatial ? { spatial: true } : {}),
    } as unknown as FoldStateSummary;
    const node = {
      ...FOLD_PENDING_NODE,
      status: 'ok' as const,
      state: { generation: 1, id: 1 },
      summary,
    };
    gateSession.snapshot = {
      sequence: sequenceOf([step('a', null, valleyAt(0.5))]),
      cursor: 'a',
      sheet: node,
      nodes: new Map([['a', node]]),
    };
  };
  afterEach(() => {
    gateSession.snapshot = null;
    vi.restoreAllMocks();
  });

  it('takes no tool that needs flat paper by its key, and says why; every tool on a flat step', () => {
    const info = vi.spyOn(toast, 'info');
    onStep(true);
    const tools = createFoldTools();
    act(() =>
      root.render(
        <Harness session={session(vi.fn())} tools={tools} preview={preview({ step: null })} />
      )
    );
    // A key reaches the tools through the canvas's verbs (`useFoldCanvasShortcuts`), not the rail.
    act(() => bound!.verbs.selectTool('collapse'));
    expect(tools.store.getState().tool).toBe('valley');
    expect(info).toHaveBeenCalledExactlyOnceWith(
      'Needs flat paper. Fold or unfold every flap until the model lies flat.'
    );
    act(() => bound!.verbs.selectTool('mountain'));
    expect(tools.store.getState().tool).toBe('mountain');
    onStep(false);
    act(() => bound!.verbs.selectTool('squash'));
    expect(tools.store.getState().tool).toBe('squash');
    expect(info).toHaveBeenCalledTimes(1);
  });
});

describe('Repeat’s axes with no index to pick on', () => {
  const radii = { point: 0.02, line: 0.03 };
  const at = { x: 0.4, y: 0.6 };
  /**
   * Repeat as the canvas reads it: axis 1 hovered; the folded pane's picture
   * not read yet (`axisAt` null there), and axis 0 drawn under the pointer on
   * the crease pattern.
   */
  const repeatOf = (placedOnScreen: boolean) => {
    const setAxis = vi.fn();
    const axisAt = vi.fn((pane: string) => (pane === 'folded' ? null : 0));
    const repeat = {
      view: { drawing: true, axes: [], hovered: 1 },
      verbs: { setAxis },
      axisAt,
      placedOnScreen,
    } as unknown as FoldToolPreview['repeat'];
    return { repeat, setAxis, axisAt };
  };
  const render = (tools: FoldTools, view: FoldStateView, repeat: FoldToolPreview['repeat']) =>
    act(() =>
      root.render(
        <Harness
          session={session(vi.fn())}
          tools={tools}
          view={view}
          preview={preview({ repeat })}
        />
      )
    );

  it('are nothing on a model flat throughout, as they always were', () => {
    const tools = createFoldTools({ ...FOLD_TOOL_INITIAL, tool: 'repeat', lineMode: 'axiom-2' });
    const { repeat, axisAt } = repeatOf(false);
    render(tools, {} as FoldStateView, repeat);
    expect(bound!.verbs.hitTest('folded', at, radii)).toBeNull();
    expect(bound!.verbs.hitTest('crease-pattern', at, radii)).toBeNull();
    expect(axisAt).not.toHaveBeenCalled();
  });

  it('while a 3D state is on screen, are Repeat’s to say before a line is begun, the one hovered held for the hover alone', () => {
    const tools = createFoldTools({ ...FOLD_TOOL_INITIAL, tool: 'repeat', lineMode: 'axiom-2' });
    const held = { pane: 'folded', at, pick: null, repeatAxis: 1, held: true };
    // A 3D picture whose frame has not settled, and a 3D step's flat preview whose index is on its way.
    for (const view of [{ placed: true }, {}] as FoldStateView[]) {
      const { repeat, setAxis, axisAt } = repeatOf(true);
      render(tools, view, repeat);
      const folded = bound!.verbs.hitTest('folded', at, radii);
      expect(folded).toEqual(held);
      expect(bound!.verbs.hitTest('crease-pattern', at, radii)).toEqual({
        pane: 'crease-pattern',
        at,
        pick: null,
        repeatAxis: 0,
      });
      expect(axisAt).toHaveBeenLastCalledWith('crease-pattern', at, 0.03);
      // A click on the folded pane, wherever the pointer is, takes no axis there: none is drawn under it.
      act(() => bound!.verbs.pick(folded));
      expect(setAxis).not.toHaveBeenCalled();
      // The crease pattern's axis under the pointer is drawn there: a click takes it.
      act(() => bound!.verbs.pick(bound!.verbs.hitTest('crease-pattern', at, radii)));
      expect(setAxis).toHaveBeenCalledExactlyOnceWith(0);
    }
    // A line begun: its next pick needs an index.
    act(() =>
      tools.store.setState({ picks: [{ kind: 'free', pane: 'folded', scene: at }] as never })
    );
    expect(bound!.verbs.hitTest('folded', at, radii)).toBeNull();
  });
});

describe('an include fix', () => {
  const flap = (face: number) => ({
    faces: [face],
    witness: [0.1 * face, 0.5] as [number, number],
  });
  const FLAPS = [flap(0), flap(1), flap(2)];
  /** A reverse fold's tip, refused as not free: its analysis names the flaps the seed picked. */
  const analysed = (picked: number[]): Partial<FoldToolPreview> => ({
    analysis: { flaps: FLAPS, picked, added: [] } as unknown as FoldToolPreview['analysis'],
    section: { flaps: FLAPS } as unknown as FoldToolPreview['section'],
  });

  it('adds the flaps in the way to a stack picked by depth, keeping the flaps that stack grew into', () => {
    const tools = createFoldTools();
    act(() =>
      root.render(
        <Harness session={session(vi.fn())} tools={tools} preview={preview(analysed([0]))} />
      )
    );
    act(() =>
      tools.setSeed({ scope: 'depth', at: [0.1, 0.5], scene: { x: 0.1, y: 0.5 }, choice: 2 })
    );
    act(() => bound!.verbs.includeFlaps([2]));
    expect(tools.store.getState().seed).toEqual({ scope: 'flaps', flaps: [FLAPS[0], FLAPS[2]] });
  });

  it('adds them to the flaps picked once each, and to every flap is every layer', () => {
    const tools = createFoldTools();
    act(() =>
      root.render(
        <Harness session={session(vi.fn())} tools={tools} preview={preview(analysed([0]))} />
      )
    );
    act(() => tools.setSeed({ scope: 'flaps', flaps: [FLAPS[0]!] }));
    act(() => bound!.verbs.includeFlaps([0, 1]));
    expect(tools.store.getState().seed).toEqual({ scope: 'flaps', flaps: [FLAPS[0], FLAPS[1]] });
    act(() => bound!.verbs.includeFlaps([2]));
    expect(tools.store.getState().seed).toEqual({ scope: 'all' });
  });
});

describe('a near miss’s fix', () => {
  it('puts the landmark line in place of a reverse fold’s line, as of a plain fold’s', () => {
    const surface = session(vi.fn());
    const tools = createFoldTools({ ...FOLD_TOOL_INITIAL, tool: 'inside-reverse' });
    const view = {
      index: foldPickIndex(flatSquareScene(), flatSquareLandmarks(), []),
    } as unknown as FoldStateView;
    const reverse: FoldOp = {
      kind: 'inside-reverse',
      line: {
        via: 'free',
        through: [
          [0.501, 0],
          [0.499, 1],
        ],
      },
      moving: [0.75, 0.5],
      seed: { scope: 'all' },
    };
    act(() =>
      root.render(
        <Harness
          session={surface}
          tools={tools}
          preview={preview({ step: { op: reverse, key: 'near' } })}
          view={view}
        />
      )
    );
    act(() =>
      bound!.verbs.useLine({ fix: 'use_line', line: { n: [1, 0], d: 0.5 }, side: 'positive' })
    );
    const override = tools.store.getState().override?.op;
    expect(override).toMatchObject({
      kind: 'inside-reverse',
      line: { via: 'free' },
      seed: { scope: 'all' },
    });
    if (override?.kind !== 'inside-reverse' || override.line.via !== 'free')
      throw new Error('no landmark line');
    // On x = ½ exactly, the side x > ½ moving.
    for (const [x] of override.line.through) expect(x).toBeCloseTo(0.5, 9);
    expect(override.moving?.[0]).toBeGreaterThan(0.5);
  });

  it('puts the landmark line in place of a free line its layer orders refused, which hands on no step', () => {
    const surface = session(vi.fn());
    const tools = createFoldTools({ ...FOLD_TOOL_INITIAL, tool: 'valley', lineMode: 'free' });
    const view = {
      index: foldPickIndex(flatSquareScene(), flatSquareLandmarks(), []),
    } as unknown as FoldStateView;
    // A free line drawn just beside the middle.
    const beside = 0.5 + 5e-5;
    const drawn: FoldOp = {
      ...BOOK,
      line: {
        via: 'free',
        through: [
          [beside, 0.2],
          [beside, 0.8],
        ],
      },
    };
    act(() =>
      root.render(
        <Harness
          session={surface}
          tools={tools}
          preview={preview({
            step: null,
            build: {
              status: 'built',
              op: drawn,
              sceneLine: { n: [1, 0], d: beside },
              movingSign: 1,
              via: 'free',
              scope: 'all',
            },
          })}
          view={view}
        />
      )
    );
    act(() =>
      bound!.verbs.useLine({ fix: 'use_line', line: { n: [1, 0], d: 0.5 }, side: 'positive' })
    );
    const override = tools.store.getState().override?.op;
    if (override?.kind !== 'valley' || override.line.via !== 'free')
      throw new Error('no landmark line');
    // On x = ½ exactly, the side x > ½ moving.
    for (const [x] of override.line.through) expect(x).toBeCloseTo(0.5, 9);
    expect(override.moving?.[0]).toBeGreaterThan(0.5);
  });

  it('locates the landmark line as a free line when an axiom’s roots were refused, and there is no step to put it in', () => {
    const surface = session(vi.fn());
    const tools = createFoldTools({
      ...FOLD_TOOL_INITIAL,
      tool: 'inside-reverse',
      lineMode: 'axiom-1',
    });
    const index = foldPickIndex(flatSquareScene(), flatSquareLandmarks(), []);
    const view = { index } as unknown as FoldStateView;
    act(() =>
      root.render(
        <Harness session={surface} tools={tools} preview={preview({ step: null })} view={view} />
      )
    );
    act(() =>
      bound!.verbs.useLine({ fix: 'use_line', line: { n: [1, 0], d: 0.5 }, side: 'positive' })
    );
    const state = tools.store.getState();
    expect(state.tool).toBe('inside-reverse');
    expect(state.lineMode).toBe('free');
    expect(state.picks).toHaveLength(2);
    for (const pick of state.picks) {
      if (pick.kind !== 'free') throw new Error('not a free pick');
      expect(pick.scene.x).toBeCloseTo(0.5, 9);
    }
    // The fix's side moves: x > ½, which an even split does not take unswapped.
    // A reverse fold takes every layer of its point (`seedForTool`).
    expect(seedForTool(state.tool, state.seed)).toEqual({ scope: 'all' });
    const built = buildReverseStep(
      {
        ...state,
        seed: { scope: 'all' },
        candidate: null,
        kind: 'inside',
        openings: [],
        completion: null,
      },
      index
    );
    if (built.status !== 'built' || built.op.kind !== 'inside-reverse')
      throw new Error('not built');
    expect(built.op.moving?.[0]).toBeGreaterThan(0.5);
  });
});

describe('the canvas’s chooser', () => {
  it('shows the deepest choice with more than one answer: the order, the opening, then the root', () => {
    const tools = {
      ...FOLD_TOOL_INITIAL,
      root: 1,
      compound: { ...FOLD_COMPOUND_CHOICES_INITIAL, opening: 5, order: 1 },
    };
    const reverse = {
      asked: null,
      kind: 'inside' as const,
      kinds: [],
      ways: [],
      way: null,
      orders: [],
      order: null,
    };
    const roots = [
      { root: 0, line: { n: [1, 0] as const, d: 0.5 }, side: null },
      { root: 1, line: { n: [0, 1] as const, d: 0.5 }, side: null },
    ];
    expect(foldCanvasChoice(preview(), tools)).toBeNull();
    expect(foldCanvasChoice(preview({ candidates: roots }), tools)).toEqual({
      kind: 'root',
      index: 1,
      count: 2,
    });
    const way = { openings: [], stored: [] };
    const opening = { ...reverse, ways: [way, way, way] };
    expect(foldCanvasChoice(preview({ candidates: roots, reverse: opening }), tools)).toEqual({
      kind: 'opening',
      index: 2,
      count: 3,
    });
    const order = { faces: [], orders: [] };
    expect(
      foldCanvasChoice(
        preview({ candidates: roots, reverse: { ...opening, orders: [order, order] } }),
        tools
      )
    ).toEqual({
      kind: 'order',
      index: 1,
      count: 2,
    });
  });

  it('steps a crimp’s opening and order as a reverse fold’s, and a tuck’s layer before its order', () => {
    const tools = {
      ...FOLD_TOOL_INITIAL,
      compound: { ...FOLD_COMPOUND_CHOICES_INITIAL, opening: 1, order: 0, tuckTarget: 7 },
    };
    const way = { openings: [], stored: [] };
    const lines = { first: null, second: null };
    const crimp = {
      asked: null,
      kind: 'inside' as const,
      kinds: [],
      ways: [way, way],
      way,
      orders: [],
      order: null,
      lines,
    };
    expect(foldCanvasChoice(preview({ crimp }), tools)).toEqual({
      kind: 'opening',
      index: 1,
      count: 2,
    });
    expect(compoundListed(preview({ crimp }))).toEqual({ ways: 2, orders: 0, targets: 0 });

    const target = (face: number) => ({ face, at: [0.1, 0.1] as [number, number], feasible: true });
    const tuck = {
      asked: null,
      direction: 'valley' as const,
      targets: [target(3), target(7), target(9)],
      target: target(7),
      orders: [],
      order: null,
    };
    expect(foldCanvasChoice(preview({ tuck }), tools)).toEqual({
      kind: 'target',
      index: 1,
      count: 3,
    });
    const order = { faces: [], orders: [] };
    expect(foldCanvasChoice(preview({ tuck: { ...tuck, orders: [order, order] } }), tools)).toEqual(
      {
        kind: 'order',
        index: 0,
        count: 2,
      }
    );
    // One layer offered is no choice.
    expect(
      foldCanvasChoice(preview({ tuck: { ...tuck, targets: [target(7)] } }), tools)
    ).toBeNull();
  });

  it('shows a closed sink’s pockets, then its orders, over the root', () => {
    const tools = {
      ...FOLD_TOOL_INITIAL,
      compound: { ...FOLD_COMPOUND_CHOICES_INITIAL, opening: 0, order: 4, pocket: 1 },
    };
    const pocket = {
      upper: [],
      lower: [],
      seams: [],
      stored: { above: [0, 0] as [number, number], below: [0, 0] as [number, number] },
    };
    const sink = {
      tool: 'closed-sink' as const,
      point: null,
      pockets: [pocket, pocket],
      pocket: 1,
      sunk: null,
      orders: 0,
      order: 0,
    };
    expect(foldCanvasChoice(preview({ sink }), tools)).toEqual({
      kind: 'pocket',
      index: 1,
      count: 2,
    });
    expect(foldCanvasChoice(preview({ sink: { ...sink, orders: 3 } }), tools)).toEqual({
      kind: 'order',
      index: 2,
      count: 3,
    });
  });
});

describe('a vertex fold’s choices on the canvas', () => {
  const fan: FoldVertexAnalysed = {
    analysis: {
      kind: 'rabbit-ear',
      center: [0.3, 0.3],
      given: [
        [-1, -1],
        [1, 0],
        [0, 1],
      ],
      candidates: [
        [1, 1],
        [-1, 0],
        [0, -1],
      ],
      emergent: 0,
      layers: [1, 2],
    },
    emergents: [true, true, false],
    orders: null,
  };
  const vertex = (extra: Partial<FoldVertexPreview> = {}): FoldVertexPreview => ({
    base: fan,
    answer: fan,
    emergent: 1,
    // The third candidate does not land: never offered.
    fourths: [0, 1],
    elsewhere: null,
    direction: 'valley',
    orders: [],
    order: null,
    layers: 2,
    ...extra,
  });

  it('offers orders and swivel ridges, but never a rabbit ear’s fourth ray', () => {
    const tools = FOLD_TOOL_INITIAL;
    expect(foldCanvasChoice(preview({ vertex: vertex() }), tools)).toBeNull();
    // One lands: nothing to step through on the canvas.
    expect(foldCanvasChoice(preview({ vertex: vertex({ fourths: [1] }) }), tools)).toBeNull();
    const order = { faces: [], orders: [] };
    const other = { faces: [], orders: [] };
    expect(
      foldCanvasChoice(preview({ vertex: vertex({ orders: [order, other], order: other }) }), tools)
    ).toEqual({
      kind: 'order',
      index: 1,
      count: 2,
    });
    // A swivel's two ridges, by name on the chooser too.
    const swivel = {
      analysis: { kind: 'swivel-by-edge' },
      emergents: [true, true],
      orders: null,
    } as unknown as FoldVertexAnalysed;
    expect(
      foldCanvasChoice(
        preview({ vertex: vertex({ base: swivel, answer: swivel, emergent: 0, fourths: [0, 1] }) }),
        tools
      )
    ).toEqual({
      kind: 'ridge',
      index: 0,
      count: 2,
    });
  });

  it('does not change a rabbit ear’s hinge through the choice shortcut', () => {
    const tools = createFoldTools();
    const shown = preview({ vertex: vertex() });
    act(() => root.render(<Harness session={session(vi.fn())} tools={tools} preview={shown} />));
    act(() => tools.selectTool('rabbit-ear'));
    // The hinge is controlled only by the region click.
    act(() => void bound!.verbs.stepChoice(1));
    expect(tools.store.getState().compound.emergent).toBeNull();
    act(() => void bound!.verbs.stepChoice(-1));
    expect(tools.store.getState().compound.emergent).toBeNull();
    expect(Object.keys(tools.store.getState().compound)).not.toContain('ridge');
  });

  it('commits nothing, and waits for nothing, while none of a fan’s fourth creases lands', () => {
    const commitStep = vi.fn<FoldSessionSurface['commitStep']>(() =>
      Promise.resolve({ status: 'stale' as const })
    );
    const tools = createFoldTools();
    const stuck = { ...fan, emergents: [false, false, false] };
    const shown = preview({
      step: null,
      vertex: vertex({ base: stuck, answer: stuck, emergent: null, fourths: [] }),
    });
    act(() => root.render(<Harness session={session(commitStep)} tools={tools} preview={shown} />));
    act(() => tools.selectTool('rabbit-ear'));
    let claimed = true;
    act(() => {
      claimed = bound!.verbs.commit();
    });
    expect(claimed).toBe(false);
    expect(bound!.queued).toBe(false);
    expect(commitStep).not.toHaveBeenCalled();
    // A commit queued before the answer came is let go once it says none lands.
    expect(queuedCommit('input', shown, false, 'input')).toBe('drop');
  });

  it('picks a fan’s paper that stays on the paper only, and again while previewed in another region, on either pane', () => {
    const tools = createFoldTools();
    const index = foldPickIndex(flatSquareScene(), flatSquareLandmarks(), []);
    const view = { index } as unknown as FoldStateView;
    act(() =>
      root.render(
        <Harness
          session={session(vi.fn())}
          tools={tools}
          preview={preview({ step: null })}
          view={view}
        />
      )
    );
    act(() => tools.selectTool('rabbit-ear'));
    const corner = (x: number, y: number) =>
      ({
        kind: 'point',
        provenance: 'vertex',
        sheet: [x, y],
        mark: null,
        scene: { x, y },
      }) as const;
    for (const [x, y] of [
      [0, 1],
      [1, 1],
      [1, 0],
    ] as const) {
      act(() => void tools.pick(corner(x, y)));
    }
    const radii = { point: 0.02, line: 0.02 };
    // Off the paper, nothing a click would take; on it, the paper under the pointer.
    expect(bound!.verbs.hitTest('folded', { x: 1.3, y: 0.5 }, radii)?.pick).toBeNull();
    const below = bound!.verbs.hitTest('folded', { x: 0.3, y: 0.3 }, radii);
    expect(below?.pick).toMatchObject({ kind: 'free', sheet: [0.3, 0.3] });
    act(() => bound!.verbs.pick(below));
    expect(tools.store.getState().picks).toHaveLength(4);
    // Previewed: a click in the same region changes nothing, the choices made kept.
    act(() => tools.setEmergent(1));
    act(() => bound!.verbs.pick(bound!.verbs.hitTest('folded', { x: 0.2, y: 0.25 }, radii)));
    expect(tools.store.getState().picks[3]).toMatchObject({ scene: { x: 0.3, y: 0.3 } });
    expect(tools.store.getState().compound.emergent).toBe(1);
    // In another region — here on the crease pattern — it is the paper that stays now, its fourth creases listed anew.
    act(() =>
      bound!.verbs.pick(bound!.verbs.hitTest('crease-pattern', { x: 0.75, y: 0.95 }, radii))
    );
    expect(tools.store.getState().picks).toHaveLength(4);
    expect(tools.store.getState().picks[3]).toMatchObject({
      pane: 'crease-pattern',
      sheet: [0.75, 0.95],
    });
    expect(tools.store.getState().compound.emergent).toBeNull();
  });

  it('binds the chooser, the fixes and a click on the folded paper to the vertex tools', () => {
    const surface = session(vi.fn());
    const tools = createFoldTools();
    const index = foldPickIndex(flatSquareScene(), flatSquareLandmarks(), []);
    const squash: FoldVertexAnalysed = {
      analysis: {
        kind: 'squash',
        vertex: [0.5, 0.5],
        hinge: { n: [0.7071, -0.7071], d: 0 },
        spine: { n: [0.7071, 0.7071], d: 0.7071 },
        hinge_direction: [-0.7071, -0.7071],
        spine_direction: [-0.7071, 0.7071],
        upper: [1],
        lower: [2],
        upper_crease: { n: [0, 1], d: 0.5 },
        lower_crease: { n: [0, 1], d: 0.5 },
        wedge: -Math.PI / 2,
        share: 0,
      },
      emergents: [],
      orders: null,
    };
    const render = (shown: FoldToolPreview) =>
      act(() =>
        root.render(
          <Harness
            session={surface}
            tools={tools}
            preview={shown}
            view={{ index } as unknown as FoldStateView}
          />
        )
      );
    // A squash located: a click on the folded paper aims its spine from its vertex.
    render(
      preview({ vertex: vertex({ base: squash, answer: squash, emergent: null, layers: 0 }) })
    );
    act(() => tools.selectTool('squash'));
    act(
      () =>
        void tools.pick({
          kind: 'free',
          pane: 'folded',
          scene: { x: 0.2, y: 0.4 },
          sheet: [0.2, 0.4],
        })
    );
    act(() => bound!.verbs.pick({ pane: 'folded', at: { x: 0.5, y: 1 }, pick: null }));
    expect(tools.store.getState().compound.squashTarget).toEqual([0, 1]);
    act(() => bound!.verbs.resetSquashTarget());
    expect(tools.store.getState().compound.squashTarget).toBeNull();
    // The other way: the direction turned, for a vertex fold as for a plain one.
    act(() => bound!.verbs.foldOtherWay());
    expect(tools.store.getState().vertexDirection).toBe('mountain');
    act(() => bound!.verbs.vertexOtherWay());
    expect(tools.store.getState().vertexDirection).toBe('valley');

    // A fan: its fourth ray stepped and taken by a fix's direction, its layers.
    render(preview({ vertex: vertex() }));
    act(() => bound!.verbs.stepEmergent(1));
    expect(tools.store.getState().compound.emergent).toBe(0);
    act(() => bound!.verbs.takeEmergent([-1, 0.1]));
    expect(tools.store.getState().compound.emergent).toBe(1);
    act(() => bound!.verbs.stepFanLayers(-1));
    expect(tools.store.getState().compound.fanLayers).toBe(1);
    act(() => bound!.verbs.stepFanLayers(-1));
    expect(tools.store.getState().compound.fanLayers).toBeNull();

    // A petal fold's hinge refused: the Precrease tool through its two ends and every layer, or on the edge-to-edge axiom.
    const end = (x: number) =>
      ({
        kind: 'point',
        provenance: 'free',
        sheet: [x, 0.5],
        mark: null,
        scene: { x, y: 0.5 },
      }) as const;
    act(() => tools.selectTool('petal'));
    act(() => tools.setVertexDirection('mountain'));
    act(() => bound!.verbs.setVertexLineBy('points'));
    expect(tools.store.getState().petalHinge).toBe('points');
    for (const x of [0.2, 0.8]) act(() => void tools.pick(end(x)));
    act(() => bound!.verbs.precreaseLine());
    expect(tools.store.getState()).toMatchObject({
      tool: 'precrease',
      precreaseDirection: 'mountain',
      extent: 'whole',
      lineMode: 'axiom-1',
      picks: [end(0.2), end(0.8)],
      seed: { scope: 'all' },
    });
    act(() => bound!.verbs.precreaseKite());
    expect(tools.store.getState()).toMatchObject({
      tool: 'precrease',
      precreaseDirection: 'mountain',
      extent: 'whole',
      lineMode: 'axiom-3',
      picks: [],
    });

    // Over a hinge crease whose kite is not creased: the same hinge by its ends, the flap as clicked.
    const hinge = index.folded.segments[0]!;
    const flap = {
      kind: 'free',
      pane: 'folded',
      scene: { x: 0.5, y: 0.3 },
      sheet: [0.5, 0.3],
    } as const;
    act(() => tools.selectTool('petal'));
    act(() => bound!.verbs.setVertexLineBy('crease'));
    act(() => void tools.pick({ ...hinge, segment: 'crease' }));
    act(() => void tools.pick(flap));
    act(() => bound!.verbs.petalByEnds());
    const byEnds = tools.store.getState();
    expect(byEnds).toMatchObject({ tool: 'petal', petalHinge: 'points' });
    expect(byEnds.picks).toEqual([
      {
        kind: 'point',
        provenance: 'vertex',
        sheet: hinge.sheet[0],
        mark: null,
        scene: hinge.scene[0],
      },
      {
        kind: 'point',
        provenance: 'vertex',
        sheet: hinge.sheet[1],
        mark: null,
        scene: hinge.scene[1],
      },
      flap,
    ]);
  });

  it('picks a petal fold’s flap on the paper below its hinge, and again while previewed on the hinge’s other side', () => {
    const tools = createFoldTools();
    const index = foldPickIndex(flatSquareScene(), flatSquareLandmarks(), []);
    const view = { index } as unknown as FoldStateView;
    act(() =>
      root.render(
        <Harness
          session={session(vi.fn())}
          tools={tools}
          preview={preview({ step: null })}
          view={view}
        />
      )
    );
    act(() => tools.selectTool('petal'));
    act(() => tools.setPetalHinge('points'));
    const radii = { point: 0.03, line: 0.03 };
    // The hinge's ends snap to landmarks: the corners here.
    for (const at of [
      { x: 0.01, y: 0.99 },
      { x: 0.99, y: 0.01 },
    ]) {
      const hit = bound!.verbs.hitTest('folded', at, radii);
      expect(hit?.pick).toMatchObject({ kind: 'point', provenance: 'vertex' });
      act(() => bound!.verbs.pick(hit));
    }
    // Then the paper under the pointer: off it, nothing.
    expect(bound!.verbs.hitTest('folded', { x: 1.3, y: 0.5 }, radii)?.pick).toBeNull();
    const below = bound!.verbs.hitTest('folded', { x: 0.2, y: 0.2 }, radii);
    expect(below?.pick).toMatchObject({ kind: 'free', sheet: [0.2, 0.2] });
    act(() => bound!.verbs.pick(below));
    expect(tools.store.getState().picks).toHaveLength(3);
    // Previewed: the same side of the hinge changes nothing; the other side is the flap now.
    act(() => bound!.verbs.pick(bound!.verbs.hitTest('folded', { x: 0.3, y: 0.1 }, radii)));
    expect(tools.store.getState().picks[2]).toMatchObject({ scene: { x: 0.2, y: 0.2 } });
    act(() => bound!.verbs.pick(bound!.verbs.hitTest('folded', { x: 0.8, y: 0.8 }, radii)));
    expect(tools.store.getState().picks).toHaveLength(3);
    expect(tools.store.getState().picks[2]).toMatchObject({ scene: { x: 0.8, y: 0.8 } });
  });

  it('takes a swivel’s pivot, an edge — never a flat crease — and a line not parallel to it', () => {
    const tools = createFoldTools();
    const scene = flatSquareScene();
    const precreased = {
      ...scene,
      creases: [
        ...scene.creases,
        {
          id: 4,
          vertices: [0, 2] as [number, number],
          from: { x: 0, y: 0 },
          to: { x: 1, y: 1 },
          kind: 'flat' as const,
          letter: 'valley' as const,
          made_at: 1,
        },
      ],
    };
    const index = foldPickIndex(precreased, flatSquareLandmarks(), []);
    const view = { index } as unknown as FoldStateView;
    act(() =>
      root.render(
        <Harness
          session={session(vi.fn())}
          tools={tools}
          preview={preview({ step: null })}
          view={view}
        />
      )
    );
    act(() => {
      tools.selectTool('swivel');
      tools.setSwivelInput('edge');
    });
    const radii = { point: 0.03, line: 0.03 };
    // The pivot: a landmark — here the top-right corner.
    act(() =>
      bound!.verbs.pick(bound!.verbs.hitTest('crease-pattern', { x: 0.99, y: 0.99 }, radii))
    );
    // The edge: the diagonal precrease is no edge, so a click on it picks nothing.
    expect(bound!.verbs.hitTest('crease-pattern', { x: 0.5, y: 0.5 }, radii)?.pick).toBeNull();
    const bottom = bound!.verbs.hitTest('crease-pattern', { x: 0.5, y: 0.005 }, radii);
    expect(bottom?.pick).toMatchObject({ kind: 'segment', segment: 'raw_edge' });
    act(() => bound!.verbs.pick(bottom));
    // The line it lands on: the top edge runs parallel to it, so nothing; the diagonal does not.
    expect(bound!.verbs.hitTest('crease-pattern', { x: 0.5, y: 0.995 }, radii)?.pick).toBeNull();
    expect(bound!.verbs.hitTest('crease-pattern', { x: 0.5, y: 0.5 }, radii)?.pick).toMatchObject({
      kind: 'segment',
      segment: 'crease',
    });
    // Two points instead: the pivot and the edge stay.
    act(() => bound!.verbs.setVertexLineBy('points'));
    expect(tools.store.getState()).toMatchObject({ swivelTarget: 'points' });
    expect(tools.store.getState().picks).toHaveLength(2);
  });

  it('offers a swivel’s next click only what its reach lands, and takes another meeting point when nothing can swing', () => {
    const tools = createFoldTools();
    const scene = flatSquareScene();
    const precreased = {
      ...scene,
      creases: [
        ...scene.creases,
        {
          id: 4,
          vertices: [0, 2] as [number, number],
          from: { x: 0, y: 0 },
          to: { x: 1, y: 1 },
          kind: 'flat' as const,
          letter: 'valley' as const,
          made_at: 1,
        },
      ],
    };
    const index = foldPickIndex(precreased, flatSquareLandmarks(), []);
    const view = { index } as unknown as FoldStateView;
    const landing = (edge: number, target: number): FoldSwivelLanding => ({
      edge,
      target,
      directions: [true, true],
      op: {
        kind: 'swivel',
        via: 'edge',
        pivot: [1, 1],
        edge: [0, 0.5],
        target: { via: 'crease', at: [0.5, 0.5] },
        seed: { scope: 'all' },
        direction: 'valley',
      },
      answer: {
        analysis: { kind: 'swivel-by-edge' },
        emergents: [true],
        orders: null,
      } as unknown as FoldVertexAnalysed,
    });
    const render = (reach: FoldSwivelReachView | null) =>
      act(() =>
        root.render(
          <Harness
            session={session(vi.fn())}
            tools={tools}
            preview={preview({
              step: null,
              vertex: {
                base: null,
                answer: null,
                emergent: null,
                fourths: [],
                elsewhere: null,
                direction: 'valley',
                orders: [],
                order: null,
                layers: 0,
                reach,
              },
            })}
            view={view}
          />
        )
      );
    render(null);
    act(() => {
      tools.selectTool('swivel');
      tools.setSwivelInput('edge');
    });
    const radii = { point: 0.03, line: 0.03 };
    const at = (x: number, y: number) => bound!.verbs.hitTest('crease-pattern', { x, y }, radii);
    act(() => bound!.verbs.pick(at(0.99, 0.99)));
    // While the worker is asked, nothing is offered.
    render(SWIVEL_REACH_ASKING);
    expect(at(0.005, 0.5)?.pick).toBeNull();
    // Only the left edge swings, onto the diagonal: the bottom edge is no choice.
    render(swivelReachView({ landings: [landing(3, 4)] }));
    expect(at(0.5, 0.005)?.pick).toBeNull();
    const left = at(0.005, 0.5);
    expect(left?.pick).toMatchObject({ kind: 'segment', edge: 3 });
    act(() => bound!.verbs.pick(left));
    // Of the lines, only the one it lands on: not the bottom edge, square to it though it is.
    expect(at(0.5, 0.005)?.pick).toBeNull();
    expect(at(0.5, 0.5)?.pick).toMatchObject({ kind: 'segment', edge: 4 });
    // From a point nothing can swing from, the next click takes another point in its place.
    act(() => tools.clear());
    act(() => bound!.verbs.pick(at(0.99, 0.99)));
    render(swivelReachView({ landings: [] }));
    const other = at(0.01, 0.01);
    expect(other?.pick).toMatchObject({ kind: 'point', sheet: [0, 0] });
    act(() => bound!.verbs.pick(other));
    expect(tools.store.getState().picks).toEqual([other?.pick]);
  });

  it('clicks a pinch along the located line, holds the commit until it is in, and steps back on Escape', () => {
    const commitStep = vi.fn<FoldSessionSurface['commitStep']>(() =>
      Promise.resolve({ status: 'stale' as const })
    );
    const surface = session(commitStep);
    const index = foldPickIndex(flatSquareScene(), flatSquareLandmarks(), []);
    const view = { index } as FoldStateView;
    const tools = createFoldTools({
      ...FOLD_TOOL_INITIAL,
      tool: 'precrease',
      lineMode: 'free',
      extent: 'pinch',
    });
    const across = { n: [0, 1] as [number, number], d: 0.5 };
    const along = {
      folded: foldAlongLine(index, across, 'folded'),
      creasePattern: foldAlongLine(index, across, 'crease-pattern'),
    };
    const render = (shown: FoldToolPreview) =>
      act(() =>
        root.render(<Harness session={surface} tools={tools} preview={shown} view={view} />)
      );
    render(preview({ step: null }));
    for (const x of [0, 1])
      act(
        () =>
          void tools.pick({ kind: 'free', pane: 'folded', scene: { x, y: 0.5 }, sheet: [x, 0.5] })
      );
    render(
      preview({
        step: null,
        extent: { state: { status: 'incomplete', mode: 'pinch', picked: 0, needed: 1 }, along },
      })
    );
    // Nothing to commit while the pinch is still to click, and nothing queued.
    let claimed = true;
    act(() => {
      claimed = bound!.verbs.commit();
    });
    expect(claimed).toBe(false);
    expect(bound!.queued).toBe(false);
    // Beside the line, a click picks nothing — no layer, no point: the seed is still the default top flap.
    const radii = { point: 0.03, line: 0.03 };
    act(() => bound!.verbs.pick(bound!.verbs.hitTest('folded', { x: 0.3, y: 0.8 }, radii)));
    expect(tools.store.getState()).toMatchObject({ extentPicks: [], seed: { scope: 'top' } });
    // On it, the line's middle.
    const hit = bound!.verbs.hitTest('folded', { x: 0.51, y: 0.49 }, radii);
    expect(hit?.pick).toMatchObject({ kind: 'point', provenance: 'midpoint', sheet: [0.5, 0.5] });
    act(() => bound!.verbs.pick(hit));
    expect(tools.store.getState().extentPicks).toHaveLength(1);
    // Escape takes back the point first, then the line.
    act(() => void bound!.verbs.cancel());
    expect(tools.store.getState()).toMatchObject({ extentPicks: [], extent: 'pinch' });
    expect(tools.store.getState().picks).toHaveLength(2);
    act(() => void bound!.verbs.cancel());
    expect(tools.store.getState().picks).toHaveLength(0);
    // The extent key steps it with the Precrease tool in hand, and declines otherwise.
    let stepped = false;
    act(() => {
      stepped = bound!.verbs.cycleExtent();
    });
    expect(stepped).toBe(true);
    expect(tools.store.getState().extent).toBe('whole');
    act(() => tools.selectTool('valley'));
    expect(bound!.verbs.cycleExtent()).toBe(false);
    expect(commitStep).not.toHaveBeenCalled();
  });

  it('turns a too-short segment into a pinch at its first point, or the whole line, or every layer', () => {
    const tools = createFoldTools({ ...FOLD_TOOL_INITIAL, tool: 'precrease', extent: 'segment' });
    act(() =>
      root.render(<Harness session={session(vi.fn())} tools={tools} preview={preview()} />)
    );
    const at = {
      kind: 'point' as const,
      provenance: 'crossing' as const,
      sheet: [0.5, 0.5] as [number, number],
      mark: null,
      scene: { x: 0.5, y: 0.5 },
    };
    act(() => {
      tools.pickAlong(at);
      tools.pickAlong(at);
      tools.setSeed({ scope: 'depth', at: [0.2, 0.2], scene: { x: 0.2, y: 0.2 }, choice: 1 });
    });
    act(() => bound!.verbs.pinchInstead());
    expect(tools.store.getState()).toMatchObject({ extent: 'pinch', extentPicks: [at] });
    act(() => bound!.verbs.throughAllLayers());
    expect(tools.store.getState().seed).toEqual({ scope: 'all' });
    act(() => bound!.verbs.useWholeLine());
    expect(tools.store.getState()).toMatchObject({ extent: 'whole', extentPicks: [] });
  });
});

describe('a refused line on the canvas', () => {
  const refused: FoldEngineRefused = {
    status: 'refused',
    refusal: { code: 'fold_paper_held' },
    fixes: [],
    faces: [],
    vertices: [],
  };

  it('takes a point clicked in place of its last one, the first kept; picks layers off every point; Escape starts it over', () => {
    const asked = vi.fn(() => Promise.resolve({ status: 'stale' as const }));
    const surface = { ...session(vi.fn()), withCursor: asked } as unknown as FoldSessionSurface;
    const tools = createFoldTools({ ...FOLD_TOOL_INITIAL, tool: 'precrease', lineMode: 'axiom-1' });
    const view = {
      index: foldPickIndex(flatSquareScene(), flatSquareLandmarks(), []),
    } as unknown as FoldStateView;
    const render = (shown: FoldToolPreview) =>
      act(() =>
        root.render(<Harness session={surface} tools={tools} preview={shown} view={view} />)
      );
    const radii = { point: 0.03, line: 0.03 };
    const at = (pane: FoldPaneId, x: number, y: number) =>
      bound!.verbs.hitTest(pane, { x, y }, radii);
    render(preview({ step: null }));
    act(() => bound!.verbs.pick(at('crease-pattern', 0.01, 0.01)));
    act(() => bound!.verbs.pick(at('crease-pattern', 0.99, 0.01)));
    const [first, second] = tools.store.getState().picks;
    expect(first).toMatchObject({ kind: 'point', sheet: [0, 0] });
    expect(second).toMatchObject({ kind: 'point', sheet: [1, 0] });
    // Located and landing, a click is on the paper: no point is offered.
    render(preview());
    expect(at('crease-pattern', 0.99, 0.99)?.pick).toBeNull();
    // Refused: a point under the pointer takes the refused one's place, as the second click would have.
    render(preview({ refused }));
    const corner = at('crease-pattern', 0.99, 0.99);
    expect(corner?.pick).toMatchObject({ kind: 'point', sheet: [1, 1] });
    act(() => tools.setSeed({ scope: 'all' }));
    tracked.retried.mockClear();
    act(() => bound!.verbs.pick(corner));
    expect(tools.store.getState().picks).toEqual([first, corner!.pick]);
    // Counted as the tool in hand and the refusal tried past, never the points.
    expect(tracked.retried).toHaveBeenCalledExactlyOnceWith('precrease', 'fold_paper_held');
    // The layers picked were the refused line's.
    expect(tools.store.getState().seed).toEqual(FOLD_TOOL_INITIAL.seed);
    // Off every point, a click on the folded paper still picks the layers there.
    const paper = at('folded', 0.3, 0.7);
    expect(paper?.pick).toBeNull();
    act(() => bound!.verbs.pick(paper));
    expect(asked).toHaveBeenCalledTimes(1);
    expect(tools.store.getState().picks).toEqual([first, corner!.pick]);
    expect(tracked.retried).toHaveBeenCalledTimes(1);
    // The last click's own point again is no other: the click picks the layers there, and the layers picked stay.
    act(() => tools.setSeed({ scope: 'all' }));
    const again = at('folded', 0.99, 0.99);
    expect(again?.pick).toBeNull();
    act(() => bound!.verbs.pick(again));
    expect(asked).toHaveBeenCalledTimes(2);
    expect(tools.store.getState()).toMatchObject({
      picks: [first, corner!.pick],
      seed: { scope: 'all' },
    });
    expect(tracked.retried).toHaveBeenCalledTimes(1);
    // A refusal held over from the last seed, while this one's answer is on its way, is on show too: a point takes the last one's place.
    render(preview({ refused, held: { refused } as unknown as FoldToolPreview['held'] }));
    expect(at('crease-pattern', 0.01, 0.99)?.pick).toMatchObject({ kind: 'point', sheet: [0, 1] });
    // Escape lets go of every pick: the line starts over.
    render(preview({ refused }));
    let claimed = false;
    act(() => {
      claimed = bound!.verbs.cancel();
    });
    expect(claimed).toBe(true);
    expect(tools.store.getState().picks).toEqual([]);
  });

  /** A tool on the flat square, mounted with the preview a test hands it, and a click's hit test. */
  function onSquare(
    tool: Partial<FoldToolState>,
    commitStep: FoldSessionSurface['commitStep'] = vi.fn()
  ) {
    const asked = vi.fn(() => Promise.resolve({ status: 'stale' as const }));
    const surface = { ...session(commitStep), withCursor: asked } as unknown as FoldSessionSurface;
    const tools = createFoldTools({ ...FOLD_TOOL_INITIAL, ...tool });
    const view = {
      index: foldPickIndex(flatSquareScene(), flatSquareLandmarks(), []),
    } as unknown as FoldStateView;
    const render = (shown: FoldToolPreview) =>
      act(() =>
        root.render(<Harness session={surface} tools={tools} preview={shown} view={view} />)
      );
    const at = (pane: FoldPaneId, x: number, y: number) =>
      bound!.verbs.hitTest(pane, { x, y }, { point: 0.03, line: 0.03 });
    return { asked, tools, render, at };
  }

  it('picks layers under a free line’s end clicked anywhere on the paper, and takes the last end’s place only at a point it snaps to', () => {
    const { asked, tools, render, at } = onSquare({
      tool: 'valley',
      lineMode: 'free',
      freeLineSnap: true,
    });
    render(preview({ step: null }));
    act(() => bound!.verbs.pick(at('folded', 0.2, 0.3)));
    act(() => bound!.verbs.pick(at('folded', 0.7, 0.8)));
    const [first, second] = tools.store.getState().picks;
    expect(first).toMatchObject({ kind: 'free', sheet: [0.2, 0.3] });
    expect(second).toMatchObject({ kind: 'free', sheet: [0.7, 0.8] });
    render(preview({ refused }));
    tracked.retried.mockClear();
    // Off every point the end would lie where it is clicked: the click picks the layers there, as on any located line.
    const paper = at('folded', 0.3, 0.6);
    expect(paper?.pick).toBeNull();
    act(() => bound!.verbs.pick(paper));
    expect(asked).toHaveBeenCalledTimes(1);
    expect(tools.store.getState().picks).toEqual([first, second]);
    expect(tracked.retried).not.toHaveBeenCalled();
    // At a point it snaps to, the end takes the last one's place.
    const corner = at('folded', 0.99, 0.99);
    expect(corner?.pick).toMatchObject({ kind: 'free', sheet: [1, 1], snapped: true });
    act(() => bound!.verbs.pick(corner));
    expect(tools.store.getState().picks).toEqual([first, corner!.pick]);
    expect(tracked.retried).toHaveBeenCalledExactlyOnceWith('valley', 'fold_paper_held');
    // The same point again is no other end: the click picks layers.
    const again = at('folded', 0.99, 0.99);
    expect(again?.pick).toBeNull();
    act(() => bound!.verbs.pick(again));
    expect(asked).toHaveBeenCalledTimes(2);
    expect(tools.store.getState().picks).toEqual([first, corner!.pick]);
    // Snapping off, no end snaps: only Esc starts the line over.
    act(() => tools.setFreeLineSnap(false));
    expect(at('folded', 0.01, 0.01)?.pick).toBeNull();
  });

  it('commits nothing under a refusal on show — its own, one held over from the last seed, or a replaced line’s — and never queues Enter there', () => {
    const commitStep = vi.fn<FoldSessionSurface['commitStep']>(() =>
      Promise.resolve({ status: 'stale' as const })
    );
    const { tools, render, at } = onSquare({ tool: 'precrease', lineMode: 'axiom-1' }, commitStep);
    render(preview({ step: null }));
    act(() => bound!.verbs.pick(at('crease-pattern', 0.01, 0.01)));
    act(() => bound!.verbs.pick(at('crease-pattern', 0.99, 0.01)));
    const refusedLine = foldToolLineKey(tools.store.getState());
    const enter = () => {
      let claimed = true;
      act(() => {
        claimed = bound!.verbs.commit();
      });
      return claimed;
    };
    // Refused: Enter folds nothing.
    render(preview({ refused }));
    expect(enter()).toBe(false);
    expect(bound!.queued).toBe(false);
    // Another point in the last one's place: the refused line stays the one on show.
    act(() => bound!.verbs.pick(at('crease-pattern', 0.99, 0.99)));
    expect(tools.store.getState().retakeOf).toBe(refusedLine);
    // While it is answered, the refused line's answer is held over (`retaken`): Enter neither folds nor waits to.
    render(
      preview({ landing: true, retaken: { refused } as unknown as FoldToolPreview['retaken'] })
    );
    expect(enter()).toBe(false);
    expect(bound!.queued).toBe(false);
    // A point clicked then takes the last one's place again, and the line on show is still the refused one, whose answer is on screen.
    act(() => bound!.verbs.pick(at('crease-pattern', 0.01, 0.99)));
    expect(tools.store.getState().picks.at(-1)).toMatchObject({ kind: 'point', sheet: [0, 1] });
    expect(tools.store.getState().retakeOf).toBe(refusedLine);
    // A refusal held over from the last seed: Enter folds nothing either.
    render(preview({ refused, held: { refused } as unknown as FoldToolPreview['held'] }));
    expect(enter()).toBe(false);
    expect(bound!.queued).toBe(false);
    // Answered, and landed: Enter folds.
    render(preview());
    expect(enter()).toBe(true);
    expect(commitStep).toHaveBeenCalledTimes(1);
  });
});

describe('Collapse on the canvas', () => {
  it('finds the crease under the pointer while the pick index is prepared again for the landing it previews', () => {
    const tools = createFoldTools();
    const hit = {
      pane: 'crease-pattern',
      at: { x: 0.25, y: 0.25 },
      pick: {
        kind: 'segment',
        edge: -1_000_000,
        segment: 'crease',
        sheet: [
          [0, 0],
          [0.5, 0.5],
        ],
        scene: [
          { x: 0, y: 0 },
          { x: 0.5, y: 0.5 },
        ],
      },
    } as const;
    const hitTest = vi.fn(() => hit);
    const pick = vi.fn();
    const creaseCollapse = { hitTest, pick } as unknown as NonNullable<
      FoldToolPreview['creaseCollapse']
    >;
    // The pick index is null while it is prepared for the scene the Collapse's landing shows.
    const view = { index: null } as unknown as FoldStateView;
    act(() =>
      root.render(
        <Harness
          session={session(vi.fn())}
          tools={tools}
          preview={preview({ step: null, creaseCollapse })}
          view={view}
        />
      )
    );
    act(() => tools.selectTool('collapse'));
    const found = bound!.verbs.hitTest(
      'crease-pattern',
      { x: 0.25, y: 0.25 },
      { point: 0.02, line: 0.02 }
    );
    expect(found).toBe(hit);
    // Both reaches, and no free point held: a new crease's end snaps.
    expect(hitTest).toHaveBeenCalledWith(
      'crease-pattern',
      { x: 0.25, y: 0.25 },
      { point: 0.02, line: 0.02 },
      false
    );
    act(() => bound!.verbs.pick(found));
    expect(pick).toHaveBeenCalledWith(hit);
  });

  it('counts the new lines a Collapse adds, its toggle and the panes they were drawn on, read before the commit lets go', async () => {
    const commitStep = vi.fn<FoldSessionSurface['commitStep']>(() =>
      Promise.resolve({
        status: 'committed' as const,
        id: 'fstep-c',
        fingerprint: 'fs1:0',
      } as never)
    );
    const tools = createFoldTools();
    const op: FoldOp = {
      kind: 'collapse',
      creases: [{ a: [0, 0], b: [1, 1], to: 'valley' }],
      newCreases: [
        { a: [0, 0.5], b: [0.5, 0.5], to: 'valley' },
        { a: [0.5, 0.5], b: [1, 0.5], to: 'mountain' },
      ],
      newMarks: [{ a: [0.5, 0], b: [0.5, 0.25], letter: 'valley' }],
      orderJson: '[]',
    };
    const creaseCollapse = {
      view: { status: 'landed' },
      orders: 3,
      // Held still where the Hold still pin picked.
      hold: 'picked',
      hitTest: vi.fn(),
      pick: vi.fn(),
    } as unknown as NonNullable<FoldToolPreview['creaseCollapse']>;
    act(() =>
      root.render(
        <Harness
          session={session(commitStep)}
          tools={tools}
          preview={preview({ step: { op, key: 'collapse' }, creaseCollapse })}
        />
      )
    );
    act(() => {
      tools.selectTool('collapse');
      tools.editCollapse({
        picks: [],
        lines: [{ a: [0, 0.5], b: [1, 0.5], to: 'valley', letter: 'valley' }],
        use: { throughAll: true, folded: true, creasePattern: true },
      });
    });
    await act(async () => void bound!.verbs.commit());
    expect(commitStep).toHaveBeenCalledWith(op, undefined);
    expect(tracked.added).toHaveBeenLastCalledWith('collapse', {
      collapse: {
        creases: 1,
        newCreases: 3,
        orders: 3,
        throughAllLayers: true,
        drawnOn: 'both',
        hold: 'picked',
      },
    });
    // A Collapse is one step: put down, what it held let go.
    expect(tools.store.getState()).toMatchObject({ collapseLines: [] });
    expect(tools.store.getState().tool).not.toBe('collapse');
  });

  it('steps back on its own ladder with Escape: the start placed, then everything set, then Collapse', () => {
    const tools = createFoldTools();
    const cancelled = vi.fn();
    const creaseCollapse = { hitTest: vi.fn(), pick: vi.fn() } as unknown as NonNullable<
      FoldToolPreview['creaseCollapse']
    >;
    act(() =>
      root.render(
        <Harness
          session={{ ...session(vi.fn()), cancel: cancelled } as unknown as FoldSessionSurface}
          tools={tools}
          preview={preview({ step: null, creaseCollapse })}
          view={{ index: null } as unknown as FoldStateView}
        />
      )
    );
    act(() => tools.selectTool('collapse'));
    const line = { a: [0, 0.5], b: [1, 0.5], to: 'valley', letter: 'valley' } as const;
    act(() => {
      tools.setCollapseMode('new');
      tools.editCollapse({
        picks: [],
        lines: [line],
        use: { throughAll: false, folded: true, creasePattern: false },
      });
      tools.placeCollapseStart({ pane: 'folded', at: { x: 0.2, y: 0.2 } });
    });
    const now = () => tools.store.getState();
    // The start placed goes first, and only it.
    expect(bound!.verbs.cancel()).toBe(true);
    expect(now()).toMatchObject({ tool: 'collapse', collapseStart: null, collapseLines: [line] });
    expect(cancelled).not.toHaveBeenCalled();
    // Then every line drawn and crease set: an edit of Collapse's own, which Undo brings back.
    expect(bound!.verbs.cancel()).toBe(true);
    expect(now()).toMatchObject({ tool: 'collapse', collapseLines: [], collapsePicks: [] });
    expect(cancelled).toHaveBeenCalledOnce();
    act(() => {
      tools.undoCollapse();
    });
    expect(now().collapseLines).toEqual([line]);
    act(() => {
      tools.clearCollapse();
    });
    // Then Collapse itself, its mode kept for the next time it is taken up.
    expect(bound!.verbs.cancel()).toBe(true);
    expect(now().tool).not.toBe('collapse');
    expect(now().collapseMode).toBe('new');
  });
});
