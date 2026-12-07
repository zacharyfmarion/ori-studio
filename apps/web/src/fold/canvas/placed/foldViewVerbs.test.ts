import type { TFunction } from 'i18next';
import { describe, expect, it, vi } from 'vitest';
import { runFoldCanvasShortcut } from '../useFoldCanvasShortcuts';
import { registerFoldCanvasVerbs } from '../foldCanvasCommands';
import {
  foldViewActions,
  foldViewVerbs,
  registerFoldViewVerbs,
  type FoldViewVerbs,
} from './foldViewVerbs';

const t = ((_key: string, fallback: string) => fallback) as unknown as TFunction;

function views(): FoldViewVerbs & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    frontView: () => (calls.push('front'), true),
    resetView: () => (calls.push('reset'), true),
    facePaper: () => (calls.push('face'), true),
  };
}

describe('the 3D view verbs', () => {
  it('are registered while a 3D state is drawn, and taken back', () => {
    const verbs = views();
    const off = registerFoldViewVerbs(verbs);
    expect(foldViewVerbs()).toBe(verbs);
    off();
    expect(foldViewVerbs()).toBeNull();
  });

  it('are the ⋯ menu’s rows, in order: Front view, Reset view, Face this paper, Home’s id kept', () => {
    const verbs = views();
    const actions = foldViewActions(t, verbs);
    expect(actions.map((action) => [action.id, action.label])).toEqual([
      ['top-view', 'Front view'],
      ['reset-view', 'Reset view'],
      ['face-paper', 'Face this paper'],
    ]);
    for (const action of actions) action.run();
    expect(verbs.calls).toEqual(['front', 'reset', 'face']);
  });
});

describe('the 3D view keys, through the shortcut registry', () => {
  it('run the verbs while a 3D state is on screen, and fall through on a flat one', () => {
    // The canvas's own verbs are what the key runner needs to be mounted at all.
    const offCanvas = registerFoldCanvasVerbs({} as Parameters<typeof registerFoldCanvasVerbs>[0]);
    expect(runFoldCanvasShortcut('fold.topView', null)).toBe(false);
    expect(runFoldCanvasShortcut('fold.resetView', null)).toBe(false);
    expect(runFoldCanvasShortcut('fold.facePaper', null)).toBe(false);
    const verbs = views();
    const off = registerFoldViewVerbs(verbs);
    expect(runFoldCanvasShortcut('fold.topView', null)).toBe(true);
    expect(runFoldCanvasShortcut('fold.resetView', null)).toBe(true);
    expect(runFoldCanvasShortcut('fold.facePaper', null)).toBe(true);
    expect(verbs.calls).toEqual(['front', 'reset', 'face']);
    // A verb with nothing under the pointer declines, and the key falls through.
    const declining = { ...views(), facePaper: vi.fn(() => false) };
    off();
    const offDeclining = registerFoldViewVerbs(declining);
    expect(runFoldCanvasShortcut('fold.facePaper', null)).toBe(false);
    offDeclining();
    offCanvas();
  });
});
