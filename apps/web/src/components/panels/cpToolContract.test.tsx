import { afterEach, describe, expect, it, vi } from 'vitest';
import { cpRailGroups } from '../../cp-workspace/toolCatalog/cpRailActions';
import { CP_TOOL_CONTRACT, createEditSurface, holdToRow } from './cpToolContract.testSupport';
import { CreasePatternPanel } from './CreasePatternPanel';

/**
 * Every tool in Edit, from the button to what the kernel is asked for.
 *
 * The canvas is stubbed: what it draws is `scripts/cp-tools-check.mjs`'s. The
 * crease pattern editor's window is held to the same table, in
 * `cp-editor/CpEditorToolContract.test.tsx`.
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
  it.each(CP_TOOL_CONTRACT.map((row) => [row.name, row] as const))('%s', (_name, row) =>
    holdToRow(surface, row)
  );
});
