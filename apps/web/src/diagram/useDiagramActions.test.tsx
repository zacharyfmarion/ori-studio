import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { TFunction } from 'i18next';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OristudioCpDocumentState } from '../engine/oristudioCpTypes';
import * as fileServiceModule from '../platform/fileService';
import { useWorkspaceStore } from '../store/workspaceStore';
import type { DiagramPoseAction } from './actions/diagramPoseActions';
import {
  diagramStepChoice,
  diagramStepCommand,
  type DiagramStepAction,
} from './actions/diagramActions';
import { cpDocument, TWO_SQUARES } from './capture/capture.fixtures';
import { createDiagram, insertSteps, type DiagramStep } from './document/diagramDocument';
import { cpStep, scenePicture } from './document/diagramSteps.fixtures';
import { openDiagramStep } from './openDiagramStep';
import {
  diagramStepActions,
  insertDiagramStepBeside,
  moveDiagramStepToNumber,
  useDiagramPoseActions,
  useDiagramStepActions,
  writeDiagramStepText,
} from './useDiagramActions';

/** What the Diagram's bindings report, and when. */
const analytics = vi.hoisted(() => ({
  trackDiagramStepOpened: vi.fn(),
  trackDiagramPicturePosed: vi.fn(),
  trackDiagramPictureRemoved: vi.fn(),
  trackDiagramPictureExported: vi.fn(),
  trackDiagramStepAdded: vi.fn(),
  trackDiagramStepsReordered: vi.fn(),
}));
vi.mock('../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../analytics')>()),
  ...analytics,
}));
const capture = vi.hoisted(() => ({ showLinkedStepAs: vi.fn(async () => true) }));
vi.mock('./capture/stepCaptureActions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./capture/stepCaptureActions')>()),
  ...capture,
}));

