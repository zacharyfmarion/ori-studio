import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FoldPlainOp } from '../../document/foldSequenceDocument';
import type { FoldSpatialFoldReport } from '../../engine/foldEngineSpatialWire';
import type { FoldPlacedScene, FoldStateSummary } from '../../engine/foldEngineWire';
import type { FoldPendingStep } from '../../session/foldSessionState';
import { createFoldTools, type FoldToolState } from '../../tools/foldToolState';
import { setFoldAngleDrag } from '../foldAngleDrag';
import type { FoldToolPreview } from '../useFoldToolPreview';
import type { FoldStateView } from '../useFoldStateView';
import { useFoldPosedPreview, type FoldPosedPicture } from './useFoldPosedPreview';

/**
 * The posed preview's rules (`implementation-plans/fold-3d-folds.md`,
 * "Setting the angle", Live preview): a valley short of flat shows its result
 * in the folded pane, the pane latched 3D until the tool lets go; the last
 * answer for the line stays while the next angle is asked; a drag re-poses
 * that answer; at a flat angle on flat paper today's preview stands.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const scenes = new Map<number, FoldPlacedScene>();
vi.mock('../../session/useFoldSession', () => ({
  useFoldStateQuery: (state: { id: number } | null) =>
    state ? (scenes.get(state.id) ?? null) : null,
}));
const reposed = vi.fn();
vi.mock('./foldReposedScene', () => ({
  foldReposeTurn: (_report: unknown, ask: { dragged: number; answered: { angle: number } }) =>
    ask.dragged - ask.answered.angle,
  foldReposedScene: (scene: FoldPlacedScene, _report: unknown, turn: number) => {
    reposed(turn);
    return { ...scene, reposedBy: turn };
  },
}));

const sceneOf = (id: number): FoldPlacedScene =>
  ({ id, spatial: {} }) as unknown as FoldPlacedScene;
const spatialSummary = { spatial: true } as unknown as FoldStateSummary;
const flatSummary = {} as unknown as FoldStateSummary;
const report = {
  hinges: [{ edge: 1, from: 0, to: 900_000_000 }],
} as unknown as FoldSpatialFoldReport;
const parent = { generation: 1, id: 1 };
const op = (angle?: number): FoldPlainOp => ({
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0.5, 0],
      [0.5, 1],
    ],
  },
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
  ...(angle === undefined ? {} : { angle, on: [0.75, 0.5] as [number, number] }),
});
const landedAt = (
  id: number,
  angle: number | undefined,
  summary = spatialSummary
): FoldPendingStep => ({
  status: 'landed',
  request: { op: op(angle) },
  parent,
  state: { generation: 1, id },
  summary,
  report: null,
  ...(summary === spatialSummary ? { spatial: report } : {}),
});

let host: HTMLDivElement;
let root: Root;
const shown: { current: FoldPosedPicture | null } = { current: null };

function Probe(props: {
  view: FoldStateView;
  pending: FoldPendingStep;
  tools: FoldToolState;
  preview: Pick<FoldToolPreview, 'step' | 'angle'>;
}) {
  const picture = useFoldPosedPreview({
    view: props.view,
    session: { pending: props.pending, cursor: { state: parent } as never },
    tools: props.tools,
    preview: props.preview,
  });
  useEffect(() => {
    shown.current = picture;
  });
  return null;
}

const view = {
  cursorId: 'step-1',
  placed: false,
  placedScene: null,
  flatShown: true,
  placedShown: false,
} as unknown as FoldStateView;

function located(angle: number | null = null): FoldToolState {
  const tools = createFoldTools();
  tools.pick({ kind: 'free', pane: 'folded', scene: { x: 0.5, y: 0 }, sheet: [0.5, 0] });
  tools.pick({ kind: 'free', pane: 'folded', scene: { x: 0.5, y: 1 }, sheet: [0.5, 1] });
  if (angle !== null) tools.setAngle(angle);
  return tools.store.getState();
}

const previewAt = (angle?: number): Pick<FoldToolPreview, 'step' | 'angle'> => ({
  step: { op: op(angle), key: String(angle) },
  angle: { value: angle ?? 180, along: 'line', reach: null, asking: false },
});

function show(
  pending: FoldPendingStep,
  tools: FoldToolState,
  preview = previewAt(),
  shownView = view
) {
  act(() =>
    root.render(<Probe view={shownView} pending={pending} tools={tools} preview={preview} />)
  );
  if (!shown.current) throw new Error('not rendered');
  return shown.current;
}

beforeEach(() => {
  scenes.clear();
  reposed.mockClear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  setFoldAngleDrag(null);
});

describe('the posed preview', () => {
  it('stands aside at a flat angle on flat paper: today’s preview', () => {
    const picture = show(landedAt(2, undefined, flatSummary), located());
    expect(picture.posed).toBe(false);
    expect(picture.view).toBe(view);
  });

  it('shows a fold short of flat as its result, 3D, without touching what the tools pick on', () => {
    scenes.set(2, sceneOf(2));
    const picture = show(landedAt(2, 90), located(90), previewAt(90));
    expect(picture.posed).toBe(true);
    expect(picture.anchor).toBeNull();
    expect(picture.view).toMatchObject({
      placed: true,
      placedShown: true,
      flatShown: false,
      placedScene: sceneOf(2),
    });
    expect(picture.view.shown).toEqual({
      cursor: 'step-1',
      preview: { op: op(90), rebase: null },
      report,
    });
    // The tools' own view is another object, unchanged.
    expect(view.placed).toBe(false);
  });

  it('holds the last answer for the line while the next angle is asked, and lets it go with the line', () => {
    scenes.set(2, sceneOf(2));
    show(landedAt(2, 90), located(90), previewAt(90));
    const working: FoldPendingStep = { status: 'working', request: { op: op(120) }, parent };
    const held = show(working, located(120), previewAt(120));
    expect(held.posed).toBe(true);
    // The last answer, posed at the angle asked.
    expect(held.view.placedScene).toMatchObject({ id: 2, reposedBy: 30 });
    // Another line asked: the answer is not that line's.
    const elsewhere = createFoldTools();
    elsewhere.pick({ kind: 'free', pane: 'folded', scene: { x: 0.25, y: 0 }, sheet: [0.25, 0] });
    elsewhere.pick({ kind: 'free', pane: 'folded', scene: { x: 0.25, y: 1 }, sheet: [0.25, 1] });
    const other = show(working, elsewhere.store.getState(), previewAt(120));
    expect(other.view.placedScene).not.toEqual(sceneOf(2));
  });

  it('goes back to the flat preview at 180° on flat paper — the pane 2D, no latch — and back to 3D short of flat', () => {
    scenes.set(2, sceneOf(2));
    show(landedAt(2, 90), located(90), previewAt(90));
    // Let go at 180°: asked, and the 90° answer is not laid flat on the paper that stays while it is.
    const asking = show(
      { status: 'working', request: { op: op() }, parent },
      located(180),
      previewAt(180)
    );
    expect(asking).toMatchObject({ posed: false, anchor: null });
    expect(asking.view).toBe(view);
    // Its flat answer: today's preview on the state on screen, which is flat, so the pane is.
    const back = show(landedAt(3, undefined, flatSummary), located(180), previewAt(180));
    expect(back).toMatchObject({ posed: false, anchor: null });
    expect(back.view).toBe(view);
    expect(back.view.placed).toBe(false);
    // An angle short of flat typed in: the last answer for the line, re-posed while it is asked, 3D again.
    const again = show(
      { status: 'working', request: { op: op(84) }, parent },
      located(84),
      previewAt(84)
    );
    expect(again.posed).toBe(true);
    expect(again.view).toMatchObject({ placed: true, placedScene: { id: 2, reposedBy: -6 } });
    const idle = show({ status: 'idle' }, located());
    expect(idle).toMatchObject({ posed: false });
    expect(idle.view).toBe(view);
  });

  it('never re-poses coplanar paper under a drag to an angle that lands flat, and turns 3D again dragged back, across 180° each way', async () => {
    scenes.set(2, sceneOf(2));
    const tools = located(90);
    show(landedAt(2, 90), tools, previewAt(90));
    const dragTo = async (angle: number) => {
      await act(async () => {
        setFoldAngleDrag(angle);
        await new Promise((done) => setTimeout(done, 40));
      });
      return shown.current!;
    };
    reposed.mockClear();
    const flat = await dragTo(180);
    // At 180° the moving paper would lie on the paper that stays: nothing re-posed, the tools' flat view shown.
    expect(flat).toMatchObject({ posed: false, anchor: null });
    expect(flat.view).toBe(view);
    expect(reposed).not.toHaveBeenCalled();
    const short = await dragTo(170);
    expect(short).toMatchObject({ posed: true, anchor: sceneOf(2) });
    expect(short.view).toMatchObject({ placed: true, placedScene: { id: 2, reposedBy: 80 } });
    expect((await dragTo(180)).posed).toBe(false);
    expect((await dragTo(84)).view).toMatchObject({
      placed: true,
      placedScene: { id: 2, reposedBy: -6 },
    });
    // Let go at 180°, its flat answer in: dragged back short of flat, the last answer for the line turns 3D again.
    await act(async () => {
      setFoldAngleDrag(null);
      await new Promise((done) => setTimeout(done, 0));
    });
    const landedFlat = show(landedAt(3, undefined, flatSummary), located(180), previewAt(180));
    expect(landedFlat.posed).toBe(false);
    const back = await dragTo(84);
    expect(back.posed).toBe(true);
    expect(back.view).toMatchObject({ placed: true, placedScene: { id: 2, reposedBy: -6 } });
  });

  it('on a 3D parent shows the parent’s preview at 180°, 3D because the parent is, and re-poses nothing', async () => {
    const parentView = {
      ...view,
      placed: true,
      placedShown: true,
      flatShown: false,
    } as FoldStateView;
    scenes.set(2, sceneOf(2));
    show(landedAt(2, 90), located(90), previewAt(90), parentView);
    reposed.mockClear();
    await act(async () => {
      setFoldAngleDrag(180);
      await new Promise((done) => setTimeout(done, 40));
    });
    expect(shown.current).toMatchObject({ posed: false, anchor: null });
    expect(shown.current?.view).toBe(parentView);
    expect(reposed).not.toHaveBeenCalled();
  });

  it('keeps the released angle on screen, re-posed, until the engine’s answer for it lands', async () => {
    scenes.set(2, sceneOf(2));
    scenes.set(3, sceneOf(3));
    show(landedAt(2, 90), located(90), previewAt(90));
    await act(async () => {
      setFoldAngleDrag(60);
      await new Promise((done) => setTimeout(done, 40));
    });
    expect(shown.current?.view.placedScene).toMatchObject({ id: 2, reposedBy: -30 });
    // Let go at 60°, as the row does: the drag cleared, the tools set to 60°, the answer for 90° still the last landed.
    await act(async () => {
      setFoldAngleDrag(null);
      await new Promise((done) => setTimeout(done, 0));
    });
    const released = show(landedAt(2, 90), located(60), previewAt(60));
    expect(released.view.placedScene).toMatchObject({ id: 2, reposedBy: -30 });
    expect(released.anchor).toEqual(sceneOf(2));
    // The engine asked for 60°: still re-posed, never back at 90° meanwhile.
    const asking = show(
      { status: 'working', request: { op: op(60) }, parent },
      located(60),
      previewAt(60)
    );
    expect(asking.view.placedScene).toMatchObject({ id: 2, reposedBy: -30 });
    // Its answer lands: the engine's own scene, nothing re-posed.
    const answered = show(landedAt(3, 60), located(60), previewAt(60));
    expect(answered.view.placedScene).toEqual(sceneOf(3));
    expect(answered.anchor).toBeNull();
  });

  it('re-poses the answer under a drag, keeping its frame, and asks the engine nothing', async () => {
    scenes.set(2, sceneOf(2));
    const tools = located(90);
    show(landedAt(2, 90), tools, previewAt(90));
    await act(async () => {
      setFoldAngleDrag(60);
      await new Promise((done) => setTimeout(done, 40));
    });
    expect(shown.current?.view.placedScene).toMatchObject({ id: 2, reposedBy: -30 });
    expect(shown.current?.anchor).toEqual(sceneOf(2));
    expect(reposed).toHaveBeenLastCalledWith(-30);
    await act(async () => {
      setFoldAngleDrag(null);
      await new Promise((done) => setTimeout(done, 0));
    });
    expect(shown.current?.view.placedScene).toEqual(sceneOf(2));
    expect(shown.current?.anchor).toBeNull();
  });
});
