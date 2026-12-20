import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { foldSessionDocumentSource } from '../../store/workspaceStore/foldSession';
import { useWorkspaceStore } from '../../store/workspaceStore/store';
import { initialFoldReaderState, withFoldCursor } from '../document/foldReaderState';
import {
  FOLD_SEQUENCE_FORMAT_VERSION,
  type FoldOp,
  type FoldSequenceDocument,
} from '../document/foldSequenceDocument';
import { createFoldSession, type FoldSession } from '../session/foldSession';
import { settle } from '../session/foldSession.fixtures';
import { selectFoldCursorNode } from '../session/foldSessionState';
import { createFoldTools, type FoldTools } from '../tools/foldToolState';
import { layersSection, type FoldToolWindowVerbs } from '../tools/foldToolWindow';
import { foldWindowPreview } from './foldCanvasModel';
import type { FoldPickIndex } from './foldPicking';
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

/**
 * The owner's case (2026-12-11), through the tools: a square precreased along
 * x = ¼, then folded along its diagonal, the lower-right triangle over the
 * upper-left one. Precreased again along the earlier precrease, by Axiom 1
 * through its two ends, the flap past it is two layers: the top one, which
 * the line crosses, and the bottom one, which it runs along the earlier
 * precrease of. The flap's chip chooses both — "2 of 2 layers moving" — and
 * the step lands with one new crease, in the top layer: the bottom one keeps
 * the crease it has.
 *
 * Skipped when the bridge has not been built.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const t = i18n.t.bind(i18n);

const PRECREASE: FoldOp = {
  kind: 'precrease',
  direction: 'valley',
  line: {
    via: 'free',
    through: [
      [0.25, 0],
      [0.25, 1],
    ],
  },
  moving: [0.9, 0.5],
  seed: { scope: 'all' },
};

const DIAGONAL: FoldOp = {
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0, 0],
      [1, 1],
    ],
  },
  moving: [0.9, 0.1],
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
};

const FOLDED: FoldSequenceDocument = {
  formatVersion: FOLD_SEQUENCE_FORMAT_VERSION,
  id: 'fseq-folded-precrease',
  title: 'A precrease folded on the diagonal',
  paper: { shape: { kind: 'square' }, startSide: 'front' },
  steps: [
    { id: 'precrease', parent: null, op: PRECREASE },
    { id: 'diagonal', parent: 'precrease', op: DIAGONAL },
  ],
};

/** The earlier precrease's ends on the folded paper, in the model frame: on the diagonal, and on the top edge. */
const ENDS = [
  { x: 0.25, y: 0.25 },
  { x: 0.25, y: 1 },
];

let session: FoldSession;
let host: HTMLDivElement;
let root: Root;

const snapshot = () => session.store.getState();
const cursor = () => selectFoldCursorNode(snapshot());

describe.skipIf(!FOLD_FLOW_AVAILABLE)('a precrease along a crease one layer has already', () => {
  let tools: FoldTools;
  let seen: FoldFlowSeenRef;
  let index: FoldPickIndex;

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
    useWorkspaceStore
      .getState()
      .installFoldSequences(
        [{ document: FOLDED, readOnlyRaw: null }],
        withFoldCursor(initialFoldReaderState(FOLDED.id), FOLDED, 'diagonal')
      );
    await untilFlow(
      () => snapshot().cursor === 'diagonal' && cursor().status === 'ok' && cursor().summary,
      'the folded precrease'
    );
    tools = createFoldTools();
    seen = { current: null };
    index = await shownPickIndex(session);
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
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    session.dispose();
  });

  const verbs = () => {
    const now = seen.current?.verbs;
    if (!now) throw new Error('no canvas');
    return now;
  };

  it('chooses both layers of the flap by its chip, and creases only the one the line crosses', async () => {
    const before = cursor().summary;
    if (!before) throw new Error('no summary');
    await act(async () => {
      verbs().selectTool('precrease');
      verbs().selectLineMode('axiom-1');
      await settle();
    });
    for (const end of ENDS) await clickPane(seen, index.toScene(end));
    expect(tools.store.getState().picks.map((pick) => pick.kind)).toEqual(['point', 'point']);
    const drawn = await untilFlow(() => {
      const preview = seen.current?.preview;
      return preview?.section && preview.layerGroups && preview.step ? preview : null;
    }, 'the precrease drawn');
    const section = drawn.section!;
    // One flap of two layers: one the line crosses, one creased along it already. Both offered.
    expect(section.flaps).toHaveLength(1);
    expect(section.rows.map((row) => [row.crossed, row.creased])).toEqual(
      expect.arrayContaining([
        [true, false],
        [false, true],
      ])
    );
    expect(section.rows).toHaveLength(2);
    expect(foldWindowPreview(tools.store.getState(), drawn)?.layers?.offered).toEqual([true, true]);

    await act(async () => {
      verbs().toggleFlap(0);
      await settle();
    });
    const chosen = await untilFlow(() => {
      const preview = seen.current?.preview;
      const op = preview?.step?.op;
      return op?.kind === 'precrease' && op.layers === 'chosen' && !preview?.landing
        ? preview
        : null;
    }, 'both layers chosen');
    expect(chosen.refused).toBeFalsy();
    const op = chosen.step!.op;
    expect(op.kind === 'precrease' && op.seed.scope === 'flaps' ? op.seed.at : null).toHaveLength(
      2
    );
    const window = foldWindowPreview(tools.store.getState(), chosen);
    expect(window?.layers?.chosen).toEqual([0, 1]);
    expect(layersSection(t, window!, {} as FoldToolWindowVerbs, false).summary).toBe(
      '2 of 2 layers moving'
    );

    await commitPreviewed(session, seen);
    const after = cursor().summary;
    if (!after) throw new Error('no summary');
    // One new crease, splitting the top layer's face; the bottom layer's crease is the one it had.
    expect(after.faces).toBe(before.faces + 1);
    expect(after.creases.flat).toBe(before.creases.flat + 1);
  });
});
