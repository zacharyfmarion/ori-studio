import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SimulatorToolWindow } from './SimulatorToolWindow';
import type { SimulatorToolWindowModel } from './tools/actions';
import { DEFAULT_SIMULATOR_TOOL_OPTIONS, type SimulatorToolsView } from './tools/types';
import { useSimulatorToolActions } from './useSimulatorToolActions';
import type { SimulatorTools } from './useSimulatorTools';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let viewport: HTMLDivElement;

function model(extra: Partial<SimulatorToolWindowModel> = {}): SimulatorToolWindowModel {
  return {
    kind: 'pin',
    title: 'Pin',
    meta: '3 faces pinned',
    instructions: ['Drag a box.', 'Shift adds.'],
    toggles: [
      { id: 'pinThroughLayers', label: 'Select through all layers', checked: true, set: vi.fn() },
    ],
    pins: { clearLabel: 'Clear pins', clear: vi.fn() },
    pose: null,
    needsPins: null,
    notices: [],
    ...extra,
  };
}

function render(value: SimulatorToolWindowModel | null) {
  act(() => root.render(<SimulatorToolWindow container={viewport} model={value} />));
}

const windowEl = () =>
  document.querySelector<HTMLElement>('section[aria-label="Simulator tool options"]');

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
    expect([...(windowEl()?.querySelectorAll('li') ?? [])].map((item) => item.textContent)).toEqual(
      ['Drag a box.', 'Shift adds.']
    );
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

describe('SimulatorToolWindow for a host whose bar has Spring back', () => {
  const tools = (view: Partial<SimulatorToolsView>) =>
    ({
      view: {
        activeToolId: 'pin',
        pinnedCount: 2,
        options: DEFAULT_SIMULATOR_TOOL_OPTIONS,
        notices: [],
        posed: true,
        ...view,
      },
      verbs: { selectTool: vi.fn(), clearPins: vi.fn(), setOption: vi.fn(), springBack: vi.fn() },
    }) as unknown as SimulatorTools;

  function Host(props: { view: Partial<SimulatorToolsView>; springBackOnBar?: boolean }) {
    const actions = useSimulatorToolActions(tools(props.view), {
      springBackOnBar: props.springBackOnBar,
    });
    return <SimulatorToolWindow container={viewport} model={actions.window} />;
  }

  const buttonNames = () =>
    [...(windowEl()?.querySelectorAll('button') ?? [])].map((button) => button.textContent);

  it('leaves Spring back out, and keeps Clear pins, the instructions and the layers switch', () => {
    act(() => root.render(<Host view={{}} springBackOnBar />));

    expect(buttonNames()).toContain('Clear pins');
    expect(buttonNames()).not.toContain('Spring back');
    expect(windowEl()?.querySelectorAll('li').length).toBeGreaterThan(0);
    expect(windowEl()?.querySelector('[role="switch"]')).not.toBeNull();
  });

  it('shows the pins under Orbit with Clear pins, and no window for a pose alone', () => {
    act(() => root.render(<Host view={{ activeToolId: 'orbit' }} springBackOnBar />));
    expect(buttonNames()).toContain('Clear pins');
    expect(buttonNames()).not.toContain('Spring back');

    act(() =>
      root.render(<Host view={{ activeToolId: 'orbit', pinnedCount: 0 }} springBackOnBar />)
    );
    expect(windowEl()).toBeNull();
  });

  it('keeps both by default, as Simulate shows them', () => {
    act(() => root.render(<Host view={{}} />));
    expect(buttonNames()).toEqual(expect.arrayContaining(['Clear pins', 'Spring back']));
  });
});
