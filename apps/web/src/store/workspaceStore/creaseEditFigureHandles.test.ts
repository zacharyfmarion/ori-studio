import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpDocumentState,
  OristudioCpFoldedFigureEntry,
} from '../../engine/oristudioCpTypes';

/**
 * A folded figure beside an edit of the creases: the edit's undo entry refers to
 * the figure too, so it holds the figure's handle as well as the live list does.
 * The kernel is stood in for: what an edit does to the creases is not looked at.
 */
vi.mock('./oristudioCpRuntime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./oristudioCpRuntime')>()),
  freeOristudioCpFoldedFigure: async () => {},
  executeOristudioCpCommand: async () => cpState(),
  executeOristudioCpSelectionCommand: async () => ({ before: NO_LINES, after: NO_LINES, result }),
  setOristudioCpSelectedLines: async () => NO_LINES,
  insertOristudioCpLineSegments: async () => cpState(),
  restoreOristudioCpDocumentInPlace: async (document: OristudioCpDocumentSnapshot) => ({
    ...cpState(),
    document,
  }),
  isCurrentOristudioCpDocumentState: () => true,
}));

import { useWorkspaceStore } from './store';
import { cancelOristudioCamvRefresh } from './slices/projectSlice';
import { createStarterOristudioCpDocument } from '../../lib/oristudioCpStarterDocument';
import {
  foldedFigureHandleRefCount,
  releaseFoldedFigureHandle,
  resetFoldedFigureHandles,
  retainFoldedFigureHandle,
} from '../../cp-workspace/folded/foldedFigureHandles';

const HANDLE = 7;
const NO_LINES = { ids: new Uint32Array(0), values: new Int32Array(0) };
const result = null;
const figure = { id: 'figure', handle: HANDLE, status: 'ready' } as OristudioCpFoldedFigureEntry;

function cpState(): OristudioCpDocumentState {
  return {
    handle: 4,
    loadSerial: 1,
    document: createStarterOristudioCpDocument(),
    geometry: null,
    source: { format: 'cp', filename: 'Untitled.cp', path: null },
    operationDescriptors: [],
    lastCommandResult: null,
  } as unknown as OristudioCpDocumentState;
}

const state = () => useWorkspaceStore.getState();
const SEGMENT = createStarterOristudioCpDocument().crease_pattern.line_segments[0]!;

beforeEach(async () => {
  await resetFoldedFigureHandles();
  retainFoldedFigureHandle(HANDLE);
  useWorkspaceStore.setState({
    activePanelId: 'crease-pattern',
    oristudioCpDocument: cpState(),
    oristudioCpFoldedFigures: [figure],
    oristudioCpHistoryPast: [],
    oristudioCpHistoryFuture: [],
  });
});

afterEach(() => cancelOristudioCamvRefresh());

describe('a folded figure’s handle beside an edit of the creases', () => {
  it.each([
    ['a command', () => state().executeOristudioCpCommand('CreaseMakeMountain', { line_ids: [1] })],
    ['a selection', () => state().executeOristudioCpCommand('CreaseSelect', {})],
    ['a paste', () => state().insertOristudioCpLineSegments([SEGMENT])],
    ['a grid change', () => state().updateOristudioCpGrid({ grid_size: 13 })],
  ])(
    'is held by the undo entry of %s, and goes back to the canvas with it',
    async (_name, edit) => {
      expect(await edit()).toBe(true);
      expect(state().oristudioCpHistoryPast).toHaveLength(1);
      expect(foldedFigureHandleRefCount(HANDLE)).toBe(2);

      // The figure goes from the canvas: its fold stays for the undo.
      useWorkspaceStore.setState({ oristudioCpFoldedFigures: [] });
      releaseFoldedFigureHandle(HANDLE);
      expect(foldedFigureHandleRefCount(HANDLE)).toBe(1);

      await state().undo();
      expect(state().oristudioCpFoldedFigures.map((entry) => entry.handle)).toEqual([HANDLE]);
      expect(foldedFigureHandleRefCount(HANDLE)).toBe(1);
    }
  );
});
