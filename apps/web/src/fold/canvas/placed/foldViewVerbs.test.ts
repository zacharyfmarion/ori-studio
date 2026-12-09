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

function views(resetsToTurnView = false): FoldViewVerbs & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    topView: () => (calls.push('top'), true),
    resetView: () => (calls.push('reset'), true),
    resetsToTurnView,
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

  it('are the ⋯ menu’s rows, in order: Top view, Reset view, Face this paper', () => {
    const verbs = views();
    const actions = foldViewActions(t, verbs);
    expect(actions.map((action) => [action.id, action.label])).toEqual([
      ['top-view', 'Top view'],
      ['reset-view', 'Reset view'],
      ['face-paper', 'Face this paper'],
    ]);
    for (const action of actions) action.run();
    expect(verbs.calls).toEqual(['top', 'reset', 'face']);
  });

  it('title Reset view by where it goes: the step’s own view, or the turned model’s from the front (L28)', () => {
    const title = (resetsToTurnView: boolean) =>
      foldViewActions(t, views(resetsToTurnView)).find((action) => action.id === 'reset-view')!
        .title;
    expect(title(false)).toBe('Tilt back to the step’s own view, toward its newest raised flap');
    expect(title(true)).toBe('Tilt back to the turned model’s own view, from the front and above');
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
    expect(verbs.calls).toEqual(['top', 'reset', 'face']);
    // A verb with nothing under the pointer declines, and the key falls through.
    const declining = { ...views(), facePaper: vi.fn(() => false) };
    off();
    const offDeclining = registerFoldViewVerbs(declining);
    expect(runFoldCanvasShortcut('fold.facePaper', null)).toBe(false);
    offDeclining();
    offCanvas();
  });
});
