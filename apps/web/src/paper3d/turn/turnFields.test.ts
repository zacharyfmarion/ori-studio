import { describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { TURN_NONE, TURN_RINGS } from './turnGimbal';
import { turnControls, turnRingLabel } from './turnFields';

/**
 * The turn's angle fields (`turnFields.ts`), as any host lists them. Fold's 3D
 * Rotate window, which builds its model around them, is pinned beside Fold's
 * code (`fold/tools/rotate/rotate3dToolWindow.test.ts`).
 */

const t = i18n.t.bind(i18n);

describe('the turn’s fields', () => {
  it('lists a field per ring: named, with its tooltip, a degree a step and 15° with Shift', () => {
    const controls = turnControls(t, { frontBack: 20, leftRight: -5, spin: 0 }, vi.fn(), false);
    expect(
      controls.fields.map(({ ring, label, value, step, bigStep, suffix }) => ({
        ring,
        label,
        value,
        step,
        bigStep,
        suffix,
      }))
    ).toEqual([
      { ring: 'frontBack', label: 'Tilt front/back', value: 20, step: 1, bigStep: 15, suffix: '°' },
      { ring: 'leftRight', label: 'Tilt left/right', value: -5, step: 1, bigStep: 15, suffix: '°' },
      { ring: 'spin', label: 'Spin', value: 0, step: 1, bigStep: 15, suffix: '°' },
    ]);
    // Each tooltip says which way a growing angle turns the model: the gimbal's signs.
    expect(controls.fields.map((field) => field.title)).toEqual([
      'Turns the top toward the front (+) or the back (−)',
      'Turns the top toward the right (+) or the left (−)',
      'Turns the model about the vertical: counterclockwise from above (+) or clockwise (−)',
    ]);
    expect(controls.disabled).toBe(false);
    expect(turnControls(t, TURN_NONE, vi.fn(), true).disabled).toBe(true);
  });

  it('leaves every field empty for a host with no turn to show yet', () => {
    const controls = turnControls(t, null, vi.fn(), true);
    expect(controls.fields.map(({ ring, value }) => ({ ring, value }))).toEqual([
      { ring: 'frontBack', value: null },
      { ring: 'leftRight', value: null },
      { ring: 'spin', value: null },
    ]);
    expect(controls.disabled).toBe(true);
  });

  it('sets a ring through the host’s verb, and keeps a typed angle as a stored turn keeps it', () => {
    const setRing = vi.fn();
    const [frontBack, leftRight] = turnControls(t, TURN_NONE, setRing, false).fields;
    frontBack!.set(12);
    expect(setRing).toHaveBeenLastCalledWith('frontBack', 12);
    expect(leftRight!.normalize(190)).toBe(-170);
    expect(leftRight!.normalize(-180)).toBe(180);
    expect(leftRight!.normalize(12.3456789)).toBe(12.345679);
  });

  it('names each ring as its field does, the name the pill shows', () => {
    expect(TURN_RINGS.map((ring) => turnRingLabel(t, ring))).toEqual([
      'Tilt front/back',
      'Tilt left/right',
      'Spin',
    ]);
  });
});
