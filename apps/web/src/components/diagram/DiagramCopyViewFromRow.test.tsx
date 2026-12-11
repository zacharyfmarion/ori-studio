import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StepViewEnd } from '../../diagram/capture/stepViewCarry';
import {
  createDiagram,
  type DiagramCpRender,
  type DiagramEntry,
  type DiagramStep,
} from '../../diagram/document/diagramDocument';
import { foldStepStep } from '../../diagram/document/diagramSteps.fixtures';
import { sequenceOf, step as foldStep, valleyAt } from '../../fold/document/foldSequence.fixtures';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { TooltipProvider } from '../ui/Tooltip';
import { DiagramCopyViewFromRow } from './DiagramCopyViewFromRow';
import { DiagramStepPose } from './DiagramStepPose';

/**
 * The core's carry, stood in for: a step shows its paper as its render's
 * mode, and a crease pattern's view carries as its turn, the same when the
 * turns match.
 */
const core = vi.hoisted(() => ({ carriedStepView: vi.fn() }));
vi.mock('../../diagram/capture/stepViewCarry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../diagram/capture/stepViewCarry')>()),
  stepViewModeOf: (step: DiagramStep) =>
    step.source && 'render' in step.source ? step.source.render.mode : 'not-folded',
  carriedStepView: core.carriedStepView,
}));
vi.mock('../../diagram/capture/stepCards', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../diagram/capture/stepCards')>()),
  cardsBetween: () => [],
}));
// Each step's picture, named by its step, with no painter to draw it.
const pictures = vi.hoisted(() => ({
  useStepPictureUrl: vi.fn((step: { id: string }) => `blob:${step.id}`),
}));
vi.mock('../../diagram/pictures/useStepPictureUrl', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../diagram/pictures/useStepPictureUrl')>()),
  ...pictures,
}));
const fold = vi.hoisted(() => ({ applyDiagramFoldStepView: vi.fn() }));
vi.mock('../../diagram/fold/foldStepActions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../diagram/fold/foldStepActions')>()),
  ...fold,
}));
const analytics = vi.hoisted(() => ({ trackDiagramViewCopied: vi.fn() }));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  ...analytics,
}));
// The Fold session is not this test's: a Fold step's link is told against no replay, so not told.
vi.mock('../../diagram/fold/useFoldLinkContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../diagram/fold/useFoldLinkContext')>()),
  useFoldLinkContext: () => ({
    sequences: useWorkspaceStore.getState().foldSequences,
    replay: null,
  }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Radix Select scrolls the selected option into view as it opens.
if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {};
}

const pattern = (rotationDeg: number): DiagramCpRender => ({
  mode: 'crease-pattern',
  rotationDeg,
});
const SPATIAL: DiagramCpRender = {
  mode: 'folded-3d',
  camera: { yaw: 0, pitch: -0.5, zoom: 1 },
  side: 'front',
};

const initialState = useWorkspaceStore.getInitialState();
let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  vi.clearAllMocks();
  useWorkspaceStore.setState(initialState, true);
  core.carriedStepView.mockImplementation((source: StepViewEnd, target: StepViewEnd) => {
    const turn = (end: StepViewEnd) =>
      end.render.mode === 'crease-pattern' ? end.render.rotationDeg : 0;
    return {
      status: 'carried',
      render: { ...target.render, rotationDeg: turn(source) },
      same: turn(source) === turn(target),
      kept: 1,
    };
  });
  fold.applyDiagramFoldStepView.mockResolvedValue('applied');
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

/** The Fold sequence every step here is linked to (`foldStepSource`): its link there, untold. */
const SEQUENCE = sequenceOf(
  [foldStep('fstep-1', null, valleyAt(0.5)), foldStep('fstep-2', 'fstep-1', valleyAt(0.25))],
  undefined,
  'fold-1'
);

function diagram(...steps: DiagramEntry[]) {
  act(() =>
    useWorkspaceStore.setState({
      diagram: { ...createDiagram({ newId: () => 'diagram-1' }), steps },
      foldSequences: [{ document: SEQUENCE, readOnlyRaw: null }],
    })
  );
}

const step = (id: string) =>
  useWorkspaceStore.getState().diagram!.steps.find((entry) => entry.id === id) as DiagramStep;

function show(id: string) {
  act(() =>
    root.render(
      <TooltipProvider>
        <DiagramCopyViewFromRow key={id} step={step(id)} target="crease-pattern" />
      </TooltipProvider>
    )
  );
}

/** Three crease patterns turned 90°, 0° and 180°, and a 3D step: the second open. */
function steps() {
  diagram(
    foldStepStep('a', { render: pattern(90) }),
    foldStepStep('b', { render: pattern(0) }),
    foldStepStep('c', { render: pattern(180) }),
    foldStepStep('d', { render: SPATIAL })
  );
}

const trigger = () => host.querySelector<HTMLButtonElement>('[role="combobox"]')!;
const applyButton = () =>
  [...host.querySelectorAll<HTMLButtonElement>('button')].find(
    (button) => button.textContent === 'Apply'
  )!;
const reason = () => applyButton().parentElement!.nextElementSibling!;
const options = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')];

async function open() {
  await act(async () => {
    trigger().dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    );
  });
}

