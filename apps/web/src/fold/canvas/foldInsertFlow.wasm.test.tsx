import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The app's session is the one under test: the canvas's commit reads where
 * its step goes, and follows the insert's progress, through it.
 */
const app = vi.hoisted(() => ({
  session: null as import('../session/foldSession').FoldSession | null,
}));
vi.mock('../../store/workspaceStore/foldSession', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../store/workspaceStore/foldSession')>();
  return { ...actual, foldSession: () => app.session ?? actual.foldSession() };
});
/** The events as they leave for PostHog. */
const analytics = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock('../../analytics/runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics/runtime')>()),
  track: analytics.track,
}));

import { foldSessionDocumentSource } from '../../store/workspaceStore/foldSession';
import { useWorkspaceStore } from '../../store/workspaceStore/store';
import { initialFoldReaderState, withFoldCursor } from '../document/foldReaderState';
import { createFoldSession, type FoldSession } from '../session/foldSession';
import { settle } from '../session/foldSession.fixtures';
import { selectFoldCursorNode } from '../session/foldSessionState';
import { createFoldTools } from '../tools/foldToolState';
import { sheetToScene } from './foldPicking';
import {
  clickPane,
  exampleStep,
  FOLD_FLOW_AVAILABLE,
  foldFlowBridge,
  FoldFlowCanvas,
  openedExample,
  shownPickIndex,
  untilFlow,
  type FoldFlowSeenRef,
} from './foldToolFlow.fixtures';
import type { FoldStateView } from './useFoldStateView';

/**
 * Insert from the canvas, end to end (`implementation-plans/fold-insert-step.md`,
 * lane G2): the Precrease tool in hand on a step part way along
 * `petal-fold.osf`, a line clicked on the folded pane and previewed, Enter —
 * through the canvas's own verbs (`useFoldCanvasVerbs`), the real session and
 * the real bridge in-process, and the Fold slice for its undo step. The
 * crease goes in before the next step, every step after it folds again on
 * top of it, and the reader lands on it.
 *
 * Skipped when the bridge has not been built; CI builds it first.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let session: FoldSession;
let host: HTMLDivElement;
let root: Root;

const store = () => useWorkspaceStore.getState();
const snapshot = () => session.store.getState();

describe.skipIf(!FOLD_FLOW_AVAILABLE)(
  'a precrease put in part way from the canvas (Insert)',
  () => {
    beforeEach(async () => {
      useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
      analytics.track.mockClear();
      session = createFoldSession({
        document: foldSessionDocumentSource(useWorkspaceStore),
        runtime: await foldFlowBridge(),
      });
      app.session = session;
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
      app.session = null;
    });

    it('goes in before the next step from Enter: the steps after it folded again on top of it, the reader on it, one undo step', async () => {
      const document = openedExample('petal-fold.osf');
      // Step 5, the preliminary base, on screen; step 6, its first kite crease, follows it on the path.
      const base = exampleStep(document, 4);
      const next = exampleStep(document, 5);
      // The line: the first petal fold's hinge (step 8), through its two ends.
      const petal = exampleStep(document, 7).op;
      if (petal.kind !== 'petal' || !('ends' in petal)) throw new Error('step 8 is no petal fold');
      store().installFoldSequences(
        [{ document, readOnlyRaw: null }],
        withFoldCursor(initialFoldReaderState(document.id), document, base.id)
      );
      await untilFlow(
        () => snapshot().cursor === base.id && selectFoldCursorNode(snapshot()).status === 'ok',
        'step 5'
      );

      const index = await shownPickIndex(session);
      const tools = createFoldTools();
      tools.selectTool('precrease');
      tools.selectLineMode('free');
      // The line through the very points clicked: nothing nearby to snap to.
      tools.setFreeLineSnap(false);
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
      for (const end of petal.ends) {
        const at = sheetToScene(index.scene, end);
        if (!at) throw new Error(`${end.join(', ')} is not on the paper`);
        await clickPane(seen, at);
      }
      const previewed = await untilFlow(() => {
        const preview = seen.current?.preview;
        return preview?.step &&
          !preview.landing &&
          !preview.refused &&
          !preview.orderResolution?.waiting
          ? preview.step
          : null;
      }, 'the precrease previewed');
      expect(previewed.op.kind).toBe('precrease');

      // Enter, as the canvas takes it.
      const past = store().foldHistory.past.length;
      const verbs = () => seen.current!.verbs;
      let taken = false;
      act(() => {
        taken = verbs().commit();
      });
      expect(taken).toBe(true);
      // Under way: another Enter is taken and commits nothing, and the reader stays where it is.
      expect(store().foldInsertBusy).toBe(true);
      act(() => {
        taken = verbs().commit();
      });
      expect(taken).toBe(true);
      expect(store().moveFoldCursor(next.id)).toBe(false);
      expect(snapshot().cursor).toBe(base.id);

      await untilFlow(() => !store().foldInsertBusy, 'the insert');
      const written = store().foldSequences[0]!.document;
      const added = written.steps.filter(
        (step) => !document.steps.some((was) => was.id === step.id)
      );
      expect(added).toHaveLength(1);
      const x = added[0]!;
      expect(x).toMatchObject({ parent: base.id, op: previewed.op });
      expect(written.steps.find((step) => step.id === next.id)?.parent).toBe(x.id);
      // The reader on X, in one undo step.
      expect(snapshot().cursor).toBe(x.id);
      expect(store().foldReader?.cursor).toBe(x.id);
      expect(store().foldHistory.past).toHaveLength(past + 1);
      expect(store().foldHistory.past.at(-1)?.label).toBe('Insert step');
      // Counted as a step put in part way, and the insert's end, once.
      const sent = (name: string) => analytics.track.mock.calls.filter(([event]) => event === name);
      expect(sent('fold step added')).toEqual([
        ['fold step added', expect.objectContaining({ op_kind: 'precrease', placement: 'insert' })],
      ]);
      // Steps 6 to 12 folded again, each as it did: no review was asked.
      expect(sent('fold insert ended')).toEqual([
        [
          'fold insert ended',
          {
            outcome: 'inserted',
            asked: 'none',
            op_kind: 'precrease',
            report: 'clean',
            later_steps_bucket: '<=10',
          },
        ],
      ]);
      const later = document.steps.slice(5).map((step) => step.id);
      expect(later).toHaveLength(7);
      for (const id of later) expect(snapshot().nodes.get(id)?.status, id).toBe('ok');
      // The tool starts over, and the reader moves again.
      expect(tools.store.getState().picks).toEqual([]);
      expect(store().moveFoldCursor(next.id)).toBe(true);
    }, 120_000);
  }
);
