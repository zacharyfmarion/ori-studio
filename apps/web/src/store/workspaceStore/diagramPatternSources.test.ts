/** What the Diagram hears from Edit, and is told of its pattern, through the one module that reads it. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  endOpenCanvasSessions,
  resetCanvasSessionEndersForTests,
} from '../../cp-workspace/canvasObjects/canvasSessions';
import type { HeldSpotEntry } from '../../cp-workspace/held/heldSpots';
import { editPatternDocument, editPatternOpen } from '../../diagram/capture/useEditPattern';
import type { OristudioCpDocumentState } from '../../engine/oristudioCpTypes';
import { createStarterOristudioCpDocument } from '../../lib/oristudioCpStarterDocument';
import { useWorkspaceStore } from '../workspaceStore';
import { editLinkContextNow, watchEditPattern } from './diagramPatternSources';

const engines = vi.hoisted(() => ({ listeners: new Set<(loss: { engine: string }) => void>() }));
vi.mock('../../engines/engineHost', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../engines/engineHost')>()),
  onEngineLost: (listener: (loss: { engine: string }) => void) => {
    engines.listeners.add(listener);
    return () => engines.listeners.delete(listener);
  },
}));
const lose = (engine: string) => {
  for (const listener of [...engines.listeners]) listener({ engine });
};

const state = () => useWorkspaceStore.getState();
const document = createStarterOristudioCpDocument();
const EDIT = { handle: 1, document, geometry: null } as unknown as OristudioCpDocumentState;

beforeEach(() => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  resetCanvasSessionEndersForTests();
  engines.listeners.clear();
});

describe('watching Edit’s pattern', () => {
  it('tells an undo, another pattern and a lost engine apart, until it is let go', () => {
    const heard: string[] = [];
    const unwatch = watchEditPattern({
      historyMoved: () => heard.push('history'),
      documentReplaced: () => heard.push('replaced'),
      engineLost: () => heard.push('engine'),
    });
    endOpenCanvasSessions('history');
    endOpenCanvasSessions('document-replaced');
    lose('oristudio-bp');
    lose('oristudio-cp');
    expect(heard).toEqual(['history', 'replaced', 'engine']);

    unwatch();
    endOpenCanvasSessions('history');
    lose('oristudio-cp');
    expect(heard).toHaveLength(3);
  });
});

describe('Edit’s pattern as it stands', () => {
  it('is its document and the spots picked on its sheets', () => {
    const spots: readonly HeldSpotEntry[] = [{ sheet: { x: 0, y: 0 } } as unknown as HeldSpotEntry];
    useWorkspaceStore.setState({ oristudioCpDocument: EDIT, oristudioCpHeldSpots: [...spots] });
    const now = editLinkContextNow({ get: state });
    expect(now.document).toBe(document);
    expect(now.heldSpots).toEqual(spots);
    expect(editPatternDocument(state())).toBe(document);
    expect(editPatternOpen(state())).toBe(true);
  });

  it('is no document and no sheets with none open', () => {
    useWorkspaceStore.setState({ oristudioCpDocument: null });
    expect(editLinkContextNow({ get: state })).toMatchObject({ document: null, sheets: null });
    expect(editPatternDocument(state())).toBeNull();
    expect(editPatternOpen(state())).toBe(false);
  });
});
