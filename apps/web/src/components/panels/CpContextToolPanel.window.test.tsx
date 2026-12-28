import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { fakeCpEditor } from '../../cp-editor/cpEditorController.testSupport';
import { CpEditorProvider } from '../../cp-editor/CpEditorContext';
import { emptyOristudioCpSelection } from '../../lib/creasePatternViewport';
import { cpActionById } from '../../lib/oristudioCpActions';
import { cpCommandByOperation } from '../../lib/oristudioCpCommands';
import { DEFAULT_ORISTUDIO_CP_TOOL_OPTIONS } from '../../lib/oristudioCpToolSettings';
import { CpContextToolPanel } from './CpContextToolPanel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SEAM = 700;
let root: Root;
let viewport: HTMLElement;

beforeEach(() => {
  viewport = document.createElement('div');
  // jsdom lays nothing out, so what the window is placed by has to be stated.
  viewport.getBoundingClientRect = () => new DOMRect(0, 0, SEAM, 600);
  root = createRoot(document.createElement('div'));
});

afterEach(() => act(() => root.unmount()));

function windowFor(props: Pick<ComponentProps<typeof CpContextToolPanel>, 'inside' | 'height'>) {
  act(() =>
    root.render(
      <CpEditorProvider controller={fakeCpEditor()}>
        <CpContextToolPanel
          container={viewport}
          action={cpActionById('cp.action.draw-crease-restricted')}
          command={cpCommandByOperation('DrawCreaseRestricted')!}
          options={DEFAULT_ORISTUDIO_CP_TOOL_OPTIONS}
          setOptions={() => {}}
          activeLineColor="Red1"
          measurements={[]}
          onHoverMeasurement={() => {}}
          measureUnit="paper"
          measureAngleUnit="deg"
          measureScale={{ paperEdge: 400, gridWidth: 25, paperEdgeMm: 150 }}
          onMeasureUnitChange={() => {}}
          onMeasureAngleUnitChange={() => {}}
          onMeasurePaperEdgeMmChange={() => {}}
          pendingPointCount={0}
          selection={emptyOristudioCpSelection()}
          {...props}
        />
      </CpEditorProvider>
    )
  );
  const frame = document.querySelector<HTMLElement>('[aria-label="Crease pattern tool options"]')!;
  return { right: parseFloat(frame.style.left) + parseFloat(frame.style.width), frame };
}

it('stays on the canvas and leaves it in view for the screen that asks', () => {
  const edit = windowFor({});
  expect(edit.right).toBeGreaterThan(SEAM);
  expect(edit.frame.dataset.height).toBeUndefined();

  const other = windowFor({ inside: true, height: 'capped' });
  expect(other.right).toBeLessThan(SEAM);
  expect(other.frame.dataset.height).toBe('capped');
});
