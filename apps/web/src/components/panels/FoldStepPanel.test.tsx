import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const menu = vi.hoisted(() => ({ handleMenuAction: vi.fn() }));
vi.mock('../../commands/menuActions', () => ({ handleMenuAction: menu.handleMenuAction }));

/** The app's session is the worker-bound one; these tests hand the pane one over a fake engine. */
const app = vi.hoisted(() => ({
  session: null as import('../../fold/session/foldSession').FoldSession | null,
}));
vi.mock('../../store/workspaceStore/foldSession', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../store/workspaceStore/foldSession')>()),
  foldSession: () => {
    if (!app.session) throw new Error('no session');
    return app.session;
  },
}));

import { valleyAt } from '../../fold/document/foldSequence.fixtures';
import type { FoldEngineCalls } from '../../fold/engine/foldEngineCalls';
import { diagonalHalfScene, squareScene } from '../../fold/sequence/foldScene.fixtures';
import { clearFoldStateFrames } from '../../fold/sequence/useFoldStateFrames';
import { createFoldSession } from '../../fold/session/foldSession';
import {
  fakeFoldEngine,
  inProcessFoldRuntime,
  settle,
} from '../../fold/session/foldSession.fixtures';
import { foldTools } from '../../fold/tools/foldToolState';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { foldSessionDocumentSource } from '../../store/workspaceStore/foldSession';
import { TooltipProvider } from '../ui/Tooltip';
import { FoldStepPanel } from './FoldStepPanel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const monitoring = vi.hoisted(() => ({ reportError: vi.fn() }));
vi.mock('../../monitoring', () => ({ reportError: monitoring.reportError }));

const ONE_VALLEY: ReturnType<FoldEngineCalls['stepSummary']> = {
  status: 'ok',
  summary: {
    counts: { mountain: 0, valley: 1, flat: 0 },
    diff: { added: [4], reversed: [], unfolded: [], refolded: [] },
    layers: 1,
  },
};

/** What the fake engine says of a step; a test may replace it. */
let stepSummary: FoldEngineCalls['stepSummary'] = () => ONE_VALLEY;

/** The fake engine, with a scene and a step summary: every step folds the square in half along its diagonal. */
function engine(): FoldEngineCalls {
  const fake = fakeFoldEngine({ refuse: (op) => (op.kind === 'mountain' ? 'layer_order' : null) });
  return {
    ...fake,
    scene: (state) => (fake.trail(state)?.length === 1 ? squareScene() : diagonalHalfScene()),
    stepSummary: (state) => stepSummary(state),
  };
}

let host: HTMLDivElement;
let root: Root;

beforeEach(async () => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  menu.handleMenuAction.mockClear();
  monitoring.reportError.mockClear();
  stepSummary = () => ONE_VALLEY;
  clearFoldStateFrames();
  app.session = createFoldSession({
    document: foldSessionDocumentSource(useWorkspaceStore),
    runtime: inProcessFoldRuntime(engine),
  });
  app.session.retain();
  await settle();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <TooltipProvider>
        <FoldStepPanel />
      </TooltipProvider>
    )
  );
  await act(async () => settle());
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  app.session?.dispose();
  app.session = null;
});

const rows = () =>
  Object.fromEntries(
    [...host.querySelectorAll('[data-field-row]')].map((row) => [
      row.querySelector('[data-field-label]')?.textContent ?? '',
      row.querySelector('[data-field-value]')?.textContent ?? '',
    ])
  );

