import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ActionField,
  ColorField,
  DirectionField,
  PropertyField,
  PropertySheet,
  RevealField,
} from '../../lib/propertyDescriptors';
import { TooltipProvider } from '../ui/Tooltip';
import { PropertySheetView } from './PropertySheetView';

/**
 * The generic renderer: one field of every kind, and the protocol each kind
 * commits through. The assertions are about *when* the descriptor's functions
 * are called — once per recorded change, never per input event — because that
 * is the contract a catalog relies on for "one undo entry per gesture".
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(sheet: PropertySheet, onCommit = vi.fn()) {
  act(() => {
    root?.render(
      <TooltipProvider>
        <PropertySheetView
          sheet={sheet}
          surfaceProps={{ 'data-test-surface': '' }}
          onCommit={onCommit}
        />
      </TooltipProvider>
    );
  });
  return onCommit;
}

function sheetOf(...fields: PropertyField[]): PropertySheet {
  return {
    kind: 'test',
    targetId: 't1',
    title: 'Thing',
    subtitle: '10 × 10',
    icon: 'image',
    sections: [{ id: 'main', fields }],
  };
}

/** The control named `label`, by accessible name or by the row label pointing at it. */
function input(label: string): HTMLInputElement {
  const byName = container?.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
  if (byName) return byName;
  const rowLabel = [...(container?.querySelectorAll<HTMLLabelElement>('label[for]') ?? [])].find(
    (candidate) => candidate.textContent === label
  );
  const element = rowLabel ? document.getElementById(rowLabel.htmlFor) : null;
  expect(element, label).not.toBeNull();
  return element as HTMLInputElement;
}

function fire(element: Element, type: string, init: EventInit = {}) {
  act(() => {
    element.dispatchEvent(new Event(type, { bubbles: true, ...init }));
  });
}

