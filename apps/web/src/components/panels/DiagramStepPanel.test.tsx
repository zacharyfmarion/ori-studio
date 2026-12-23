import { endOpenCanvasSessions } from '../../cp-workspace/canvasObjects/canvasSessions';
import { DEFAULT_CONNECTED_SPREAD } from '../../cp-workspace/folded/layerSpreadSettings';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cpDocument } from '../../diagram/capture/capture.fixtures';
import {
  createDiagram,
  insertSteps,
  type DiagramCpRender,
} from '../../diagram/document/diagramDocument';
import {
  cpDocumentAsset,
  cpStep,
  foldStepStep,
  ownedStep,
  referencesStep,
  SENT_MODEL,
  stepsIn,
} from '../../diagram/document/diagramSteps.fixtures';
import { MAX_STEP_ANNOTATIONS } from '../../diagram/annotate/annotationModel';
import {
  buildDiagramLinkedPoseActions,
  buildDiagramSpreadControls,
} from '../../diagram/actions/diagramLinkedPoseActions';
import { publishOpenLinkedPose } from '../../diagram/capture/openLinkedPose';
import { publishOpenPoseTurn } from '../../diagram/capture/openPoseTurn';
import {
  openCpEditor,
  type CpEditorDraft,
  type CpEditorRequest,
} from '../../cp-editor/cpEditorGateway';
import { commitPattern } from '../../diagram/pattern/commitPattern';
import type { OristudioCpDocumentState } from '../../engine/oristudioCpTypes';
import { ANNOTATE_TOOL_GROUPS, annotateToolHelp } from '../../diagram/annotate/annotateTools';
import i18n from '../../i18n';
import { STORAGE_KEYS, storageKey } from '../../lib/storage';
import { useSettingsStore } from '../../store/settingsStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { TooltipProvider } from '../ui/Tooltip';
import { DiagramStepPanel } from './DiagramStepPanel';

const side = vi.hoisted(() => ({
  showCreasePatternSide: vi.fn(async () => true),
  flipCreasePatternCreases: vi.fn(async () => true),
  creasePatternPaperShows: vi.fn(() => null),
}));
vi.mock('../../diagram/capture/creasePatternSide', () => side);

// Draw Pattern… up to its window, and from its answer on.
vi.mock('../../cp-editor/cpEditorGateway', () => ({
  openCpEditor: vi.fn(async () => 'cancelled'),
}));
vi.mock('../../diagram/pattern/commitPattern', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../diagram/pattern/commitPattern')>()),
  commitPattern: vi.fn(),
}));

// A Fold step's pose verbs capture through the Fold session: here, what they were asked.
const foldPose = vi.hoisted(() => ({
  spread: vi.fn(async () => true),
  rotate: vi.fn(async () => true),
}));
vi.mock('../../diagram/fold/foldStepActions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../diagram/fold/foldStepActions')>()),
  spreadDiagramFoldStep: foldPose.spread,
  turnDiagramFoldStepTo: foldPose.rotate,
}));
// And its link is told against no replay: the session's worker is not this test's.
vi.mock('../../diagram/fold/useFoldLinkContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../diagram/fold/useFoldLinkContext')>()),
  useFoldLinkContext: () => ({ sequences: [], replay: null }),
}));

/**
 * The Step pane through the store: what it says with nothing selected, and
 * what its position field, verbs and instruction do to the selected step.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const initialState = useWorkspaceStore.getInitialState();
let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  useWorkspaceStore.setState(initialState, true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root?.render(
      <TooltipProvider>
        <DiagramStepPanel />
      </TooltipProvider>
    )
  );
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const state = () => useWorkspaceStore.getState();
const ids = () => stepsIn(state().diagram!).map((step) => step.id) ?? [];
const button = (label: string) =>
  host?.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement | null;
/** A verb listed as a named row, as the batch pane's are. */
const verb = (id: string) =>
  host?.querySelector(`button[data-action="${id}"]`) as HTMLButtonElement | null;
const position = () => host?.querySelector('input[aria-label="Step position"]') as HTMLInputElement;
const instruction = () => host?.querySelector('textarea') as HTMLTextAreaElement;

