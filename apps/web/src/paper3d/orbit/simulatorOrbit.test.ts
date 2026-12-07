import { describe, expect, it } from 'vitest';
import { viewRotationFor } from '@treemaker/origami-simulator';
import {
  SIMULATOR_ORBIT_SENSITIVITY,
  clampTurntablePitch,
  normalizeAngle,
  nextSimulatorOrbitView,
  nextTurntableOrbitView,
  withRollAbsorbed,
  type OrbitTurntable,
  type SimulatorOrbitDrag,
  type SimulatorOrbitView,
} from './simulatorOrbit';

describe('simulator orbit controls', () => {
  const view: SimulatorOrbitView = { yaw: 1, pitch: 0.2, zoom: 1.5 };
  const drag: SimulatorOrbitDrag = { x: 100, y: 100, yaw: view.yaw, pitch: view.pitch, roll: 0 };

  it('maps horizontal dragging to conventional orbit direction', () => {
    expect(nextSimulatorOrbitView(view, drag, { x: 140, y: 100 }).yaw).toBeLessThan(view.yaw);
    expect(nextSimulatorOrbitView(view, drag, { x: 60, y: 100 }).yaw).toBeGreaterThan(view.yaw);
  });

  it('maps vertical dragging to conventional orbit direction', () => {
    expect(nextSimulatorOrbitView(view, drag, { x: 100, y: 140 }).pitch).toBeGreaterThan(
      view.pitch
    );
    expect(nextSimulatorOrbitView(view, drag, { x: 100, y: 60 }).pitch).toBeLessThan(view.pitch);
  });

  it('allows vertical orbiting past the old pitch limit', () => {
    expect(nextSimulatorOrbitView(view, drag, { x: 100, y: -80 }).pitch).toBeLessThan(-1.35);
    expect(nextSimulatorOrbitView(view, drag, { x: 100, y: 300 }).pitch).toBeGreaterThan(1.35);
  });

  it('preserves zoom and normalizes angles', () => {
    expect(nextSimulatorOrbitView(view, drag, { x: 100, y: 100 }).zoom).toBe(view.zoom);
    const farOrbit = nextSimulatorOrbitView(view, drag, { x: 5000, y: 5000 });
    expect(farOrbit.yaw).toBeGreaterThanOrEqual(-Math.PI);
    expect(farOrbit.yaw).toBeLessThan(Math.PI);
    expect(farOrbit.pitch).toBeGreaterThanOrEqual(-Math.PI);
    expect(farOrbit.pitch).toBeLessThan(Math.PI);
    expect(normalizeAngle(Math.PI * 3)).toBeCloseTo(-Math.PI);
  });
});

describe('turntable orbit', () => {
  const table: OrbitTurntable = { minPitch: -Math.PI, maxPitch: 0 };
  const view: SimulatorOrbitView = { yaw: 1, pitch: -0.4, zoom: 1.5, roll: 0 };
  const drag: SimulatorOrbitDrag = { x: 100, y: 100, yaw: view.yaw, pitch: view.pitch, roll: 0 };

  it('turns yaw and pitch as the free orbit does, by the same sensitivity, inside the bounds', () => {
    const point = { x: 140, y: 120 };
    const free = nextSimulatorOrbitView(view, drag, point);
    const table1 = nextTurntableOrbitView(view, drag, point, table);
    expect(table1.yaw).toBe(free.yaw);
    expect(table1.pitch).toBeCloseTo(view.pitch + 20 * SIMULATOR_ORBIT_SENSITIVITY, 12);
    expect(table1.zoom).toBe(view.zoom);
  });

  it('holds pitch at the bounds instead of wrapping over a pole, and keeps the roll it had', () => {
    expect(nextTurntableOrbitView(view, drag, { x: 100, y: 200 }, table).pitch).toBe(0);
    expect(nextTurntableOrbitView(view, drag, { x: 100, y: 500 }, table).pitch).toBe(0);
    expect(nextTurntableOrbitView(view, drag, { x: 100, y: -900 }, table).pitch).toBe(-Math.PI);
    // The free orbit carries on past them.
    expect(nextSimulatorOrbitView(view, drag, { x: 100, y: 200 }).pitch).toBeCloseTo(0.6, 12);
    expect(nextTurntableOrbitView(view, drag, { x: 900, y: 900 }, table).roll).toBe(0);
    expect(clampTurntablePitch(-4, table)).toBe(-Math.PI);
    expect(clampTurntablePitch(-1, table)).toBe(-1);
  });
});

describe('withRollAbsorbed', () => {
  it('folds a roll into the orientation without moving the picture', () => {
    const rolled: SimulatorOrbitView = {
      yaw: 0.7,
      pitch: -0.4,
      zoom: 1.3,
      roll: 0.9,
      orient: [0, 0, 1, 0, 1, 0, -1, 0, 0],
    };
    const absorbed = withRollAbsorbed(rolled);
    expect(absorbed).toMatchObject({ yaw: 0.7, pitch: -0.4, zoom: 1.3, roll: 0 });
    const before = viewRotationFor(rolled);
    const after = viewRotationFor(absorbed);
    after.forEach((value, index) => expect(value).toBeCloseTo(before[index]!, 12));
  });

  it('leaves a view with no roll as it is', () => {
    const view: SimulatorOrbitView = { yaw: 1, pitch: 0.2, zoom: 1.5 };
    expect(withRollAbsorbed(view)).toBe(view);
    expect(withRollAbsorbed({ ...view, roll: 0 })).toEqual({ ...view, roll: 0 });
  });
});
