import { vi } from 'vitest';
import {
  DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
  emptyOristudioCpSelection,
} from '../lib/creasePatternViewport';
import type { CpEditorController, CpEditorState, CpEditorVerbs } from './cpEditorController';

export interface FakeCpEditor extends CpEditorController {
  setState(patch: Partial<CpEditorState>): void;
}

/** A controller over a state the test sets, whose verbs only record that they were called. */
export function fakeCpEditor(initial: Partial<CpEditorState> = {}): FakeCpEditor {
  let state: CpEditorState = {
    document: null,
    selection: emptyOristudioCpSelection(),
    viewOptions: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
    checkResult: null,
    suppressionRules: [],
    activeFinding: null,
    camera: null,
    loadId: 1,
    error: null,
    ...initial,
  };
  const listeners = new Set<() => void>();
  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setState: (patch) => {
      state = { ...state, ...patch };
      for (const listener of [...listeners]) listener();
    },
    runCommand: vi.fn<CpEditorVerbs['runCommand']>(async () => true),
    setGridSize: vi.fn<CpEditorVerbs['setGridSize']>(async () => true),
    changeGrid: vi.fn<CpEditorVerbs['changeGrid']>(async () => true),
    previewCommand: vi.fn<CpEditorVerbs['previewCommand']>(async () => null),
    toggleLine: vi.fn(),
    togglePoint: vi.fn(),
    toggleCircle: vi.fn(),
    unselectLine: vi.fn(),
    setSelection: vi.fn(),
    clearSelection: vi.fn(),
    transformSelection: vi.fn<CpEditorVerbs['transformSelection']>(async () => true),
    insertLines: vi.fn<CpEditorVerbs['insertLines']>(async () => true),
    setViewOption: vi.fn() as CpEditorVerbs['setViewOption'],
    setActiveFinding: vi.fn(),
    setCamera: vi.fn(),
  };
}