function setField(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  act(() => {
    Object.getOwnPropertyDescriptor(prototype.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** Type an exact angle into the Rotation row: its readout opens a field, and Enter sets what it holds. */
function typeRotation(text: string) {
  act(() =>
    host!.querySelector<HTMLButtonElement>('[aria-label^="Exact rotation, in degrees"]')!.click()
  );
  const field = host!.querySelector<HTMLInputElement>(
    'input[aria-label="Exact rotation, in degrees"]'
  )!;
  setField(field, text);
  act(() => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
}

function threeSteps() {
  act(() => {
    state().addDiagramStep();
    state().addDiagramStep();
    state().addDiagramStep();
  });
  return ids();
}

describe('DiagramStepPanel', () => {
  it('asks for a step when there is none, and for a selection when nothing is chosen', () => {
    expect(host?.textContent).toContain('Add a step to write its instruction here.');
    threeSteps();
    act(() => state().selectDiagramStep(null));
    expect(host?.textContent).toContain('Select a step to edit it.');
  });

  describe('the extra step, which the Steps view ends in', () => {
    const extraId = () => state().diagramExtraStep.id;
    /** Three steps, the last written in, so that the extra step shows after them. */
    function afterThree() {
      const steps = threeSteps();
      act(() => void state().setDiagramStepText(steps[2]!, 'Fold in half.'));
      return steps;
    }

    it('is numbered after the last, its place fixed, with nothing to duplicate or delete', () => {
      afterThree();
      act(() => state().selectDiagramStep(extraId()));
      expect(position().value).toBe('4');
      expect(host!.textContent).toContain('of 4');
      expect(position().disabled).toBe(true);
      expect(button('Duplicate Step')!.disabled).toBe(true);
      expect(button('Delete Step')!.disabled).toBe(true);
      // Its picture's ways in are any empty step's, the pattern picker open among them.
      expect(host!.textContent).toContain('Upload Picture…');
      expect(host!.textContent).toContain('Choose a pattern');
      expect(instruction().disabled).toBe(false);
    });

    it('comes after the last step for ›, while there is one', () => {
      const [, , third] = threeSteps();
      // The third is empty: there is no other after it.
      expect(button('Next Step')!.disabled).toBe(true);
      act(() => void state().setDiagramStepText(third!, 'Fold in half.'));
      act(() => button('Next Step')!.click());
      expect(state().diagramSelectedStepId).toBe(extraId());
      expect(button('Next Step')!.disabled).toBe(true);
      act(() => button('Previous Step')!.click());
      expect(state().diagramSelectedStepId).toBe(third);
      expect(ids()).toHaveLength(3);
    });

    it('says after an enlarged step that it starts enlarged, so nothing moves as it is typed in', () => {
      const area = {
        id: 'area',
        kind: 'zoom' as const,
        from: [0.5, 0.5] as [number, number],
        to: [0.5, 0.5] as [number, number],
        radius: 0.2,
      };
      const steps = [
        { ...cpStep('step-area'), annotations: [area] },
        { ...cpStep('step-big'), zoom: { from: 'area', shape: 'circle' as const } },
      ];
      const document = insertSteps(createDiagram({ title: 'Enlarged' }), steps, 0);
      act(() => state().installDiagram({ document, readOnly: false, raw: {} }));
      const id = extraId();
      act(() => state().selectDiagramStep(id));
      const enlarged = () => host!.querySelector('[data-step-zoom-status]')?.textContent;
      expect(enlarged()).toContain('Step 1’s area');
      const before = enlarged();
      const field = instruction();
      act(() => field.focus());
      setField(field, 'Fold');
      act(() => vi.advanceTimersByTime(600));
      expect(ids()).toEqual(['step-area', 'step-big', id]);
      expect(enlarged()).toBe(before);
      expect(instruction()).toBe(field);
    });

    it('becomes a step as it is typed in, the field kept, and is the extra step again once that is undone', () => {
      const steps = afterThree();
      const past = state().diagramHistory.past.length;
      const id = extraId();
      act(() => state().selectDiagramStep(id));
      const field = instruction();
      act(() => field.focus());
      setField(field, 'Fold');
      act(() => vi.advanceTimersByTime(600));
      expect(ids()).toEqual([...steps, id]);
      setField(field, 'Unfold.');
      act(() => vi.advanceTimersByTime(600));
      expect(instruction()).toBe(field);
      expect(document.activeElement).toBe(field);
      expect(stepsIn(state().diagram!)[3]!.text).toBe('Unfold.');
      expect(state().diagramHistory.past).toHaveLength(past + 1);
      expect(button('Delete Step')!.disabled).toBe(false);

      act(() => field.blur());
      act(() => void state().undoDiagram());
      expect(ids()).toEqual(steps);
      expect(instruction()).toBe(field);
      expect(field.value).toBe('');
      expect(button('Delete Step')!.disabled).toBe(true);
    });
  });

  it('leaves where a step sits on the page to the Pages view’s Layers pane, in either view', () => {
    threeSteps();
    for (const view of ['steps', 'pages'] as const) {
      act(() => state().setDiagramView(view));
      expect(host?.textContent, view).toContain('Instruction');
      expect(host?.textContent, view).not.toContain('On the page');
      expect(host?.textContent, view).not.toContain('Reset Layout');
      expect(host?.querySelector('input[aria-label="Size (mm)"]'), view).toBeNull();
    }
  });

  it('writes the instruction to the selected step, as one undo step', () => {
    const [, , third] = threeSteps();
    const past = state().diagramHistory.past.length;
    act(() => instruction().focus());
    setField(instruction(), 'Fold');
    act(() => vi.advanceTimersByTime(600));
    setField(instruction(), 'Fold in half.');
    act(() => instruction().blur());
    expect(stepsIn(state().diagram!).find((step) => step.id === third)?.text).toBe('Fold in half.');
    expect(state().diagramHistory.past).toHaveLength(past + 1);
  });

  it('shows a turn between steps as what it is and where, and changes and deletes it (D22)', () => {
    const [first] = threeSteps();
    let turn = '';
    act(() => {
      turn = state().insertDiagramTurn(
        { kind: 'turn-over', axis: 'vertical' },
        { stepId: first!, where: 'after' }
      )!;
    });
    expect(host!.textContent).toContain('Turn over, side to side');
    expect(host!.textContent).toContain('Between steps 1 and 2');
    // No instruction, no position: a turn has neither.
    expect(instruction()).toBeNull();
    const option = (label: string) =>
      [...host!.querySelectorAll<HTMLElement>('button[aria-pressed]')].find(
        (element) => element.textContent === label
      )!;
    act(() => option('Rotate').click());
    expect(state().diagram!.steps[1]).toEqual({
      id: turn,
      kind: 'rotate',
      rotate: { amount: 'quarter', direction: 'cw' },
    });
    expect(host!.textContent).toContain('Rotate 1/4 turn clockwise');
    // Each control its own name.
    expect(
      [...host!.querySelectorAll('[role="group"]')].map((group) => group.getAttribute('aria-label'))
    ).toEqual(['Turn', 'Amount', 'Direction', 'Turn actions']);
    const remove = [...host!.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === 'Delete Turn'
    )!;
    act(() => remove.click());
    expect(state().diagram!.steps.some((entry) => entry.id === turn)).toBe(false);
  });

  it('numbers and walks the steps alone, past a turn between them', () => {
    const [first, second, third] = threeSteps();
    act(() => {
      state().insertDiagramTurn(
        { kind: 'turn-over', axis: 'vertical' },
        { stepId: first!, where: 'after' }
      );
      state().selectDiagramStep(third!);
    });
    expect(position().value).toBe('3');
    act(() => button('Previous Step')?.click());
    expect(state().diagramSelectedStepId).toBe(second);
    act(() => button('Previous Step')?.click());
    expect(state().diagramSelectedStepId).toBe(first);
    // Typed to 2: before the step that becomes 3. The turn stays before the step it was before.
    act(() => position().focus());
    setField(position(), '2');
    act(() => position().blur());
    expect(state().diagram!.steps.map((entry) => ('kind' in entry ? 'turn' : entry.id))).toEqual([
      'turn',
      second,
      first,
      third,
    ]);
    expect(position().value).toBe('2');
  });

  it('moves the step to a typed position, and puts back one that is not a position', () => {
    const [first, second, third] = threeSteps();
    expect(position().value).toBe('3');
    act(() => position().focus());
    setField(position(), '1');
    act(() => position().blur());
    expect(ids()).toEqual([third, first, second]);
    expect(position().value).toBe('1');

    act(() => position().focus());
    setField(position(), '9');
    act(() => position().blur());
    expect(ids()).toEqual([third, first, second]);
    expect(position().value).toBe('1');
  });

  it('goes to the step before and after, and runs the header verbs', () => {
    const [first, second, third] = threeSteps();
    // ‹ and › go to the neighbours, as the detail's do; they move nothing.
    expect(button('Next Step')?.disabled).toBe(true);
    act(() => button('Previous Step')?.click());
    expect(state().diagramSelectedStepId).toBe(second);
    expect(position().value).toBe('2');
    act(() => button('Previous Step')?.click());
    expect(state().diagramSelectedStepId).toBe(first);
    expect(button('Previous Step')?.disabled).toBe(true);
    act(() => button('Next Step')?.click());
    expect(state().diagramSelectedStepId).toBe(second);
    expect(ids()).toEqual([first, second, third]);

    act(() => button('Duplicate Step')?.click());
    expect(ids()).toHaveLength(4);
    expect(state().diagramSelectedStepId).toBe(ids()[2]);

    // An empty step goes without a question.
    act(() => button('Delete Step')?.click());
    expect(ids()).toEqual([first, second, third]);
  });

  it('shows several selected as one selection, and one entry’s own pane again when one is', () => {
    const [first, second] = threeSteps();
    let turn = '';
    act(() => {
      turn = state().insertDiagramTurn(
        { kind: 'turn-over', axis: 'vertical' },
        { stepId: first!, where: 'after' }
      )!;
      state().pressDiagramStep(first!, { toggle: false, range: false });
      state().pressDiagramStep(second!, { toggle: true, range: false });
    });
    // Not the primary's pane: the selection's, its verbs counting what they take.
    expect(host!.textContent).toContain('Steps 1–2');
    expect(position()).toBeNull();
    expect(button('Previous Step')).toBeNull();
    expect(button('Duplicate Step')).toBeNull();
    expect(verb('duplicate')?.textContent).toBe('Duplicate 2 Steps');
    act(() => state().pressDiagramStep(turn, { toggle: true, range: false }));
    expect(host!.textContent).toContain('Steps 1–2 · 1 turn');
    expect(verb('delete')?.textContent).toBe('Delete 2 Steps and 1 Turn');
    // One selected again: its own pane, every verb back.
    act(() => state().pressDiagramStep(turn, { toggle: false, range: false }));
    expect(host!.querySelector('[role="group"][aria-label="Turn actions"]')).not.toBeNull();
    act(() => state().pressDiagramStep(second!, { toggle: false, range: false }));
    expect(position().disabled).toBe(false);
    expect(button('Delete Step')).not.toBeNull();
  });

  describe('the picture', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="1105.6" height="800" viewBox="0 0 1105.6 800"/>';
    const asset = {
      id: 'asset-a',
      kind: 'svg' as const,
      svg,
      widthPx: 1105.6,
      heightPx: 800,
      bytes: svg.length,
    };
    const textButton = (label: string) =>
      [...(host?.querySelectorAll('button') ?? [])].find(
        (candidate) => candidate.textContent === label
      );
    /** The option pressed in a segmented row, by the row's name. */
    const pressed = (label: string) =>
      host?.querySelector(`[aria-label="${label}"] button[aria-pressed="true"]`)?.textContent ??
      null;

    it('offers Make Marks Editable on a References step whose card’s marks are part of its picture, until they are lifted (17e)', () => {
      act(() => {
        useWorkspaceStore.setState({
          diagram: {
            ...createDiagram({ newId: () => 'diagram-1' }),
            steps: [referencesStep('step-r')],
          },
        });
        state().selectDiagramStep('step-r');
      });
      // Out of Annotate, the step's summary says where its marks are, not that it has none.
      expect(host?.textContent).toContain('Its marks are part of its picture');
      expect(host?.textContent).not.toContain('No annotations');
      const make = textButton('Make Marks Editable');
      expect(make?.disabled).toBe(false);
      const past = state().diagramHistory.past.length;
      act(() => make!.click());
      const [step] = stepsIn(state().diagram!);
      expect(step!.picture).toMatchObject({ kind: 'step-diagram', key: 'steps-1-marks' });
      expect(step!.annotations.map((mark) => ('kind' in mark ? mark.kind : null))).toEqual([
        'valley-line',
        'fold-unfold-arrow',
        'label',
      ]);
      expect(state().diagramHistory.past).toHaveLength(past + 1);
      // Lifted: nothing left in the picture to lift.
      expect(textButton('Make Marks Editable')).toBeUndefined();
      expect(host?.textContent).toContain('3 annotations');
    });

    it('offers only the ways to a first picture for a step without one', () => {
      act(() => {
        state().addDiagramStep();
      });
      expect(host?.textContent).toContain('No picture yet');
      expect(textButton('Upload Picture…')?.disabled).toBe(false);
      expect(textButton('From File (CP, Defox)…')?.disabled).toBe(false);
      for (const dead of ['Adjust Pose', 'Export Picture…', 'Remove Picture', 'Refresh Picture']) {
        expect(textButton(dead)).toBeUndefined();
      }
    });

    it('draws an empty step’s pattern, and has focus back on its verbs after', async () => {
      act(() => {
        state().addDiagramStep();
      });
      const [id] = ids();
      const rows = [...(host?.querySelectorAll('button[data-action]') ?? [])];
      const draw = verb('draw-pattern')!;
      expect(rows[rows.indexOf(draw) - 1]).toBe(verb('upload-picture'));
      expect(draw.textContent).toBe('Draw Pattern…');
      act(() => {
        draw.focus();
        draw.click();
      });
      const request = vi.mocked(openCpEditor).mock.lastCall![0] as CpEditorRequest;
      expect(request.subject).toBe('Step 1');
      expect(request.returnFocus()).toBe(draw);

      vi.mocked(commitPattern).mockImplementation(async (_draft, _signal, { place }) => {
        expect(place).toEqual({ kind: 'fill', stepId: id });
        useWorkspaceStore.setState({
          diagram: {
            ...state().diagram!,
            steps: [ownedStep(id!, 'drawn')],
            assets: { drawn: cpDocumentAsset('drawn', 7) },
          },
        });
        return { status: 'committed' };
      });
      await act(async () => {
        await request.commit({} as CpEditorDraft, new AbortController().signal, false);
      });
      // The row went with the step's emptiness; its list leads with another now.
      expect(draw.isConnected).toBe(false);
      const [first] = host!.querySelectorAll('button[data-action]:not(:disabled)');
      expect(first).toBeDefined();
      expect(request.returnFocus()).toBe(first);
    });

    describe('an empty step’s pattern picker', () => {
      const picker = () => host?.querySelector('[role="listbox"][aria-label="Patterns"]') ?? null;
      const withPattern = () =>
        useWorkspaceStore.setState({
          oristudioCpDocument: {
            handle: 1,
            document: cpDocument(),
            geometry: null,
          } as unknown as OristudioCpDocumentState,
        });

      it('stands open with no Link Pattern… to press first, and nothing to cancel, offering Folded', () => {
        act(() => {
          withPattern();
          state().addDiagramStep();
        });
        expect(host?.textContent).toContain('Choose a pattern');
        // Nothing linked before it this session: the model as it folds.
        expect(pressed('Show as')).toBe('Folded');
        expect(textButton('Link Pattern…')).toBeUndefined();
        expect(textButton('Cancel')).toBeUndefined();
      });

      it('says where to open a crease pattern when none is open, with no way to show one', () => {
        act(() => {
          state().addDiagramStep();
        });
        expect(host?.textContent).toContain('Choose a pattern');
        expect(host?.textContent).toContain('Open a crease pattern in Edit to link one.');
        expect(host?.querySelector('[aria-label="Show as"]')).toBeNull();
        expect(picker()).toBeNull();
      });

      it('goes once the step has a picture, and is not there on a read-only diagram', () => {
        let stepId = '';
        act(() => {
          withPattern();
          stepId = state().addDiagramStep()!;
        });
        expect(host?.textContent).toContain('Choose a pattern');
        act(() => state().setDiagramStepPicture(stepId, asset));
        expect(host?.textContent).not.toContain('Choose a pattern');
        act(() => {
          state().addDiagramStep();
          useWorkspaceStore.setState({ diagramReadOnly: true });
        });
        expect(host?.textContent).toContain('No picture yet');
        expect(host?.textContent).not.toContain('Choose a pattern');
      });

      it('still opens from Relink Pattern… on a linked step, with Cancel', () => {
        act(() => {
          withPattern();
          useWorkspaceStore.setState({
            diagram: {
              ...createDiagram({ newId: () => 'diagram-1' }),
              steps: [cpStep('step-cp', { mode: 'crease-pattern', rotationDeg: 0 })],
            },
          });
          state().selectDiagramStep('step-cp');
        });
        expect(host?.textContent).not.toContain('Choose a pattern');
        act(() => textButton('Relink Pattern…')?.click());
        expect(host?.textContent).toContain('Choose a pattern');
        act(() => textButton('Cancel')?.click());
        expect(host?.textContent).not.toContain('Choose a pattern');
      });
    });

    it('shows the pose only while the step is open in detail, and no verbs: they are Pose’s toolbar’s', () => {
      let stepId = '';
      act(() => {
        stepId = state().addDiagramStep()!;
        state().setDiagramStepPicture(stepId, asset);
        state().setDiagramStepPose(stepId, { rotationQuarterTurns: 1, mirrored: true });
      });
      expect(host?.textContent).not.toContain('clockwise');
      act(() => textButton('Adjust Pose')?.click());
      expect(state().diagramDetail).toBe('pose');
      // Open in Pose, the verb leads nowhere new.
      expect(textButton('Adjust Pose')).toBeUndefined();
      expect(host?.textContent).toContain('90° clockwise');
      expect(host?.textContent).toContain('FlippedYes');
      for (const verb of ['Rotate Left', 'Rotate Right', 'Flip', 'Reset Pose']) {
        expect(textButton(verb)).toBeUndefined();
      }
      act(() => state().setDiagramStepPose(stepId, { rotationQuarterTurns: 0, mirrored: false }));
      expect(host?.textContent).toContain('0° clockwise');
      expect(host?.textContent).toContain('FlippedNo');
    });

    it('opens the References browser to fill an empty step from From References…', () => {
      let stepId = '';
      act(() => {
        // A pattern open, so there is something to plan.
        useWorkspaceStore.setState({
          oristudioCpDocument: {
            handle: 1,
            document: cpDocument(),
            geometry: null,
          } as unknown as OristudioCpDocumentState,
        });
        stepId = state().addDiagramStep()!;
      });
      act(() => textButton('From References…')!.click());
      expect(state().diagramReferencesBrowser?.anchor).toEqual({ kind: 'fill', stepId });
    });

    it('says which way a 3D step looks at its model', () => {
      act(() => {
        const step = cpStep('step-3d', {
          mode: 'folded-3d',
          camera: { yaw: Math.PI / 4, pitch: -0.955, zoom: 1 },
          side: 'front',
        });
        useWorkspaceStore.setState({
          diagram: { ...createDiagram({ newId: () => 'diagram-1' }), steps: [step] },
        });
        state().selectDiagramStep('step-3d');
      });
      expect(host?.textContent).toContain('ViewYaw 45° · Pitch -55°');
    });

    it('says which way a Fold step’s 3D picture looks at its state, and names it in 3D, as a linked pattern’s', () => {
      act(() => {
        const render = {
          mode: 'folded-3d' as const,
          camera: { yaw: Math.PI / 4, pitch: -0.955, zoom: 1 },
          side: 'front' as const,
        };
        const step = foldStepStep('step-f3d', { moment: 'after', render });
        useWorkspaceStore.setState({
          diagram: { ...createDiagram({ newId: () => 'diagram-1' }), steps: [step] },
        });
        state().selectDiagramStep('step-f3d');
      });
      expect(host?.textContent).toContain('SourceA Fold step’s result · Folded, in 3D');
      expect(host?.textContent).toContain('ViewYaw 45° · Pitch -55°');
    });

    it('turns a step sent from References over from the pane, by choosing its side', () => {
      act(() => {
        useWorkspaceStore.setState({
          diagram: {
            ...createDiagram({ newId: () => 'diagram-1' }),
            steps: [referencesStep('step-r')],
          },
        });
        state().openDiagramStep('step-r');
      });
      expect(pressed('Side')).toBe('Front');
      expect(textButton('Turn Over')).toBeUndefined();
      act(() => textButton('Back')?.click());
      expect(stepsIn(state().diagram!)[0]!.picture).toMatchObject({
        kind: 'step-diagram',
        mirrored: true,
      });
      expect(pressed('Side')).toBe('Back');
      // The side it shows already: nothing to turn.
      act(() => textButton('Back')?.click());
      expect(stepsIn(state().diagram!)[0]!.picture).toMatchObject({ mirrored: true });
    });

    it('offers a crease pattern’s side right under Show as, and only a crease pattern’s, held while it is captured', () => {
      const group = (label: string) => host!.querySelector(`[role="group"][aria-label="${label}"]`);
      act(() => {
        useWorkspaceStore.setState({
          diagram: {
            ...createDiagram({ newId: () => 'diagram-1' }),
            steps: [
              cpStep('step-cp', { mode: 'crease-pattern', rotationDeg: 0 }),
              cpStep('step-f', { mode: 'folded-flat', side: 'back', rotationDeg: 0, foldCase: 1 }),
              cpStep('step-sim', {
                mode: 'simulated',
                foldPercent: 0,
                view: { yaw: 1, pitch: -0.9, zoom: 1.4 },
              }),
              referencesStep('step-r'),
            ],
          },
          // A pattern open, so the step can be captured again.
          oristudioCpDocument: {
            handle: 1,
            document: cpDocument(),
            geometry: null,
          } as unknown as OristudioCpDocumentState,
        });
        state().selectDiagramStep('step-cp');
      });
      expect(pressed('Side')).toBe('Front');
      expect(
        group('Show as')!.compareDocumentPosition(group('Side')!) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      // A field, not one of Pose's verbs: there outside Pose too, and no Turn Over beside it.
      expect(state().diagramDetail).toBeNull();
      expect(textButton('Turn Over')).toBeUndefined();
      act(() => textButton('Back')!.click());
      expect(side.showCreasePatternSide).toHaveBeenCalledExactlyOnceWith('step-cp', 'back');
      // Held while a capture of the step runs, as Show as is.
      act(() => useWorkspaceStore.setState({ diagramCaptures: { 'step-cp': { runId: null } } }));
      expect(textButton('Back')!.disabled).toBe(true);
      act(() => useWorkspaceStore.setState({ diagramCaptures: {} }));
      for (const other of ['step-f', 'step-sim', 'step-r']) {
        act(() => state().selectDiagramStep(other));
        expect(group('Side')).toBeNull();
      }
      // On its back color, it says so: the paper's color, not the pattern seen from behind.
      act(() => {
        const diagram = state().diagram!;
        useWorkspaceStore.setState({
          diagram: {
            ...diagram,
            steps: [cpStep('step-cp', { mode: 'crease-pattern', rotationDeg: 330, side: 'back' })],
          },
        });
        state().selectDiagramStep('step-cp');
      });
      expect(pressed('Side')).toBe('Back');
      expect(host?.textContent).toContain('Crease pattern, back color');
      expect(host?.textContent).not.toContain('from the back');
    });

    // Zach, 2026-10-12: one pattern drawn from the front, turned over for a step seen from the back.
    it('offers Flip creases right under Side on the back alone, off until turned on, held while read-only', () => {
      side.flipCreasePatternCreases.mockClear();
      const flip = () =>
        host!.querySelector<HTMLButtonElement>('button[role="switch"][aria-label="Flip creases"]');
      const showWith = (render: DiagramCpRender) =>
        act(() => {
          useWorkspaceStore.setState({
            diagram: {
              ...createDiagram({ newId: () => 'diagram-1' }),
              steps: [cpStep('step-cp', render)],
            },
            // A pattern open, so the step can be captured again.
            oristudioCpDocument: {
              handle: 1,
              document: cpDocument(),
              geometry: null,
            } as unknown as OristudioCpDocumentState,
          });
          state().selectDiagramStep('step-cp');
        });
      // The front: the creases are drawn as they are, and there is nothing to flip — even with it kept on.
      showWith({ mode: 'crease-pattern', rotationDeg: 0 });
      expect(pressed('Side')).toBe('Front');
      expect(flip()).toBeNull();
      showWith({ mode: 'crease-pattern', rotationDeg: 0, flipCreases: true });
      expect(flip()).toBeNull();
      // The back: right under Side, off by default, with its help.
      showWith({ mode: 'crease-pattern', rotationDeg: 0, side: 'back' });
      expect(flip()).not.toBeNull();
      expect(flip()!.getAttribute('aria-checked')).toBe('false');
      const sideRow = host!
        .querySelector('[role="group"][aria-label="Side"]')!
        .closest('[data-field-row]')!;
      const flipRow = flip()!.closest('[data-field-row]')!;
      expect(sideRow.nextElementSibling).toBe(flipRow);
      expect(flipRow.hasAttribute('data-nested')).toBe(false);
      const help = flipRow.querySelector('[data-field-help]')?.getAttribute('aria-label');
      expect(help).toBe(
        'Turns the paper over, side to side: the crease pattern is mirrored and its mountains and valleys swap, as the creases read from the back.'
      );
      // One verb per press, the step's own.
      act(() => flip()!.click());
      expect(side.flipCreasePatternCreases).toHaveBeenCalledExactlyOnceWith('step-cp', true);
      // On, it says so, and turns off.
      showWith({ mode: 'crease-pattern', rotationDeg: 0, side: 'back', flipCreases: true });
      expect(flip()!.getAttribute('aria-checked')).toBe('true');
      expect(host?.textContent).toContain('Crease pattern, turned over');
      act(() => flip()!.click());
      expect(side.flipCreasePatternCreases).toHaveBeenLastCalledWith('step-cp', false);
      expect(side.flipCreasePatternCreases).toHaveBeenCalledTimes(2);
      // Held, as Side is, on a diagram that cannot change and while a capture of the step runs.
      act(() => useWorkspaceStore.setState({ diagramReadOnly: true }));
      expect(flip()!.disabled).toBe(true);
      act(() => flip()!.click());
      act(() =>
        useWorkspaceStore.setState({
          diagramReadOnly: false,
          diagramCaptures: { 'step-cp': { runId: null } },
        })
      );
      expect(flip()!.disabled).toBe(true);
      act(() => useWorkspaceStore.setState({ diagramCaptures: {} }));
      expect(flip()!.disabled).toBe(false);
      expect(side.flipCreasePatternCreases).toHaveBeenCalledTimes(2);
    });

    it('poses a linked flat fold from the pane with the open step’s own verbs, and its turn as a slider', () => {
      const pose = vi.fn();
      const turn = {
        held: false,
        preview: vi.fn(),
        commit: vi.fn(async () => {}),
        cancel: vi.fn(),
        previewed: null,
        measured: null,
      };
      const render = {
        mode: 'folded-flat' as const,
        side: 'back' as const,
        rotationDeg: 30,
        foldCase: 2,
      };
      act(() => {
        useWorkspaceStore.setState({
          diagram: {
            ...createDiagram({ newId: () => 'diagram-1' }),
            steps: [cpStep('step-f', render)],
          },
        });
        state().openDiagramStep('step-f');
        const actions = buildDiagramLinkedPoseActions(
          { render, readOnly: false, busy: false, solutions: { discovered: 1, hasNext: true } },
          { t: ((_key: string, fallback: string) => fallback) as never, pose }
        );
        publishOpenLinkedPose('step-f', {
          actions,
          toolbar: actions,
          layerOrder: { count: '2 of 2+' },
          layerOrderEdit: null,
          editLayerOrder: async () => false,
          spatial: null,
          connected: null,
          connectedPreparing: false,
          connectedSpread: null,
          setPresentation: async () => {},
          onReveal: () => {},
          onCamera: () => {},
          registerLiveView: () => () => {},
          turn,
          showAs: async () => true,
          setSide: async () => true,
          setFlipCreases: async () => true,
          simulate: async () => {},
          wantsSave: () => false,
          spread: null,
          preview: null,
        });
      });
      expect(pressed('Side')).toBe('Back');
      expect(host?.textContent).toContain('Layer order2 of 2+');
      act(() => textButton('Front')?.click());
      expect(pose).toHaveBeenCalledWith('turn-over');
      // Show as leads the pane, above the pose.
      const showAs = host!.querySelector('[role="group"][aria-label="Show as"]')!;
      const slider = host!.querySelector<HTMLInputElement>(
        'input[type="range"][aria-label="Rotation"]'
      )!;
      expect(
        showAs.compareDocumentPosition(slider) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      expect(Number(slider.value)).toBe(30);
      // Its readout, the Fold angle's, takes any angle typed, to a tenth (Zach, 2026-10-05): a 22.5° design stands
      // at 157.5°, 359.5 is not 359, and a turn past either end comes round, as the step stores it from 0° to 360°.
      expect(host!.querySelector('[data-slider-exact]')?.textContent).toBe('30°');
      for (const [typed, turned] of [
        ['100', 100],
        ['157.5', 157.5],
        ['157.54', 157.5],
        ['359.5', 359.5],
        ['-22.5', 337.5],
      ] as const) {
        typeRotation(typed);
        expect(turn.commit).toHaveBeenLastCalledWith(turned, 'typed');
      }
      act(() => publishOpenLinkedPose(null, null));
    });

    /** A flat fold's spread published as the open step's controller would, its verbs mocks. */
    function spreadPane() {
      const verbs = {
        pose: vi.fn(),
        kind: vi.fn(),
        direction: vi.fn(),
        keep: vi.fn(),
        preview: vi.fn(),
        commit: vi.fn(),
      };
      const t = ((_key: string, fallback: string, values?: Record<string, unknown>) =>
        fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values?.[name]))) as never;
      const publish = (render: DiagramCpRender, busy = false) => {
        const poseState = {
          render,
          readOnly: false,
          busy,
          solutions: { discovered: 1, hasNext: false },
        };
        const controls = buildDiagramSpreadControls(poseState, null, { t, ...verbs });
        publishOpenLinkedPose('step-f', {
          actions: buildDiagramLinkedPoseActions(poseState, { t, pose: verbs.pose }),
          toolbar: [],
          layerOrder: null,
          layerOrderEdit: null,
          editLayerOrder: async () => false,
          spatial: null,
          connected: null,
          connectedPreparing: false,
          connectedSpread: null,
          setPresentation: async () => {},
          onReveal: () => {},
          onCamera: () => {},
          registerLiveView: () => () => {},
          turn: null,
          showAs: async () => true,
          setSide: async () => true,
          setFlipCreases: async () => true,
          simulate: async () => {},
          wantsSave: () => false,
          spread: controls && {
            ...controls,
            previewReveal: vi.fn(),
            preview: verbs.preview,
            commit: verbs.commit,
            start: () => true,
          },
          preview: null,
        });
      };
      const flat = {
        mode: 'folded-flat' as const,
        side: 'front' as const,
        rotationDeg: 0,
        foldCase: 1,
      };
      act(() => {
        useWorkspaceStore.setState({
          diagram: {
            ...createDiagram({ newId: () => 'diagram-1' }),
            steps: [cpStep('step-f', flat)],
          },
        });
        state().openDiagramStep('step-f');
        publish(flat);
      });
      const slider = (name: string) =>
        host!.querySelector<HTMLInputElement>(`input[type="range"][aria-label="${name}"]`);
      const kinds = () => host!.querySelector('[role="group"][aria-label="Spread by"]');
      return { verbs, publish, flat, slider, kinds };
    }

    it('keeps both presentations available while a CP capture runs', () => {
      const { publish, flat } = spreadPane();
      const render = { ...flat, spread: DEFAULT_CONNECTED_SPREAD };
      act(() => {
        useWorkspaceStore.setState({
          diagram: { ...createDiagram(), steps: [cpStep('step-f', render)] },
          diagramCaptures: { 'step-f': { runId: null } },
        });
        publish(render, true);
      });
      const select = host!.querySelector<HTMLButtonElement>(
        '[role="combobox"][aria-label="Presentation"]'
      )!;
      expect(select).not.toBeNull();
      expect(select.disabled).toBe(false);
      act(() => select.click());
      expect([...document.querySelectorAll('[role="option"]')].map((el) => el.textContent)).toEqual(
        ['Diagram', 'Perspective 3D']
      );
    });

    it('keeps Presentation available while a Fold-derived capture runs', () => {
      act(() => {
        useWorkspaceStore.setState({
          diagram: {
            ...createDiagram(),
            steps: [
              foldStepStep('step-k', {
                render: {
                  mode: 'folded-flat',
                  side: 'front',
                  rotationDeg: 0,
                  foldCase: 1,
                  spread: DEFAULT_CONNECTED_SPREAD,
                },
              }),
            ],
          },
          diagramCaptures: { 'step-k': { runId: null } },
        });
        state().openDiagramStep('step-k');
      });
      const select = host!.querySelector<HTMLButtonElement>(
        '[role="combobox"][aria-label="Presentation"]'
      )!;
      expect(select).not.toBeNull();
      expect(select.disabled).toBe(false);
    });

    it('drops a Fold-derived reveal preview when history moves mid-drag', () => {
      act(() => {
        useWorkspaceStore.setState({
          diagram: {
            ...createDiagram(),
            steps: [
              foldStepStep('step-k', {
                render: {
                  mode: 'folded-flat',
                  side: 'front',
                  rotationDeg: 0,
                  foldCase: 1,
                  spread: DEFAULT_CONNECTED_SPREAD,
                },
              }),
            ],
          },
        });
        state().openDiagramStep('step-k');
      });
      const pad = host!.querySelector<HTMLButtonElement>(
        '[role="slider"][aria-label="Layer reveal"]'
      )!;
      pad.setPointerCapture = vi.fn();
      pad.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect;
      const pointer = (type: string) => {
        const event = new MouseEvent(type, { bubbles: true, clientX: 92, clientY: 50, button: 0 });
        Object.defineProperty(event, 'pointerId', { value: 1 });
        act(() => pad.dispatchEvent(event));
      };
      pointer('pointerdown');
      expect(pad.getAttribute('aria-valuenow')).toBe('100');
      act(() => endOpenCanvasSessions('history'));
      expect(pad.getAttribute('aria-valuenow')).toBe('50');
      pointer('pointerup');
      expect(foldPose.spread).not.toHaveBeenCalled();
    });

    it('spreads a flat fold’s layers from the pane: on, by depth, how far as a percentage, and which way (Phase 13)', () => {
      const { verbs, publish, flat, slider, kinds } = spreadPane();
      const toggle = () =>
        host!.querySelector<HTMLButtonElement>(
          'button[role="switch"][aria-label="Spread layers"]'
        )!;
      const amount = () => slider('Spread amount');
      expect(toggle().getAttribute('aria-checked')).toBe('false');
      // Off: nothing to set.
      expect(amount()).toBeNull();
      expect(kinds()).toBeNull();
      act(() => toggle().click());
      expect(verbs.pose).toHaveBeenCalledWith('spread-layers');

      act(() =>
        publish({ ...flat, spread: { kind: 'depth' as const, amount: 0.08, toward: 'up-left' } })
      );
      expect(toggle().getAttribute('aria-checked')).toBe('true');
      expect(amount()!.value).toBe('8');
      expect(amount()!.getAttribute('aria-valuetext')).toBe('8% of the model');
      expect(host!.textContent).toContain('8%');
      // By depth: no affine rows.
      expect(slider('Spread skew')).toBeNull();
      expect(slider('Spread axis')).toBeNull();
      const compass = host!.querySelector('[role="group"][aria-label="Spread direction"]')!;
      const directions = [...compass.querySelectorAll<HTMLButtonElement>('button')];
      expect(directions).toHaveLength(8);
      expect(
        directions
          .filter((button) => button.getAttribute('aria-pressed') === 'true')
          .map((button) => button.getAttribute('aria-label'))
      ).toEqual(['Deeper layers up and left']);
      act(() =>
        directions
          .find((button) => button.getAttribute('aria-label') === 'Deeper layers down')!
          .click()
      );
      expect(verbs.direction).toHaveBeenCalledWith('down');

      // A drag previews every move, and commits once, as the native change says it ended.
      setField(amount()!, '10');
      setField(amount()!, '12');
      expect(verbs.preview.mock.calls).toEqual([
        ['amount', 0.1],
        ['amount', 0.12],
      ]);
      expect(verbs.commit).not.toHaveBeenCalled();
      act(() => amount()!.dispatchEvent(new Event('change', { bubbles: true })));
      expect(verbs.commit).toHaveBeenCalledOnce();

      // Default is another option; the saved Depth selection stays selected.
      const segments = [...kinds()!.querySelectorAll<HTMLButtonElement>('button')];
      expect(segments.map((button) => button.textContent)).toEqual(['Default', 'Affine', 'Depth']);
      expect(segments.map((button) => button.getAttribute('aria-pressed'))).toEqual([
        'false',
        'false',
        'true',
      ]);
      act(() => segments[1]!.click());
      expect(verbs.kind).toHaveBeenCalledWith('affine');
      act(() => publishOpenLinkedPose(null, null));
    });

    it('spreads a flat fold affine from the pane: the layer held still, the amount, skew and axis (13g)', () => {
      const { verbs, publish, flat, slider } = spreadPane();
      act(() =>
        publish({
          ...flat,
          spread: { kind: 'affine', amount: 0.03, keep: 'top', skew: 1, axisDeg: 81 },
        })
      );
      // Affine: no compass.
      expect(host!.querySelector('[role="group"][aria-label="Spread direction"]')).toBeNull();
      expect(pressed('Spread by')).toBe('Affine');
      expect(pressed('Keep still')).toBe('Top');
      const amount = slider('Spread amount')!;
      expect(amount.max).toBe('25');
      expect(amount.getAttribute('aria-valuetext')).toBe(
        '3% of the way back to the sheet along the axis'
      );
      const skew = slider('Spread skew')!;
      expect(skew.value).toBe('100');
      const axis = slider('Spread axis')!;
      expect([axis.min, axis.max, axis.value]).toEqual(['0', '179', '81']);
      expect(axis.getAttribute('aria-valuetext')).toBe('Axis at 81° on the sheet');
      expect(host!.textContent).toContain('81°');

      const keeps = [
        ...host!
          .querySelector('[role="group"][aria-label="Keep still"]')!
          .querySelectorAll<HTMLButtonElement>('button'),
      ];
      act(() => keeps.find((button) => button.textContent === 'Bottom')!.click());
      expect(verbs.keep).toHaveBeenCalledWith('bottom');

      setField(skew, '40');
      setField(axis, '99');
      setField(amount, '5');
      expect(verbs.preview.mock.calls).toEqual([
        ['skew', 0.4],
        ['axis', 99],
        ['amount', 0.05],
      ]);
      act(() => axis.dispatchEvent(new Event('change', { bubbles: true })));
      expect(verbs.commit).toHaveBeenCalledOnce();
      act(() => publishOpenLinkedPose(null, null));
    });

    it('poses a Fold step from the pane: its angle, and its layers spread as a linked pattern’s are (D17)', () => {
      const depth = { kind: 'depth' as const, amount: 0.05, toward: 'down' as const };
      const flat = {
        mode: 'folded-flat' as const,
        side: 'front' as const,
        rotationDeg: 30,
        foldCase: 1,
      };
      act(() => {
        useWorkspaceStore.setState({
          diagram: {
            ...createDiagram({ newId: () => 'diagram-1' }),
            steps: [foldStepStep('step-k', { render: { ...flat, spread: depth } })],
          },
        });
        state().openDiagramStep('step-k');
      });
      const toggle = host!.querySelector<HTMLButtonElement>(
        'button[role="switch"][aria-label="Spread layers"]'
      )!;
      expect(toggle.getAttribute('aria-checked')).toBe('true');
      expect(
        host!.querySelector<HTMLInputElement>('input[type="range"][aria-label="Spread amount"]')!
          .value
      ).toBe('5');
      // Its layer order is the sequence's: no pager.
      expect(host!.textContent).not.toContain('Layer order');
      act(() =>
        host!.querySelector<HTMLButtonElement>('button[aria-label="Deeper layers up"]')!.click()
      );
      expect(foldPose.spread).toHaveBeenLastCalledWith('step-k', {
        verb: 'spread-direction',
        toward: 'up',
      });
      act(() => toggle.click());
      expect(foldPose.spread).toHaveBeenLastCalledWith('step-k', { verb: 'spread-layers' });

      // Its turn, as a linked pattern's: the slider, and any angle typed into its readout to a tenth.
      expect(
        Number(
          host!.querySelector<HTMLInputElement>('input[type="range"][aria-label="Rotation"]')!.value
        )
      ).toBe(30);
      typeRotation('157.54');
      expect(foldPose.rotate).toHaveBeenCalledWith('step-k', 157.5, 'typed');

      // Shown as its crease pattern: nothing to spread.
      act(() =>
        useWorkspaceStore.setState({
          diagram: {
            ...state().diagram!,
            steps: [foldStepStep('step-k', { render: { mode: 'crease-pattern', rotationDeg: 0 } })],
          },
        })
      );
      expect(host!.querySelector('button[role="switch"][aria-label="Spread layers"]')).toBeNull();
    });

    describe('Turn Model’s angles (L8)', () => {
      const ANGLES = ['Tilt front/back', 'Tilt left/right', 'Spin'];
      const angle = (label: string) =>
        host!.querySelector<HTMLInputElement>(`[data-fold-rotate-3d] input[aria-label="${label}"]`);
      const CAMERA = { yaw: Math.PI / 4, pitch: -0.955, zoom: 1 };

      afterEach(() => {
        act(() => publishOpenPoseTurn(null, null));
        act(() => publishOpenLinkedPose(null, null));
      });

      /** Type `text` into a field and press Enter, which commits it. */
      function typeAngle(label: string, text: string) {
        const field = angle(label)!;
        act(() => field.focus());
        setField(field, text);
        act(() =>
          field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
        );
      }

      it('lists a Fold step’s 3D turn after its other rows while Turn Model is on, held and empty until its view is up', () => {
        const render = { mode: 'folded-3d' as const, camera: CAMERA, side: 'front' as const };
        act(() => {
          useWorkspaceStore.setState({
            diagram: {
              ...createDiagram({ newId: () => 'diagram-1' }),
              steps: [foldStepStep('step-f3d', { moment: 'after', render })],
            },
          });
          state().openDiagramStep('step-f3d');
        });
        // Off: none.
        for (const label of ANGLES) expect(angle(label)).toBeNull();
        act(() => state().setDiagramPoseTurnModel(true));
        // On, with no view up yet: there from the start, so nothing pops in, but empty and held.
        for (const label of ANGLES) {
          expect(angle(label)!.value).toBe('');
          expect(angle(label)!.disabled).toBe(true);
        }
        // After every other row of its Pose section: Side, and Spread layers.
        const toggle = host!.querySelector('button[role="switch"][aria-label="Spread layers"]')!;
        expect(
          toggle.compareDocumentPosition(angle('Tilt front/back')!) &
            Node.DOCUMENT_POSITION_FOLLOWING
        ).toBeTruthy();
        // Its view up: the turn it shows, and a field committed turns the model there.
        const setRing = vi.fn();
        act(() =>
          publishOpenPoseTurn('step-f3d', {
            turn: { frontBack: 20, leftRight: 0, spin: -45 },
            setRing,
          })
        );
        expect(ANGLES.map((label) => angle(label)!.value)).toEqual(['20', '0', '-45']);
        expect(ANGLES.every((label) => !angle(label)!.disabled)).toBe(true);
        typeAngle('Spin', '30');
        expect(setRing).toHaveBeenLastCalledWith('spin', 30);
        // Another step's view says nothing of this one.
        act(() =>
          publishOpenPoseTurn('step-other', {
            turn: { frontBack: 1, leftRight: 2, spin: 3 },
            setRing,
          })
        );
        expect(angle('Spin')!.value).toBe('');
        expect(angle('Spin')!.disabled).toBe(true);
        // Off again: gone.
        act(() => state().setDiagramPoseTurnModel(false));
        for (const label of ANGLES) expect(angle(label)).toBeNull();
      });

      it('lists an Edit-linked step’s 3D turn while its Pose has Turn Model on, never a flat fold’s', () => {
        const t = ((_key: string, fallback: string) => fallback) as never;
        const publish = (render: DiagramCpRender, turnModel: boolean) => {
          const actions = buildDiagramLinkedPoseActions(
            { render, readOnly: false, busy: false, solutions: null, turnModel },
            { t, pose: vi.fn() }
          );
          publishOpenLinkedPose(stepId, {
            actions,
            toolbar: actions,
            layerOrder: null,
            layerOrderEdit: null,
            editLayerOrder: async () => false,
            spatial: null,
            turnModel,
            connected: null,
            connectedPreparing: false,
            connectedSpread: null,
            setPresentation: async () => {},
            onReveal: () => {},
            onCamera: () => {},
            registerLiveView: () => () => {},
            turn: null,
            showAs: async () => true,
            setSide: async () => true,
            setFlipCreases: async () => true,
            simulate: async () => {},
            wantsSave: () => false,
            spread: null,
            preview: null,
          });
        };
        const stepId = 'step-3d';
        const spatial = { mode: 'folded-3d' as const, camera: CAMERA, side: 'front' as const };
        act(() => {
          useWorkspaceStore.setState({
            diagram: {
              ...createDiagram({ newId: () => 'diagram-1' }),
              steps: [cpStep(stepId, spatial)],
            },
          });
          state().openDiagramStep(stepId);
          publish(spatial, false);
        });
        for (const label of ANGLES) expect(angle(label)).toBeNull();
        act(() => publish(spatial, true));
        expect(ANGLES.every((label) => angle(label)!.disabled)).toBe(true);
        const setRing = vi.fn();
        act(() =>
          publishOpenPoseTurn(stepId, { turn: { frontBack: 0, leftRight: 120, spin: 0 }, setRing })
        );
        expect(angle('Tilt left/right')!.value).toBe('120');
        typeAngle('Tilt front/back', '-15');
        expect(setRing).toHaveBeenLastCalledWith('frontBack', -15);
        // The same step shown as a flat fold: no model to turn, so no angles.
        const flat = {
          mode: 'folded-flat' as const,
          side: 'front' as const,
          rotationDeg: 0,
          foldCase: 1,
        };
        act(() => {
          useWorkspaceStore.setState({
            diagram: { ...state().diagram!, steps: [cpStep(stepId, flat)] },
          });
          publish(flat, true);
        });
        for (const label of ANGLES) expect(angle(label)).toBeNull();
      });
    });

    it('says what the picture is, what sanitizing changed, and removes it', () => {
      act(() => {
        const stepId = state().addDiagramStep()!;
        state().setDiagramStepPicture(stepId, asset);
        state().noteDiagramPictureChanges('asset-a', ['flowed-text', 'css-dropped']);
      });
      expect(host?.textContent).toContain('Uploaded SVG, 1106 × 800 px');
      expect(host?.textContent).toContain('This picture was simplified.');
      expect(host?.textContent).toContain('Flowed text isn’t supported');
      expect(textButton('Replace Picture…')).toBeDefined();

      act(() => textButton('Remove Picture')?.click());
      expect(host?.textContent).toContain('No picture yet');
      expect(host?.textContent).not.toContain('simplified');
      expect(stepsIn(state().diagram!)[0].text).toBe('');
    });
  });
});

describe('DiagramStepPanel in Annotate', () => {
  /** A step with a picture, open in Annotate, carrying a label and an arrow. */
  function annotatedStep() {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30" viewBox="0 0 40 30"/>';
    act(() => {
      state().addDiagramPictures([
        { id: 'asset-1', kind: 'svg', svg, widthPx: 40, heightPx: 30, bytes: svg.length },
      ]);
    });
    const stepId = state().diagramSelectedStepId!;
    act(() => {
      state().editDiagramAnnotations(stepId, 'Add annotation', () => [
        { id: 'a-1', kind: 'valley-arrow', from: [0.1, 0.2], to: [0.5, 0.2], bend: 0.1 },
        { id: 'a-2', kind: 'label', from: [0.5, 0.5], to: [0.5, 0.5], text: 'B' },
        {
          id: 'a-3',
          kind: 'rotate',
          from: [0.8, 0.8],
          to: [0.8, 0.8],
          rotate: { amount: 'quarter', direction: 'cw' },
        },
      ]);
    });
    return stepId;
  }
  const buttonNamed = (name: string) =>
    [...(host?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
      (candidate) => candidate.textContent?.trim() === name
    )!;

  it('counts them out of Annotate, and leads in', () => {
    const stepId = annotatedStep();
    expect(host?.textContent).toContain('3 annotations');
    act(() => buttonNamed('Annotate').click());
    expect(state().diagramDetail).toBe('annotate');
    expect(state().diagramSelectedStepId).toBe(stepId);
  });

  it('leaves the list and the selected one’s controls to the Layers pane', () => {
    const stepId = annotatedStep();
    act(() => state().openDiagramStep(stepId, 'annotate'));
    act(() => state().selectDiagramAnnotation('a-1'));
    expect(host?.querySelector('ul[aria-label="Layers"]')).toBeNull();
    expect(host?.textContent).not.toContain('Flip Arc');
    expect(
      host?.querySelector('button[role="switch"][aria-label="Snap to Picture"]')
    ).not.toBeNull();
  });

  it('leaves what the tool in hand does to the tool window (decision 7)', () => {
    const stepId = annotatedStep();
    act(() => state().openDiagramStep(stepId, 'annotate'));
    const t = i18n.t.bind(i18n);
    for (const tool of ANNOTATE_TOOL_GROUPS.flatMap((group) => group.tools)) {
      act(() => state().setDiagramAnnotateTool(tool));
      expect(host?.textContent).not.toContain(annotateToolHelp(t, tool));
    }
    // What is about drawing on the step stays: the Snap switch.
    act(() => state().selectDiagramAnnotation('a-2'));
    expect(
      host?.querySelector('button[role="switch"][aria-label="Snap to Picture"]')
    ).not.toBeNull();
  });

  it('offers the Snap switch in Annotate, for a finger, and remembers it as a preference', () => {
    const stepId = annotatedStep();
    const snapSwitch = () =>
      host?.querySelector<HTMLButtonElement>(
        'button[role="switch"][aria-label="Snap to Picture"]'
      ) ?? null;
    expect(snapSwitch()).toBeNull();
    act(() => state().openDiagramStep(stepId, 'annotate'));
    useSettingsStore.setState({ diagramAnnotateSnap: true });
    expect(snapSwitch()?.getAttribute('aria-checked')).toBe('true');
    // The key that puts a mark down freely follows the marks that snap, never
    // the arrows, which it does nothing to (review).
    const help = host
      ?.querySelector('[data-field-help][aria-label^="Circles"]')
      ?.getAttribute('aria-label');
    expect(help).toMatch(
      /nearby\. Hold (Cmd|Ctrl) to put one down anywhere\. Arrows go where they are drawn\.$/
    );
    const past = state().diagramHistory.past.length;
    act(() => snapSwitch()!.click());
    expect(useSettingsStore.getState().diagramAnnotateSnap).toBe(false);
    expect(snapSwitch()?.getAttribute('aria-checked')).toBe('false');
    expect(localStorage.getItem(storageKey(STORAGE_KEYS.diagramAnnotateSnap))).toBe('false');
    // A preference, not an edit: nothing to undo.
    expect(state().diagramHistory.past).toHaveLength(past);
    act(() => snapSwitch()!.click());
    expect(useSettingsStore.getState().diagramAnnotateSnap).toBe(true);
  });

  it('says when a References step’s marks are part of its picture, and makes them editable on a press (17e)', () => {
    act(() => {
      useWorkspaceStore.setState({
        diagram: {
          ...createDiagram({ newId: () => 'diagram-1' }),
          steps: [referencesStep('step-r')],
        },
      });
      state().openDiagramStep('step-r', 'annotate');
    });
    expect(host?.textContent).toContain('This step’s marks are part of its picture.');
    // The notice offers it: the Picture section under it does not offer it again.
    expect(buttonNamed('Make Marks Editable')).toBeUndefined();
    expect(buttonNamed('Replace from References…')).toBeDefined();
    const past = state().diagramHistory.past.length;
    act(() => buttonNamed('Make Editable').click());
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    expect(stepsIn(state().diagram!)[0]!.annotations).toHaveLength(3);
    expect(host?.textContent).not.toContain('part of its picture');
  });

  it('holds Make Editable, saying why, when the card’s marks are more than a step holds (17e)', () => {
    const crowded = {
      ...SENT_MODEL,
      primitives: [
        SENT_MODEL.primitives[0]!,
        ...Array.from({ length: MAX_STEP_ANNOTATIONS + 1 }, (_, i) => ({
          kind: 'line' as const,
          from: [(i + 0.5) / 1000, 0] as const,
          to: [(i + 0.5) / 1000, 1] as const,
          style: 'valley' as const,
        })),
      ],
    };
    act(() => {
      const step = referencesStep('step-r');
      const picture = {
        kind: 'step-diagram' as const,
        model: crowded,
        mirrored: false,
        key: 'steps-crowded',
      };
      useWorkspaceStore.setState({
        diagram: { ...createDiagram({ newId: () => 'diagram-1' }), steps: [{ ...step, picture }] },
      });
      state().openDiagramStep('step-r', 'annotate');
    });
    expect(host?.textContent).toContain(
      `${MAX_STEP_ANNOTATIONS + 1} marks: a step holds ${MAX_STEP_ANNOTATIONS}`
    );
    expect(buttonNamed('Make Editable').disabled).toBe(true);
  });

  it('says when the picture changed under them, and keeps them on a press', () => {
    const stepId = annotatedStep();
    act(() => state().openDiagramStep(stepId, 'annotate'));
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"/>';
    act(() => {
      state().setDiagramStepPicture(stepId, {
        id: 'asset-2',
        kind: 'svg',
        svg,
        widthPx: 10,
        heightPx: 10,
        bytes: 1,
      });
    });
    expect(host?.textContent).toContain('The picture changed since these annotations were drawn.');
    act(() => buttonNamed('Keep Them Here').click());
    expect(host?.textContent).not.toContain('The picture changed');
  });
});
