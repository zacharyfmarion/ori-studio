import { describe, expect, it, vi } from 'vitest';
import type { DiagramCpRender } from '../document/diagramDocument';
import {
  buildDiagramStepHeldFaceRow,
  type DiagramStepHeldFaceState,
} from './diagramStepHeldFaceActions';
import { buildDiagramStepLayerOrderRow } from './diagramStepLayerOrderActions';

/** i18next's fallback, as the app shows it with no translation. */
const t = ((_key: string, fallback: string) => fallback) as never;

const FLAT: DiagramCpRender = { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 };
const READ_ONLY = 'This diagram was made with a newer Ori Studio and opens read-only';
const CAPTURING = 'Its picture is being captured';

function state(patch: Partial<DiagramStepHeldFaceState> = {}): DiagramStepHeldFaceState {
  return { render: FLAT, picked: false, readOnly: false, busy: false, seeThrough: false, ...patch };
}

const deps = () => ({ t, pick: vi.fn(), reset: vi.fn() });

// A linked step's Held face row (`implementation-plans/hold-still-face.md`, P6).
describe('the Step pane’s Held face row', () => {
  it('offers Pick alone on a step that holds the same face as Edit', () => {
    const verbs = deps();
    const row = buildDiagramStepHeldFaceRow(state(), verbs)!;
    expect(row.picked).toBe(false);
    expect(row.editable).toBe(true);
    expect(row.actions).toHaveLength(1);
    expect(row.actions[0]).toMatchObject({
      id: 'pick-held-face',
      label: 'Pick',
      hint: 'Choose the face that stays put, in the Layer order dialog',
      disabled: false,
      waiting: false,
    });
    row.actions[0]!.run();
    expect(verbs.pick).toHaveBeenCalledOnce();
    expect(verbs.reset).not.toHaveBeenCalled();
  });

  it('adds Reset after Pick while a face is picked for the step, so Pick never moves', () => {
    const verbs = deps();
    const row = buildDiagramStepHeldFaceRow(state({ picked: true }), verbs)!;
    expect(row.picked).toBe(true);
    expect(row.actions.map((action) => action.id)).toEqual(['pick-held-face', 'reset-held-face']);
    expect(row.actions[1]).toMatchObject({
      label: 'Reset',
      hint: 'Hold the same face as Edit again',
      disabled: false,
      waiting: false,
    });
    row.actions[1]!.run();
    expect(verbs.reset).toHaveBeenCalledOnce();
    // Edit holds no face for a step that owns its pattern.
    const own = buildDiagramStepHeldFaceRow(state({ picked: true, ownPattern: true }), deps())!;
    expect(own.actions[1]!.hint).toBe('Hold the face at the middle of the paper again');
  });

  it('holds Pick exactly as the Layer order row holds Edit…, with its hint', () => {
    const cases: Partial<DiagramStepHeldFaceState>[] = [
      {},
      { readOnly: true },
      { busy: true },
      { seeThrough: true },
      { readOnly: true, busy: true },
    ];
    for (const patch of cases) {
      const verbs = deps();
      const pick = buildDiagramStepHeldFaceRow(state(patch), verbs)!.actions[0]!;
      const edit = buildDiagramStepLayerOrderRow(
        { ...state(patch), record: null },
        { t, open: vi.fn() }
      )!.edit;
      expect({ disabled: pick.disabled, waiting: pick.waiting }, JSON.stringify(patch)).toEqual({
        disabled: edit.disabled,
        waiting: edit.waiting,
      });
      if (edit.hint !== undefined) expect(pick.hint).toBe(edit.hint);
      pick.run();
      expect(verbs.pick).toHaveBeenCalledTimes(edit.disabled || edit.waiting ? 0 : 1);
    }
  });

  it('holds Reset as the pane’s other verbs are: refused on a read-only diagram, waiting while a capture runs', () => {
    const readOnly = deps();
    const row = buildDiagramStepHeldFaceRow(state({ picked: true, readOnly: true }), readOnly)!;
    expect(row.editable).toBe(false);
    expect(row.actions[1]).toMatchObject({ disabled: true, waiting: false, hint: READ_ONLY });
    row.actions[1]!.run();
    expect(readOnly.reset).not.toHaveBeenCalled();

    const busy = deps();
    const waiting = buildDiagramStepHeldFaceRow(state({ picked: true, busy: true }), busy)!
      .actions[1]!;
    expect(waiting).toMatchObject({ disabled: false, waiting: true, hint: CAPTURING });
    waiting.run();
    expect(busy.reset).not.toHaveBeenCalled();

    // A see-through step cannot open the dialog, but can still be put back on its sheet's face.
    const seeThrough = buildDiagramStepHeldFaceRow(
      state({ picked: true, seeThrough: true }),
      deps()
    )!;
    expect(seeThrough.actions[0]!.disabled).toBe(true);
    expect(seeThrough.actions[1]).toMatchObject({ disabled: false, waiting: false });
  });

  it('is no row for a step shown in 3D, as its crease pattern, simulated or as a saved Defox view', () => {
    const others: DiagramCpRender[] = [
      { mode: 'folded-3d', side: 'front', camera: { yaw: 0, pitch: 0, zoom: 1 } },
      { mode: 'crease-pattern', rotationDeg: 0 },
      { mode: 'simulated', foldPercent: 0, view: { yaw: 0, pitch: 0, zoom: 1 } },
      { mode: 'defox', snapshot: '{}' },
    ];
    for (const render of others) {
      expect(
        buildDiagramStepHeldFaceRow(state({ render, picked: true }), deps()),
        render.mode
      ).toBeNull();
    }
  });
});