/** Every linked step read current, when a test says so; as the pattern says otherwise. */
const links = vi.hoisted(() => ({ current: false }));
vi.mock('./capture/useLinkStatus', async (importOriginal) => {
  const original = await importOriginal<typeof import('./capture/useLinkStatus')>();
  return {
    ...original,
    linkStatusNow: (step: Parameters<typeof original.linkStatusNow>[0]) =>
      links.current ? 'current' : original.linkStatusNow(step),
    useDiagramLinkStatuses: (steps: Parameters<typeof original.useDiagramLinkStatuses>[0]) => {
      const statuses = original.useDiagramLinkStatuses(steps);
      return links.current ? new Map(steps.map((step) => [step.id, 'current' as const])) : statuses;
    },
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const t = ((_key: string, fallback: string) => fallback) as unknown as TFunction;
const state = () => useWorkspaceStore.getState();
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4" viewBox="0 0 4 4"/>';

function pictureStep(): string {
  const stepId = state().addDiagramStep()!;
  state().setDiagramStepPicture(stepId, {
    id: 'asset-a',
    kind: 'svg',
    svg,
    widthPx: 4,
    heightPx: 4,
    bytes: svg.length,
  });
  return stepId;
}

beforeEach(() => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  vi.clearAllMocks();
  links.current = false;
});

/** A first step with something in it, so that the extra step shows after it. */
function writtenStep(): string {
  const id = state().addDiagramStep()!;
  state().setDiagramStepText(id, 'Fold in half.');
  return id;
}

describe('writeDiagramStepText', () => {
  it('counts the step the extra step’s first words add, and none for the words after them', () => {
    const first = writtenStep();
    const { id } = state().diagramExtraStep;
    const write = (text: string) =>
      writeDiagramStepText(id, text, { loadId: state().diagramLoadId, session: 1 });
    expect(write(' ')).toBe(false);
    expect(analytics.trackDiagramStepAdded).not.toHaveBeenCalled();
    expect(write('Fold')).toBe(true);
    expect(write('Fold in half.')).toBe(true);
    expect(state().diagram!.steps.map((step) => step.id)).toEqual([first, id]);
    expect(analytics.trackDiagramStepAdded).toHaveBeenCalledExactlyOnceWith('empty', 'grid');
  });
});

describe('the extra step’s verbs', () => {
  it('are on its menu and in the Step pane while it shows, and are a step’s once it is one', () => {
    const { id } = state().diagramExtraStep;
    // There is no extra step before there is a step.
    expect(diagramStepActions(id, t)).toEqual([]);
    writtenStep();
    const extraIds = (actions: readonly DiagramStepAction[]) => actions.map((action) => action.id);
    const onMenu = extraIds(diagramStepActions(id, t));
    expect(onMenu.at(-1)).toBe('delete');
    expect(diagramStepCommand(diagramStepActions(id, t), 'upload-picture')?.disabled).toBe(false);
    expect(diagramStepCommand(diagramStepActions(id, t), 'delete')?.disabled).toBe(true);
    const seen: { actions: DiagramStepAction[] } = { actions: [] };
    function Pane() {
      const actions = useDiagramStepActions(id);
      seen.actions = actions;
      return null;
    }
    const root = createRoot(document.createElement('div'));
    act(() => root.render(<Pane />));
    expect(extraIds(seen.actions)).toEqual(onMenu);
    // Written in, it is a step like any other.
    act(() => void state().setDiagramStepText(id, 'Unfold.'));
    expect(diagramStepCommand(seen.actions, 'delete')?.disabled).toBe(false);
    act(() => root.unmount());
    // A step that is not there has none.
    expect(diagramStepActions('missing', t)).toEqual([]);
  });
});

describe('insertDiagramStepBeside', () => {
  it('adds an empty step just after or before one, selects it and counts it', () => {
    const first = state().addDiagramStep()!;
    const second = state().addDiagramStep()!;
    vi.clearAllMocks();
    const between = insertDiagramStepBeside(first, 'after')!;
    expect(state().diagram!.steps.map((step) => step.id)).toEqual([first, between, second]);
    expect(state().diagramSelectedStepId).toBe(between);
    const before = insertDiagramStepBeside(first, 'before')!;
    expect(state().diagram!.steps.map((step) => step.id)).toEqual([before, first, between, second]);
    expect(analytics.trackDiagramStepAdded).toHaveBeenCalledTimes(2);
    expect(analytics.trackDiagramStepAdded).toHaveBeenCalledWith('empty', 'grid');
  });
});

describe('Show as, by the surface it is chosen on', () => {
  it('says the card’s menu for the menu’s verbs and the Step pane for the pane’s', () => {
    useWorkspaceStore.setState({
      diagram: insertSteps(
        createDiagram({ title: 'Ways' }),
        [cpStep('step-l', { mode: 'crease-pattern', rotationDeg: 0 })],
        0
      ),
    });
    const choose = (actions: readonly DiagramStepAction[]) =>
      diagramStepChoice(actions, 'show-as')!
        .options.find((option) => option.id === 'folded')!
        .run();
    choose(diagramStepActions('step-l', t));
    expect(capture.showLinkedStepAs).toHaveBeenLastCalledWith('step-l', 'folded', 'card');

    const seen: { actions: DiagramStepAction[] } = { actions: [] };
    function Pane() {
      const actions = useDiagramStepActions('step-l');
      seen.actions = actions;
      return null;
    }
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    act(() => root.render(<Pane />));
    choose(seen.actions);
    expect(capture.showLinkedStepAs).toHaveBeenLastCalledWith('step-l', 'folded', 'pane');
    act(() => root.unmount());
    host.remove();
  });
});

describe('Refresh on a flat fold captured before its faces on the paper were kept (Revision 2)', () => {
  it('is offered on the card’s menu and in the Step pane while its link is current, and not once it has them', () => {
    links.current = true;
    const FLAT = { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 } as const;
    useWorkspaceStore.setState({
      diagram: insertSteps(
        createDiagram({ title: 'Faces' }),
        [
          cpStep('step-older', FLAT),
          cpStep('step-kept', FLAT, {
            ...scenePicture(),
            paperFaces: '{"points":[],"rings":[],"levels":[]}',
          }),
        ],
        0
      ),
    });
    const refresh = (actions: readonly DiagramStepAction[]) =>
      diagramStepCommand(actions, 'refresh-picture');
    expect(refresh(diagramStepActions('step-older', t))?.disabled).toBe(false);
    expect(refresh(diagramStepActions('step-kept', t))).toMatchObject({
      disabled: true,
      hint: 'Already shows its pattern as it is',
    });

    const seen: Record<string, DiagramStepAction[]> = {};
    function Pane({ stepId }: { stepId: string }) {
      seen[stepId] = useDiagramStepActions(stepId);
      return null;
    }
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    act(() =>
      root.render(
        <>
          <Pane stepId="step-older" />
          <Pane stepId="step-kept" />
        </>
      )
    );
    expect(refresh(seen['step-older']!)?.disabled).toBe(false);
    expect(refresh(seen['step-kept']!)?.disabled).toBe(true);
    act(() => root.unmount());
    host.remove();
  });
});

describe('Refresh on a folded step linked before its link kept its drawn lines', () => {
  it('is offered on the card’s menu and in the Step pane while its pattern holds aux lines', () => {
    links.current = true;
    const FLAT = { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 } as const;
    const faces = { ...scenePicture(), paperFaces: '{"points":[],"rings":[],"levels":[]}' };
    const older = cpStep('step-older', FLAT, faces);
    const kept = cpStep('step-kept', FLAT, faces);
    const tracked = {
      ...kept,
      source: { ...kept.source!, drawnFingerprint: 'rc1:drawn' },
    } as DiagramStep;
    const open = (lines = TWO_SQUARES) =>
      useWorkspaceStore.setState({
        oristudioCpDocument: {
          handle: 1,
          document: cpDocument(lines),
          geometry: null,
        } as unknown as OristudioCpDocumentState,
      });
    useWorkspaceStore.setState({
      diagram: insertSteps(createDiagram({ title: 'Aux' }), [older, tracked], 0),
    });
    open();
    const refresh = (actions: readonly DiagramStepAction[]) =>
      diagramStepCommand(actions, 'refresh-picture');
    expect(refresh(diagramStepActions('step-older', t))?.disabled).toBe(false);
    expect(refresh(diagramStepActions('step-kept', t))).toMatchObject({
      disabled: true,
      hint: 'Already shows its pattern as it is',
    });

    const seen: Record<string, DiagramStepAction[]> = {};
    function Pane({ stepId }: { stepId: string }) {
      seen[stepId] = useDiagramStepActions(stepId);
      return null;
    }
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    act(() =>
      root.render(
        <>
          <Pane stepId="step-older" />
          <Pane stepId="step-kept" />
        </>
      )
    );
    expect(refresh(seen['step-older']!)?.disabled).toBe(false);
    expect(refresh(seen['step-kept']!)?.disabled).toBe(true);

    // A pattern with no aux lines draws nothing a fold's link cannot tell.
    act(() => open(TWO_SQUARES.filter((line) => line[4] !== 'Cyan3')));
    expect(refresh(seen['step-older']!)?.disabled).toBe(true);
    expect(refresh(diagramStepActions('step-older', t))?.disabled).toBe(true);
    act(() => root.unmount());
    host.remove();
  });
});

describe('the Diagram’s analytics', () => {
  it('counts a step opened in detail, by how, and not one that does not open', () => {
    const stepId = pictureStep();
    expect(openDiagramStep(stepId, 'double_click')).toBe(true);
    expect(analytics.trackDiagramStepOpened).toHaveBeenCalledWith('double_click', 'pose');
    expect(openDiagramStep('missing', 'keyboard')).toBe(false);
    expect(analytics.trackDiagramStepOpened).toHaveBeenCalledOnce();
  });

  it('counts a step opened from a verb by its half, with Select in hand', () => {
    const stepId = pictureStep();
    act(() => state().setDiagramAnnotateTool('valley-arrow'));
    diagramStepCommand(diagramStepActions(stepId, t), 'annotate')?.run();
    expect(analytics.trackDiagramStepOpened).toHaveBeenCalledWith('command', 'annotate');
    expect(state().diagramDetail).toBe('annotate');
    expect(state().diagramAnnotateTool).toBeNull();
    // Switching halves while open keeps the tool, as walking the steps does.
    act(() => state().setDiagramAnnotateTool('valley-arrow'));
    expect(openDiagramStep(stepId, 'command')).toBe(true);
    expect(state().diagramDetail).toBe('pose');
    expect(state().diagramAnnotateTool).toBe('valley-arrow');
  });

  it('counts a removed picture by its kind', () => {
    const stepId = pictureStep();
    diagramStepCommand(diagramStepActions(stepId, t), 'remove-picture')?.run();
    expect(analytics.trackDiagramPictureRemoved).toHaveBeenCalledWith('svg');
  });

  it('counts one step or turn moved from its menu, or by the Step pane’s number, once it moved', () => {
    const first = state().addDiagramStep()!;
    const turn = state().insertDiagramTurn({ kind: 'turn-over', axis: 'vertical' })!;
    const second = state().addDiagramStep()!;
    const order = () => state().diagram!.steps.map((entry) => entry.id);
    diagramStepCommand(diagramStepActions(first, t), 'move-later')?.run();
    expect(order()).toEqual([turn, first, second]);
    expect(analytics.trackDiagramStepsReordered).toHaveBeenLastCalledWith('menu', 1, false);
    // A turn's moves are its menu's, wherever they are listed.
    diagramStepCommand(diagramStepActions(turn, t), 'move-later')?.run();
    expect(order()).toEqual([first, turn, second]);
    expect(analytics.trackDiagramStepsReordered).toHaveBeenCalledTimes(2);
    // Step 2 typed as step 1: the turn stays before the step it came before.
    moveDiagramStepToNumber(second, 1);
    expect(order()).toEqual([second, first, turn]);
    expect(analytics.trackDiagramStepsReordered).toHaveBeenLastCalledWith('position', 1, false);
    // Already there: nothing moved, nothing counted.
    moveDiagramStepToNumber(second, 1);
    expect(analytics.trackDiagramStepsReordered).toHaveBeenCalledTimes(3);
  });

  it('counts an export once a file is written, by its format', async () => {
    const stepId = pictureStep();
    const saved = vi.fn(async (options: { suggestedName: string }) => ({
      name: options.suggestedName,
      path: null,
    }));
    vi.spyOn(fileServiceModule, 'getFileService').mockReturnValue({
      saveTextFile: saved,
    } as unknown as ReturnType<typeof fileServiceModule.getFileService>);
    diagramStepCommand(diagramStepActions(stepId, t), 'export-picture')?.run();
    await vi.waitFor(() =>
      expect(analytics.trackDiagramPictureExported).toHaveBeenCalledWith('svg')
    );
  });

  it('counts a pose verb by its action and the picture’s kind', () => {
    const stepId = pictureStep();
    let actions: DiagramPoseAction[] = [];
    function Host() {
      actions = useDiagramPoseActions(stepId);
      return null;
    }
    const root = createRoot(document.createElement('div'));
    act(() => root.render(<Host />));
    act(() => actions.find((action) => action.id === 'rotate-right')?.run());
    expect(analytics.trackDiagramPicturePosed).toHaveBeenCalledWith('rotate_right', 'svg');
    act(() => root.unmount());
  });
});
