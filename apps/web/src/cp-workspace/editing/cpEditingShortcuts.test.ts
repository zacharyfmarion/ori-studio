import { describe, expect, it, vi } from 'vitest';
import {
  FOLD_WITH_LAYER_ORDER_SHORTCUT_ID,
  getShortcutDefinition,
  SHORTCUT_DEFINITIONS,
  shortcutMayDecline,
  type ViewportShortcutId,
} from '../../keyboard/shortcuts';
import {
  cpActionByOperation,
  ORISTUDIO_CP_LINE_TYPE_ACTIONS,
  type OristudioCpActionId,
} from '../../lib/oristudioCpActions';
import type { CpCameraHandle } from '../renderer/cpCameraRegistry';
import {
  handleCpShortcutAction,
  handleCpViewportShortcut,
  VIEW_ROTATION_STEP_RADIANS,
  type CpViewKeyVerbs,
} from './cpEditingShortcuts';

const VIEW_KEYS = SHORTCUT_DEFINITIONS.filter(({ scope }) => scope === 'viewport').map(
  ({ id }) => id as ViewportShortcutId
);

describe('a key of a tool', () => {
  const folding = () => ({
    foldModel: vi.fn(),
    foldModelWithLayerOrder: vi.fn(),
    holdStill: vi.fn(),
  });

  it('takes up the tool or the line type it names, by name', () => {
    const pickTool = vi.fn();
    const line = cpActionByOperation('DrawCreaseFree')!;
    const valley = ORISTUDIO_CP_LINE_TYPE_ACTIONS[1];
    for (const { id } of [line, valley]) handleCpShortcutAction(id, { pickTool, folding: null });
    expect(pickTool.mock.calls).toEqual([
      [line, true],
      [valley, true],
    ]);
  });

  const FOLDING_KEYS = [
    ['foldModel', cpActionByOperation('Fold')!.id],
    ['foldModel', cpActionByOperation('FoldingEstimate')!.id],
    ['foldModelWithLayerOrder', FOLD_WITH_LAYER_ORDER_SHORTCUT_ID],
    ['holdStill', cpActionByOperation('ChangeStandardFace')!.id],
  ] as const;

  it.each(FOLDING_KEYS)('runs %s for %s, and takes up no tool', (verb, id) => {
    const pickTool = vi.fn();
    const verbs = folding();
    handleCpShortcutAction(id as OristudioCpActionId, { pickTool, folding: verbs });
    for (const [name, run] of Object.entries(verbs)) {
      expect(run).toHaveBeenCalledTimes(name === verb ? 1 : 0);
    }
    expect(pickTool).not.toHaveBeenCalled();

    handleCpShortcutAction(id as OristudioCpActionId, { pickTool, folding: null });
    expect(pickTool).not.toHaveBeenCalled();
  });
});

describe('a key of the view', () => {
  function screen(own: Partial<CpViewKeyVerbs> = {}) {
    const log: unknown[][] = [];
    const does =
      <T>(name: string, answer?: T) =>
      (...args: unknown[]) => {
        log.push([name, ...args]);
        return answer as T;
      };
    const camera: CpCameraHandle = {
      zoomIn: does('zoomIn'),
      zoomOut: does('zoomOut'),
      fit: does('fit'),
      setZoomPercent: does('setZoomPercent'),
      rotateBy: does('rotateBy'),
      rotateTo: does('rotateTo'),
      rotateReset: does('rotateReset'),
      frameModelBounds: does('frameModelBounds'),
    };
    const verbs: CpViewKeyVerbs = {
      camera,
      togglePanTool: does('togglePanTool'),
      cancel: does('cancel'),
      deleteFirst: does('deleteFirst', true),
      proposal: { step: does('step', true), accept: does('accept', true) },
      simulateSelection: does('simulateSelection'),
      openContextMenu: does('openContextMenu', true),
      ...own,
    };
    return { log, press: (id: ViewportShortcutId) => handleCpViewportShortcut(id, verbs) };
  }

  const DOES: Record<ViewportShortcutId, unknown[]> = {
    'viewport.zoomIn': ['zoomIn'],
    'viewport.zoomOut': ['zoomOut'],
    'viewport.fit': ['fit'],
    'viewport.actualSize': ['setZoomPercent', 100],
    'viewport.pan': ['togglePanTool'],
    'viewport.rotateCcw': ['rotateBy', -VIEW_ROTATION_STEP_RADIANS],
    'viewport.rotateCw': ['rotateBy', VIEW_ROTATION_STEP_RADIANS],
    'viewport.resetRotation': ['rotateReset'],
    'viewport.cancel': ['cancel'],
    'viewport.delete': ['deleteFirst'],
    'viewport.simulateSelectionInline': ['simulateSelection'],
    'viewport.contextMenu': ['openContextMenu'],
    'viewport.solveAnglesPrevious': ['step', -1],
    'viewport.solveAnglesNext': ['step', 1],
    'viewport.solveAnglesApply': ['accept'],
  };

  it.each(VIEW_KEYS)('%s does its one thing, and is claimed', (id) => {
    expect(getShortcutDefinition(id)).toBeDefined();
    const { log, press } = screen();
    expect(press(id)).toBe(true);
    expect(log).toEqual([DOES[id]]);
  });

  it('passes on what had nothing to act on, and only that', () => {
    const { press } = screen({
      camera: null,
      deleteFirst: () => false,
      proposal: { step: () => false, accept: () => false },
    });
    for (const id of VIEW_KEYS) expect([id, press(id)]).toEqual([id, !shortcutMayDecline(id)]);
  });

  it('passes on the key of a menu that did not open, or of a simulation the screen has not', () => {
    const { press } = screen({ openContextMenu: () => false, simulateSelection: null });
    expect(press('viewport.contextMenu')).toBe(false);
    expect(press('viewport.simulateSelectionInline')).toBe(false);
  });
});
