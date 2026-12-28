import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseNativeProjectFile } from '../../lib/nativeProjectFile';
import { foldSessionDocumentSource } from '../../store/workspaceStore/foldSession';
import { useWorkspaceStore } from '../../store/workspaceStore/store';
import { initialFoldReaderState, withFoldCursor } from '../document/foldReaderState';
import { readFoldSequences } from '../document/foldSequenceFile';
import { createFoldSession, type FoldSession } from '../session/foldSession';
import { settle } from '../session/foldSession.fixtures';
import { selectFoldCursorNode } from '../session/foldSessionState';
import { createFoldTools } from '../tools/foldToolState';
import {
  clickPane,
  commitPreviewed,
  exampleStep,
  FOLD_FLOW_AVAILABLE,
  foldFlowBridge,
  FoldFlowCanvas,
  shownPickIndex,
  untilFlow,
  type FoldFlowSeen,
} from './foldToolFlow.fixtures';
import { sheetToScene } from './foldPicking';
import type { FoldStateView } from './useFoldStateView';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let session: FoldSession;
let host: HTMLDivElement;
let root: Root;
const cursor = () => selectFoldCursorNode(session.store.getState());

async function setup(name: string, count: number, tool: 'valley' | 'inside-reverse') {
  const file = parseNativeProjectFile(
    readFileSync(
      resolve(process.cwd(), '../../tests/fixtures/fold-examples', `${name}.osf`),
      'utf8'
    )
  );
  const full = readFoldSequences(file.workspace.foldSequences)[0]!.document;
  const stored = exampleStep(full, count);
  const document = { ...full, steps: full.steps.slice(0, count) };
  const last = document.steps.at(-1)!.id;
  useWorkspaceStore
    .getState()
    .installFoldSequences(
      [{ document, readOnlyRaw: null }],
      withFoldCursor(initialFoldReaderState(document.id), document, last)
    );
  await untilFlow(
    () => session.store.getState().cursor === last && cursor().status === 'ok',
    'the saved prefix'
  );
  const expected = await session.withCursor(async (engine, at) => {
    const result = await engine.step(at, stored.op, stored.choices);
    if (result.status !== 'ok') throw new Error(JSON.stringify(result));
    const hash = await engine.fingerprint(result.state);
    await engine.release([result.state]);
    return hash;
  });
  if (expected.status !== 'answered') throw new Error('no parent');
  const index = await shownPickIndex(session);
  const tools = createFoldTools();
  tools.selectTool(tool);
  tools.selectLineMode('free');
  const seen: { current: FoldFlowSeen | null } = { current: null };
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
  return { tools, seen, stored, index, expected: expected.value };
}

/**
 * A multi-target tuck and two outside reverses made again through the canvas
 * tool pipeline, on the generated example projects
 * (`tests/fixtures/fold-examples`), each to the fingerprint its file stores.
 */
