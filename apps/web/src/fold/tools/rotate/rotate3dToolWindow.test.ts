import { describe, expect, it, vi } from 'vitest';
import i18n from '../../../i18n';
import {
  foldToolWindow,
  type FoldPreview,
  type FoldToolWindowVerbs,
  type FoldToolWindowView,
} from '../foldToolWindow';
import { TURN_NONE } from '../../../paper3d/turn/turnGimbal';
import type { FoldRotate3dWindowView } from './rotate3dToolWindow';

/**
 * The Rotate tool's window on a 3D state (`fold-3d-hold-still.md` §5, §6), as
 * the one Fold window renderer gets it: a field per ring, mockup v3's lines,
 * and Set upright, Cancel and Apply, always there.
 */

const t = i18n.t.bind(i18n);

function verbs() {
  return {
    selectTool: vi.fn(),
    selectLineMode: vi.fn(),
    includeFlaps: vi.fn(),
    foldOtherWay: vi.fn(),
    pickFlap: vi.fn(),
    useLine: vi.fn(),
    swapSide: vi.fn(),
    toggleFlap: vi.fn(),
    cancel: vi.fn(),
    commit: vi.fn(),
    setRotation: vi.fn(),
    rotate3d: { setRing: vi.fn(), setUpright: vi.fn() },
  } satisfies FoldToolWindowVerbs;
}

const preview = (): FoldPreview => ({
  section: null,
  interval: null,
  seed: 'all',
  added: [],
  refused: null,
  landing: false,
});

/** Rotate in hand on a 3D state: the flat rotation is still the tool's, the window the 3D one. */
const view = (
  rotate3d: Partial<FoldRotate3dWindowView> = {},
  extra: Partial<FoldToolWindowView> = {}
): FoldToolWindowView => ({
  tool: 'rotate',
  lineMode: 'axiom-2',
  readOnly: null,
  picks: 0,
  preview: preview(),
  rotate: { rotation: { amount: 'eighth', direction: 'cw' } },
  rotate3d: {
    turn: TURN_NONE,
    applicable: false,
    dragging: false,
    uprightOffered: true,
    ...rotate3d,
  },
  ...extra,
});

const HOST = { coarse: false, alt: 'Option' };