describe('the Fold Step pane', () => {
  it('shows the flat sheet, then the step on screen with the engine’s summary of it', async () => {
    expect(host.querySelector('h3')?.textContent).toBe('Flat sheet');

    await act(async () => {
      await app.session!.commitStep(valleyAt(0.5));
      await settle();
    });
    expect(host.querySelector('h3')?.textContent).toBe('Step 1');
    expect(host.textContent).toContain('Valley fold along the line drawn, through all layers.');
    expect(rows()).toMatchObject({
      Operation: 'Valley fold',
      Layers: '1',
      Changes: 'Adds 1 crease (0 M, 1 V)',
      Valley: '1',
    });
  });

  it('shows none of a step’s note, which the sequence keeps', async () => {
    const steps = [{ id: 'fstep-1', parent: null, op: valleyAt(0.5), note: 'Book fold.' }];
    useWorkspaceStore.getState().installFoldSequences(
      [
        {
          document: {
            formatVersion: 1,
            id: 'fold-noted',
            title: '',
            paper: { shape: { kind: 'square' }, startSide: 'front' },
            steps,
          },
          readOnlyRaw: null,
        },
      ],
      { v: 1, sequenceId: 'fold-noted', cursor: 'fstep-1', activeChild: {} }
    );
    await act(async () => settle());
    expect(rows()).toMatchObject({ Operation: 'Valley fold' });
    expect(host.textContent).not.toContain('Book fold.');
    expect(host.querySelector('textarea')).toBeNull();
    expect(useWorkspaceStore.getState().foldSequences[0]?.document.steps).toBe(steps);
  });

  it('says where folding away from the tip goes: a precrease in before the next step, any other fold on a branch', async () => {
    await act(async () => {
      await app.session!.commitStep(valleyAt(0.5));
      await app.session!.commitStep(valleyAt(0.25));
      await settle();
      useWorkspaceStore
        .getState()
        .moveFoldCursor(useWorkspaceStore.getState().foldSequences[0]!.document.steps[0]!.id);
      await settle();
    });
    expect(host.textContent).toContain(
      'You are at step 1 of 2: a precrease here goes in before step 2. Any other fold starts a new branch.'
    );

    await act(async () => {
      await app.session!.preview({ ...valleyAt(0.75), kind: 'precrease', direction: 'valley' });
      await settle();
    });
    expect(host.textContent).toContain(
      'You are at step 1 of 2: this crease goes in as step 2, and the step after it folds again on top of it.'
    );

    await act(async () => {
      await app.session!.preview(valleyAt(0.75));
      await settle();
    });
    expect(host.textContent).toContain(
      'You are at step 1 of 2: folding here starts a new branch. Step 2 stays on the branch it is on.'
    );
  });

  it('says a new branch with New branch chosen and nothing being folded, as every fold there then does', async () => {
    await act(async () => {
      await app.session!.commitStep(valleyAt(0.5));
      await app.session!.commitStep(valleyAt(0.25));
      await settle();
      useWorkspaceStore
        .getState()
        .moveFoldCursor(useWorkspaceStore.getState().foldSequences[0]!.document.steps[0]!.id);
      await settle();
    });
    try {
      act(() => foldTools().setInsertPlacement('branch'));
      expect(host.textContent).toContain(
        'You are at step 1 of 2: folding here starts a new branch. Step 2 stays on the branch it is on.'
      );
      expect(host.textContent).not.toContain('a precrease here goes in');
    } finally {
      // The choice is the session's, kept from test to test: put it back.
      act(() => foldTools().setInsertPlacement('insert'));
    }
  });

  it('shows the fold a tool is making, and what committing it would change', async () => {
    await act(async () => {
      await app.session!.preview(valleyAt(0.5));
      await settle();
    });
    const pending = [...host.querySelectorAll('[role="group"]')].find(
      (group) => group.getAttribute('aria-label') === 'Pending fold'
    );
    expect(pending?.textContent).toContain('Valley fold along the line drawn, through all layers.');
    expect(pending?.textContent).toContain('Adds 1 crease (0 M, 1 V)');

    await act(async () => {
      await app.session!.preview({ ...valleyAt(0.5), kind: 'mountain' });
      await settle();
    });
    expect(host.textContent).toContain(
      'Resolve the issue in the tool window to see the creases it makes.'
    );
  });

  it('says what an import is: where it came from and the pattern it brings, with no change to list', async () => {
    stepSummary = () => ({
      status: 'ok',
      summary: {
        counts: { mountain: 2, valley: 3, flat: 1 },
        diff: { added: [], reversed: [], unfolded: [], refolded: [] },
        layers: null,
      },
    });
    const jump = { kind: 'cp-jump', cpJson: '{}', orderJson: '{}', origin: 'sample' } as const;
    useWorkspaceStore.getState().installFoldSequences(
      [
        {
          document: {
            formatVersion: 1,
            id: 'fold-import',
            title: '',
            paper: { shape: { kind: 'square' }, startSide: 'front' },
            steps: [{ id: 'fstep-cp', parent: null, op: jump }],
          },
          readOnlyRaw: null,
        },
      ],
      { v: 1, sequenceId: 'fold-import', cursor: 'fstep-cp', activeChild: {} }
    );
    await act(async () => settle());

    expect(host.textContent).toContain('Imported crease pattern');
    expect(rows()).toMatchObject({ Source: 'Sample', Mountain: '2', Valley: '3' });
    // Not "Changes no creases": an import replaces the pattern rather than changing it.
    expect(rows()).not.toHaveProperty('Changes');
    expect(rows()).not.toHaveProperty('Layers');
  });

  it('shows a step whose parent is no longer held without its summary, and reports nothing', async () => {
    stepSummary = () => {
      throw {
        code: 'parent_released',
        message: 'state 3 was folded from state 2, which has been released',
      };
    };
    await act(async () => {
      await app.session!.commitStep(valleyAt(0.5));
      await settle();
    });
    expect(host.querySelector('h3')?.textContent).toBe('Step 1');
    expect(rows()).toMatchObject({ Operation: 'Valley fold' });
    expect(rows()).not.toHaveProperty('Changes');
    expect(monitoring.reportError).not.toHaveBeenCalled();
  });

  it('offers a broken step its Delete, through the verb every surface runs', async () => {
    useWorkspaceStore.getState().installFoldSequences(
      [
        {
          document: {
            formatVersion: 1,
            id: 'fold-broken',
            title: '',
            paper: { shape: { kind: 'square' }, startSide: 'front' },
            steps: [{ id: 'fstep-m', parent: null, op: { ...valleyAt(0.5), kind: 'mountain' } }],
          },
          readOnlyRaw: null,
        },
      ],
      { v: 1, sequenceId: 'fold-broken', cursor: 'fstep-m', activeChild: {} }
    );
    await act(async () => settle());
    const notice = host.querySelector('[data-tone="warning"]');
    expect(notice?.textContent).toContain('This step no longer folds');
    act(() => notice?.querySelector('button')?.click());
    expect(menu.handleMenuAction).toHaveBeenCalledWith('fold.delete-step');
  });
});

