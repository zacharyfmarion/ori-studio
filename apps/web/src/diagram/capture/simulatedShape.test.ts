import { describe, expect, it } from 'vitest';
import {
  encodeSheetPoints,
  encodeSimulatorShapeState,
  SIMULATOR_SHAPE_MAX_BYTES,
  type SheetPoint,
  type SimulatorShape,
} from '../../simulator/simulatorShape';
import { DEFAULT_SIMULATED_VIEW } from '../document/diagramDocument';
import {
  redrawnInFoldedOrder,
  redrawnOutsidePose,
  redrawnShapeOf,
  savedShapeOf,
  shapeHandOf,
  simulatorShapeOf,
  storedSimulatedShape,
} from './simulatedShape';

const STATE = new Float32Array([0.5, -0.125, 3, 1.25]);
const READ: SimulatorShape = { sheet: 'sk1:sheet', pins: [], posed: false, state: STATE };
/** Two pinned faces' points, with values only float64 keeps, -0 among them. */
const PINS: SheetPoint[] = [
  [0.1 + 0.2, -0, 1e-300],
  [1.75, 2 ** 53 + 2, Number.MIN_VALUE],
];
/** Pinned, and pulled into a pose that holds. */
const HANDLED: SimulatorShape = { ...READ, pins: PINS, posed: true };
/** Each value's bits: -0 is not 0 here, as it is to `toEqual`. */
const bitsOf = (points: readonly SheetPoint[]) =>
  Array.from(new Uint8Array(Float64Array.from(points.flat()).buffer));

