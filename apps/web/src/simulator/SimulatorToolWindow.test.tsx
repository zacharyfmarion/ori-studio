import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '../components/ui/Tooltip';
import { SimulatorToolWindow } from './SimulatorToolWindow';
import type { SimulatorPinRow, SimulatorToolWindowModel } from './tools/actions';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let viewport: HTMLDivElement;

function pinRow(face: number): SimulatorPinRow {
  return {
    face,
    label: `Face ${face + 1}`,
    removeLabel: `Unpin face ${face + 1}`,
    remove: vi.fn(),
    emphasize: vi.fn(),
  };
}

function model(extra: Partial<SimulatorToolWindowModel> = {}): SimulatorToolWindowModel {
  return {
    kind: 'pin',
    title: 'Pin',
    meta: '3 faces pinned',
    instructions: ['Drag a box.', 'Click a face.'],
    toggles: [
      { id: 'pinThroughLayers', label: 'Select through all layers', checked: true, set: vi.fn() },
    ],
    pins: {
      listLabel: 'Pinned faces',
      rows: [pinRow(0), pinRow(4), pinRow(9)],
      clearLabel: 'Clear pins',
      clear: vi.fn(),
    },
    pose: null,
    needsPins: null,
    notices: [],
    ...extra,
  };
}

function render(value: SimulatorToolWindowModel | null) {
  act(() =>
    root.render(
      <TooltipProvider>
        <SimulatorToolWindow container={viewport} model={value} />
      </TooltipProvider>
    )
  );
}

const windowEl = () =>
  document.querySelector<HTMLElement>('section[aria-label="Simulator tool options"]');
const pinList = () => windowEl()?.querySelector<HTMLElement>('ul[aria-label="Pinned faces"]');
const unpin = (name: string) =>
  windowEl()?.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);

beforeEach(() => {
  localStorage.clear();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  viewport = document.createElement('div');
  viewport.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: 764, bottom: 700, width: 764, height: 700 }) as DOMRect;
  document.body.appendChild(viewport);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  viewport.remove();
  localStorage.clear();
});

describe('SimulatorToolWindow', () => {
  it('shows nothing when the tool has nothing to say', () => {
    render(null);
    expect(windowEl()).toBeNull();
  });

  it('names the tool, says what is pinned, and lists how to use it', () => {
    const value = model();
    render(value);

    expect(windowEl()?.querySelector('button[aria-expanded]')?.textContent).toContain('Pin');
    expect(windowEl()?.textContent).toContain('3 faces pinned');
    const instructions = [...(windowEl()?.querySelectorAll('li') ?? [])].filter(
      (item) => !pinList()?.contains(item)
    );
    expect(instructions.map((item) => item.textContent)).toEqual(['Drag a box.', 'Click a face.']);
  });

  it('lists each pin, with an × that unpins only that face', () => {
    const value = model();
    render(value);

    const rows = [...(pinList()?.querySelectorAll('li') ?? [])];
    expect(rows.map((row) => row.textContent)).toEqual(['Face 1', 'Face 5', 'Face 10']);
    act(() => unpin('Unpin face 5')?.click());
    expect(value.pins?.rows[1]?.remove).toHaveBeenCalledTimes(1);
    expect(value.pins?.rows[0]?.remove).not.toHaveBeenCalled();
    expect(value.pins?.rows[2]?.remove).not.toHaveBeenCalled();
  });

  it('points at a pin while the pointer is over its row, and stops when it leaves', () => {
    const value = model();
    render(value);
    const row = pinList()?.querySelectorAll('li')[2];

    act(() => {
      row?.dispatchEvent(
        new MouseEvent('pointerover', { bubbles: true, relatedTarget: document.body })
      );
    });
    act(() => {
      row?.dispatchEvent(
        new MouseEvent('pointerout', { bubbles: true, relatedTarget: document.body })
      );
    });
    expect(vi.mocked(value.pins!.rows[2]!.emphasize).mock.calls).toEqual([[true], [false]]);
  });

  it('points at a pin while its × has the focus, so the keyboard finds it too', () => {
    const value = model();
    render(value);

    act(() => unpin('Unpin face 1')?.focus());
    act(() => unpin('Unpin face 1')?.blur());
    expect(vi.mocked(value.pins!.rows[0]!.emphasize).mock.calls).toEqual([[true], [false]]);
  });

  it('hands the focus to the next pin when an × is pressed from the keyboard', () => {
    render(model());

    act(() => unpin('Unpin face 5')?.focus());
    // A keyboard press is a click with no count.
    act(() => {
      unpin('Unpin face 5')?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    });
    expect(document.activeElement).toBe(unpin('Unpin face 10'));

    // The last row hands it back up the list.
    act(() => {
      unpin('Unpin face 10')?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    });
    expect(document.activeElement).toBe(unpin('Unpin face 5'));
  });

  it('draws no rule under its options: the window divides its own sections', () => {
    render(model());
    const row = windowEl()?.querySelector('[role="switch"]')?.closest('[data-field-row]');
    expect(row?.getAttribute('data-divider')).toBe('none');
  });

  it('switches an option and clears the pins through the model', () => {
    const value = model();
    render(value);

    const toggle = windowEl()?.querySelector<HTMLElement>('[role="switch"]');
    act(() => toggle?.click());
    expect(value.toggles[0]?.set).toHaveBeenCalledWith(false);

    const clear = [...(windowEl()?.querySelectorAll('button') ?? [])].find(
      (button) => button.textContent === 'Clear pins'
    );
    act(() => clear?.click());
    expect(value.pins?.clear).toHaveBeenCalledTimes(1);
  });

  it('asks for pins first, with a way to make some, when Pull has nothing to pull against', () => {
    const pin = vi.fn();
    render(
      model({
        kind: 'pull',
        title: 'Pull',
        pins: null,
        toggles: [],
        needsPins: {
          text: 'Pin the faces that should hold still, then pull.',
          pinLabel: 'Pin faces',
          pin,
        },
      })
    );

    expect(windowEl()?.textContent).toContain('Pin the faces that should hold still, then pull.');
    const button = [...(windowEl()?.querySelectorAll('button') ?? [])].find(
      (b) => b.textContent === 'Pin faces'
    );
    act(() => button?.click());
    expect(pin).toHaveBeenCalledTimes(1);
  });

  it('lets a pose spring back from its button', () => {
    const springBack = vi.fn();
    render(model({ pose: { springBackLabel: 'Spring back', springBack } }));

    const button = [...(windowEl()?.querySelectorAll('button') ?? [])].find(
      (b) => b.textContent === 'Spring back'
    );
    act(() => button?.click());
    expect(springBack).toHaveBeenCalledTimes(1);
  });

  it('reads its notices out as status, not as errors', () => {
    render(model({ notices: ['Pinned faces are pulling against each other.'] }));

    const status = windowEl()?.querySelector('[role="status"]');
    expect(status?.textContent).toBe('Pinned faces are pulling against each other.');
  });

  it('keeps its collapsed state apart from Edit’s window', () => {
    render(model());
    act(() => windowEl()?.querySelector<HTMLButtonElement>('button[aria-expanded]')?.click());

    expect(localStorage.getItem('oristudio:simulator-tool-hint-collapsed')).toBe('true');
    expect(localStorage.getItem('oristudio:cp-tool-hint-collapsed')).toBeNull();
  });
});