describe.skipIf(!FOLD_FLOW_AVAILABLE)('folding techniques through the canvas tool pipeline', () => {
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

  it('reaches the tuck under two flaps through Valley and the unified order chooser', async () => {
    const { tools, seen, stored, expected } = await setup('tuck-under-two-flaps', 2, 'valley');
    if (stored.op.kind !== 'valley' || stored.op.seed.scope !== 'depth')
      throw new Error('not a tuck');
    await clickPane(seen, { x: 0.15, y: 0.64 });
    await clickPane(seen, { x: 0.85, y: 0.64 });
    const seed = stored.op.seed;
    await act(async () => {
      tools.setSeed({
        scope: 'depth',
        at: seed.at,
        scene: { x: seed.at[0], y: seed.at[1] },
        choice: 1,
      });
      await settle();
    });
    await untilFlow(
      () => seen.current?.preview.landed && !seen.current.preview.orderResolution?.waiting,
      'the unified placements'
    );
    expect(seen.current!.preview.orderResolution).toMatchObject({ required: true, active: false });
    await act(async () => {
      seen.current!.verbs.commit();
      await settle();
    });
    expect(seen.current!.preview.orderResolution?.active).toBe(true);
    // Cycle full candidates without any target-selection controls. Fingerprints
    // compare paper sides and every local order as well as geometry.
    const matches = async () => {
      const step = seen.current!.preview.step;
      if (!step) return false;
      const result = await session.withCursor(async (engine, at) => {
        const landed = await engine.step(at, step.op, step.choices);
        if (landed.status !== 'ok') throw new Error(JSON.stringify(landed));
        const hash = await engine.fingerprint(landed.state);
        await engine.release([landed.state]);
        return hash === expected;
      });
      return result.status === 'answered' && result.value;
    };
    for (let k = 0; k < 100 && !(await matches()); k++) {
      const order = seen.current!.preview.orderResolution!;
      await act(async () => {
        if (order.index + 1 === order.count && !order.exact) order.search();
        else order.step(1);
        await settle();
      });
      await untilFlow(
        () =>
          !seen.current?.preview.orderResolution?.waiting &&
          !seen.current?.preview.landing &&
          seen.current?.preview.landed,
        'the next placement'
      );
    }
    expect(await matches()).toBe(true);
    expect(seen.current!.preview.analysis?.moving).toBeDefined();
    const previewed = seen.current!.preview.step;
    const landed = await commitPreviewed(session, seen);
    expect(landed.op).toMatchObject({ kind: 'valley', landing: { kind: 'against' } });
    if (landed.op.kind !== 'valley' || landed.op.landing?.kind !== 'against')
      throw new Error('no insertion');
    // The chooser names the fewest targets that reach the order: here one
    // flap, the other's side held by the step's stored completion.
    expect(landed.op.landing.targets.length).toBeGreaterThanOrEqual(1);
    expect(
      landed.op.landing.targets.length >= 2 || previewed?.choices?.completion !== undefined
    ).toBe(true);
    expect(landed.fingerprint).toBe(expected);
  }, 30_000);

  it.each([4, 5])(
    'commits the kite’s outside reverse at step %i with explicit Outside intent through the shared builder',
    async (count) => {
      const { tools, seen, stored, index, expected } = await setup(
        'kite-outside-reverse',
        count,
        'inside-reverse'
      );
      if (
        stored.op.kind !== 'outside-reverse' ||
        stored.op.line.via !== 'free' ||
        stored.op.seed.scope !== 'depth'
      )
        throw new Error('not an outside reverse');
      const op = stored.op;
      await act(async () => {
        seen.current!.verbs.setReverseKind('outside');
        // Free picks retain the exact paper anchors; the same builder is used
        // after pointer picking, without nearby crease snapping changing the line.
        if (op.line.via !== 'free' || op.seed.scope !== 'depth') throw new Error('bad fixture');
        for (const sheet of op.line.through) {
          const scene = sheetToScene(index.scene, sheet);
          if (!scene) throw new Error('line misses paper');
          tools.pick({ kind: 'free', pane: 'folded', scene, sheet });
        }
        const scene = sheetToScene(index.scene, op.seed.at);
        if (!scene) throw new Error('seed misses paper');
        tools.setSeed({ scope: 'depth', at: op.seed.at, scene, choice: 1 });
        await settle();
      });
      const reverse = await untilFlow(
        () =>
          (!!seen.current?.preview.reverse?.ways.length ||
            (count === 5 && seen.current?.preview.landed)) &&
          seen.current?.preview.reverse,
        'the openings'
      );
      if (count === 4) {
        let central = -1;
        for (let k = 0; k < reverse.ways.length; k++) {
          if (reverse.ways.at(k)?.openings.every((o) => o.upper.length === o.lower.length)) {
            central = k;
            break;
          }
        }
        expect(central).toBeGreaterThanOrEqual(0);
        await act(async () => {
          tools.stepOpening(central, reverse.ways.length);
          await settle();
        });
      } else {
        // The reversed point's end opens one way only, between its two halves: nothing to step.
        expect(reverse.ways).toHaveLength(0);
      }
      await untilFlow(() => seen.current?.preview.landed, 'the outside preview');
      expect(seen.current!.preview.step?.op.kind).toBe('outside-reverse');
      if (count === 4) {
        // Inside asked for: the stepper lists only the openings Inside lands at (owner feedback,
        // 2026-11-04), so the tool moves to one of those rather than refusing the central opening.
        await act(async () => {
          seen.current!.verbs.setReverseKind('inside');
          await settle();
        });
        await untilFlow(
          () =>
            seen.current?.preview.landed && seen.current.preview.step?.op.kind === 'inside-reverse',
          'an inside preview at an opening it lands at'
        );
        expect(seen.current!.preview.refused).toBeNull();
        expect(
          seen.current!.preview.reverse?.way?.openings.every(
            (o) => o.upper.length === o.lower.length
          )
        ).toBe(false);
        // Outside again: the most even split it lands at, listed first, is the central one.
        await act(async () => {
          seen.current!.verbs.setReverseKind('outside');
          await settle();
        });
        await untilFlow(
          () =>
            seen.current?.preview.landed &&
            !seen.current.preview.refused &&
            seen.current.preview.step?.op.kind === 'outside-reverse',
          'the restored outside preview'
        );
        expect(
          seen.current!.preview.reverse?.way?.openings.every(
            (o) => o.upper.length === o.lower.length
          )
        ).toBe(true);
      }
      const committed = await commitPreviewed(session, seen);
      expect(committed.op.kind).toBe('outside-reverse');
      expect(committed.fingerprint).toBe(expected);
    }
  );
});
