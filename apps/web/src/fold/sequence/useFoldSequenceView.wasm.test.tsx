/**
 * The words the strip and the Step pane give a 3D step, read through
 * `useFoldSequenceView` over the real engine and the session
 * (`implementation-plans/fold-3d-folds.md` §4): a fold that stands, changed,
 * says so from the step's own hinge report, and a step on a 3D parent says
 * its letter as the parent's picture shows the face it was picked on. Both
 * reach the words only through the view's wiring (each step's `spatial`
 * report and its parent's sides), for a committed step and for the step a
 * tool is folding.
 *
 * Skipped when the bridge has not been built; CI builds it first.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFoldStepCapture } from '../../diagram/fold/foldStepCapture';
import i18n from '../../i18n';
import { parseNativeProjectFile } from '../../lib/nativeProjectFile';
import { foldSessionDocumentSource } from '../../store/workspaceStore/foldSession';
import { useWorkspaceStore } from '../../store/workspaceStore/store';
import { initialFoldReaderState, withFoldCursor } from '../document/foldReaderState';
import { sequenceOf, step } from '../document/foldSequence.fixtures';
import type { FoldPlainOp, FoldSequenceDocument } from '../document/foldSequenceDocument';
import { readFoldSequences } from '../document/foldSequenceFile';
import { createFoldEngineCalls } from '../engine/foldEngineCalls';
import { createFoldSession, type FoldSession } from '../session/foldSession';
import { inProcessFoldRuntime, settle } from '../session/foldSession.fixtures';
import { selectFoldCursorNode } from '../session/foldSessionState';
import { foldStepSentence, type FoldSentenceStep } from '../stepSentence';
import { operationBadge } from '../stepWords';
import { useFoldSequenceView, type FoldSequenceView } from './useFoldSequenceView';
import { clearFoldStateFrames } from './useFoldStateFrames';

let session: FoldSession;
vi.mock('../../store/workspaceStore/foldSession', async (original) => ({
  ...(await original<typeof import('../../store/workspaceStore/foldSession')>()),
  foldSession: () => session,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const WASM = resolve(
  process.cwd(),
  'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm'
);
const available = existsSync(WASM);
const t = i18n.t.bind(i18n);

let view: FoldSequenceView | null = null;
function Probe() {
  const shown = useFoldSequenceView();
  useEffect(() => {
    view = shown;
  });
  return null;
}

/** Wait for `ready` to hold, saying what was last seen when it never does. */
async function until<T>(
  ready: () => T | null | undefined | false,
  what: string,
  seen: () => unknown
): Promise<T> {
  // Inside the test's own 5 s, so a wait that never ends says what it saw.
  const end = Date.now() + 3_000;
  while (Date.now() < end) {
    const value = ready();
    if (value) return value;
    await act(async () => settle(2));
  }
  throw new Error(`timed out waiting for ${what}; saw ${JSON.stringify(seen())}`);
}

const wordsOf = (id: string): FoldSentenceStep | null => {
  const index = view?.entries.findIndex((entry) => entry.id === id) ?? -1;
  return index < 0 ? null : (view?.words[index] ?? null);
};
const sentenceOf = (words: FoldSentenceStep | null | undefined) =>
  words ? foldStepSentence(t, words) : null;

function open(document: FoldSequenceDocument, cursor: string) {
  act(() => {
    useWorkspaceStore
      .getState()
      .installFoldSequences(
        [{ document, readOnlyRaw: null }],
        withFoldCursor(initialFoldReaderState(document.id), document, cursor)
      );
  });
  return until(
    () =>
      session.store.getState().cursor === cursor &&
      selectFoldCursorNode(session.store.getState()).status === 'ok',
    `the replay to ${cursor}`,
    () => session.store.getState().cursor
  );
}

/** The fixture's sequence: the right half raised to 90°, then three branches from it. */
function raiseFlap(): FoldSequenceDocument {
  const project = parseNativeProjectFile(
    readFileSync(
      resolve(process.cwd(), '../../tests/fixtures/fold-examples/raise-flap-3d.osf'),
      'utf8'
    )
  );
  return readFoldSequences(project.workspace.foldSequences)[0]!.document;
}

const RAISED = 'fstep-raise-flap-3d-1';
const FOLDED_DOWN_FLAT = 'fstep-raise-flap-3d-3';

/** The standing half folded further, along its crease: from 90° to 135°. */
const FURTHER: FoldPlainOp = {
  kind: 'valley',
  line: { via: 'crease', at: [0.5, 0.5] },
  moving: [0.75, 0.5],
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
  angle: 135,
  on: [0.75, 0.5],
};

/**
 * The sheet turned over, then its right half raised to 90°: a Valley as the
 * folder sees the turned sheet, stored as a Mountain on the paper's front
 * (D4). The half left on the table shows its back at the state's default view.
 */
const TURNED_RAISED: FoldSequenceDocument = {
  formatVersion: 1,
  id: 'fold-turned-raised',
  title: '',
  paper: { shape: { kind: 'square' }, startSide: 'front' },
  steps: [
    { id: 'turn', parent: null, op: { kind: 'turn', axis: 'vertical' } },
    {
      id: 'raise',
      parent: 'turn',
      op: {
        kind: 'mountain',
        line: {
          via: 'free',
          through: [
            [0.5, 0],
            [0.5, 1],
          ],
        },
        moving: [0.75, 0.5],
        seed: { scope: 'all' },
        landing: { kind: 'outer' },
        angle: 90,
        on: [0.75, 0.5],
      },
    },
  ],
};

