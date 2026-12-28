// @vitest-environment jsdom
import type { TFunction } from 'i18next';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { shortcutActionLabel } from '../i18n/shortcutLabels';
import { cpCommandByOperation } from '../lib/oristudioCpCommands';
import { cpActionByOperation } from '../lib/oristudioCpActions';
import { cpInputModel } from '../cp-workspace/tools/inputModelRegistry';
import { handleShortcutRuntimeKeyDown, registerCpActionShortcutExecutor } from './shortcutRuntime';
import {
  getDefaultShortcutChords,
  getResolvedShortcuts,
  getShortcutDefinition,
  isShortcutBindable,
  ROUTED_CP_SHORTCUT_ACTIONS,
  shortcutIdForOrieditaAction,
} from './shortcuts';

/**
 * Hold still as a command (`implementation-plans/hold-still-face.md`, D3):
 * upstream's Change standard face (`ChangeStandardFace`), ready, named for
 * what it does, hidden from every tool surface, and routed — its chord arms
 * the selected flat figure's pick (`handleCpShortcutAction` →
 * `held/heldFacePick.ts` `holdStillSelectedFigure`) rather than a tool.
 */

const ID = 'cp.action.change-standard-face';
const english = ((_key: string, fallback: string) => fallback) as unknown as TFunction;

const disposers: Array<() => void> = [];
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
});

describe('the Hold still command', () => {
  it('is ready, named Hold still, and on no tool surface', () => {
    expect(cpCommandByOperation('ChangeStandardFace')).toMatchObject({
      label: 'Hold still',
      uiStatus: 'ready',
      placement: 'hidden-ui-only',
      icon: 'pin',
    });
    expect(cpActionByOperation('ChangeStandardFace')?.id).toBe(ID);
    // No input model to arm on the canvas: the pick takes the canvas's clicks itself.
    expect(cpInputModel('ChangeStandardFace')).toEqual({ model: 'bespoke' });
  });

  it('ships no chord, as upstream binds none, and may be bound, in Settings or from an Oriedita import', () => {
    expect(getDefaultShortcutChords(ID, 'ori-studio')).toEqual([]);
    expect(getDefaultShortcutChords(ID, 'oriedita')).toEqual([]);
    expect(ROUTED_CP_SHORTCUT_ACTIONS.has(ID)).toBe(true);
    expect(isShortcutBindable(ID)).toBe(true);
    expect(shortcutIdForOrieditaAction('koteimen_siteiAction')).toBe(ID);
    const chord = { alt: true, key: 'h' };
    expect(getResolvedShortcuts(ID, { [ID]: [chord] })).toEqual([chord]);
  });

  it('is listed in Settings by its own name, not upstream’s', () => {
    expect(shortcutActionLabel(english, getShortcutDefinition(ID)!)).toBe('Hold still');
  });

  it('reaches the crease pattern’s executor when its chord is pressed on the Edit canvas', () => {
    const cpAction = vi.fn();
    disposers.push(registerCpActionShortcutExecutor(cpAction));
    handleShortcutRuntimeKeyDown(
      new KeyboardEvent('keydown', { key: 'h', altKey: true, bubbles: true, cancelable: true }),
      {
        context: { activeEditingContext: 'crease-pattern' },
        defaultsSource: 'ori-studio',
        overrides: { [ID]: [{ alt: true, key: 'h' }] },
        menu: vi.fn(),
      }
    );
    expect(cpAction.mock.calls).toEqual([[ID]]);
  });
});
