import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditCpEditorProvider } from '../../cp-workspace/editing/EditCpEditorProvider';
import type { OristudioCpDocumentState } from '../../engine/oristudioCpTypes';
import { createStarterOristudioCpDocument } from '../../lib/oristudioCpStarterDocument';
import { useSettingsStore } from '../../store/settingsStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { CpViewControlsPanel } from './CpViewControlsPanel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  root = null;
  container?.remove();
  container = null;
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  useSettingsStore.setState(useSettingsStore.getInitialState(), true);
  localStorage.clear();
});

function editableCpState(): OristudioCpDocumentState {
  return {
    handle: 1,
    loadSerial: 1,
    geometry: null,
    source: { format: 'cp', filename: 'editable.cp', path: null },
    operationDescriptors: [],
    lastCommandResult: null,
    summary: {
      title: 'editable',
      line_segments: 4,
      circles: 0,
      points: 0,
      aux_line_segments: 0,
      texts: 0,
      can_save_as_cp: true,
      is_empty: false,
    },
    document: createStarterOristudioCpDocument('editable'),
  };
}

function renderPanel(
  state: Partial<ReturnType<typeof useWorkspaceStore.getState>>,
  panel: ReactElement = <CpViewControlsPanel />
) {
  useWorkspaceStore.setState({ ...useWorkspaceStore.getInitialState(), ...state }, true);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(<EditCpEditorProvider>{panel}</EditCpEditorProvider>);
  });
  return container;
}

function setNumberInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function commitNumberInput(input: HTMLInputElement, value: string) {
  act(() => {
    input.focus();
  });
  setNumberInputValue(input, value);
  act(() => {
    input.blur();
  });
}