async function pick(label: string) {
  await open();
  const option = options().find((each) => each.textContent?.includes(label))!;
  await act(async () => {
    option.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }));
    option.click();
  });
}

describe('Copy view from', () => {
  it('stands under its label with Previous step chosen, and Apply ready to give its view', () => {
    steps();
    show('b');
    const labelId = trigger().getAttribute('aria-labelledby')!;
    expect(document.getElementById(labelId)?.textContent).toBe('Copy view from');
    expect(trigger().textContent).toBe('Previous step (1)');
    expect(applyButton().getAttribute('aria-disabled')).toBeNull();
    expect(applyButton().title).toBe('Give this step the view of step 1');
    expect(reason().textContent).toBe('');
  });

  it('lists the steps shown the same way, each with its picture only while the list is open', async () => {
    steps();
    show('b');
    expect(host.querySelector('img')).toBeNull();
    expect(pictures.useStepPictureUrl).not.toHaveBeenCalled();
    await open();
    expect(options().map((option) => option.textContent)).toEqual([
      'Previous step (1)',
      'Step 1',
      'Step 3',
    ]);
    expect(
      options().map((option) => option.querySelector('img')?.getAttribute('src') ?? null)
    ).toEqual(['blob:a', 'blob:a', 'blob:c']);
    // Never in the trigger.
    expect(trigger().querySelector('img')).toBeNull();
    await act(async () => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      );
    });
    expect(options()).toEqual([]);
    expect(document.querySelector('img')).toBeNull();
  });

  it('gives the step the chosen step’s view on Apply, and counts it', async () => {
    steps();
    show('b');
    await act(async () => applyButton().click());
    expect(fold.applyDiagramFoldStepView).toHaveBeenCalledWith(
      'b',
      pattern(90),
      expect.any(Function)
    );
    expect(analytics.trackDiagramViewCopied).toHaveBeenCalledWith({
      from: 'previous',
      render: 'crease_pattern',
      acrossTurn: false,
    });

    await pick('Step 3');
    expect(trigger().textContent).toBe('Step 3');
    await act(async () => applyButton().click());
    expect(fold.applyDiagramFoldStepView).toHaveBeenLastCalledWith(
      'b',
      pattern(180),
      expect.any(Function)
    );
    expect(analytics.trackDiagramViewCopied).toHaveBeenLastCalledWith({
      from: 'step',
      render: 'crease_pattern',
      acrossTurn: false,
    });
  });

  it('holds Apply, focusable, with its reason beside it, when the step shows that view already', async () => {
    diagram(foldStepStep('a', { render: pattern(0) }), foldStepStep('b', { render: pattern(0) }));
    show('b');
    expect(applyButton().getAttribute('aria-disabled')).toBe('true');
    expect(applyButton().disabled).toBe(false);
    expect(applyButton().title).toBe('Same view as step 1');
    expect(reason().textContent).toBe('Same view as step 1');
    expect(applyButton().getAttribute('aria-describedby')).toBe(reason().id);
    await act(async () => applyButton().click());
    expect(fold.applyDiagramFoldStepView).not.toHaveBeenCalled();
  });

  it('says what a press found until the choice changes, and counts nothing', async () => {
    steps();
    show('b');
    fold.applyDiagramFoldStepView.mockResolvedValue('same');
    await act(async () => applyButton().click());
    expect(reason().textContent).toBe('Same view as step 1');
    expect(applyButton().getAttribute('aria-disabled')).toBe('true');
    expect(analytics.trackDiagramViewCopied).not.toHaveBeenCalled();
    await pick('Step 3');
    expect(reason().textContent).toBe('');
    expect(applyButton().getAttribute('aria-disabled')).toBeNull();
  });

  it('is held whole, with its reason, when no other step is shown that way', () => {
    diagram(foldStepStep('a', { render: SPATIAL }), foldStepStep('b', { render: pattern(0) }));
    show('b');
    expect(trigger().disabled).toBe(true);
    expect(applyButton().getAttribute('aria-disabled')).toBe('true');
    expect(reason().textContent).toBe('No other step is shown as a crease pattern');
  });

  it('starts on Previous step again for another step', async () => {
    steps();
    show('b');
    await pick('Step 3');
    expect(trigger().textContent).toBe('Step 3');
    show('c');
    expect(trigger().textContent).toBe('Previous step (2)');
  });
});

describe('Copy view from in the Step pane’s Pose section', () => {
  function pose(id: string, main: boolean) {
    act(() =>
      root.render(
        <TooltipProvider>
          <DiagramStepPose step={step(id)} actions={[]} main={main} />
        </TooltipProvider>
      )
    );
  }

  it('follows the rows that turn the picture, for a step open in Pose, and never in the Layers inspector', () => {
    steps();
    pose('b', false);
    expect(trigger()?.textContent).toBe('Previous step (1)');
    const text = host.textContent!;
    expect(text.indexOf('Rotation')).toBeGreaterThanOrEqual(0);
    expect(text.indexOf('Copy view from')).toBeGreaterThan(text.indexOf('Rotation'));
    pose('b', true);
    expect(host.querySelector('[role="combobox"]')).toBeNull();
  });
});
