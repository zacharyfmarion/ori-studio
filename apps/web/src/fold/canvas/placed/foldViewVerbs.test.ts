import type { TFunction } from 'i18next';
import { describe, expect, it, vi } from 'vitest';
import { runFoldCanvasShortcut } from '../useFoldCanvasShortcuts';
import { registerFoldCanvasVerbs } from '../foldCanvasCommands';
import {
  foldViewActions,
  foldViewVerbs,
  registerFoldViewVerbs,
  type FoldResetViewTo,
  type FoldViewVerbs,
} from './foldViewVerbs';

const t = ((_key: string, fallback: string) => fallback) as unknown as TFunction;

function views(resetsTo: FoldResetViewTo = 'flap'): FoldViewVerbs & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    topView: () => (calls.push('top'), true),
    resetView: () => (calls.push('reset'), true),
    resetsTo,
    facePaper: (at) => (calls.push(`face at the ${at}`), true),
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
    // Picked with the pointer on the menu: Face this paper's row faces the paper in the middle of the view.
    expect(verbs.calls).toEqual(['top', 'reset', 'face at the middle']);
  });

  it('title Reset view by where it goes: toward the raised flap, the turned model from the front, or straight down (L28, D9)', () => {
    const title = (resetsTo: FoldResetViewTo) =>
      foldViewActions(t, views(resetsTo)).find((action) => action.id === 'reset-view')!.title;
    expect(title('flap')).toBe('Tilt back to the step’s own view, toward its newest raised flap');
    expect(title('turn')).toBe(
      'Tilt back to the turned model’s own view, from the front and above'
    );
    expect(title('top')).toBe('Tilt back to the step’s own view, straight down at the model');
  });

  it('title Face this paper by the paper its row faces: the one in the middle of the view', () => {
    const row = foldViewActions(t, views()).find((action) => action.id === 'face-paper')!;
    expect(row.title).toBe('Turn to look straight at the paper in the middle of the view');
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
    // The key is pressed with the pointer on the picture: the paper under it.
    expect(verbs.calls).toEqual(['top', 'reset', 'face at the pointer']);
    // A verb with nothing under the pointer declines, and the key falls through.
    const declining = { ...views(), facePaper: vi.fn(() => false) };
    off();
    const offDeclining = registerFoldViewVerbs(declining);
    expect(runFoldCanvasShortcut('fold.facePaper', null)).toBe(false);
    offDeclining();
    offCanvas();
  });
});
