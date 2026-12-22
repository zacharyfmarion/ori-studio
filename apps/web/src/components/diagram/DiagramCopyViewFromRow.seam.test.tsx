import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiagramCopyViewTarget } from '../../diagram/actions/diagramCopyViewActions';
import { bookFold, posed, storedFaces } from '../../diagram/capture/flatPaper.testSupport';
import { publishOpenLinkedPose } from '../../diagram/capture/openLinkedPose';
import { stepViewModeOf } from '../../diagram/capture/stepViewCarry';
import {
  createDiagram,
  type DiagramCpRender,
  type DiagramEntry,
  type DiagramStep,
} from '../../diagram/document/diagramDocument';
import { cpStep, foldStepStep, scenePicture } from '../../diagram/document/diagramSteps.fixtures';
import { storedPaperFaces } from '../../diagram/document/paperFacesFile';
import { sequenceOf, step as foldStep, valleyAt } from '../../fold/document/foldSequence.fixtures';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { TooltipProvider } from '../ui/Tooltip';
import { DiagramCopyViewFromRow } from './DiagramCopyViewFromRow';
import { DiagramStepPose } from './DiagramStepPose';

/**
 * Copy view from over the real core: how each step shows its paper
 * (`stepViewModeOf`), the faces its picture keeps (`flatPageOf`), the cards
 * between (`cardsBetween`), the carry (`carriedStepView`) and each link's
 * status, all as they are. Stood in for: a Fold step's capture, the event, the
 * pictures, and the Fold session's replay, which a test sets where it needs
 * one.
 */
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
vi.mock('../../diagram/pictures/useStepPictureUrl', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../diagram/pictures/useStepPictureUrl')>()),
  useStepPictureUrl: () => null,
}));
const session = vi.hoisted(() => ({ replay: null as unknown }));
vi.mock('../../diagram/fold/useFoldLinkContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../diagram/fold/useFoldLinkContext')>()),
  useFoldLinkContext: () => ({
    sequences: useWorkspaceStore.getState().foldSequences,
    replay: session.replay,
  }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// Radix Select scrolls the selected option into view as it opens.
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};

/** The Fold sequence the Fold steps here are linked to (`foldStepSource`): there, its replay not held. */
const SEQUENCE = sequenceOf(
  [foldStep('fstep-1', null, valleyAt(0.5)), foldStep('fstep-2', 'fstep-1', valleyAt(0.25))],
  undefined,
  'fold-1'
);

const QUARTER_CW: DiagramEntry = {
  id: 'turn-1',
  kind: 'rotate',
  rotate: { amount: 'quarter', direction: 'cw' },
} as DiagramEntry;

const SPATIAL: DiagramCpRender = {
  mode: 'folded-3d',
  camera: { yaw: 0, pitch: -0.5, zoom: 1 },
  side: 'front',
};

const pattern = (rotationDeg: number): DiagramCpRender => ({
  mode: 'crease-pattern',
  rotationDeg,
});

/** A flat fold's render, posed at `side` and `degrees`. */
const flat = (
  side: 'front' | 'back',
  degrees: number
): Extract<DiagramCpRender, { mode: 'folded-flat' }> => ({
  mode: 'folded-flat',
  side,
  rotationDeg: degrees,
  foldCase: 1,
});

/** A picture of the left half of a book fold posed at `side` and `degrees`, its faces on the paper kept. */
function bookPicture(id: string, side: 'front' | 'back', degrees: number) {
  const paperFaces = storedPaperFaces(storedFaces(bookFold('left'), posed(side, degrees)))!;
  return { ...scenePicture(`p-${id}`), paperFaces };
}

/** A flat Fold step holding the left half of a book fold, posed at `side` and `degrees`. */
const flatFoldStep = (id: string, side: 'front' | 'back', degrees: number) =>
  foldStepStep(id, { render: flat(side, degrees) }, bookPicture(id, side, degrees));

/** A flat linked step holding the same, its pattern not open in Edit. */
const flatLinkedStep = (id: string, side: 'front' | 'back', degrees: number) =>
  cpStep(id, flat(side, degrees), bookPicture(id, side, degrees));

const initialState = useWorkspaceStore.getInitialState();
let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  vi.clearAllMocks();
  session.replay = null;
  useWorkspaceStore.setState(initialState, true);
  fold.applyDiagramFoldStepView.mockResolvedValue('applied');
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  publishOpenLinkedPose(null, null);
});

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

