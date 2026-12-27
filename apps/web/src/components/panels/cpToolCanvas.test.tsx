import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cpToolSurface } from '../../cp-workspace/toolCatalog/cpToolSurface';
import type { Point } from '../../lib/geometry';
import { cpActionByOperation } from '../../lib/oristudioCpActions';
import {
  EMPTY_PREVIEW,
  MOUNTAIN_LINE,
  canvas,
  chooseOption,
  createEditSurface,
  pickLineType,
  pickOnRail,
  pressOption,
  typeCreaseAngle,
} from './cpToolContract.testSupport';
import { CreasePatternPanel } from './CreasePatternPanel';

/**
 * What the canvas is handed while a tool is in hand: the colour a preview is
 * drawn in, and what a point snaps to. Each has to follow a change made with the
 * tool still in hand; one that kept an old value would draw or snap wrongly and
 * the kernel would be asked for nothing odd.
 */
vi.mock('../../cp-workspace/CreasePatternWebglCanvas', async () => ({
  CreasePatternWebglCanvas: (await import('./cpToolContract.testSupport')).CanvasStub,
}));

// Room for a busy machine: a test that times out leaves the next one half a surface.
vi.setConfig({ testTimeout: 30_000 });

const surface = createEditSurface(CreasePatternPanel);

beforeEach(() => surface.mount());
afterEach(() => surface.unmount());

describe('the colour a preview is drawn in', () => {
  const ink = () => canvas().toolPreviewColor.join();

  it('follows the line type and the crease angle', async () => {
    await pickOnRail('DrawCreaseFree');
    const mountain = ink();
    await pickLineType('Valley');
    const valley = ink();
    expect(valley).not.toBe(mountain);
    await typeCreaseAngle('90');
    expect(ink()).not.toBe(valley);
    await typeCreaseAngle('180');
    expect(ink()).toBe(valley);
  });

  it('follows Square’s line type option', async () => {
    await pickOnRail('SquareGenerate');
    const edge = ink();
    await pressOption('Square line type', 'Active');
    expect(ink()).not.toBe(edge);
  });

  it('stays the same for a tool that draws no crease', async () => {
    const before = ink();
    await pickLineType('Valley');
    expect(ink()).toBe(before);
  });
});

it('asks for a text with the Text tool in hand, and with no other', async () => {
  const taken = () => [canvas().onTextCreate, canvas().onTextCreateBox];
  const none = [undefined, undefined];
  expect(taken()).toEqual(none);
  await pickOnRail('Text');
  expect(taken()).toEqual([expect.any(Function), expect.any(Function)]);
  await pickOnRail('DrawCreaseFree');
  expect(taken()).toEqual(none);
});

/** Off the grid at both sizes the tests use, and clear of the pattern's creases. */
const FROM = { x: 28, y: 110 };
const TO = { x: 88, y: 170 };
const MIDDLE = { x: 58, y: 140 };
const near = ({ x, y }: Point) => ({ x: x + 1, y: y + 1 });

describe('what a point snaps to', () => {
  const snapped = (point: Point, tolerance = 5) => canvas().resolveDrawPoint(point, tolerance);

  it('follows the grid, the snapping and the pattern', async () => {
    await pickOnRail('DrawCreaseFree');
    expect(snapped({ x: 51, y: 101 })).toMatchObject({ point: { x: 50, y: 100 }, kind: 'grid' });
    expect(snapped({ x: 26, y: 126 }).snapped).toBe(false);
    surface.setGridSize(16);
    expect(snapped({ x: 26, y: 126 })).toMatchObject({ point: { x: 25, y: 125 }, kind: 'grid' });
    surface.setSnapToGrid(false);
    expect(snapped({ x: 26, y: 126 }).snapped).toBe(false);

    expect(snapped(near(FROM)).snapped).toBe(false);
    surface.addCrease(FROM, TO);
    expect(snapped(near(FROM))).toMatchObject({ point: FROM, snapped: true });
  });

  it('is a crossing of creases too, except for a tool that picks a vertex', async () => {
    surface.setSnapToGrid(false);
    await pickOnRail('DeletePoint');
    expect(snapped({ x: 1, y: 1 }).snapped).toBe(false);
    await pickOnRail('DrawCreaseFree');
    const { point, kind } = snapped({ x: 1, y: 1 });
    expect(kind).toBe('crossing');
    expect(point.x).toBeCloseTo(0);
    expect(point.y).toBeCloseTo(0);
  });

  it('is a new crease too, for a step that picks a crease', async () => {
    surface.setSnapToGrid(false);
    await pickOnRail('ParallelDraw');
    const beside = { x: MIDDLE.x + 1, y: MIDDLE.y - 1 };
    const onCrease = () => canvas().resolveDrawPointOnCrease(beside, 5).point;
    expect(onCrease()).toEqual(beside);
    surface.addCrease(FROM, TO);
    expect(onCrease().x).toBeCloseTo(MIDDLE.x);
    expect(onCrease().y).toBeCloseTo(MIDDLE.y);
  });

  it('decides between a point and a crease by the grid and the pattern now', async () => {
    await pickOnRail('SymmetricDraw');
    const onGrid = { x: 0, y: 50 };
    const kindAt = (point: Point) => canvas().resolveFirstPickKind(point, 5, 2);
    expect(kindAt(onGrid)).toBe('point');
    expect(kindAt(MIDDLE)).toBe('point');
    surface.setSnapToGrid(false);
    expect(kindAt(onGrid)).toBe('line');
    surface.addCrease(FROM, TO);
    expect(kindAt(MIDDLE)).toBe('line');
  });

  it('moves the creases selected now by the snapping now', async () => {
    const down = () => canvas().resolveMoveSnap({ x: 0, y: 48 }, 5).delta.y;
    expect(down()).toBe(48);
    surface.select({ lines: [MOUNTAIN_LINE] });
    expect(down()).toBeCloseTo(50);
    surface.setSnapToGrid(false);
    expect(down()).toBe(48);
  });
});

describe('the crease lit up under the pointer', () => {
  it('can be one drawn since the tool was picked', async () => {
    await pickOnRail('ParallelDraw');
    surface.kernel.answerPreview = async () => EMPTY_PREVIEW;
    surface.addCrease(FROM, TO);
    await act(async () => canvas().onToolPreviewInput([MIDDLE], [9]));
    expect(canvas().toolCommandHighlightSegments).toEqual([{ a: FROM, b: TO }]);
  });
});

describe('the Eraser', () => {
  it('tells the canvas which line type its click takes', async () => {
    await pickOnRail('LineSegmentDelete');
    expect(canvas().eraseLineType).toBe('Any');
    await chooseOption('Erase line type', 'Valley');
    expect(canvas().eraseLineType).toBe('Valley');
  });
});

describe('the Tools button of a phone', () => {
  it('shows the tool and the line type in hand, and picks another', async () => {
    await pickOnRail('DrawCreaseFree');
    await pickLineType('Valley');
    expect(cpToolSurface()).toMatchObject({
      activeOperationId: 'DrawCreaseFree',
      activeLineColor: 'Blue2',
    });
    await act(async () => cpToolSurface()!.onSelectAction(cpActionByOperation('SquareBisector')!));
    expect(canvas().activeToolOperationId).toBe('SquareBisector');
    surface.unmount();
    expect(cpToolSurface()).toBeNull();
    await surface.mount();
  });
});