/** Set a native input's value the way a user would, then fire `input`. */
function type(element: HTMLInputElement, value: string, event: 'input' | 'change' = 'input') {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(element, value);
    element.dispatchEvent(new Event(event, { bubbles: true }));
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

describe('PropertySheetView', () => {
  it('shows the header and marks the surface', () => {
    render(sheetOf());
    const sheet = container?.querySelector('[data-property-sheet]');
    expect(sheet?.getAttribute('data-test-surface')).toBe('');
    expect(sheet?.querySelector('header h2')?.textContent).toBe('Thing');
    expect(sheet?.querySelector('[data-property-sheet-subtitle]')?.textContent).toBe('10 × 10');
    expect(sheet?.querySelector('header svg')).not.toBeNull();
  });

  it('hides a not-applicable field and disables an unsupported one with its reason', () => {
    render(
      sheetOf(
        {
          id: 'gone',
          kind: 'toggle',
          label: 'Gone',
          support: 'not-applicable',
          protocol: 'discrete',
          value: true,
          commit: vi.fn(),
        },
        {
          id: 'inert',
          kind: 'toggle',
          label: 'Inert',
          support: 'unsupported',
          reason: 'Refold first',
          protocol: 'discrete',
          value: true,
          commit: vi.fn(),
        }
      )
    );
    expect(container?.querySelector('[aria-label="Gone"]')).toBeNull();
    // The untitled section is the sheet's plain body, there while one row shows.
    expect(
      container?.querySelector('[data-property-sheet-section] [data-field-row]')
    ).not.toBeNull();
    const row = container?.querySelector('[data-field-row]');
    expect(row?.getAttribute('data-disabled')).toBe('true');
    expect(row?.getAttribute('title')).toBe('Refold first');
  });

  it('renders nothing for a section with no visible field', () => {
    render(
      sheetOf({
        id: 'gone',
        kind: 'toggle',
        label: 'Gone',
        support: 'not-applicable',
        protocol: 'discrete',
        value: true,
        commit: vi.fn(),
      })
    );
    expect(container?.querySelector('[data-property-sheet-section]')).toBeNull();
  });

  it('commits a toggle, a select and a segmented control once each, skipping a no-op', () => {
    const toggle = vi.fn();
    const select = vi.fn();
    const segmented = vi.fn();
    const onCommit = render(
      sheetOf(
        {
          id: 'shadows',
          kind: 'toggle',
          label: 'Shadows',
          support: 'supported',
          protocol: 'discrete',
          value: false,
          commit: toggle,
        },
        {
          id: 'style',
          kind: 'select',
          label: 'Style',
          support: 'supported',
          options: [
            { id: 'a', label: 'A' },
            { id: 'b', label: 'B' },
          ],
          protocol: 'discrete',
          value: 'a',
          commit: select,
        },
        {
          id: 'side',
          kind: 'segmented',
          label: 'Side',
          support: 'supported',
          options: [
            { id: 'front', label: 'Front' },
            { id: 'back', label: 'Back' },
          ],
          protocol: 'discrete',
          value: 'front',
          commit: segmented,
        }
      )
    );

    act(() => container?.querySelector<HTMLButtonElement>('[role="switch"]')?.click());
    expect(toggle).toHaveBeenCalledWith(true);

    const options = [...container!.querySelectorAll<HTMLButtonElement>('[role="group"] button')];
    act(() => options.find((option) => option.textContent === 'Front')?.click());
    expect(segmented).not.toHaveBeenCalled();
    act(() => options.find((option) => option.textContent === 'Back')?.click());
    expect(segmented).toHaveBeenCalledWith('back');

    // The select's list is portalled and Radix-driven; the row's guard is the
    // same as the segmented one's, pinned through it above.
    expect(select).not.toHaveBeenCalled();
    expect(onCommit.mock.calls.map(([id]) => id)).toEqual(['shadows', 'side']);
  });

  it('commits a number draft on Enter and a text draft on blur, once each', () => {
    const number = vi.fn();
    const text = vi.fn();
    const onCommit = render(
      sheetOf(
        {
          id: 'rotation',
          kind: 'number',
          label: 'Rotation',
          support: 'supported',
          step: 1,
          protocol: 'draft',
          value: 10,
          commit: number,
        },
        {
          id: 'name',
          kind: 'text',
          label: 'Name',
          support: 'supported',
          protocol: 'draft',
          value: 'old',
          commit: text,
        }
      )
    );

    const rotation = input('Rotation');
    act(() => rotation.focus());
    type(rotation, '45');
    act(() =>
      rotation.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    );
    expect(number).toHaveBeenCalledTimes(1);
    expect(number).toHaveBeenCalledWith(45);

    const name = input('Name');
    type(name, 'new');
    fire(name, 'focusout');
    expect(text).toHaveBeenCalledTimes(1);
    expect(text).toHaveBeenCalledWith('new');
    expect(onCommit.mock.calls.map(([id]) => id)).toEqual(['rotation', 'name']);
  });

  it('reads a live value for a number row while one moves', () => {
    let current = 30;
    const listeners = new Set<() => void>();
    render(
      sheetOf({
        id: 'yaw',
        kind: 'number',
        label: 'Yaw',
        support: 'supported',
        protocol: 'draft',
        value: 10,
        live: {
          read: () => current,
          subscribe: (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
        },
        commit: vi.fn(),
      })
    );
    expect(input('Yaw').value).toBe('30');
    act(() => {
      current = 31;
      for (const listener of listeners) listener();
    });
    expect(input('Yaw').value).toBe('31');
  });

  it('runs a slider drag as begin once, updates per move, end once', () => {
    const begin = vi.fn(() => true);
    const update = vi.fn();
    const end = vi.fn();
    const onCommit = render(
      sheetOf({
        id: 'opacity',
        kind: 'slider',
        label: 'Opacity',
        support: 'supported',
        undoLabel: 'Adjust opacity',
        min: 0,
        max: 1,
        step: 0.01,
        protocol: 'continuous',
        value: 1,
        begin,
        update,
        end,
        held: false,
      })
    );
    const slider = input('Opacity');
    type(slider, '0.5');
    type(slider, '0.4');
    // The native `change` on release, which carries no new value.
    fire(slider, 'change');
    expect(begin).toHaveBeenCalledTimes(1);
    expect(update.mock.calls.map(([value]) => value)).toEqual([0.5, 0.4]);
    expect(end).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith('opacity');
  });

  it('writes nothing through a refused slider begin, and disables a held row', () => {
    const update = vi.fn();
    const end = vi.fn();
    const onCommit = render(
      sheetOf(
        {
          id: 'opacity',
          kind: 'slider',
          label: 'Opacity',
          support: 'supported',
          min: 0,
          max: 1,
          protocol: 'continuous',
          value: 1,
          begin: () => false,
          update,
          end,
          held: false,
        },
        {
          id: 'held',
          kind: 'slider',
          label: 'Held',
          support: 'supported',
          min: 0,
          max: 1,
          protocol: 'continuous',
          value: 1,
          begin: () => true,
          update: vi.fn(),
          end: vi.fn(),
          held: true,
        }
      )
    );
    const slider = input('Opacity');
    type(slider, '0.5');
    fire(slider, 'change');
    expect(update).not.toHaveBeenCalled();
    expect(end).not.toHaveBeenCalled();
    expect(onCommit).not.toHaveBeenCalled();
    expect(input('Held').disabled).toBe(true);
  });

  it('runs a colour pick as begin once, updates per move, end on blur', () => {
    const begin = vi.fn(() => true);
    const update = vi.fn();
    const end = vi.fn();
    const onCommit = render(
      sheetOf({
        id: 'frontColor',
        kind: 'color',
        label: 'Front colour',
        support: 'supported',
        protocol: 'continuous',
        value: '#ffff32',
        begin,
        update,
        end,
        held: false,
      })
    );
    const swatch = input('Front colour');
    type(swatch, '#ff0000', 'change');
    type(swatch, '#00ff00', 'change');
    expect(begin).toHaveBeenCalledTimes(1);
    expect(update.mock.calls.map(([value]) => value)).toEqual(['#ff0000', '#00ff00']);
    expect(end).not.toHaveBeenCalled();

    fire(swatch, 'focusout');
    expect(end).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith('frontColor');

    // A blur with nothing picked ends nothing and counts nothing.
    fire(swatch, 'focusout');
    expect(end).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('refuses a colour pick for the whole pick, then asks again on the next', () => {
    let allowed = false;
    const begin = vi.fn(() => allowed);
    const update = vi.fn();
    render(
      sheetOf({
        id: 'frontColor',
        kind: 'color',
        label: 'Front colour',
        support: 'supported',
        protocol: 'continuous',
        value: '#ffff32',
        begin,
        update,
        end: vi.fn(),
        held: false,
      })
    );
    const swatch = input('Front colour');
    type(swatch, '#ff0000', 'change');
    type(swatch, '#00ff00', 'change');
    expect(begin).toHaveBeenCalledTimes(1);
    expect(update).not.toHaveBeenCalled();

    fire(swatch, 'focusout');
    allowed = true;
    type(swatch, '#0000ff', 'change');
    expect(begin).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenCalledWith('#0000ff');
  });

  it('offers a reset as the row affordance and counts it as a commit', () => {
    const reset = vi.fn();
    const onCommit = render(
      sheetOf({
        id: 'yaw',
        kind: 'number',
        label: 'Yaw',
        support: 'supported',
        protocol: 'draft',
        value: 10,
        reset,
        commit: vi.fn(),
      })
    );
    const button = container?.querySelector<HTMLButtonElement>('[data-field-reset]');
    expect(button?.getAttribute('aria-label')).toBe('Reset Yaw to default');
    act(() => button?.click());
    expect(reset).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith('yaw');
  });

  // A toggle's reset is the switch itself: no button beside it to move it,
  // a note under the label while pinned, and a switch back to the inherited
  // value clears the pin instead of pinning a value that agrees with it.
  it('marks a pinned toggle "Overridden" and resets it when switched back to what it inherits', () => {
    const toggle = (value: boolean, pinned: boolean) => ({
      id: 'lighting',
      kind: 'toggle' as const,
      label: 'Lighting',
      support: 'supported' as const,
      protocol: 'discrete' as const,
      value,
      inherited: true,
      commit: vi.fn(),
      reset: pinned ? vi.fn() : undefined,
    });
    const switchOf = () => container?.querySelector<HTMLButtonElement>('button[role="switch"]');
    const note = () => container?.querySelector('[data-field-note]');

    const following = toggle(true, false);
    let onCommit = render(sheetOf(following));
    expect(note()?.textContent).toBe('');
    act(() => switchOf()?.click());
    expect(following.commit).toHaveBeenCalledWith(false);
    expect(onCommit).toHaveBeenCalledWith('lighting');

    const pinned = toggle(false, true);
    onCommit = render(sheetOf(pinned));
    expect(container?.querySelector('[data-field-reset]')).toBeNull();
    expect(container?.querySelector('button[aria-label="Reset Lighting to default"]')).toBeNull();
    expect(note()?.textContent).toBe('Overridden');
    act(() => switchOf()?.click());
    expect(pinned.reset).toHaveBeenCalledTimes(1);
    expect(pinned.commit).not.toHaveBeenCalled();
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith('lighting');
  });

  it('disables an unsupported colour’s reset with it, unless its pin outlives the control', () => {
    const colour = (id: string, extra: Partial<ColorField>): ColorField => ({
      id,
      kind: 'color',
      label: id,
      support: 'unsupported',
      reason: 'Moot here',
      protocol: 'continuous',
      value: '#123456',
      begin: vi.fn(() => true),
      update: vi.fn(),
      end: vi.fn(),
      held: false,
      reset: vi.fn(),
      ...extra,
    });
    const inert = colour('inert', {});
    const moot = colour('moot', { resetWhileUnsupported: true });
    const onCommit = render(sheetOf(inert, moot));
    const resetOf = (label: string) =>
      container?.querySelector<HTMLButtonElement>(`button[aria-label="Reset ${label} to default"]`);
    expect(input('inert').disabled).toBe(true);
    expect(input('moot').disabled).toBe(true);
    expect(resetOf('inert')?.disabled).toBe(true);
    expect(resetOf('moot')?.disabled).toBe(false);
    act(() => resetOf('moot')?.click());
    expect(moot.reset).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith('moot');

    // Another surface holding the bracket still disables it.
    render(sheetOf(colour('moot', { resetWhileUnsupported: true, held: true })));
    expect(resetOf('moot')?.disabled).toBe(true);
  });

  it('puts the object’s verbs at the end of its header, and reports each press', () => {
    const exportRun = vi.fn();
    const deleteRun = vi.fn();
    const onAction = vi.fn();
    act(() => {
      root?.render(
        <TooltipProvider>
          <PropertySheetView
            sheet={{
              ...sheetOf(),
              actions: [
                { id: 'export', label: 'Export…', icon: 'export', disabled: false, run: exportRun },
                {
                  id: 'delete',
                  label: 'Delete',
                  icon: 'delete',
                  disabled: true,
                  hint: 'Not now',
                  run: deleteRun,
                },
              ],
            }}
            onAction={onAction}
          />
        </TooltipProvider>
      );
    });
    const header = container?.querySelector('[data-property-sheet] header');
    const verbs = [...(header?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
    expect(verbs.map((verb) => verb.getAttribute('aria-label'))).toEqual(['Export…', 'Delete']);
    expect(verbs[1]?.disabled).toBe(true);
    act(() => verbs[0]?.click());
    expect(exportRun).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith('export');
    expect(deleteRun).not.toHaveBeenCalled();
  });

  it('lays a stacked choice across the row, under its label, and commits a change once', () => {
    const commit = vi.fn();
    const onCommit = render(
      sheetOf({
        id: 'displayStyle',
        kind: 'segmented',
        layout: 'stacked',
        label: 'Render as',
        support: 'supported',
        options: [
          { id: 'paper', label: 'Paper' },
          { id: 'xray', label: 'X-ray' },
        ],
        protocol: 'discrete',
        value: 'paper',
        commit,
      })
    );
    // Not a label-beside row: the label stands over the control.
    expect(container?.querySelector('[data-field-row]')).toBeNull();
    // Named by the label over it, once: no aria-label repeating it.
    const group = [...(container?.querySelectorAll('[role="group"]') ?? [])].find(
      (candidate) =>
        document.getElementById(candidate.getAttribute('aria-labelledby') ?? '')?.textContent ===
        'Render as'
    );
    expect(group?.hasAttribute('aria-label')).toBe(false);
    const options = [...(group?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
    act(() => options.find((option) => option.textContent === 'Paper')?.click());
    expect(commit).not.toHaveBeenCalled();
    act(() => options.find((option) => option.textContent === 'X-ray')?.click());
    expect(commit).toHaveBeenCalledWith('xray');
    expect(onCommit.mock.calls).toEqual([['displayStyle']]);
  });

  it.each(['beside', 'stacked'] as const)(
    'greys the one choice a %s field holds back, which commits nothing',
    (layout) => {
      const commit = vi.fn();
      render(
        sheetOf({
          id: 'displayStyle',
          kind: 'segmented',
          layout,
          label: 'Render as',
          support: 'supported',
          options: [
            { id: 'paper', label: 'Paper', reason: 'No layer order' },
            { id: 'wireframe', label: 'Wireframe' },
            { id: 'xray', label: 'X-ray' },
          ],
          protocol: 'discrete',
          value: 'xray',
          commit,
        })
      );
      const options = [...container!.querySelectorAll<HTMLButtonElement>('[aria-pressed]')];
      expect(options.map((option) => option.getAttribute('aria-disabled'))).toEqual([
        'true',
        null,
        null,
      ]);
      act(() => options[0]?.click());
      expect(commit).not.toHaveBeenCalled();
      act(() => options[1]?.click());
      expect(commit).toHaveBeenCalledWith('wireframe');
    }
  );

  it('draws a segmented field’s credit beside its label, in either layout, and none for a field without one', () => {
    const spreadBy = (layout: 'beside' | 'stacked', credit?: 'affine-spread'): PropertyField => ({
      id: 'spreadKind',
      kind: 'segmented',
      layout,
      label: 'Spread by',
      support: 'supported',
      options: [
        { id: 'connected', label: 'Default' },
        { id: 'affine', label: 'Affine' },
      ],
      ...(credit ? { credit } : {}),
      protocol: 'discrete',
      value: 'affine',
      commit: vi.fn(),
    });
    const credit = () =>
      container?.querySelector('button[aria-label="About affine spreading"]') ?? null;
    const label = () =>
      [...(container?.querySelectorAll<HTMLElement>('span, label') ?? [])].find(
        (element) => element.firstChild?.textContent === 'Spread by'
      ) ?? null;

    render(sheetOf(spreadBy('stacked', 'affine-spread')));
    // Beside the label it credits, not among the choices.
    expect(credit()).not.toBeNull();
    expect(credit()!.closest('[role="group"]')).toBeNull();
    expect(label()!.parentElement?.contains(credit())).toBe(true);

    render(sheetOf(spreadBy('beside', 'affine-spread')));
    expect(credit()).not.toBeNull();
    expect(credit()!.closest('[data-field-label]')).not.toBeNull();

    render(sheetOf(spreadBy('stacked')));
    expect(credit()).toBeNull();
  });

  it('steps with ‹ and ›, one commit per press, and does nothing for a refused verb', () => {
    const previous = vi.fn();
    const next = vi.fn();
    const onCommit = render(
      sheetOf({
        id: 'layerOrder',
        kind: 'stepper',
        label: 'Layer order',
        support: 'supported',
        protocol: 'stepped',
        readout: '1 of 5+',
        previous: {
          label: 'Previous solution',
          disabled: true,
          hint: 'This is its first solution',
          run: previous,
        },
        next: { label: 'Another solution', disabled: false, run: next },
      })
    );
    const row = container?.querySelector('[data-field-row]');
    expect(row?.querySelector('[data-field-label]')?.textContent).toBe('Layer order');
    // A group named by the row's label (said once), whose readout is announced as it changes.
    const pager = row?.querySelector('[role="group"][aria-labelledby]');
    expect(document.getElementById(pager?.getAttribute('aria-labelledby') ?? '')?.textContent).toBe(
      'Layer order'
    );
    expect(pager?.hasAttribute('aria-label')).toBe(false);
    const readout = pager?.querySelector('[aria-live="polite"]');
    expect(readout?.textContent).toBe('1 of 5+');
    expect(readout?.getAttribute('aria-atomic')).toBe('true');
    const back = row?.querySelector<HTMLButtonElement>('button[aria-label="Previous solution"]');
    expect(back?.getAttribute('aria-disabled')).toBe('true');
    act(() => back?.click());
    expect(previous).not.toHaveBeenCalled();
    act(() =>
      row?.querySelector<HTMLButtonElement>('button[aria-label="Another solution"]')?.click()
    );
    expect(next).toHaveBeenCalledTimes(1);
    expect(onCommit.mock.calls).toEqual([['layerOrder']]);
  });

  it('refuses both verbs of an unsupported stepper, and shows its note under the label', () => {
    const next = vi.fn();
    const onCommit = render(
      sheetOf({
        id: 'layerOrder',
        kind: 'stepper',
        label: 'Layer order',
        support: 'unsupported',
        reason: 'Couldn’t be determined',
        note: { kind: 'reason', text: 'Couldn’t be determined.' },
        protocol: 'stepped',
        readout: 'None',
        previous: { label: 'Previous solution', disabled: false, run: vi.fn() },
        next: { label: 'Another solution', disabled: false, run: next },
        action: { label: 'Edit…', disabled: false, run: vi.fn() },
      })
    );
    const row = container?.querySelector('[data-field-row]');
    expect(row?.getAttribute('data-disabled')).toBe('true');
    expect(row?.querySelector('[data-field-note="reason"]')?.textContent).toBe(
      'Couldn’t be determined.'
    );
    const verbs = [...(row?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
    expect(verbs.map((verb) => verb.getAttribute('aria-disabled'))).toEqual([
      'true',
      'true',
      'true',
    ]);
    act(() => verbs[1]?.click());
    expect(next).not.toHaveBeenCalled();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('puts a quiet status under the label, the row’s button after the pager, and leaves out a verb it lacks', () => {
    const edit = vi.fn();
    const onCommit = render(
      sheetOf({
        id: 'layerOrder',
        kind: 'stepper',
        label: 'Layer order',
        support: 'supported',
        note: { kind: 'status', text: '3 constraints' },
        protocol: 'stepped',
        readout: '1 of 3',
        next: { label: 'Another solution', disabled: false, run: vi.fn() },
        action: { label: 'Edit…', disabled: false, run: edit },
      })
    );
    const row = container?.querySelector('[data-field-row]');
    expect(row?.querySelector('[data-field-note="status"]')?.textContent).toBe('3 constraints');
    const buttons = [...(row?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
    // No ‹: its place is empty. The button comes last.
    expect(
      buttons.map((button) => button.getAttribute('aria-label') ?? button.textContent)
    ).toEqual(['Another solution', 'Edit…']);
    act(() => buttons[1]?.click());
    expect(edit).toHaveBeenCalledTimes(1);
    // It opens what it opens; it changes nothing on the figure.
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('draws a warning subtitle, and a section’s notice after its rows with the fix it offers', () => {
    const review = vi.fn();
    const field: PropertyField = {
      id: 'layerOrder',
      kind: 'stepper',
      label: 'Layer order',
      support: 'supported',
      protocol: 'stepped',
      readout: '',
    };
    const onCommit = render({
      ...sheetOf(),
      subtitle: '2 layer constraints need attention',
      subtitleTone: 'warning',
      sections: [
        {
          id: 'pose',
          title: 'Pose',
          spaced: true,
          fields: [field],
          notice: {
            tone: 'warning',
            text: '2 layer constraints need attention since the creases changed.',
            actions: [{ id: 'review', label: 'Review…', disabled: false, run: review }],
          },
        },
      ],
    });
    const subtitle = container?.querySelector('[data-property-sheet-subtitle]');
    expect(subtitle?.getAttribute('data-tone')).toBe('warning');
    const notice = container?.querySelector('[role="status"][data-tone="warning"]');
    expect(notice?.textContent).toContain(
      '2 layer constraints need attention since the creases changed.'
    );
    // After the section's rows.
    const row = container?.querySelector('[data-field-row]');
    expect(
      row && notice && row.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    const button = [...(notice?.querySelectorAll('button') ?? [])].find(
      (each) => each.textContent === 'Review…'
    );
    act(() => button?.click());
    expect(review).toHaveBeenCalledTimes(1);
    expect(onCommit).not.toHaveBeenCalled();

    // Left out, neither draws.
    render(sheetOf(field));
    expect(
      container?.querySelector('[data-property-sheet-subtitle]')?.hasAttribute('data-tone')
    ).toBe(false);
    expect(container?.querySelector('[role="status"][data-tone]')).toBeNull();
  });

  it('names a slider by its accessible name, reads its value as text, and draws its help', () => {
    render(
      sheetOf({
        id: 'spreadAmount',
        kind: 'slider',
        label: 'Amount',
        ariaLabel: 'Spread amount',
        valueText: (value) => `${value}% of the model`,
        help: 'How far the layers come apart',
        support: 'supported',
        min: 0,
        max: 20,
        protocol: 'continuous',
        value: 2.5,
        begin: () => true,
        update: vi.fn(),
        end: vi.fn(),
        held: false,
      })
    );
    const slider = input('Spread amount');
    expect(slider.getAttribute('aria-valuetext')).toBe('2.5% of the model');
    expect(container?.querySelector('[data-field-help]')?.getAttribute('aria-label')).toBe(
      'How far the layers come apart'
    );
  });

  it('puts a toggle’s reason under its label, read with the switch', () => {
    render(
      sheetOf({
        id: 'spreadLayers',
        kind: 'toggle',
        label: 'Spread layers',
        support: 'unsupported',
        reason: 'Only a flat folded picture has layers to spread',
        note: { kind: 'reason', text: 'Only a flat folded picture has layers to spread' },
        protocol: 'discrete',
        value: false,
        commit: vi.fn(),
      })
    );
    const note = container?.querySelector('[data-field-note="reason"]');
    expect(note?.textContent).toBe('Only a flat folded picture has layers to spread');
    const toggle = container?.querySelector('[aria-label="Spread layers"]');
    expect(toggle?.getAttribute('aria-describedby')).toBe(note?.id);
  });

  describe('an action row', () => {
    const HOLD_MIDDLE = 'Hold the middle of the paper again';

    function heldFace(overrides: Partial<ActionField> = {}): ActionField {
      return {
        id: 'heldFace',
        kind: 'action',
        label: 'Held face',
        support: 'supported',
        protocol: 'action',
        readout: 'Middle of the paper',
        action: { label: 'Pick', disabled: false, run: vi.fn() },
        ...overrides,
      };
    }

    /** The row's reset, readout and button: a group named by the row's label. */
    function group(): HTMLElement {
      const found = [...container!.querySelectorAll<HTMLElement>('[role="group"]')].find(
        (candidate) =>
          document.getElementById(candidate.getAttribute('aria-labelledby') ?? '')?.textContent ===
          'Held face'
      );
      expect(found).toBeDefined();
      return found!;
    }

    /** A button by its accessible name: its aria-label, or else its words. */
    const button = (name: string) =>
      [...group().querySelectorAll<HTMLButtonElement>('button')].find(
        (candidate) => (candidate.getAttribute('aria-label') ?? candidate.textContent) === name
      );

    /** Where the value stands: what the button is described by. */
    const readoutOf = (pick: HTMLButtonElement) =>
      document.getElementById(pick.getAttribute('aria-describedby') ?? '');

    it('reads out where the value stands, and runs its button without counting a commit', () => {
      const field = heldFace();
      const onCommit = render(sheetOf(field));
      const pick = button('Pick')!;
      // Described by the readout, so "Pick" is heard with where the value stands.
      expect(readoutOf(pick)?.textContent).toBe('Middle of the paper');
      expect(group().contains(readoutOf(pick))).toBe(true);
      // A plain button rather than a toggle, and alone: nothing to go back to.
      expect(pick.hasAttribute('aria-pressed')).toBe(false);
      expect(group().querySelectorAll('button')).toHaveLength(1);
      act(() => pick.click());
      expect(field.action.run).toHaveBeenCalledTimes(1);
      // It starts what records its own entry; the row counts nothing.
      expect(onCommit).not.toHaveBeenCalled();
    });

    it('refuses a disabled button without taking it out of the tab order, and says why', () => {
      const field = heldFace({
        action: {
          label: 'Pick',
          disabled: true,
          hint: 'Fold one sheet to pick the face that holds still',
          run: vi.fn(),
        },
      });
      const onCommit = render(sheetOf(field));
      const pick = button('Pick')!;
      expect(pick.getAttribute('aria-disabled')).toBe('true');
      expect(pick.disabled).toBe(false);
      expect(pick.title).toBe('Fold one sheet to pick the face that holds still');
      act(() => pick.click());
      expect(field.action.run).not.toHaveBeenCalled();
      expect(onCommit).not.toHaveBeenCalled();
      // The button refuses; the row is still there to be read.
      expect(container?.querySelector('[data-field-row]')?.hasAttribute('data-disabled')).toBe(
        false
      );
    });

    it('draws a toggle pressed while what it started waits', () => {
      render(
        sheetOf(
          heldFace({ action: { label: 'Pick', disabled: false, pressed: false, run: vi.fn() } })
        )
      );
      expect(button('Pick')?.getAttribute('aria-pressed')).toBe('false');
      expect(button('Pick')?.hasAttribute('data-active')).toBe(false);
      render(
        sheetOf(
          heldFace({ action: { label: 'Pick', disabled: false, pressed: true, run: vi.fn() } })
        )
      );
      expect(button('Pick')?.getAttribute('aria-pressed')).toBe('true');
      // The pressed look, the theme's own (`Button`'s `isActive`).
      expect(button('Pick')?.hasAttribute('data-active')).toBe(true);
    });

    it('offers a reset only when given, before the readout, and counts it as a commit', () => {
      const field = heldFace({
        readout: 'Picked',
        resetVerb: { label: HOLD_MIDDLE, disabled: false, run: vi.fn() },
      });
      const onCommit = render(sheetOf(field));
      const reset = button(HOLD_MIDDLE)!;
      const pick = button('Pick')!;
      const readout = readoutOf(pick)!;
      expect(readout.textContent).toBe('Picked');
      // The reset, then where the value stands, then the button.
      expect(
        reset.compareDocumentPosition(readout) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      expect(readout.compareDocumentPosition(pick) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      // Not the row's trailing reset, named "Reset … to default".
      expect(container?.querySelector('[data-field-reset]')).toBeNull();
      act(() => reset.click());
      expect(field.resetVerb?.run).toHaveBeenCalledTimes(1);
      expect(field.action.run).not.toHaveBeenCalled();
      expect(onCommit.mock.calls).toEqual([['heldFace']]);

      render(sheetOf(heldFace()));
      expect(button(HOLD_MIDDLE)).toBeUndefined();
    });

    it('keeps the button where it is, and its focus, as the reset comes and goes', () => {
      render(sheetOf(heldFace()));
      const pick = button('Pick')!;
      act(() => pick.focus());
      const unmoved = () => {
        // The same element, still the row's last, with nothing between it and the readout.
        expect(button('Pick')).toBe(pick);
        expect(group().lastElementChild).toBe(pick);
        const readout = readoutOf(pick)!;
        for (const other of group().querySelectorAll('button')) {
          if (other === pick) continue;
          expect(
            other.compareDocumentPosition(readout) & Node.DOCUMENT_POSITION_FOLLOWING
          ).toBeTruthy();
        }
        expect(document.activeElement).toBe(pick);
      };
      unmoved();
      render(
        sheetOf(
          heldFace({
            readout: 'Picked',
            resetVerb: { label: HOLD_MIDDLE, disabled: false, run: vi.fn() },
          })
        )
      );
      expect(button(HOLD_MIDDLE)).toBeDefined();
      unmoved();
      render(sheetOf(heldFace()));
      expect(button(HOLD_MIDDLE)).toBeUndefined();
      unmoved();
    });

    it('refuses a reset that cannot act now, saying why in its tooltip', () => {
      const field = heldFace({
        readout: 'Picked',
        resetVerb: {
          label: HOLD_MIDDLE,
          disabled: true,
          hint: 'Its layer order is being found',
          run: vi.fn(),
        },
      });
      const onCommit = render(sheetOf(field));
      const reset = button(HOLD_MIDDLE)!;
      expect(reset.getAttribute('aria-disabled')).toBe('true');
      expect(reset.disabled).toBe(false);
      act(() => reset.click());
      expect(field.resetVerb?.run).not.toHaveBeenCalled();
      expect(onCommit).not.toHaveBeenCalled();
      act(() => reset.focus());
      expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(
        'Its layer order is being found'
      );
    });

    it('refuses both verbs of an unsupported row, with its reason', () => {
      const field = heldFace({
        support: 'unsupported',
        reason: 'Refold to change how this figure looks',
        readout: 'Picked',
        resetVerb: { label: HOLD_MIDDLE, disabled: false, run: vi.fn() },
      });
      const onCommit = render(sheetOf(field));
      const row = container?.querySelector('[data-field-row]');
      expect(row?.getAttribute('data-disabled')).toBe('true');
      expect(row?.getAttribute('title')).toBe('Refold to change how this figure looks');
      const pick = button('Pick')!;
      const reset = button(HOLD_MIDDLE)!;
      expect([pick, reset].map((verb) => verb.getAttribute('aria-disabled'))).toEqual([
        'true',
        'true',
      ]);
      expect(pick.title).toBe('Refold to change how this figure looks');
      act(() => {
        pick.click();
        reset.click();
      });
      expect(field.action.run).not.toHaveBeenCalled();
      expect(field.resetVerb?.run).not.toHaveBeenCalled();
      expect(onCommit).not.toHaveBeenCalled();
    });

    it('draws the button’s icon before its word, none for a name it does not know, and the row’s note', () => {
      render(
        sheetOf(
          heldFace({
            action: { label: 'Pick', icon: 'hold-still', disabled: false, run: vi.fn() },
            note: { kind: 'reason', text: 'Fold one sheet to pick the face that holds still' },
          })
        )
      );
      const pick = button('Pick')!;
      expect(pick.firstElementChild?.tagName.toLowerCase()).toBe('svg');
      expect(pick.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
      expect(pick.textContent).toBe('Pick');
      expect(container?.querySelector('[data-field-note="reason"]')?.textContent).toBe(
        'Fold one sheet to pick the face that holds still'
      );

      render(
        sheetOf(
          heldFace({
            action: { label: 'Pick', icon: 'no-such-icon', disabled: false, run: vi.fn() },
          })
        )
      );
      expect(button('Pick')?.querySelector('svg')).toBeNull();
    });
  });

  describe('a reveal', () => {
    function reveal(overrides: Partial<RevealField> = {}): RevealField {
      return {
        id: 'spreadReveal',
        kind: 'reveal',
        label: 'Layer reveal',
        support: 'supported',
        undoLabel: 'Change layer spread',
        protocol: 'continuous',
        value: [0.8, 0.6],
        begin: vi.fn(() => true),
        update: vi.fn(),
        end: vi.fn(),
        held: false,
        reset: vi.fn(),
        ...overrides,
      };
    }
    const pad = () =>
      container!.querySelector<HTMLButtonElement>('[role="slider"][aria-label="Layer reveal"]')!;
    function pointer(type: string, x: number, y: number) {
      const event = new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y });
      Object.defineProperty(event, 'pointerId', { value: 1 });
      act(() => pad().dispatchEvent(event));
    }

    it('runs a drag as begin once, an update per move, end once, and a key as a gesture of its own', () => {
      const field = reveal();
      const onCommit = render(sheetOf(field));
      pad().setPointerCapture = vi.fn();
      pad().getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect;
      pointer('pointerdown', 92, 50);
      pointer('pointermove', 50, 8);
      pointer('pointerup', 50, 8);
      expect(field.begin).toHaveBeenCalledTimes(1);
      expect((field.update as ReturnType<typeof vi.fn>).mock.calls).toEqual([[[2, 0]], [[0, -2]]]);
      expect(field.end).toHaveBeenCalledTimes(1);
      expect(onCommit.mock.calls).toEqual([['spreadReveal']]);

      act(() =>
        pad().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
      );
      expect(field.begin).toHaveBeenCalledTimes(2);
      expect(field.update).toHaveBeenLastCalledWith([0.75, 0.6]);
      expect(onCommit).toHaveBeenCalledTimes(2);
    });

    it('resets through its own row, counted as a commit, and holds while refused or held', () => {
      const field = reveal();
      const onCommit = render(sheetOf(field));
      act(() =>
        container!
          .querySelector<HTMLButtonElement>('button[aria-label="Reset Layer reveal to default"]')!
          .click()
      );
      expect(field.reset).toHaveBeenCalledTimes(1);
      expect(onCommit.mock.calls).toEqual([['spreadReveal']]);

      const refused = reveal({ begin: vi.fn(() => false) });
      render(sheetOf(refused));
      act(() =>
        pad().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
      );
      expect(refused.update).not.toHaveBeenCalled();
      expect(refused.end).not.toHaveBeenCalled();

      render(sheetOf(reveal({ held: true })));
      expect(pad().disabled).toBe(true);
      render(sheetOf(reveal({ support: 'unsupported', reason: 'Refold to show the spread' })));
      expect(pad().disabled).toBe(true);
      expect(pad().getAttribute('title')).toBe('Refold to show the spread');
    });
  });

  it('presses a direction once per commit, the chosen one pressed, and refuses each on an unsupported field', () => {
    const commit = vi.fn();
    const direction = (overrides: Partial<DirectionField> = {}): DirectionField => ({
      id: 'spreadDirection',
      kind: 'direction',
      label: 'Direction',
      groupLabel: 'Spread direction',
      support: 'supported',
      options: (
        ['up-left', 'up', 'up-right', 'right', 'down-right', 'down', 'down-left', 'left'] as const
      ).map((id) => ({ id, label: `Deeper layers ${id}` })),
      protocol: 'discrete',
      value: 'down',
      commit,
      ...overrides,
    });
    const onCommit = render(sheetOf(direction()));
    const group = container!.querySelector('[role="group"][aria-label="Spread direction"]')!;
    const buttons = [...group.querySelectorAll<HTMLButtonElement>('button')];
    expect(buttons).toHaveLength(8);
    expect(
      buttons
        .filter((button) => button.getAttribute('aria-pressed') === 'true')
        .map((b) => b.dataset.toward)
    ).toEqual(['down']);
    act(() => group.querySelector<HTMLButtonElement>('[data-toward="up"]')!.click());
    expect(commit).toHaveBeenCalledWith('up');
    expect(onCommit.mock.calls).toEqual([['spreadDirection']]);
    // The one chosen already does nothing.
    act(() => group.querySelector<HTMLButtonElement>('[data-toward="down"]')!.click());
    expect(commit).toHaveBeenCalledTimes(1);

    render(
      sheetOf(
        direction({
          support: 'unsupported',
          reason: 'Only the Paper and X-ray looks can spread their layers',
        })
      )
    );
    const held = container!.querySelector<HTMLButtonElement>(
      '[role="group"] [data-toward="left"]'
    )!;
    // Refused, but keeping its place and the focus; the row says why.
    expect(held.getAttribute('aria-disabled')).toBe('true');
    expect(held.closest('[data-field-row]')?.getAttribute('title')).toBe(
      'Only the Paper and X-ray looks can spread their layers'
    );
    act(() => held.click());
    expect(commit).toHaveBeenCalledTimes(1);
  });
});