function show(id: string, target: DiagramCopyViewTarget) {
  act(() =>
    root.render(
      <TooltipProvider>
        <DiagramCopyViewFromRow key={id} step={step(id)} target={target} />
      </TooltipProvider>
    )
  );
}

function pose(id: string, props: Partial<Parameters<typeof DiagramStepPose>[0]> = {}) {
  act(() =>
    root.render(
      <TooltipProvider>
        <DiagramStepPose step={step(id)} actions={[]} {...props} />
      </TooltipProvider>
    )
  );
}

const trigger = () => host.querySelector<HTMLButtonElement>('[role="combobox"]')!;
const applyButton = () =>
  [...host.querySelectorAll<HTMLButtonElement>('button')].find(
    (button) => button.textContent === 'Apply'
  )!;
const reason = () => applyButton().parentElement!.nextElementSibling!;
const options = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')];

async function pick(label: string) {
  await act(async () => {
    trigger().dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    );
  });
  const option = options().find((each) => each.textContent?.includes(label))!;
  await act(async () => {
    option.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }));
    option.click();
  });
}

/** A linked step's Pose, open in detail, as far as the Step pane draws it and Apply runs through it. */
function openPose(stepId: string, applyView = vi.fn(async () => 'applied')) {
  const pose = {
    actions: [
      {
        id: 'spread-layers',
        label: 'Spread Layers',
        hint: '',
        disabled: false,
        waiting: false,
        pressed: false,
        run: vi.fn(),
      },
    ],
    turn: {
      held: false,
      preview: vi.fn(),
      commit: vi.fn(async () => undefined),
      cancel: vi.fn(),
      previewed: null,
      measured: null,
    },
    spread: null,
    spatialAmount: null,
    layerOrder: null,
    turnModel: false,
    spatial: null,
    setPresentation: vi.fn(),
    applyView,
    flatFold: vi.fn(async () => null),
  };
  act(() => publishOpenLinkedPose(stepId, pose as never));
  return applyView;
}

