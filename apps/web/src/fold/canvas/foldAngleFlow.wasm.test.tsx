import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { foldSessionDocumentSource } from '../../store/workspaceStore/foldSession';
import { useWorkspaceStore } from '../../store/workspaceStore/store';
import { initialFoldReaderState } from '../document/foldReaderState';
import { createFoldSequence } from '../document/foldSequenceDocument';
import { createFoldSession, type FoldSession } from '../session/foldSession';
import { settle } from '../session/foldSession.fixtures';
import { selectFoldCursorNode } from '../session/foldSessionState';
import { createFoldTools, type FoldTools } from '../tools/foldToolState';
import {
  clickPane,
  commitPreviewed,
  FOLD_FLOW_AVAILABLE,
  foldFlowBridge,
  FoldFlowCanvas,
  shownPickIndex,
  untilFlow,
  type FoldFlowSeenRef,
} from './foldToolFlow.fixtures';
import type { FoldStateView } from './useFoldStateView';
import type { FoldOp } from '../document/foldSequenceDocument';

/** How an op's line was located, for ops that have one (a fold along a crease names no line). */
const lineVia = (op: FoldOp | undefined): string | undefined =>
  op && 'line' in op ? op.line.via : undefined;

/**
 * The Fold angle row end to end over the real bridge
 * (`implementation-plans/fold-3d-folds.md`, "Setting the angle"): a valley
 * located on a flat sheet, set to 90° through the canvas's own verb, previews
 * a 3D state and commits that very state — the engine's, never a picture of
 * it — as a 3D step; set back to 180° it commits today's step, byte for byte.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let session: FoldSession;
let host: HTMLDivElement;
let root: Root;
const cursor = () => selectFoldCursorNode(session.store.getState());

describe.skipIf(!FOLD_FLOW_AVAILABLE)('the Fold angle through the real bridge', () => {
  beforeEach(async () => {
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    session = createFoldSession({
      document: foldSessionDocumentSource(useWorkspaceStore),
      runtime: await foldFlowBridge(),
    });
    session.retain();
    await settle();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    session.dispose();
  });

  /**
   * A fresh square, and a valley located along its vertical middle on the
   * crease pattern — a free line through its edges' midpoints, or point to
   * point (Axiom 2) taking the top right corner to the top left — previewed
   * at the default.
   */
  async function locatedValley(
    by: 'free' | 'axiom-2' = 'free'
  ): Promise<{ tools: FoldTools; seen: FoldFlowSeenRef }> {
    const document = createFoldSequence({ shape: { kind: 'square' }, startSide: 'front' });
    useWorkspaceStore
      .getState()
      .installFoldSequences([{ document, readOnlyRaw: null }], initialFoldReaderState(document.id));
    await untilFlow(() => cursor().status === 'ok', 'the sheet');
    const index = await shownPickIndex(session);
    const tools = createFoldTools();
    tools.selectTool('valley');
    tools.selectLineMode(by);
    const seen: FoldFlowSeenRef = { current: null };
    await act(async () => {
      root.render(
        <FoldFlowCanvas
          session={session}
          tools={tools}
          view={{ index } as FoldStateView}
          seenRef={seen}
        />
      );
      await settle();
    });
    if (by === 'axiom-2') {
      await clickPane(seen, { x: 0.998, y: 0.998 }, 'crease-pattern');
      await clickPane(seen, { x: 0.002, y: 0.998 }, 'crease-pattern');
      expect(
        tools.store.getState().picks.map((pick) => pick.kind === 'point' && pick.sheet)
      ).toEqual([
        [1, 1],
        [0, 1],
      ]);
    } else {
      await clickPane(seen, { x: 0.503, y: 0.004 }, 'crease-pattern');
      await clickPane(seen, { x: 0.497, y: 0.996 }, 'crease-pattern');
      expect(
        tools.store.getState().picks.map((pick) => pick.kind === 'free' && pick.sheet)
      ).toEqual([
        [0.5, 0],
        [0.5, 1],
      ]);
    }
    await untilFlow(() => {
      const preview = seen.current?.preview;
      return preview?.step && !preview.landing && preview.angle?.reach && preview;
    }, 'the preview at the default angle');
    return { tools, seen };
  }

  /** Set the row's angle as its slider does once let go, and wait for that angle's own answer. */
  async function setAngle(seen: FoldFlowSeenRef, angle: number) {
    await act(async () => {
      seen.current?.verbs.setFoldAngle(angle, 'slider');
      await settle();
    });
    return untilFlow(() => {
      const preview = seen.current?.preview;
      const op = preview?.step?.op;
      const stored =
        op && (op.kind === 'valley' || op.kind === 'mountain') ? (op.angle ?? 180) : null;
      return preview && stored === angle && !preview.landing && preview;
    }, `the preview at ${angle}°`);
  }

  it('offers the whole half turn on flat paper, and at 90° commits the engine’s 3D state as a 3D step', async () => {
    const { tools, seen } = await locatedValley();
    expect(seen.current?.preview.angle).toMatchObject({
      value: 180,
      along: 'line',
      asking: false,
      reach: { range: { from: 1, to: 180 }, touch: null },
    });
    const preview = await setAngle(seen, 90);
    expect(preview.refused).toBeNull();
    expect(preview.step?.op).toMatchObject({
      kind: 'valley',
      angle: 90,
      landing: { kind: 'outer' },
    });
    expect(preview.step?.op).toHaveProperty('on');
    // A partial fold lands one way: no layer-order chooser, no search.
    expect(preview.orderResolution?.required ?? false).toBe(false);
    const pending = session.store.getState().pending;
    if (pending.status !== 'landed') throw new Error(`pending ${pending.status}`);
    expect(pending.summary.spatial).toBe(true);
    const committed = await commitPreviewed(session, seen);
    expect(committed.op).toMatchObject({ kind: 'valley', angle: 90 });
    // The step on screen is the state the engine previewed, not one folded again or drawn by the client.
    expect(cursor().state).toMatchObject({
      generation: pending.state.generation,
      id: pending.state.id,
    });
    expect(cursor().summary?.spatial).toBe(true);
    // One-shot: the next fold starts at its default again.
    expect(tools.store.getState()).toMatchObject({ angle: null, picks: [] });
  });

  it('asks an axiom’s reach with its root, and folds it to an angle', async () => {
    const { seen } = await locatedValley('axiom-2');
    expect(seen.current?.preview.angle).toMatchObject({
      asking: false,
      reach: { range: { from: 1, to: 180 } },
    });
    const preview = await setAngle(seen, 45);
    expect(preview.refused).toBeNull();
    expect(preview.step?.op).toMatchObject({
      kind: 'valley',
      angle: 45,
      line: { via: 'axiom', axiom: 2 },
    });
    const committed = await commitPreviewed(session, seen);
    expect(committed.op).toMatchObject({ angle: 45 });
    expect(cursor().summary?.spatial).toBe(true);
  });

  it('keeps the row on a near miss’s line taken in place of the picks’, and folds that line to the row’s angle', async () => {
    const { tools, seen } = await locatedValley('axiom-2');
    await setAngle(seen, 90);
    // "Fold the edge onto the line instead": the landmark line through the middle, the right half moving.
    await act(async () => {
      seen.current?.verbs.useLine({
        fix: 'use_line',
        line: { n: [1, 0], d: 0.5 },
        side: 'positive',
      });
      await settle();
    });
    const lined = await untilFlow(() => {
      const preview = seen.current?.preview;
      return (
        tools.store.getState().override &&
        lineVia(preview?.step?.op) === 'free' &&
        !preview?.landing &&
        preview?.angle?.reach &&
        preview
      );
    }, 'the fix’s line at the row’s angle');
    // The row is still there, at the angle it was set to, and the fix's line folds to it.
    expect(lined.angle).toMatchObject({
      value: 90,
      along: 'line',
      reach: { range: { from: 1, to: 180 } },
    });
    expect(lined.step?.op).toMatchObject({ kind: 'valley', angle: 90 });
    expect(lined.step?.op).toHaveProperty('on');
    // Back at 180° it is today's fold along that line: no angle, no reference face.
    const flat = await setAngle(seen, 180);
    expect(lineVia(flat.step?.op)).toBe('free');
    expect(JSON.stringify(flat.step?.op)).not.toContain('"angle"');
    expect(JSON.stringify(flat.step?.op)).not.toContain('"on"');
    const half = await setAngle(seen, 45);
    expect(half.step?.op).toMatchObject({ kind: 'valley', angle: 45, line: { via: 'free' } });
    const committed = await commitPreviewed(session, seen);
    expect(committed.op).toMatchObject({ kind: 'valley', angle: 45, line: { via: 'free' } });
    expect(cursor().summary?.spatial).toBe(true);
  });

  it('sets the row from a fix’s angle and the letter it stores (`foldTo`)', async () => {
    const { tools, seen } = await locatedValley();
    await setAngle(seen, 90);
    // A fold that stands the other way, to 45°: the letter the op stores is the fix's.
    await act(async () => {
      seen.current?.verbs.foldTo({ kind: 'mountain', angle: 45 });
      await settle();
    });
    expect(tools.store.getState()).toMatchObject({ tool: 'mountain', angle: 45 });
    const mountain = await untilFlow(() => {
      const op = seen.current?.preview.step?.op;
      return op?.kind === 'mountain' && op.angle === 45 && seen.current?.preview;
    }, 'the mountain at 45°');
    expect(mountain.step?.op).toMatchObject({ kind: 'mountain', angle: 45 });
    // The letter it already stores: the tool stays, the angle moves.
    await act(async () => {
      seen.current?.verbs.foldTo({ kind: 'mountain', angle: 30 });
      await settle();
    });
    expect(tools.store.getState()).toMatchObject({ tool: 'mountain', angle: 30 });
    // A stop along a line names no letter: the angle alone.
    await act(async () => {
      seen.current?.verbs.foldTo({ angle: 60 });
      await settle();
    });
    expect(tools.store.getState()).toMatchObject({ tool: 'mountain', angle: 60 });
  });

  it('commits today’s step byte for byte at 180°, whether or not the row was moved', async () => {
    const untouched = await locatedValley();
    const today = JSON.stringify(untouched.seen.current?.preview.step?.op);
    expect(today).not.toContain('"angle"');
    expect(today).not.toContain('"on"');
    const first = await commitPreviewed(session, untouched.seen);
    expect(JSON.stringify(first.op)).toBe(today);
    expect(cursor().summary?.spatial ?? false).toBe(false);

    const moved = await locatedValley();
    await setAngle(moved.seen, 90);
    const back = await setAngle(moved.seen, 180);
    expect(JSON.stringify(back.step?.op)).toBe(today);
    const second = await commitPreviewed(session, moved.seen);
    expect(JSON.stringify(second.op)).toBe(today);
    expect(second.fingerprint).toBe(first.fingerprint);
  });
});