/**
 * The right half raised to 90°, then the model tipped toward the eye nearly
 * onto its edge by a 3D turn, then the half on the table's corner raised. A
 * state a 3D turn landed is seen straight on
 * (`implementation-plans/fold-3d-hold-still.md`, L28), where the table half
 * still shows its top; an eye raised to look over the flap, as a state's own
 * default view is, would see its underside (`foldImportUp.wasm.test.ts`).
 */
const TIPPED: FoldSequenceDocument = sequenceOf(
  [
    step('raise', null, {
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
      landing: { kind: 'outer' },
      angle: 90,
      on: [0.75, 0.5],
    }),
    step('tip', 'raise', { kind: 'rotate-3d', turn: { frontBack: 85, leftRight: 0, spin: 0 } }),
    step('corner', 'tip', {
      kind: 'valley',
      line: {
        via: 'free',
        through: [
          [0, 0.25],
          [0.25, 0],
        ],
      },
      moving: [0.05, 0.05],
      seed: { scope: 'all' },
      landing: { kind: 'outer' },
      angle: 90,
      on: [0.05, 0.05],
    }),
  ],
  undefined,
  'fold-tipped'
);

/** A corner of the half on the table raised, stored as a Mountain on the front of paper whose back is shown. */
const CORNER: FoldPlainOp = {
  kind: 'mountain',
  line: {
    via: 'free',
    through: [
      [0, 0.25],
      [0.25, 0],
    ],
  },
  moving: [0.05, 0.05],
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
  angle: 90,
  on: [0.05, 0.05],
};

let root: Root;

describe.skipIf(!available)('the words of a 3D step, through the sequence view (plan §4)', () => {
  beforeEach(async () => {
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
    clearFoldStateFrames();
    const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
    wasm.initSync({ module: readFileSync(WASM) });
    session = createFoldSession({
      document: foldSessionDocumentSource(useWorkspaceStore),
      runtime: inProcessFoldRuntime(
        () => createFoldEngineCalls(new wasm.FoldEngine()),
        wasm.fold_engine_version()
      ),
    });
    session.retain();
    await settle();
    view = null;
    root = createRoot(window.document.createElement('div'));
    act(() => root.render(<Probe />));
  });

  afterEach(() => {
    act(() => root.unmount());
    session.dispose();
  });

  it('says a fold that stands, folded flat, from the step’s own hinge report', async () => {
    await open(raiseFlap(), FOLDED_DOWN_FLAT);
    await until(
      () => sentenceOf(wordsOf(FOLDED_DOWN_FLAT)) === 'Fold the flap flat.',
      'the flap folded flat',
      () => sentenceOf(wordsOf(FOLDED_DOWN_FLAT))
    );
    expect(sentenceOf(wordsOf(RAISED))).toBe(
      'Valley fold along the line drawn, through all layers. Stop at 90°.'
    );
    expect(operationBadge(t, wordsOf(RAISED)!)).toBe('Valley 90°');
  });

  it('says the step a tool is folding on a fold that stands from its own hinge report', async () => {
    await open(raiseFlap(), RAISED);
    await act(async () => {
      await session.preview(FURTHER);
    });
    await until(
      () =>
        view?.pending?.status === 'landed' &&
        sentenceOf(view.pending.words) === 'Fold the flap to 135°.',
      'the preview folded further',
      () => [view?.pending?.status, sentenceOf(view?.pending?.words)]
    );
  });

  it('says a step on a 3D parent by the letter the parent’s picture shows, committed or folding', async () => {
    await open(TURNED_RAISED, 'raise');
    // Folding: the parent's sides reach the step a tool is folding.
    await act(async () => {
      await session.preview(CORNER);
    });
    await until(
      () =>
        view?.pending?.status === 'landed' &&
        view.pending.words.op === 'fold' &&
        view.pending.words.direction === 'valley',
      'the preview read as a Valley',
      () => [view?.pending?.status, view?.pending?.words]
    );
    expect(sentenceOf(view!.pending!.words)).toBe(
      'Valley fold along the line drawn, through all layers. Stop at 90°.'
    );

    // Committed: the strip's and the Step pane's words.
    let committed = '';
    await act(async () => {
      const outcome = await session.commitStep(CORNER);
      if (outcome.status !== 'committed') throw new Error(outcome.status);
      committed = outcome.stepId;
    });
    const words = await until(
      () => {
        const each = wordsOf(committed);
        return each?.op === 'fold' && each.direction === 'valley' ? each : null;
      },
      'the committed step read as a Valley',
      () => wordsOf(committed)
    );
    expect(operationBadge(t, words)).toBe('Valley 90°');
  });

  it('says the fold after a 3D turn by the letters its Diagram card reads, both straight on (L20, L28)', async () => {
    await open(TIPPED, 'corner');
    const words = await until(
      () => {
        const each = wordsOf('corner');
        return each?.op === 'fold' && each.direction ? each : null;
      },
      'the corner fold’s words',
      () => wordsOf('corner')
    );
    // The Diagram's card of the state the fold is made on, as Send to Diagram draws it: straight on.
    const card = await readFoldStepCapture(
      session,
      { sequence: TIPPED.id, step: 'corner', moment: 'before' },
      t
    );
    if (card.status !== 'ready') throw new Error(card.status);
    expect(card.input.home).toBe('top');
    // Straight on the table half shows its top, so the Valley stored on its front reads as a Valley.
    expect(card.input.sentence).toMatch(/^Valley fold/);
    expect(words.direction).toBe('valley');
    expect(sentenceOf(words)).toMatch(/^Valley fold/);
  });
});
