/**
 * A step that owns its pattern on every surface that shows one: its card, its
 * card's menu, the Step pane, the Pages view's inspector and its detail say
 * what it is and offer what works, and none names Edit but Link Pattern….
 */
import type { TFunction } from 'i18next';
import { act, createRef, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildDiagramLinkedPoseActions } from '../../diagram/actions/diagramLinkedPoseActions';
import type { DiagramStepAction } from '../../diagram/actions/diagramActions';
import { cpDocument } from '../../diagram/capture/capture.fixtures';
import { publishOpenLinkedPose } from '../../diagram/capture/openLinkedPose';
import type { DiagramLinkedPose } from '../../diagram/capture/useDiagramLinkedPose';
import { useDiagramStepHeldFace } from '../../diagram/capture/useDiagramStepHeldFace';
import {
  createDiagram,
  DEFAULT_DIAGRAM_STYLE,
  type DiagramCpDocumentAsset,
  type DiagramStep,
} from '../../diagram/document/diagramDocument';
import { cpDocumentAsset, cpStep, ownedStep } from '../../diagram/document/diagramSteps.fixtures';
import { diagramStepActions } from '../../diagram/useDiagramActions';
import type { OristudioCpDocumentState } from '../../engine/oristudioCpTypes';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { DiagramStepPanel } from '../panels/DiagramStepPanel';
import { TooltipProvider } from '../ui/Tooltip';
import { DiagramPageStepInspector } from './DiagramPageStepInspector';
import { DiagramStepDetail } from './DiagramStepDetail';
import { DiagramStepPose } from './DiagramStepPose';
import { DiagramStepsGrid } from './DiagramStepsGrid';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const initialState = useWorkspaceStore.getInitialState();
const t = ((_key: string, fallback: string) => fallback) as unknown as TFunction;
let root: Root | null = null;
let host: HTMLDivElement;

// Bitmap loading has its own tests.
vi.mock('./DiagramPicturePreview', () => ({
  DiagramPicturePreview: ({ src }: { src: string }) => <img src={src} alt="" />,
}));

beforeEach(() => {
  // The grid mounts the rows its viewport shows; jsdom measures every box as zero.
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
    this: HTMLElement
  ) {
    return this.hasAttribute('data-index') ? 100 : 1000;
  });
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
});

