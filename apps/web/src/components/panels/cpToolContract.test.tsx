import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { cpRailGroups } from '../../cp-workspace/toolCatalog/cpRailActions';
import {
  CP_TOOL_CONTRACT,
  WORLD_BEFORE,
  WORLD_CHANGES,
  canvas,
  canvasToolInput,
  commitOnce,
  committedCalls,
  createEditSurface,
  pickTool,
  previewOnce,
  previewedCalls,
  type World,
} from './cpToolContract.testSupport';
import { CreasePatternPanel } from './CreasePatternPanel';

/**
 * Every tool in Edit, from the button to what the kernel is asked for.
 *
 * A callback that keeps an old value sends it without anything looking wrong, so
 * each tool commits again after every change around it, with the tool still in
 * hand. The canvas is stubbed: what it draws is `scripts/cp-tools-check.mjs`'s.
 */
vi.mock('../../cp-workspace/CreasePatternWebglCanvas', async () => ({
  CreasePatternWebglCanvas: (await import('./cpToolContract.testSupport')).CanvasStub,
}));

// Room for a busy machine: a test that times out leaves the next one half a surface.
vi.setConfig({ testTimeout: 30_000 });

const surface = createEditSurface(CreasePatternPanel);

afterEach(() => surface.unmount());

describe('the table', () => {
  it('has a row for every tool on the rail, and for the tools without a button', () => {
    const onTheRail = cpRailGroups().flatMap(({ actions }) =>
      actions.flatMap((action) => (action.kind === 'command' ? [action.operationId] : []))
    );
    const byButton = CP_TOOL_CONTRACT.filter((row) => row.pick === 'button');
    expect([...new Set(byButton.map((row) => row.tool))].sort()).toEqual([...onTheRail].sort());

    const byOtherMeans = CP_TOOL_CONTRACT.filter((row) => row.pick !== 'button');
    expect(byOtherMeans.map((row) => row.tool).sort()).toEqual([
      'CreaseSetFoldAngle',
      'LengthenCreaseSameColor',
      'SelectPolygon',
      'UnselectPolygon',
    ]);
  });
});

describe('what each tool sends', () => {
  it.each(CP_TOOL_CONTRACT.map((row) => [row.name, row] as const))('%s', async (_name, row) => {
    await surface.mount({ toolOptions: row.toolOptions });
    await pickTool(surface, row);
    if (row.commit !== 'at once') {
      expect(surface.kernel.take(), 'picking the tool asks the kernel for nothing').toEqual([]);
    }
    expect(canvasToolInput(), 'what the canvas is told').toEqual(row.input);

    let world: World = WORLD_BEFORE;
    surface.select({ lines: world.lines, circles: world.circles });
    act(() => canvas().onSnapDistanceChange(world.snapDistance));

    const check = async (when: string) => {
      const previewed = await previewOnce(surface, row);
      // A mode may run another command with its own preview; the row says what it sends, below.
      if (!(world.optionChanged && row.option?.operation)) {
        expect.soft(previewed, `previewed ${when}`).toEqual(previewedCalls(row, world));
      }
      expect
        .soft(await commitOnce(surface, row), `sent ${when}`)
        .toEqual(committedCalls(row, world));
      expect.soft(canvasToolInput(), `still in hand ${when}`).toEqual(row.input);
    };

    await check('at first');
    for (const change of WORLD_CHANGES) {
      if (change.applies?.(row) === false) continue;
      await change.make(surface, row);
      world = { ...world, ...change.world };
      await check(`after ${change.name} changed`);
    }
  });
});