describe('Copy view from over the real core', () => {
  it('carries a crease pattern across a quarter-turn card, and counts it as across a turn', async () => {
    diagram(
      foldStepStep('a', { render: pattern(30) }),
      QUARTER_CW,
      foldStepStep('b', { render: pattern(0) })
    );
    show('b', 'crease-pattern');
    expect(applyButton().getAttribute('aria-disabled')).toBeNull();
    expect(reason().textContent).toBe('');
    await act(async () => applyButton().click());
    // No light: a view not drawn lit leaves the step's own (diagram-step-light D9).
    expect(fold.applyDiagramFoldStepView).toHaveBeenCalledExactlyOnceWith(
      'b',
      pattern(120),
      expect.any(Function),
      undefined
    );
    expect(analytics.trackDiagramViewCopied).toHaveBeenCalledExactlyOnceWith({
      from: 'previous',
      render: 'crease_pattern',
      acrossTurn: true,
      spreadChanged: false,
      lightChanged: false,
    });
  });

  it('carries a flat fold across a quarter-turn card by the faces its pictures keep', async () => {
    diagram(flatFoldStep('a', 'front', 30), QUARTER_CW, flatFoldStep('b', 'front', 0));
    show('b', 'folded-flat');
    expect(reason().textContent).toBe('');
    await act(async () => applyButton().click());
    const [, render] = fold.applyDiagramFoldStepView.mock.calls[0]!;
    expect(render).toMatchObject({ mode: 'folded-flat', side: 'front', rotationDeg: 120 });
    expect(analytics.trackDiagramViewCopied).toHaveBeenCalledExactlyOnceWith({
      from: 'previous',
      render: 'folded_flat',
      acrossTurn: true,
      spreadChanged: false,
      lightChanged: false,
    });
  });

  it('holds Apply as the same view when the step shows it already', async () => {
    diagram(flatFoldStep('a', 'front', 30), flatFoldStep('b', 'front', 30));
    show('b', 'folded-flat');
    expect(reason().textContent).toBe('Same view as step 1');
    expect(applyButton().getAttribute('aria-disabled')).toBe('true');
    await act(async () => applyButton().click());
    expect(fold.applyDiagramFoldStepView).not.toHaveBeenCalled();
  });

  it('gives a step showing the view already the chosen step’s spread, and counts it', async () => {
    const depth = { kind: 'depth' as const, amount: 0.05, toward: 'down' as const };
    const spreadStep = (id: string, spread = depth) =>
      foldStepStep(id, { render: { ...flat('front', 30), spread } }, bookPicture(id, 'front', 30));
    // Alike, view and spread: held, as before.
    diagram(spreadStep('a'), spreadStep('b'));
    show('b', 'folded-flat');
    expect(reason().textContent).toBe('Same view as step 1');

    // The same view under another spread, or none: Apply gives the spread.
    diagram(spreadStep('a'), flatFoldStep('b', 'front', 30));
    show('b', 'folded-flat');
    expect(reason().textContent).toBe('');
    expect(applyButton().getAttribute('aria-disabled')).toBeNull();
    expect(applyButton().title).toBe('Give this step the view and layer spread of step 1');
    await act(async () => applyButton().click());
    expect(fold.applyDiagramFoldStepView).toHaveBeenCalledExactlyOnceWith(
      'b',
      { ...flat('front', 30), spread: depth },
      expect.any(Function),
      undefined
    );
    expect(analytics.trackDiagramViewCopied).toHaveBeenCalledExactlyOnceWith({
      from: 'previous',
      render: 'folded_flat',
      acrossTurn: false,
      spreadChanged: true,
      lightChanged: false,
    });
  });

  it('offers a flat fold a Perspective presentation was left on, unspread, the view of the flat fold it draws', async () => {
    const stale: DiagramCpRender = {
      ...flat('front', 0),
      presentation: {
        kind: 'perspective',
        camera: { yaw: 0, pitch: -0.9, zoom: 1 },
        orderSide: 'front',
      },
    };
    diagram(
      flatFoldStep('a', 'front', 30),
      foldStepStep('b', { render: stale }, bookPicture('b', 'front', 0))
    );
    // The core, the Pose section and Apply all take it as the flat fold it is drawn as.
    expect(stepViewModeOf(step('b'))).toBe('folded-flat');
    pose('b');
    const text = host.textContent!;
    expect(text.indexOf('Rotation')).toBeGreaterThanOrEqual(0);
    expect(text.indexOf('Copy view from')).toBeGreaterThan(text.indexOf('Rotation'));
    expect(reason().textContent).toBe('');
    await act(async () => applyButton().click());
    const [, render] = fold.applyDiagramFoldStepView.mock.calls[0]!;
    expect(render).toMatchObject({ mode: 'folded-flat', rotationDeg: 30 });
  });

  it('holds a step whose link is out of date for a Refresh, and one whose link is gone', () => {
    // Fold's replay lands the state the step shows (before its second step) somewhere other
    // than the state its picture holds: the picture is out of date.
    session.replay = {
      sequenceId: SEQUENCE.id,
      sheet: { status: 'ok', fingerprint: 'fs1:sheet' },
      nodes: new Map([
        ['fstep-1', { status: 'ok', fingerprint: 'fs1:after-the-first' }],
        ['fstep-2', { status: 'ok', fingerprint: 'fs1:after-the-second' }],
      ]),
    };
    diagram(flatFoldStep('a', 'front', 30), QUARTER_CW, flatFoldStep('b', 'front', 0));
    show('b', 'folded-flat');
    expect(reason().textContent).toBe('Refresh this step to copy a view onto it');
    expect(applyButton().getAttribute('aria-disabled')).toBe('true');

    session.replay = null;
    const gone = foldStepStep(
      'c',
      { render: flat('front', 0), step: 'fstep-gone' },
      bookPicture('c', 'front', 0)
    );
    diagram(flatFoldStep('a', 'front', 30), gone);
    show('c', 'folded-flat');
    expect(reason().textContent).toBe('This step’s view couldn’t be read');
    expect(applyButton().getAttribute('aria-disabled')).toBe('true');
  });
});

describe('a linked 3D step with no live view yet', () => {
  it('leaves Apply ready, not waiting, and the press says what it could not read', async () => {
    diagram(cpStep('s', SPATIAL), cpStep('t', SPATIAL));
    show('t', 'folded-3d');
    expect(applyButton().getAttribute('aria-busy')).toBeNull();
    expect(applyButton().getAttribute('aria-disabled')).toBeNull();
    expect(reason().textContent).toBe('');
    // No pattern open in Edit to fold either step from: said, and Apply held until something changes.
    await act(async () => applyButton().click());
    expect(reason().textContent).toBe('Step 1’s view couldn’t be read');
    expect(applyButton().getAttribute('aria-busy')).toBeNull();
    expect(applyButton().getAttribute('aria-disabled')).toBe('true');
  });
});

