import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cpCommandByOperation } from '../../lib/oristudioCpCommands';
import { emptyOristudioCpSelection } from '../../lib/creasePatternViewport';
import {
  DEFAULT_ORISTUDIO_CP_TOOL_OPTIONS,
  type OristudioCpToolOptions,
} from '../../lib/oristudioCpToolSettings';
import { allByRole, byRole } from '../../test/roleQueries';
import { CpContextToolPanel } from './CpContextToolPanel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  // What Radix's select asks of an element that jsdom does not implement.
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
});

let root: Root | null = null;
let host: HTMLElement | null = null;
let container: HTMLElement | null = null;

beforeEach(() => {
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
});

function renderEraser(setOptions: (update: (current: OristudioCpToolOptions) => OristudioCpToolOptions) => void) {
  const command = cpCommandByOperation('LineSegmentDelete');
  if (!command) throw new Error('no LineSegmentDelete command');
  act(() => {
    root?.render(
      <CpContextToolPanel
        container={container}
        action={undefined}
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
    );
  });
}

/** A mouse pointer event at a fixed spot, as jsdom has no `PointerEvent`. */
function pointer(type: 'pointerdown' | 'pointerup', target: EventTarget) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: 10, clientY: 10 });
  Object.defineProperty(event, 'pointerType', { value: 'mouse' });
  Object.defineProperty(event, 'pageX', { value: 10 });
  Object.defineProperty(event, 'pageY', { value: 10 });
  act(() => {
    target.dispatchEvent(event);
  });
}

/*
 * The eraser's line-type filter was a native `<select>`. On the Linux desktop
 * shell WebKitGTK draws that list itself with the current option over the
 * control, so the release ending the opening click picked it and the list
 * closed at once; and a list centred on its current option ran off the bottom
 * of the screen. The filter is the app's own select now: its list lives in the
 * page, opens on press and stays open through a release that did not move.
 */
describe('CpContextToolPanel line-type select', () => {
  it('is not a native select', () => {
    renderEraser(() => {});
    expect(document.querySelector('select')).toBeNull();
    const trigger = byRole(document.body, 'combobox', 'Erase line type');
    expect(trigger.textContent).toContain('Mountain');
  });

  it('stays open through the release that ends the opening click, then picks an option', () => {
    const setOptions = vi.fn();
    renderEraser(setOptions);
    const trigger = byRole(document.body, 'combobox', 'Erase line type');

    pointer('pointerdown', trigger);
    pointer('pointerup', trigger);

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const options = allByRole(document.body, 'option');
    expect(options.map((option) => option.textContent)).toEqual([
      'Any',
      'Edge',
      'M/V',
      'Mountain',
      'Valley',
      'Auxiliary',
    ]);
    expect(setOptions).not.toHaveBeenCalled();

    const aux = options.find((option) => option.textContent === 'Auxiliary');
    if (!aux) throw new Error('no Auxiliary option');
    pointer('pointerdown', aux);
    pointer('pointerup', aux);

    expect(setOptions).toHaveBeenCalledTimes(1);
    const update = setOptions.mock.calls[0][0] as (current: OristudioCpToolOptions) => OristudioCpToolOptions;
    expect(update(DEFAULT_ORISTUDIO_CP_TOOL_OPTIONS).customLineType).toBe('Aux');
  });
});
