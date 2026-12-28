import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { endStepLightPreview } from '../../diagram/capture/stepLightPreview';
import {
  createDiagram,
  type DiagramCpRender,
  type DiagramStep,
} from '../../diagram/document/diagramDocument';
import { cpStep } from '../../diagram/document/diagramSteps.fixtures';
import { documentPaperStyleOf } from '../../lib/paper/documentPaperStyle';
import { withLightStrength, type PaperLight } from '../../lib/paper/paperStyle';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { TooltipProvider } from '../ui/Tooltip';
import { DiagramStepLight } from './DiagramStepLight';

/** The captures are `stepLightActions.test.ts`'s: here, what the row asks of them. */
const actions = vi.hoisted(() => ({
  commitStepLight: vi.fn(),
  trackStepLight: vi.fn(),
}));
vi.mock('../../diagram/capture/stepLightActions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../diagram/capture/stepLightActions')>()),
  ...actions,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FOLDED_3D: DiagramCpRender = {
  mode: 'folded-3d',
  camera: { yaw: 0, pitch: 0, zoom: 1 },
  side: 'front',
};
const OWN: PaperLight = { enabled: true, azimuth: 90, elevation: 30, strength: 0.6 };
const initialState = useWorkspaceStore.getInitialState();
let root: Root | null = null;
let host: HTMLDivElement | null = null;
/** Each capture asked, held until the test lets it land. */
let landing: (() => void)[] = [];

beforeEach(() => {
  vi.clearAllMocks();
  landing = [];
  actions.commitStepLight.mockImplementation(
    () => new Promise<void>((resolve) => landing.push(resolve))
  );
  useWorkspaceStore.setState(initialState, true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  endStepLightPreview('step-1');
});

function show(step: DiagramStep, readOnly = false) {
  act(() =>
    useWorkspaceStore.setState({
      diagram: { ...createDiagram({ newId: () => 'diagram-1' }), steps: [step] },
      diagramReadOnly: readOnly,
    })
  );
  act(() =>
    root?.render(
      <TooltipProvider>
        <DiagramStepLight step={step} />
      </TooltipProvider>
    )
  );
}

const diagramLight = () => documentPaperStyleOf(useWorkspaceStore.getState().diagram!.style).light;
const row = () => host!.querySelector<HTMLElement>('[data-step-light]');
const choice = (name: string) =>
  Array.from(host!.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')).find(
    (button) => button.textContent === name
  )!;
const pressed = () =>
  Array.from(host!.querySelectorAll<HTMLButtonElement>('button[aria-pressed="true"]')).map(
    (button) => button.textContent
  );
const strength = () => host!.querySelector<HTMLInputElement>('input[aria-label="Strength"]');
const disc = () => host!.querySelector<HTMLButtonElement>('button[aria-label^="Light direction"]');

/** React listens for the native input event, so a slider's value goes in through the setter. */
function drag(element: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('the Step pane’s Light row (diagram-step-light D6)', () => {
  it('is shown for a step drawn in 3D, and for no other', () => {
    show(cpStep('step-1'));
    expect(row()).toBeNull();
    show(cpStep('step-1', FOLDED_3D));
    expect(row()!.dataset.stepLight).toBe('diagram');
    expect(pressed()).toEqual(['Diagram']);
    // Following the diagram's light, there is nothing of its own to aim.
    expect(disc()).toBeNull();
    expect(strength()).toBeNull();
  });

  it('gives Custom the diagram’s light as the step’s own, and shows it while it is captured', () => {
    show(cpStep('step-1', FOLDED_3D));
    act(() => choice('Custom').click());
    expect(actions.commitStepLight).toHaveBeenCalledExactlyOnceWith('step-1', diagramLight());
    expect(actions.trackStepLight).toHaveBeenCalledExactlyOnceWith('custom', 'linked-3d');
    // Not landed yet: the row shows the light being given, not the one the step still has.
    expect(row()!.dataset.stepLight).toBe('custom');
    expect(disc()).not.toBeNull();
    expect(strength()!.value).toBe('100');
  });

  it('keeps the step’s direction and strength through Off, and gives Diagram no light', () => {
    show({ ...cpStep('step-1', FOLDED_3D), light: OWN });
    expect(pressed()).toEqual(['Custom']);
    expect(strength()!.value).toBe('60');
    act(() => choice('Off').click());
    expect(actions.commitStepLight).toHaveBeenLastCalledWith('step-1', { ...OWN, enabled: false });
    show({ ...cpStep('step-1', FOLDED_3D), light: { ...OWN, enabled: false } });
    act(() => landing.splice(0).forEach((land) => land()));
    act(() => choice('Diagram').click());
    expect(actions.commitStepLight).toHaveBeenLastCalledWith('step-1', null);
    expect(actions.trackStepLight.mock.calls.map(([mode]) => mode)).toEqual(['off', 'diagram']);
  });

  it('gives the step the strength a drag is let go at, once', () => {
    show({ ...cpStep('step-1', FOLDED_3D), light: OWN });
    drag(strength()!, '45');
    drag(strength()!, '30');
    // Shown as it moves, captured only where it is let go.
    expect(actions.commitStepLight).not.toHaveBeenCalled();
    expect(strength()!.value).toBe('30');
    act(() => strength()!.dispatchEvent(new Event('change', { bubbles: true })));
    expect(actions.commitStepLight).toHaveBeenCalledExactlyOnceWith(
      'step-1',
      withLightStrength(OWN, 0.3)
    );
  });

  it('gives nothing for a Strength drag let go where it began', () => {
    show({ ...cpStep('step-1', FOLDED_3D), light: OWN });
    drag(strength()!, '45');
    drag(strength()!, '60');
    act(() => strength()!.dispatchEvent(new Event('change', { bubbles: true })));
    expect(actions.commitStepLight).not.toHaveBeenCalled();
  });

  it('shows a read-only diagram’s light, and offers nothing to change it', () => {
    show({ ...cpStep('step-1', FOLDED_3D), light: OWN }, true);
    expect(choice('Diagram').disabled).toBe(true);
    expect(disc()!.disabled).toBe(true);
    expect(strength()!.disabled).toBe(true);
  });
});
