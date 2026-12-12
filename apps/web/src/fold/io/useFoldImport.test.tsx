/**
 * Import CP's flow for its dialog's lifetime (`useFoldImportFlow`): let go
 * with a choice in hand — the Layer order dialog's or the chooser's, as the
 * browser's Back unmounts Import CP — it closes Import CP too, so Forward
 * finds it closed rather than importing the file again (row H10's review).
 * And the app's flow sends the held face event for a face the Layer order
 * dialog's pin picked, and runs a pattern's insert part way as every insert
 * is run, asking in the insert's own dialog. The flow is stood in for: this
 * is the hook's part.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoreApi } from 'zustand/vanilla';
import type {
  FoldImportFlow,
  FoldImportFlowOptions,
  FoldImportFlowState,
  FoldImportRequest,
} from './foldImportFlow';

const made = vi.hoisted(() => ({
  flows: [] as { store: StoreApi<FoldImportFlowState>; dispose: () => void }[],
  options: [] as FoldImportFlowOptions[],
}));
const tracked = vi.hoisted(() => ({ held: [] as unknown[] }));

vi.mock('./foldImportFlow', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./foldImportFlow')>();
  const { createStore: create } = await import('zustand/vanilla');
  return {
    ...actual,
    createFoldImportFlow: (options: FoldImportFlowOptions) => {
      const flow = {
        store: create<FoldImportFlowState>(() => ({ phase: 'idle' })),
        open: vi.fn(async () => {}),
        dispose: vi.fn(),
      };
      made.flows.push(flow);
      made.options.push(options);
      return flow as unknown as FoldImportFlow;
    },
  };
});
/** The app's session, as far as a test asks it: nothing, unless a test hands one over. */
const app = vi.hoisted(() => ({ session: {} as unknown }));
vi.mock('../../store/workspaceStore/foldSession', () => ({ foldSession: () => app.session }));
vi.mock('../../analytics/trackHeldFace', () => ({
  trackHeldFaceChanged: (properties: unknown) => tracked.held.push(properties),
}));

import { createStore } from 'zustand/vanilla';
import { foldInsertAsks } from '../insert/foldInsertAsker';
import type { FoldLandedStep } from '../session/foldSession';
import type { FoldInsertOutcome } from '../session/foldSessionInsert';
import { useFoldImportUiStore } from './foldImportUiStore';
import { createAppFoldImportFlow, useFoldImportFlow } from './useFoldImport';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FILE: FoldImportRequest = {
  kind: 'file',
  name: 'kabuto.fold',
  source: { format: 'fold', text: '{}' },
};

function Harness({ request }: { request: FoldImportRequest | null }) {
  useFoldImportFlow(request);
  return null;
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  made.flows = [];
  made.options = [];
  tracked.held = [];
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  host.remove();
  act(() => useFoldImportUiStore.getState().close());
});

function lastFlow() {
  const flow = made.flows.at(-1);
  if (!flow) throw new Error('no flow made');
  return flow;
}

describe('useFoldImportFlow', () => {
  it.each(['ordering', 'choosing'] as const)('closes Import CP when let go while %s', (phase) => {
    act(() => useFoldImportUiStore.getState().open(FILE));
    act(() => root.render(<Harness request={FILE} />));
    const flow = lastFlow();
    const state =
      phase === 'ordering'
        ? { phase, request: FILE }
        : ({
            phase,
            request: FILE,
            opened: {},
            choice: [0],
            previews: new Map(),
            committing: false,
            confirmed: [false],
            component: 0,
          } as never);
    act(() => flow.store.setState(state, true));
    act(() => root.unmount());
    expect(flow.dispose).toHaveBeenCalledOnce();
    expect(useFoldImportUiStore.getState().opening).toBeNull();
  });

  it('leaves Import CP open when let go with nothing in hand', () => {
    act(() => useFoldImportUiStore.getState().open(FILE));
    act(() => root.render(<Harness request={FILE} />));
    act(() => root.unmount());
    expect(lastFlow().dispose).toHaveBeenCalledOnce();
    expect(useFoldImportUiStore.getState().opening).not.toBeNull();
  });
});

describe('createAppFoldImportFlow', () => {
  it('runs a pattern’s insert part way as every insert is run, asking in the insert’s own dialog (fold-insert-step D8)', async () => {
    const asked: unknown[] = [];
    const insertLanded = vi.fn(async (): Promise<FoldInsertOutcome> => {
      asked.push(foldInsertAsks());
      return { status: 'cancelled', by: 'user', during: 'failed' };
    });
    app.session = {
      store: createStore(() => ({ insert: { status: 'idle' }, cursor: 'a' })),
      cancelInsert: vi.fn(() => false),
      insertLanded,
    };
    try {
      createAppFoldImportFlow();
      const landed = { op: { kind: 'cp-jump' } } as unknown as FoldLandedStep;
      await expect(made.options.at(-1)?.insertLanded?.(landed)).resolves.toMatchObject({
        status: 'cancelled',
      });
      expect(insertLanded).toHaveBeenCalledExactlyOnceWith(landed);
      expect(asked).toEqual(['dialog']);
      // Let go as it ended.
      expect(foldInsertAsks()).toBeNull();
    } finally {
      app.session = {};
    }
  });

  it('counts a face the Layer order dialog’s pin held as a held face changed from Fold’s import', () => {
    createAppFoldImportFlow();
    const options = made.options.at(-1);
    options?.onHeldFaceChanged?.(true);
    options?.onHeldFaceChanged?.(false);
    expect(tracked.held).toEqual([
      { via: 'dialog_fold_import', side_changed: true },
      { via: 'dialog_fold_import', side_changed: false },
    ]);
  });
});
