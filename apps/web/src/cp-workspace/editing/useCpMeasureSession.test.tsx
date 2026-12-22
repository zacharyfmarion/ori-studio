import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyOristudioCpSelection } from '../../lib/creasePatternViewport';
import { MOUNTAIN, patternOpen, preview, toolInHand, type Hand } from './canvasInput.testSupport';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LENGTH = 'DisplayLengthBetweenPoints1';
const ANGLE = 'DisplayAngleBetweenThreePoints1';
const A = { x: -100, y: -50 };
const B = { x: 50, y: 25 };

let hand: Hand;

beforeEach(() => {
  localStorage.clear();
  hand = toolInHand();
  let reading = 0;
  vi.mocked(hand.editor.previewCommand).mockImplementation(async () =>
    preview({ measurement: ++reading })
  );
});

afterEach(() => {
  hand.letGo();
  localStorage.clear();
});

const read = () => act(async () => hand.input.canvas.onToolCommit?.({ points: [A, B] }));
const readings = () => hand.measure.window.measurements.map(({ value }) => value);

describe('a reading', () => {
  it('is what the kernel measures between the points, and changes nothing', async () => {
    await hand.pick(LENGTH);
    await read();
    await read();
    expect(hand.measure.window.measurements).toEqual([
      { kind: 'distance', value: 1, points: [A, B] },
      { kind: 'distance', value: 2, points: [A, B] },
    ]);
    expect(hand.measure.layer?.measurements).toHaveLength(2);
    expect(hand.editor.previewCommand).toHaveBeenLastCalledWith(
      LENGTH,
      expect.objectContaining({ points: [A, B] })
    );
    expect(hand.editor.runCommand).not.toHaveBeenCalled();
    expect(hand.tool.inputPending).toBe(false);
  });

  it('of a crease is taken between its ends', async () => {
    await hand.pick(LENGTH);
    await act(async () => hand.input.canvas.onToolCommit?.({ lineIds: [MOUNTAIN] }));
    expect(hand.measure.window.measurements[0].points).toEqual([
      { x: -100, y: 0 },
      { x: 100, y: 0 },
    ]);
  });

  it('is followed under the pointer until it is taken', async () => {
    await hand.pick(LENGTH);
    act(() => hand.input.canvas.onToolPickProgress?.(1));
    act(() => hand.input.canvas.onToolSnapKind?.('vertex'));
    await act(async () => hand.input.canvas.onToolPreviewInput?.([A, B], []));
    expect(hand.measure.layer).toMatchObject({
      livePoints: [A, B],
      liveValue: 1,
      liveSnapLabel: 'vertex',
    });
    await read();
    expect(hand.measure.layer).toMatchObject({
      livePoints: [],
      liveValue: null,
      liveSnapLabel: null,
    });
  });

  it('asks for the point it needs next', async () => {
    await hand.pick(ANGLE);
    expect(hand.measure.prompt).toBe('Measure: Pick first point');
    act(() => hand.input.canvas.onToolPickProgress?.(1));
    expect(hand.measure.prompt).toBe('Measure: Pick vertex point');
    expect(hand.tool.inputPending).toBe(true);
  });
});

describe('the readings', () => {
  it('go one at a time, the last first', async () => {
    await hand.pick(LENGTH);
    expect(hand.measure.dropLast()).toBe(false);
    await read();
    await read();
    let dropped = false;
    act(() => void (dropped = hand.measure.dropLast()));
    expect(dropped).toBe(true);
    expect(readings()).toEqual([1]);
  });

  it('stay while something is selected, which the key deletes', async () => {
    await hand.pick(LENGTH);
    await read();
    act(() =>
      hand.editor.setState({ selection: { ...emptyOristudioCpSelection(), lines: [MOUNTAIN] } })
    );
    expect(hand.measure.dropLast()).toBe(false);
    expect(readings()).toEqual([1]);
  });

  it('go with the tool', async () => {
    await hand.pick(LENGTH);
    await read();
    await hand.pick('DrawCreaseFree');
    expect(readings()).toEqual([]);
    expect(hand.measure.layer).toBeNull();
    expect(hand.measure.prompt).toBeNull();
    expect(hand.measure.kind).toBeNull();
  });

  it('go with the pattern, and stay through a change to it', async () => {
    await hand.pick(LENGTH);
    await read();
    act(() => hand.editor.setState({ document: patternOpen() }));
    expect(readings()).toEqual([1]);
    act(() => hand.editor.setState({ document: patternOpen(2) }));
    expect(readings()).toEqual([]);
  });

  it('of the next pattern are not marked for a row the pointer was on in the last', async () => {
    await hand.pick(LENGTH);
    await read();
    act(() => hand.measure.window.onHoverMeasurement(0));
    expect(hand.measure.layer?.hoveredIndex).toBe(0);
    // The row goes with its reading, so nothing says that the pointer left it.
    act(() => hand.editor.setState({ document: patternOpen(2) }));
    await read();
    expect(hand.measure.layer).toMatchObject({ measurements: [{ value: 2 }], hoveredIndex: null });
  });
});

it('the units are kept for the next time', () => {
  const next = () => {
    hand.letGo();
    hand = toolInHand();
    return hand.measure.window;
  };
  act(() => hand.measure.window.onMeasureUnitChange('mm'));
  expect(next().measureUnit).toBe('mm');
  act(() => hand.measure.window.onMeasurePaperEdgeMmChange(240));
  expect(next().measureScale.paperEdgeMm).toBe(240);
  act(() => hand.measure.window.onMeasureAngleUnitChange('rad'));
  expect(next()).toMatchObject({ measureUnit: 'mm', measureAngleUnit: 'rad' });
});