describe('a simulated step’s saved positions', () => {
  it('store what Pose read, settled or not, and put the same floats back', () => {
    const saved = storedSimulatedShape(READ, false)!;
    expect(saved).toEqual({
      sheet: 'sk1:sheet',
      state: encodeSimulatorShapeState(STATE),
      settled: false,
    });
    expect(simulatorShapeOf(saved)).toEqual({
      sheet: 'sk1:sheet',
      pins: [],
      posed: false,
      state: STATE,
    });
    expect(savedShapeOf(saved)?.settled).toBe(false);
    expect(savedShapeOf(storedSimulatedShape(READ, true))?.settled).toBe(true);
  });

  it('write exactly sheet, state and settled when nothing is pinned or pulled, as before Pose had tools', () => {
    const state = encodeSimulatorShapeState(STATE)!;
    expect(JSON.stringify(storedSimulatedShape(READ, true))).toBe(
      `{"sheet":"sk1:sheet","state":"${state}","settled":true}`
    );
    expect(JSON.stringify(storedSimulatedShape(READ, false))).toBe(
      `{"sheet":"sk1:sheet","state":"${state}","settled":false}`
    );
  });

  it('store the pins and the pose after the rest, and put the same points back', () => {
    const saved = storedSimulatedShape(HANDLED, true)!;
    expect(saved).toEqual({
      sheet: 'sk1:sheet',
      state: encodeSimulatorShapeState(STATE),
      settled: true,
      pins: encodeSheetPoints(PINS),
      posed: true,
    });
    expect(Object.keys(saved)).toEqual(['sheet', 'state', 'settled', 'pins', 'posed']);
    expect(savedShapeOf(saved)).toEqual(saved);
    const opened = simulatorShapeOf(saved)!;
    expect(opened).toMatchObject({ sheet: 'sk1:sheet', posed: true, state: STATE });
    expect(bitsOf(opened.pins)).toEqual(bitsOf(PINS));
  });

  it('store a pose without pins, which Clear Pins leaves, and pins without a pose', () => {
    const posed = storedSimulatedShape({ ...READ, posed: true }, true)!;
    expect(Object.keys(posed)).toEqual(['sheet', 'state', 'settled', 'posed']);
    expect(simulatorShapeOf(posed)).toMatchObject({ pins: [], posed: true });
    const pinned = storedSimulatedShape({ ...READ, pins: PINS }, false)!;
    expect(Object.keys(pinned)).toEqual(['sheet', 'state', 'settled', 'pins']);
    expect(simulatorShapeOf(pinned)).toMatchObject({ posed: false });
  });

  it('store nothing while a pull is in the hand, nor for a model that keeps no shape', () => {
    expect(storedSimulatedShape('ambiguous', true)).toBeUndefined();
    expect(storedSimulatedShape('too-large', true)).toBeUndefined();
    expect(storedSimulatedShape('pulling', true)).toBeUndefined();
  });

  it('count the pins in what a shape may carry, stored or opened', () => {
    // A state of all a shape may carry is kept alone, and not with a pin too.
    const full: SimulatorShape = {
      ...READ,
      state: new Float32Array(SIMULATOR_SHAPE_MAX_BYTES / 4),
    };
    const kept = storedSimulatedShape(full, true);
    expect(kept).toBeDefined();
    expect(storedSimulatedShape({ ...full, pins: [[0.5, 0.5, 0]] }, true)).toBeUndefined();
    // Nor is such a record opened, whichever build wrote it.
    const over = { ...kept!, pins: encodeSheetPoints([[0.5, 0.5, 0]]) };
    expect(savedShapeOf(over)).not.toBeNull();
    expect(simulatorShapeOf(over)).toBeNull();
  });

  it('are what its picture is drawn again in, with nothing folded: or at 0% with none, its flat sheet', () => {
    const at = (foldPercent: number, shape?: object) =>
      ({ mode: 'simulated', foldPercent, view: DEFAULT_SIMULATED_VIEW, shape }) as Parameters<
        typeof redrawnShapeOf
      >[0];
    const saved = storedSimulatedShape(HANDLED, true)!;
    expect(redrawnShapeOf(at(60, saved))).toEqual(simulatorShapeOf(saved));
    // Pinned on its way back to 0%, it is not flat there.
    expect(redrawnShapeOf(at(0, saved))).toEqual(simulatorShapeOf(saved));
    expect(redrawnShapeOf(at(0))).toBeNull();
    expect(redrawnShapeOf(at(60))).toBe('not-kept');
    // Another build's, or damaged: only Pose, folding it again, has one.
    expect(redrawnShapeOf(at(0, { ...saved, sheet: 'sk2:sheet' }))).toBe('not-kept');
    expect(redrawnShapeOf(at(60, { ...saved, state: 'ss1:AAA' }))).toBe('not-kept');
    // The two answers to one question never disagree where the positions decode.
    for (const render of [at(60, saved), at(0, saved), at(0), at(60)])
      expect(redrawnOutsidePose(render)).toBe(redrawnShapeOf(render) !== 'not-kept');
  });

  it('are drawn again in the finished fold’s layer order where the step is set to be, and only from positions it keeps', () => {
    const at = (render: object) =>
      ({
        mode: 'simulated',
        foldPercent: 60,
        view: DEFAULT_SIMULATED_VIEW,
        ...render,
      }) as Parameters<typeof redrawnInFoldedOrder>[0];
    const shape = storedSimulatedShape(HANDLED, true)!;
    expect(redrawnInFoldedOrder(at({ foldedOrder: true, shape }))).toBe(true);
    expect(redrawnInFoldedOrder(at({ foldedOrder: true, shape, foldPercent: 0 }))).toBe(true);
    expect(redrawnInFoldedOrder(at({ shape }))).toBe(false);
    // Its flat sheet, or a model only Pose has.
    expect(redrawnInFoldedOrder(at({ foldedOrder: true, foldPercent: 0 }))).toBe(false);
    expect(redrawnInFoldedOrder(at({ foldedOrder: true }))).toBe(false);
    const another = { ...shape, sheet: 'sk2:sheet' };
    expect(redrawnInFoldedOrder(at({ foldedOrder: true, shape: another }))).toBe(false);
  });

  it('read as settled when unsaid', () => {
    const { settled: _settled, ...unsaid } = storedSimulatedShape(READ, false)!;
    expect(savedShapeOf(unsaid)?.settled).toBe(true);
  });

  it('are not read when another build’s: other fields, encodings or damage', () => {
    const saved = storedSimulatedShape(HANDLED, true)!;
    expect(savedShapeOf(undefined)).toBeNull();
    // The record an earlier plan had: points in the JSON, and an id.
    expect(savedShapeOf({ ...saved, pins: [[0.25, 0.5]], posed: true, id: 'shape-1' })).toBeNull();
    expect(savedShapeOf({ ...saved, id: 'shape-1' })).toBeNull();
    expect(savedShapeOf({ ...saved, sheet: 'sk2:sheet' })).toBeNull();
    expect(savedShapeOf({ ...saved, state: 'ss2:AAAA' })).toBeNull();
    expect(savedShapeOf({ ...saved, settled: 'no' })).toBeNull();
    expect(savedShapeOf({ ...saved, state: 7 })).toBeNull();
    // Readable, but its state does not decode: nothing to open on.
    expect(simulatorShapeOf({ ...saved, state: 'ss1:AAA' })).toBeNull();
  });

  const one = encodeSheetPoints([[0.25, 0.5, 0]]);
  it.each([
    ['points in the JSON', [[0.25, 0.5, 0]]],
    ['another encoding', `sp2:${one.slice(4)}`],
    ['no point', 'sp1:'],
    ['part of a point', one.slice(0, -4)],
    ['damaged base64', `${one.slice(0, -1)}!`],
    ['a value that is not finite', encodeSheetPoints([[0.25, NaN, 0]])],
    ['null', null],
  ])('are not read with pins as %s', (_label, pins) => {
    const shape = { ...storedSimulatedShape(HANDLED, true)!, pins };
    expect(savedShapeOf(shape)).toBeNull();
    expect(simulatorShapeOf(shape)).toBeNull();
    expect(shapeHandOf(shape)).toEqual({ pins: 0, posed: false });
  });

  it.each([false, 'true', 1, null])('are not read with a pose said as %j', (posed) => {
    const shape = { ...storedSimulatedShape(READ, true)!, posed };
    expect(savedShapeOf(shape)).toBeNull();
    expect(simulatorShapeOf(shape)).toBeNull();
  });
});

describe('what the hands did to a step’s shape', () => {
  it('counts the pins from their text, and says whether the paper is posed', () => {
    expect(shapeHandOf(undefined)).toEqual({ pins: 0, posed: false });
    expect(shapeHandOf(storedSimulatedShape(READ, true))).toEqual({ pins: 0, posed: false });
    expect(shapeHandOf(storedSimulatedShape(HANDLED, false))).toEqual({ pins: 2, posed: true });
    expect(shapeHandOf(storedSimulatedShape({ ...READ, posed: true }, true))).toEqual({
      pins: 0,
      posed: true,
    });
    const twenty = Array.from({ length: 20 }, (_, index): SheetPoint => [index / 3, 1 - index, 0]);
    expect(shapeHandOf(storedSimulatedShape({ ...READ, pins: twenty }, true))).toEqual({
      pins: 20,
      posed: false,
    });
  });

  it('is nothing for another build’s record, which Pose does not put back', () => {
    expect(shapeHandOf({ ...storedSimulatedShape(HANDLED, true)!, id: 'shape-1' })).toEqual({
      pins: 0,
      posed: false,
    });
  });
});