describe('the Rotate tool’s window on a 3D state', () => {
  it('opens with no turn pending: three fields at 0, a degree a step and 15° with Shift, and Apply waiting for a turn', () => {
    const model = foldToolWindow(t, view(), verbs(), HOST)!;
    expect(model).toMatchObject({ phase: 'preview', title: 'Rotate', lineMode: null, kind: null });
    // The flat window's controls are not offered: the turn is the rings'.
    expect(model.rotate).toBeUndefined();
    const fields = model.rotate3d!.fields;
    expect(
      fields.map(({ ring, label, value, step, bigStep, suffix }) => ({
        ring,
        label,
        value,
        step,
        bigStep,
        suffix,
      }))
    ).toEqual([
      { ring: 'frontBack', label: 'Tilt front/back', value: 0, step: 1, bigStep: 15, suffix: '°' },
      { ring: 'leftRight', label: 'Tilt left/right', value: 0, step: 1, bigStep: 15, suffix: '°' },
      { ring: 'spin', label: 'Spin', value: 0, step: 1, bigStep: 15, suffix: '°' },
    ]);
    // Each tooltip says which way a growing angle turns the model: the gimbal's signs.
    expect(fields.map((field) => field.title)).toEqual([
      'Turns the top toward the front (+) or the back (−)',
      'Turns the top toward the right (+) or the left (−)',
      'Turns the model about the vertical: counterclockwise from above (+) or clockwise (−)',
    ]);
    expect(model.rotate3d!.disabled).toBe(false);
    expect(model.footer).toMatchObject({
      aside: {
        icon: 'upright',
        label: 'Set upright',
        title: "Take the direction pointing up on screen as the model's up",
        shortcut: 'fold.setUpright',
        disabled: false,
      },
      cancel: { label: 'Cancel', shortcut: 'viewport.cancel', disabled: false },
      commit: { label: 'Apply', shortcut: 'fold.commit', disabled: true },
    });
    // A turn to add: Apply is offered.
    const turned = foldToolWindow(
      t,
      view({ turn: { frontBack: 20, leftRight: 0, spin: 0 }, applicable: true }),
      verbs(),
      HOST
    )!;
    expect(turned.rotate3d!.fields[0]!.value).toBe(20);
    expect(turned.footer?.commit.disabled).toBe(false);
  });

  it('says mockup v3’s lines; a finger is told to tap Apply, and offered no keys', () => {
    const model = foldToolWindow(t, view(), verbs(), HOST)!;
    expect(model.instructions.items).toEqual([
      'Drag a ring, or type an angle, to turn the model.',
      'Drag empty space to look around it.',
      'Press Enter to add the turn.',
    ]);
    expect(model.instructions.notes).toEqual([
      'The folded pane shows the model turned as it will be.',
      'Rings, − / + and the arrow keys turn by whole degrees. Hold Shift to step by 15°.',
      'Esc puts the model back without adding the turn.',
    ]);
    const touch = foldToolWindow(t, view(), verbs(), { coarse: true, alt: 'Alt' })!;
    expect(touch.instructions.items.at(-1)).toBe('Tap Apply to add the turn.');
    expect(touch.instructions.notes).toEqual([
      'The folded pane shows the model turned as it will be.',
    ]);
  });

  it('sets a ring from its field, wrapped into (−180, 180] and kept to a millionth of a degree; Set upright and the buttons run their verbs', () => {
    const bound = verbs();
    const model = foldToolWindow(t, view({ applicable: true }), bound, HOST)!;
    const [frontBack, leftRight, spin] = model.rotate3d!.fields;
    frontBack!.set(12);
    expect(bound.rotate3d.setRing).toHaveBeenLastCalledWith('frontBack', 12);
    spin!.set(-40);
    expect(bound.rotate3d.setRing).toHaveBeenLastCalledWith('spin', -40);
    expect(leftRight!.normalize(190)).toBe(-170);
    expect(leftRight!.normalize(-180)).toBe(180);
    expect(leftRight!.normalize(540)).toBe(180);
    expect(leftRight!.normalize(12.3456789)).toBe(12.345679);
    model.footer!.aside!.run();
    expect(bound.rotate3d.setUpright).toHaveBeenCalledTimes(1);
    model.footer!.cancel!.run();
    expect(bound.cancel).toHaveBeenCalledTimes(1);
    model.footer!.commit.run();
    expect(bound.commit).toHaveBeenCalledTimes(1);
  });

  it('holds Set upright while a ring is in hand or the rings are not up, and every control on a read-only sequence; Cancel stays', () => {
    const dragging = foldToolWindow(t, view({ dragging: true, applicable: true }), verbs(), HOST)!;
    expect(dragging.footer?.aside?.disabled).toBe(true);
    expect(dragging.footer?.commit.disabled).toBe(false);
    // Turning into 3D, or an Apply on its way: no eye to read yet, the press would do nothing.
    const waiting = foldToolWindow(t, view({ uprightOffered: false }), verbs(), HOST)!;
    expect(waiting.footer?.aside?.disabled).toBe(true);
    expect(waiting.rotate3d!.disabled).toBe(false);
    const readOnly = foldToolWindow(
      t,
      view({ applicable: true }, { readOnly: 'newer' }),
      verbs(),
      HOST
    )!;
    expect(readOnly.rotate3d!.disabled).toBe(true);
    expect(readOnly.footer?.aside?.disabled).toBe(true);
    expect(readOnly.footer?.commit.disabled).toBe(true);
    expect(readOnly.footer?.cancel?.disabled).toBe(false);
    // No pane to bind the window to (no rings up yet): Set upright waits for it.
    const { rotate3d: _unbound, ...flatVerbs } = verbs();
    const unbound = foldToolWindow(t, view({ applicable: true }), flatVerbs, HOST)!;
    expect(unbound.footer?.aside?.disabled).toBe(true);
  });
});

describe('the flat Rotate window beside it', () => {
  it('is the window it was, but for its degrees step: no fields per ring, no Set upright, and its commit says Rotate', () => {
    const { rotate3d: _turn, ...flat } = view();
    const model = foldToolWindow(t, flat, verbs(), HOST)!;
    expect(model.rotate3d).toBeUndefined();
    expect(model.footer?.aside).toBeUndefined();
    expect(model.footer?.commit).toMatchObject({ label: 'Rotate', shortcut: 'fold.commit' });
    expect(model.rotate?.degrees).toMatchObject({ step: 1, bigStep: 15 });
  });
});