afterEach(() => {
  act(() => publishOpenLinkedPose(null, null));
  act(() => root?.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** The fixture's source reads `fp-1`, of every line a crease pattern draws. */
const PATTERN: DiagramCpDocumentAsset = {
  ...cpDocumentAsset('asset-own'),
  drawnFingerprint: 'fp-1',
};
const OWNED = ownedStep('step-own', PATTERN.id);

function open(step: DiagramStep, inEdit: boolean, assets = { [PATTERN.id]: PATTERN }) {
  useWorkspaceStore.setState({
    diagram: { ...createDiagram({ newId: () => 'diagram-1' }), assets, steps: [step] },
    diagramSelectedStepId: step.id,
    diagramSelectedStepIds: [step.id],
    oristudioCpDocument: inEdit
      ? ({
          handle: 1,
          document: cpDocument(),
          geometry: null,
        } as unknown as OristudioCpDocumentState)
      : null,
  });
}

const show = (node: ReactNode) =>
  act(() => root!.render(<TooltipProvider>{node}</TooltipProvider>));

/** Everything a surface says: its words, and every label and tooltip on it. */
const said = () => [
  host.textContent ?? '',
  ...[...host.querySelectorAll('*')].flatMap((element) =>
    ['title', 'aria-label', 'data-tooltip'].flatMap((name) => element.getAttribute(name) ?? [])
  ),
];
const row = (action: string) =>
  host.querySelector<HTMLButtonElement>(`button[data-action="${action}"]`);
/** Show as: each way's name, whether it is the one shown, and whether it is held. */
const ways = () =>
  [...host.querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="Show as"] button')].map(
    (way) => [
      way.textContent,
      way.getAttribute('aria-pressed') === 'true',
      way.disabled || way.getAttribute('aria-disabled') === 'true',
    ]
  );

function grid(step: DiagramStep, link: 'current' | 'stale' | 'missing', patternOpen: boolean) {
  const nothing = vi.fn();
  return (
    <DiagramStepsGrid
      entries={[step]}
      assets={{ [PATTERN.id]: PATTERN }}
      style={DEFAULT_DIAGRAM_STYLE}
      selectedStepId={step.id}
      selectedStepIds={[step.id]}
      dropTarget={null}
      readOnly={false}
      onPress={nothing}
      onClear={nothing}
      onOpen={nothing}
      onUpload={nothing}
      onDraw={nothing}
      links={{
        statuses: new Map([[step.id, link]]),
        captures: {},
        stop: nothing,
        refreshable: 0,
        poseAgain: 0,
      }}
      pageFits={new Map()}
      patternOpen={patternOpen}
      foldSteps={false}
      onLink={nothing}
      onImport={nothing}
      onOpenIn={nothing}
      onGoToEdit={nothing}
      onMakeTurn={nothing}
      onDelete={nothing}
    />
  );
}

function detail(step: DiagramStep) {
  const nothing = vi.fn();
  return (
    <DiagramStepDetail
      step={step}
      assets={{ [PATTERN.id]: PATTERN }}
      style={DEFAULT_DIAGRAM_STYLE}
      number={1}
      count={1}
      readOnly={false}
      mode="pose"
      onMode={nothing}
      onAnnotateTool={nothing}
      poseActions={[]}
      linkedPose={null}
      onBack={nothing}
      onStep={nothing}
      onUpload={nothing}
      onDraw={nothing}
      patternOpen={false}
      onLink={nothing}
      onFromReferences={nothing}
      onGoToEdit={nothing}
      dropping={false}
      drawerSlot={createRef()}
    />
  );
}

describe('a step that owns its pattern', () => {
  it.each([
    ['another pattern open in Edit', true],
    ['nothing open in Edit', false],
  ])('names Edit nowhere but in Link Pattern…, with %s', (_which, inEdit) => {
    open(OWNED, inEdit);
    const verbs = diagramStepActions(OWNED.id, t).flatMap((action: DiagramStepAction) =>
      action.kind === 'group' ? action.items : [action]
    );
    for (const verb of verbs) {
      if (verb.kind === 'separator' || verb.id === 'link-pattern') continue;
      expect(`${verb.label} ${verb.hint ?? ''}`).not.toMatch(/\bEdit\b/);
    }
    for (const surface of [
      <DiagramStepPanel key="pane" />,
      <DiagramPageStepInspector key="inspector" step={OWNED} />,
      grid(OWNED, 'current', inEdit),
      detail(OWNED),
    ]) {
      show(surface);
      const about = said().filter(
        (words) => !words.includes('Open a crease pattern in Edit to link')
      );
      expect(about.some((words) => words.includes('Step 1') || words.includes('Annotate'))).toBe(
        true
      );
      for (const words of about) expect(words).not.toMatch(/\bEdit\b/);
    }
  });

  it('says in the Step pane that the pattern is its own, and offers every way of showing it, with nothing open in Edit', () => {
    open(OWNED, false);
    show(<DiagramStepPanel />);
    expect(host.textContent).toContain('Its own pattern · Crease pattern');
    expect(host.querySelector('[data-link]')!.textContent).toBe('');
    expect(host.querySelector('[data-link]')!.getAttribute('data-link')).toBe('current');
    // Linking it anew, and no verb that waits for a later build.
    expect(row('link-pattern')!.textContent).toContain('Link Pattern…');
    for (const gone of ['refresh-picture', 'open-in-edit', 'adjust-pose'])
      expect(row(gone), gone).toBeNull();
    expect(ways()).toEqual([
      ['Crease Pattern', true, false],
      ['Folded', false, false],
      ['Simulated', false, false],
    ]);
    expect(host.textContent).not.toContain('Side');
  });

  it('says when its picture is behind its pattern, with Refresh, or the pattern is not in the file', () => {
    const behind = { ...PATTERN, drawnFingerprint: 'fp-2' };
    open(OWNED, false, { [PATTERN.id]: behind });
    show(<DiagramStepPanel />);
    expect(host.querySelector('[data-link]')!.textContent).toBe('Out of date');
    expect(row('refresh-picture')!.disabled).toBe(false);
    act(() => open(OWNED, false, {}));
    expect(host.querySelector('[data-link]')!.textContent).toBe('Pattern missing');
    expect(row('refresh-picture')).toBeNull();
    expect(ways().every(([, , held]) => held)).toBe(true);
  });

  it('offers no pose on its card, which its kind and its picture’s status are on as a linked step’s', () => {
    const titles = () =>
      [...host.querySelectorAll<HTMLButtonElement>('button[title]')].map((button) => button.title);
    const chip = () => host.querySelector('[data-tone]')?.textContent ?? null;
    show(grid(cpStep('step-linked'), 'current', true));
    expect(titles()).toEqual(['Adjust Pose', 'Annotate', 'Delete Step']);
    show(grid(OWNED, 'current', true));
    expect(titles()).toEqual(['Annotate', 'Delete Step']);
    expect(host.textContent).toContain('Crease pattern');
    expect(chip()).toBeNull();
    show(grid(OWNED, 'missing', true));
    expect(chip()).toBe('Pattern missing');
  });

  it('has Show as and no pose on the Pages view’s inspector, and Annotate beside Reset Layout', () => {
    const icons = () =>
      [...host.querySelectorAll('button[aria-label]')].map((button) =>
        button.getAttribute('aria-label')
      );
    open(cpStep('step-linked'), true);
    show(<DiagramPageStepInspector step={cpStep('step-linked')} />);
    expect(icons()).toContain('Adjust Pose');
    expect(host.textContent).toContain('Side');
    open(OWNED, true);
    show(<DiagramPageStepInspector step={OWNED} />);
    expect(icons()).toEqual(expect.arrayContaining(['Annotate', 'Reset Layout']));
    expect(icons()).not.toContain('Adjust Pose');
    expect(ways().map(([way]) => way)).toEqual(['Crease Pattern', 'Folded', 'Simulated']);
    expect(host.textContent).not.toContain('Side');
  });

  it('opens in its detail as its picture, with no toolbar of poses', () => {
    show(detail(OWNED));
    expect(host.querySelector('img')).not.toBeNull();
    expect(host.querySelector('[role="toolbar"][aria-label="Pose"]')).toBeNull();
    expect(host.textContent).not.toContain('Not captured yet');
  });

  it('holds the face at the middle of its paper, where a linked step holds Edit’s', () => {
    const FLAT = {
      mode: 'folded-flat' as const,
      side: 'front' as const,
      rotationDeg: 0,
      foldCase: 1,
    };
    function Pose({ step }: { step: DiagramStep }) {
      return <DiagramStepPose step={step} actions={[]} heldFace={useDiagramStepHeldFace(step)} />;
    }
    const pose = {
      actions: buildDiagramLinkedPoseActions(
        {
          render: FLAT,
          readOnly: false,
          busy: false,
          solutions: { discovered: 1, hasNext: false },
        },
        { t: t as never, pose: vi.fn() }
      ),
      turn: null,
      layerOrder: null,
      spread: null,
    } as unknown as DiagramLinkedPose;
    for (const [step, hint] of [
      [cpStep('step-linked', FLAT), 'Holds the same face as Edit'],
      [ownedStep('step-own', PATTERN.id, FLAT), 'Holds the face at the middle of the paper'],
    ] as const) {
      open(step, true);
      act(() => publishOpenLinkedPose(step.id, pose));
      show(<Pose step={step} />);
      expect(
        said().some((words) => words.includes(hint)),
        hint
      ).toBe(true);
    }
  });
});
