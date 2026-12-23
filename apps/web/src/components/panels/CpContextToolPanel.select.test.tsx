import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditCpEditorProvider } from '../../cp-workspace/editing/EditCpEditorProvider';
import { cpCommandByOperation } from '../../lib/oristudioCpCommands';
import { cpActionByOperation } from '../../lib/oristudioCpActions';
import { emptyOristudioCpSelection } from '../../lib/creasePatternViewport';
import {
  DEFAULT_ORISTUDIO_CP_TOOL_OPTIONS,
  type OristudioCpToolOptions,
} from '../../lib/oristudioCpToolSettings';
import { CpContextToolPanel } from './CpContextToolPanel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement | null = null;
let container: HTMLElement | null = null;

beforeAll(() => {
  // What Radix's select asks of the DOM, which jsdom does not have.
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => undefined;
  Element.prototype.scrollIntoView ??= () => undefined;
});

beforeEach(() => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
  );
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  container = document.createElement('div');
  container.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: 764, bottom: 700, width: 764, height: 700 }) as DOMRect;
  document.body.appendChild(container);
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  container?.remove();
  root = null;
  host = null;
  container = null;
  localStorage.clear();
  vi.unstubAllGlobals();
});

function renderEraser(
  setOptions: (update: (current: OristudioCpToolOptions) => OristudioCpToolOptions) => void
) {
  const action = cpActionByOperation('LineSegmentDelete');
  const command = cpCommandByOperation('LineSegmentDelete');
  if (!action || !command) throw new Error('no eraser');
  act(() => {
    root?.render(
      <EditCpEditorProvider>
        <CpContextToolPanel
          container={container}
          action={action}
          command={command}
          options={{ ...DEFAULT_ORISTUDIO_CP_TOOL_OPTIONS, customLineType: 'Mountain' }}
          setOptions={setOptions as never}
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
        />
      </EditCpEditorProvider>
    );
  });
}

const pointer = (type: string) =>
  new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    pointerId: 1,
    pointerType: 'mouse',
  });
const options = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')];

/*
 * The line-type filters were native selects, and the Linux desktop build draws
 * a native select's list as a WebKitGTK popup: it closed as the opening press
 * was released, and ran off the bottom of the window. They are the app's own
 * dropdown now, which survives that release and stays inside the window.
 */
describe('CpContextToolPanel line-type filter', () => {
  it('is the app dropdown, not a native select', () => {
    renderEraser(() => {});
    expect(document.querySelector('select')).toBeNull();
    const trigger = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Erase line type"]'
    );
    expect(trigger?.getAttribute('role')).toBe('combobox');
    expect(trigger?.textContent).toBe('Mountain');
  });

  it('stays open when the press that opened it is released, then sets the filter', () => {
    const setOptions = vi.fn();
    renderEraser(setOptions);
    const trigger = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Erase line type"]'
    )!;

    act(() => {
      trigger.dispatchEvent(pointer('pointerdown'));
    });
    act(() => {
      trigger.dispatchEvent(pointer('pointerup'));
      trigger.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(options().map((option) => option.textContent)).toEqual([
      'Any',
      'Edge',
      'M/V',
      'Mountain',
      'Valley',
      'Auxiliary',
    ]);

    act(() => {
      options()
        .find((option) => option.textContent === 'Auxiliary')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(setOptions).toHaveBeenCalledTimes(1);
    const update = setOptions.mock.calls[0][0] as (
      current: OristudioCpToolOptions
    ) => OristudioCpToolOptions;
    expect(update(DEFAULT_ORISTUDIO_CP_TOOL_OPTIONS).customLineType).toBe('Aux');
  });
});