describe('CpViewControlsPanel', () => {
  it('leaves out the foldability rows, and those alone, where issues always show', () => {
    const controls = (view: HTMLElement) =>
      [...view.querySelectorAll('button, input')].map(
        (control) => control.getAttribute('aria-label') ?? control.textContent
      );
    const state = { oristudioCpDocument: editableCpState() };
    const all = controls(renderPanel(state));
    act(() => root?.unmount());
    container?.remove();
    const without = controls(renderPanel(state, <CpViewControlsPanel foldabilityRows={false} />));
    const left = all.filter((name) => !without.includes(name));
    expect(left).toEqual(['Foldability issues', 'More foldability settings']);
    expect(without).toEqual(all.filter((name) => !left.includes(name)));
  });

  it("puts a screen's own row above Grid", () => {
    const view = renderPanel(
      { oristudioCpDocument: editableCpState() },
      <CpViewControlsPanel firstRow={<button type="button">Its own</button>} />
    );
    const [first, second] = view.querySelectorAll('button');
    expect(first.textContent).toBe('Its own');
    expect(second.getAttribute('aria-label')).toBe('Grid');
  });

  it('prompts to open a crease pattern when none is editable', () => {
    const view = renderPanel({ oristudioCpDocument: null });
    expect(view.textContent).toContain('Open an editable crease pattern');
    expect(view.querySelector('input[aria-label="Grid size"]')).toBeNull();
  });

  it('toggles grid, snapping, and foldability-issue visibility and edits grid size', () => {
    const setOristudioCpGridSize = vi.fn(async () => true);
    const view = renderPanel({
      oristudioCpDocument: editableCpState(),
      setOristudioCpGridSize,
    });

    const gridToggle = view.querySelector<HTMLButtonElement>('button[aria-label="Grid"]');
    act(() => gridToggle?.click());
    expect(useWorkspaceStore.getState().oristudioCpViewport.gridVisible).toBe(false);

    const snapToggle = view.querySelector<HTMLButtonElement>('button[aria-label="Snapping"]');
    act(() => snapToggle?.click());
    expect(useWorkspaceStore.getState().oristudioCpViewport.snapToGrid).toBe(false);
    expect(useWorkspaceStore.getState().oristudioCpViewport.snapToVertices).toBe(false);
    expect(useWorkspaceStore.getState().oristudioCpViewport.snapToLines).toBe(false);

    const camvToggle = view.querySelector<HTMLButtonElement>(
      'button[aria-label="Foldability issues"]'
    );
    act(() => camvToggle?.click());
    expect(useWorkspaceStore.getState().oristudioCpViewport.camvIssuesVisible).toBe(false);

    const gridSizeInput = view.querySelector<HTMLInputElement>('input[aria-label="Grid size"]');
    expect(gridSizeInput?.value).toBe('8');
    if (!gridSizeInput) throw new Error('Grid size input did not render');

    commitNumberInput(gridSizeInput, '16');
    expect(setOristudioCpGridSize).toHaveBeenLastCalledWith(16);

    commitNumberInput(gridSizeInput, '0');
    expect(setOristudioCpGridSize).toHaveBeenLastCalledWith(1);
  });

  it('adjusts line style, line width, and point size render options', () => {
    const view = renderPanel({ oristudioCpDocument: editableCpState() });

    expect(view.querySelector('button[aria-label="Line style"]')).not.toBeNull();

    const widthInput = view.querySelector<HTMLInputElement>('input[aria-label="Line width"]');
    expect(widthInput?.value).toBe('1');
    if (!widthInput) throw new Error('Line width input did not render');
    commitNumberInput(widthInput, '3');
    expect(useWorkspaceStore.getState().oristudioCpViewport.lineWidth).toBe(3);
    // Out-of-range widths clamp to the Oriedita [1, 8] range.
    commitNumberInput(widthInput, '99');
    expect(useWorkspaceStore.getState().oristudioCpViewport.lineWidth).toBe(8);

    const pointInput = view.querySelector<HTMLInputElement>('input[aria-label="Point size"]');
    if (!pointInput) throw new Error('Point size input did not render');
    commitNumberInput(pointInput, '4');
    expect(useWorkspaceStore.getState().oristudioCpViewport.pointSize).toBe(4);
  });

  it('steps line width and point size on the click, with no Enter needed', () => {
    const view = renderPanel({ oristudioCpDocument: editableCpState() });

    const increaseWidth = view.querySelector<HTMLButtonElement>(
      'button[aria-label="Increase Line width"]'
    );
    act(() => increaseWidth?.click());
    expect(useWorkspaceStore.getState().oristudioCpViewport.lineWidth).toBe(2);

    const decreaseWidth = view.querySelector<HTMLButtonElement>(
      'button[aria-label="Decrease Line width"]'
    );
    act(() => decreaseWidth?.click());
    expect(useWorkspaceStore.getState().oristudioCpViewport.lineWidth).toBe(1);
    // Line width bottoms out at 1, so there is nothing left to take away.
    expect(decreaseWidth?.disabled).toBe(true);

    const increasePoint = view.querySelector<HTMLButtonElement>(
      'button[aria-label="Increase Point size"]'
    );
    act(() => increasePoint?.click());
    expect(useWorkspaceStore.getState().oristudioCpViewport.pointSize).toBe(2);
  });

  it('sizes aux lines by quarters, a little thinner than Line width until set', () => {
    const view = renderPanel({ oristudioCpDocument: editableCpState() });
    const auxWidth = view.querySelector<HTMLInputElement>('input[aria-label="Aux line width"]');
    if (!auxWidth) throw new Error('Aux line width input did not render');
    expect(auxWidth.value).toBe('0.75');

    // Unset, it follows Line width.
    const lineWidth = view.querySelector<HTMLInputElement>('input[aria-label="Line width"]');
    if (!lineWidth) throw new Error('Line width input did not render');
    commitNumberInput(lineWidth, '2');
    expect(auxWidth.value).toBe('1.5');
    expect(useSettingsStore.getState().cpAuxLineWidth).toBeNull();

    // A step is a quarter, and sets it.
    const increase = view.querySelector<HTMLButtonElement>(
      'button[aria-label="Increase Aux line width"]'
    );
    act(() => increase?.click());
    expect(useSettingsStore.getState().cpAuxLineWidth).toBe(1.75);

    commitNumberInput(auxWidth, '0.6');
    expect(useSettingsStore.getState().cpAuxLineWidth).toBe(0.5);

    // Set, Line width no longer moves it.
    commitNumberInput(lineWidth, '4');
    expect(auxWidth.value).toBe('0.5');
  });

  it('hides aux lines app-wide, and takes their width out of reach while they are', () => {
    const view = renderPanel({ oristudioCpDocument: editableCpState() });
    const toggle = view.querySelector<HTMLButtonElement>('button[aria-label="Aux lines"]');
    act(() => toggle?.click());
    expect(useSettingsStore.getState().cpAuxLinesVisible).toBe(false);
    // Not saved with the project: the viewport carries no aux setting.
    expect(useWorkspaceStore.getState().oristudioCpViewport).not.toHaveProperty('auxLinesVisible');
    expect(
      view.querySelector<HTMLInputElement>('input[aria-label="Aux line width"]')?.disabled
    ).toBe(true);
  });

  it('edits advanced grid options through the expandable settings section', () => {
    const updateOristudioCpGrid = vi.fn(async () => true);
    const view = renderPanel({
      oristudioCpDocument: editableCpState(),
      updateOristudioCpGrid,
    });

    // The section expands inline within the panel rather than as a popover.
    expect(view.querySelector('[data-section-body]')).toBeNull();
    const toggle = view.querySelector<HTMLButtonElement>('[data-section-toggle]');
    act(() => toggle?.click());
    expect(view.querySelector('[data-section-body]')).not.toBeNull();

    const angleInput = view.querySelector<HTMLInputElement>('input[aria-label="Angle"]');
    expect(angleInput?.value).toBe('90');
    if (!angleInput) throw new Error('Angle input did not render');
    commitNumberInput(angleInput, '30');
    expect(updateOristudioCpGrid).toHaveBeenLastCalledWith(
      { grid_angle: 30 },
      'Set grid angle to 30°'
    );

    // Out-of-range angle is clamped to Oriedita's [1, 179] window.
    commitNumberInput(angleInput, '400');
    expect(updateOristudioCpGrid).toHaveBeenLastCalledWith(
      { grid_angle: 179 },
      'Set grid angle to 179°'
    );

    const xConstant = view.querySelector<HTMLInputElement>(
      'input[aria-label="X scale constant term"]'
    );
    if (!xConstant) throw new Error('X scale input did not render');
    commitNumberInput(xConstant, '2');
    expect(updateOristudioCpGrid).toHaveBeenLastCalledWith(
      { grid_xa: 2, grid_xb: 0, grid_xc: 1 },
      'Set grid X scale'
    );

    const diagonalToggle = view.querySelector<HTMLButtonElement>(
      'button[aria-label="Diagonal gridlines"]'
    );
    act(() => diagonalToggle?.click());
    expect(updateOristudioCpGrid).toHaveBeenLastCalledWith(
      { draw_diagonal_gridlines: true },
      'Show diagonal gridlines'
    );

    const reset = [...view.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent?.trim() === 'Reset grid shape'
    );
    act(() => reset?.click());
    expect(updateOristudioCpGrid).toHaveBeenLastCalledWith(
      {
        grid_xa: 1,
        grid_xb: 0,
        grid_xc: 1,
        grid_ya: 1,
        grid_yb: 0,
        grid_yc: 1,
        grid_angle: 90,
      },
      'Reset grid shape'
    );
  });
});
