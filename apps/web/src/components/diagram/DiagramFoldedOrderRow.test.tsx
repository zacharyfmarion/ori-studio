import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  publishSimulatedOrderSwitch,
  type SimulatedOrderSwitch,
} from '../../diagram/capture/openLinkedPose';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { TooltipProvider } from '../ui/Tooltip';
import { DiagramFoldedOrderRow } from './DiagramFoldedOrderRow';

/** The Step pane's Folded layer order: the live view's switch, and what it says when there is no order. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let release: () => void = () => {};

const show = (stored = false) =>
  act(() =>
    root!.render(
      <TooltipProvider>
        <DiagramFoldedOrderRow stepId="step-s" stored={stored} />
      </TooltipProvider>
    )
  );
/** Pose's simulator is up, its switch as given. */
function publish(control: Partial<SimulatedOrderSwitch>) {
  const set = vi.fn();
  act(() => {
    release();
    release = publishSimulatedOrderSwitch('step-s', { on: false, why: null, set, ...control });
  });
  return set;
}
const toggle = () =>
  host!.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Folded layer order"]')!;
/** The switch, and the line under its label, which is there with nothing to say too. */
const now = () => ({
  on: toggle().getAttribute('aria-checked') === 'true',
  disabled: toggle().disabled,
  note: host!.querySelector('[data-field-note]')!.textContent,
});

beforeEach(() => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => release());
  act(() => root?.unmount());
  host?.remove();
});

describe('DiagramFoldedOrderRow', () => {
  it('shows what the step keeps, held, until the simulator is up', () => {
    show(true);
    expect(now()).toEqual({ on: true, disabled: true, note: '' });
    show(false);
    expect(now()).toEqual({ on: false, disabled: true, note: '' });
  });

  it('is the live view’s switch while it is up', () => {
    show();
    const set = publish({ on: false });
    expect(now()).toEqual({ on: false, disabled: false, note: '' });
    act(() => toggle().click());
    expect(set).toHaveBeenCalledExactlyOnceWith(true);
    const setOff = publish({ on: true });
    expect(now()).toEqual({ on: true, disabled: false, note: '' });
    act(() => toggle().click());
    expect(setOff).toHaveBeenCalledExactlyOnceWith(false);
  });

  it.each([
    ['spatial', 'Layer order works on flat folds', true],
    ['none', 'This fold has no layer order', true],
    // Worth another press: the fold was stopped, say.
    ['unread', 'Layer order couldn’t be determined for this step', false],
  ] as const)('says why there is no order (%s), and is never held on', (why, note, refused) => {
    show();
    publish({ on: false });
    toggle().focus();
    // Found by a press, whose focus stays on it.
    const set = publish({ on: false, why });
    expect(now()).toEqual({ on: false, disabled: false, note });
    expect(document.activeElement).toBe(toggle());
    act(() => toggle().click());
    expect(set).toHaveBeenCalledTimes(refused ? 0 : 1);
    const setOff = publish({ on: true, why });
    expect(now()).toEqual({ on: true, disabled: false, note });
    act(() => toggle().click());
    expect(setOff).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('changes nothing on a read-only diagram', () => {
    show();
    publish({ on: false });
    act(() => useWorkspaceStore.setState({ diagramReadOnly: true }));
    expect(toggle().disabled).toBe(true);
  });
});