describe('a linked step, given the view through its open Pose', () => {
  it('applies through the open Pose, and counts the copy', async () => {
    diagram(flatLinkedStep('s', 'front', 30), QUARTER_CW, flatLinkedStep('t', 'front', 0));
    const applyView = openPose('t');
    show('t', 'folded-flat');
    await act(async () => applyButton().click());
    expect(applyView).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ mode: 'folded-flat', side: 'front', rotationDeg: 120 }),
      expect.any(Function),
      undefined
    );
    expect(fold.applyDiagramFoldStepView).not.toHaveBeenCalled();
    expect(analytics.trackDiagramViewCopied).toHaveBeenCalledExactlyOnceWith({
      from: 'previous',
      render: 'folded_flat',
      acrossTurn: true,
      spreadChanged: false,
      lightChanged: false,
    });
    expect(reason().textContent).toBe('');
  });

  it('gives a linked step the chosen step’s spread through its open Pose', async () => {
    const affine = {
      kind: 'affine' as const,
      amount: 0.06,
      keep: 'bottom' as const,
      skew: 0.7,
      axisDeg: 120,
    };
    diagram(
      cpStep('s', { ...flat('front', 30), spread: affine }, bookPicture('s', 'front', 30)),
      flatLinkedStep('t', 'front', 0)
    );
    const applyView = openPose('t');
    show('t', 'folded-flat');
    await act(async () => applyButton().click());
    expect(applyView).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ mode: 'folded-flat', rotationDeg: 30, spread: affine }),
      expect.any(Function),
      undefined
    );
    expect(analytics.trackDiagramViewCopied).toHaveBeenCalledExactlyOnceWith({
      from: 'previous',
      render: 'folded_flat',
      acrossTurn: false,
      spreadChanged: true,
      lightChanged: false,
    });
  });

  it('says to Refresh the step when it refuses the view, and counts nothing', async () => {
    diagram(flatLinkedStep('s', 'front', 30), flatLinkedStep('t', 'front', 0));
    openPose(
      't',
      vi.fn(async () => 'refused')
    );
    show('t', 'folded-flat');
    await act(async () => applyButton().click());
    expect(reason().textContent).toBe('Refresh this step to copy a view onto it');
    expect(applyButton().getAttribute('aria-disabled')).toBe('true');
    expect(analytics.trackDiagramViewCopied).not.toHaveBeenCalled();
  });

  it('holds Apply on a diagram that opens read-only', async () => {
    diagram(flatLinkedStep('s', 'front', 30), flatLinkedStep('t', 'front', 0));
    act(() => useWorkspaceStore.setState({ diagramReadOnly: true }));
    const applyView = openPose('t');
    show('t', 'folded-flat');
    expect(applyButton().getAttribute('aria-disabled')).toBe('true');
    expect(applyButton().title).toBe(
      'This diagram was made with a newer Ori Studio and opens read-only'
    );
    expect(trigger().disabled).toBe(true);
    await act(async () => applyButton().click());
    expect(applyView).not.toHaveBeenCalled();
    expect(analytics.trackDiagramViewCopied).not.toHaveBeenCalled();
  });
});

describe('Copy view from in the Step pane’s Pose section', () => {
  it('starts on Previous step again for each step opened', async () => {
    diagram(
      foldStepStep('a', { render: pattern(90) }),
      foldStepStep('b', { render: pattern(0) }),
      foldStepStep('c', { render: pattern(180) })
    );
    pose('b');
    expect(trigger().textContent).toBe('Previous step (1)');
    await pick('Step 3');
    expect(trigger().textContent).toBe('Step 3');
    pose('c');
    expect(trigger().textContent).toBe('Previous step (2)');
  });

  it('follows Rotation and Side, and comes before Held face, Layer order and Spread layers', () => {
    diagram(flatLinkedStep('s', 'front', 30), flatLinkedStep('t', 'front', 0));
    openPose('t');
    pose('t', { heldFace: { picked: false, actions: [], editable: true } });
    const text = host.textContent!;
    const at = (label: string) => {
      const index = text.indexOf(label);
      expect(index, label).toBeGreaterThanOrEqual(0);
      return index;
    };
    const order = [
      'Rotation',
      'Side',
      'Copy view from',
      'Held face',
      'Layer order',
      'Spread layers',
    ].map(at);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});