describe('the Step pane’s links to other steps, while an insert is under way', () => {
  /** A sequence of `steps` with the reader on `cursor`, replayed. */
  async function install(
    steps: { id: string; parent: string | null; op: unknown }[],
    cursor: string
  ) {
    useWorkspaceStore.getState().installFoldSequences(
      [
        {
          document: {
            formatVersion: 1,
            id: 'fold-links',
            title: '',
            paper: { shape: { kind: 'square' }, startSide: 'front' },
            steps: steps as never,
          },
          readOnlyRaw: null,
        },
      ],
      { v: 1, sequenceId: 'fold-links', cursor, activeChild: {} }
    );
    await act(async () => settle());
  }
  const link = (name: string | RegExp) =>
    [...host.querySelectorAll('button')].find((button) =>
      typeof name === 'string' ? button.textContent === name : name.test(button.textContent ?? '')
    );
  const cursor = () => useWorkspaceStore.getState().foldReader?.cursor;

  afterEach(() => {
    useWorkspaceStore.getState().setFoldInsertBusy(false);
  });

  it('keeps the reader on a Repeat step when Go to source steps is pressed, and goes once it ends', async () => {
    await install(
      [
        { id: 'a', parent: null, op: valleyAt(0.5) },
        {
          id: 'r',
          parent: 'a',
          op: {
            kind: 'repeat',
            source: { first: 'a', last: 'a', revision: 'fh1:original' },
            axis: { n: [1, 0], d: 0.5 },
            parentState: 'fs1:parent',
            steps: [{ op: valleyAt(0.2), sourceStep: 'a', expect: 'fs1:after' }],
          },
        },
      ],
      'r'
    );
    expect(link('Go to source steps')?.disabled).toBe(false);

    act(() => useWorkspaceStore.getState().setFoldInsertBusy(true));
    act(() => link('Go to source steps')?.click());
    expect(cursor()).toBe('r');

    act(() => useWorkspaceStore.getState().setFoldInsertBusy(false));
    act(() => link('Go to source steps')?.click());
    expect(cursor()).toBe('a');
  });

  it('keeps the reader on an Unfold to step step when its target is pressed, and goes once it ends', async () => {
    await install(
      [
        { id: 'a', parent: null, op: valleyAt(0.5) },
        { id: 'b', parent: 'a', op: valleyAt(0.25) },
        {
          id: 'u',
          parent: 'b',
          op: {
            kind: 'unfold-to',
            target: 'a',
            source: { path: 'fh1:old', state: 'fs1:0', targetState: 'fs1:0' },
          },
        },
      ],
      'u'
    );
    expect(link(/^View target: /)?.disabled).toBe(false);

    act(() => useWorkspaceStore.getState().setFoldInsertBusy(true));
    act(() => link(/^View target: /)?.click());
    expect(cursor()).toBe('u');

    act(() => useWorkspaceStore.getState().setFoldInsertBusy(false));
    act(() => link(/^View target: /)?.click());
    expect(cursor()).toBe('a');
  });
});
