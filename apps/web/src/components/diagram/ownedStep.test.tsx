/**
 * A step that owns its pattern on every surface that shows one: its card, its
 * card's menu, the Step pane, the Pages view's inspector and its detail say
 * what it is and offer what works, and none names the Edit workspace but Link
 * Pattern….
 */
import type { TFunction } from 'i18next';
import { act, createRef, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiagramStepAction } from '../../diagram/actions/diagramActions';
import { cpDocument } from '../../diagram/capture/capture.fixtures';
import { useDiagramLinkedPose } from '../../diagram/capture/useDiagramLinkedPose';
import {
  createDiagram,
  DEFAULT_DIAGRAM_STYLE,
  type DiagramCpDocumentAsset,
  type DiagramStep,
} from '../../diagram/document/diagramDocument';
import { cpDocumentAsset, cpStep, ownedStep } from '../../diagram/document/diagramSteps.fixtures';
import { diagramStepActions } from '../../diagram/useDiagramActions';
import type { OristudioCpDocumentState } from '../../engine/oristudioCpTypes';
import { DEFAULT_FOLDED_3D_CAMERA } from '../../paper3d/folded3dCamera';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { DiagramStepPanel } from '../panels/DiagramStepPanel';
import { TooltipProvider } from '../ui/Tooltip';
import { DiagramPageStepInspector } from './DiagramPageStepInspector';
import { DiagramStepDetail } from './DiagramStepDetail';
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
  // An engine or a simulator starts, and never answers.
  vi.stubGlobal(
    'Worker',
    class extends EventTarget {
      postMessage() {}
      terminate() {}
    }
  );
  useWorkspaceStore.setState(initialState, true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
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
const FLAT = {
  mode: 'folded-flat' as const,
  side: 'front' as const,
  rotationDeg: 0,
  foldCase: 1,
};
const FOLDED = ownedStep('step-own', PATTERN.id, FLAT);
const IN_3D = {
  mode: 'folded-3d' as const,
  side: 'front' as const,
  camera: DEFAULT_FOLDED_3D_CAMERA,
};
const SIMULATED = {
  mode: 'simulated' as const,
  foldPercent: 40,
  view: { yaw: 0.8, pitch: -0.9, zoom: 1.4 },
};

function open(
  step: DiagramStep,
  inEdit: boolean,
  { assets = { [PATTERN.id]: PATTERN }, inPose = false } = {}
) {
  useWorkspaceStore.setState({
    diagram: { ...createDiagram({ newId: () => 'diagram-1' }), assets, steps: [step] },
    diagramSelectedStepId: step.id,
    diagramSelectedStepIds: [step.id],
    diagramDetail: inPose ? 'pose' : null,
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

/** The workspace by name, which Edit Pattern… is not. */
const EDIT = /\bEdit\b(?! Pattern…)/;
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

function grid(
  step: DiagramStep,
  link: 'current' | 'stale' | 'missing',
  patternOpen: boolean,
  onEditPattern = vi.fn()
) {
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
      onEditPattern={onEditPattern}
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

/** The step's detail, open in Pose as the panel opens it. */
function Detail({ step }: { step: DiagramStep }) {
  const nothing = vi.fn();
  const linkedPose = useDiagramLinkedPose(step, { live: false });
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
      linkedPose={linkedPose}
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

/** The step open in Pose, with the Step pane beside it: its rows are the open step's. */
const InPose = ({ step }: { step: DiagramStep }) => (
  <>
    <Detail step={step} />
    <DiagramStepPanel />
  </>
);
const toolbar = () =>
  [...host.querySelectorAll('[role="toolbar"][aria-label="Pose"] button')].map(
    (button) => button.getAttribute('aria-label') ?? button.textContent
  );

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
      expect(`${verb.label} ${verb.hint ?? ''}`).not.toMatch(EDIT);
    }
    const surfaces = (step: DiagramStep) => [
      <DiagramStepPanel key="pane" />,
      <DiagramPageStepInspector key="inspector" step={step} />,
      grid(step, 'current', inEdit),
      <InPose key="pose" step={step} />,
    ];
    const others = [IN_3D, SIMULATED].map((render) => ownedStep(OWNED.id, PATTERN.id, render));
    for (const [step, surface] of [OWNED, FOLDED, ...others].flatMap((of) =>
      surfaces(of).map((surface) => [of, surface] as const)
    )) {
      act(() => open(step, inEdit, { inPose: surface.key === 'pose' }));
      show(surface);
      const about = said().filter(
        (words) => !words.includes('Open a crease pattern in Edit to link')
      );
      expect(about.some((words) => words.includes('Step 1') || words.includes('Annotate'))).toBe(
        true
      );
      for (const words of about) expect(words).not.toMatch(EDIT);
    }
  });

  it('says in the Step pane that the pattern is its own, and offers every way of showing it, with nothing open in Edit', () => {
    open(OWNED, false);
    show(<DiagramStepPanel />);
    expect(host.textContent).toContain('Its own pattern · Crease pattern');
    expect(host.querySelector('[data-link]')!.textContent).toBe('');
    expect(host.querySelector('[data-link]')!.getAttribute('data-link')).toBe('current');
    // Linking it anew, and no way into Edit.
    expect(row('link-pattern')!.textContent).toContain('Link Pattern…');
    expect(row('adjust-pose')!.disabled).toBe(false);
    expect(row('edit-pattern')!.nextElementSibling).toBe(row('adjust-pose'));
    expect(row('edit-pattern')!.previousElementSibling).toBeNull();
    for (const gone of ['refresh-picture', 'open-in-edit']) expect(row(gone), gone).toBeNull();
    expect(ways()).toEqual([
      ['Crease Pattern', true, false],
      ['Folded', false, false],
      ['Simulated', false, false],
    ]);
    expect(host.textContent).toContain('Side');
  });

  it('says when its picture is behind its pattern, with Refresh, or the pattern is not in the file', () => {
    const behind = { ...PATTERN, drawnFingerprint: 'fp-2' };
    open(OWNED, false, { assets: { [PATTERN.id]: behind } });
    show(<DiagramStepPanel />);
    expect(host.querySelector('[data-link]')!.textContent).toBe('Out of date');
    expect(row('refresh-picture')!.disabled).toBe(false);
    act(() => open(OWNED, false, { assets: {} as { [id: string]: DiagramCpDocumentAsset } }));
    expect(host.querySelector('[data-link]')!.textContent).toBe('Pattern missing');
    expect(row('refresh-picture')).toBeNull();
    expect(ways().every(([, , held]) => held)).toBe(true);
  });

  it('has the verbs, the kind and the picture’s status of a linked step on its card', () => {
    const titles = () =>
      [...host.querySelectorAll<HTMLButtonElement>('button[title]')].map((button) => button.title);
    const chip = () => host.querySelector('[data-tone]')?.textContent ?? null;
    show(grid(cpStep('step-linked'), 'current', true));
    expect(titles()).toEqual(['Adjust Pose', 'Annotate', 'Delete Step']);
    show(grid(OWNED, 'current', true));
    expect(titles()).toEqual(['Edit Pattern…', 'Adjust Pose', 'Annotate', 'Delete Step']);
    expect(host.textContent).toContain('Crease pattern');
    expect(chip()).toBeNull();
    show(grid(OWNED, 'missing', true));
    expect(titles()).toEqual(['Adjust Pose', 'Annotate', 'Delete Step']);
    expect(chip()).toBe('Pattern missing');
  });

  it('edits its pattern from its card, however it is shown', () => {
    const edit = vi.fn();
    const verb = () => host.querySelector<HTMLButtonElement>('button[title="Edit Pattern…"]');
    for (const render of [undefined, FLAT, IN_3D, SIMULATED]) {
      const step = ownedStep(OWNED.id, PATTERN.id, render);
      show(grid(step, 'stale', false, edit));
      expect(verb(), render?.mode).not.toBeNull();
    }
    act(() => verb()!.click());
    expect(edit).toHaveBeenCalledExactlyOnceWith(OWNED.id);
    const newer = { ...OWNED, unknown: { id: OWNED.id } };
    show(grid(newer, 'current', false, edit));
    expect(verb()).toBeNull();
  });

  it('has the Pages view’s inspector of a linked step', () => {
    const icons = () =>
      [...host.querySelectorAll('button[aria-label]')].map((button) =>
        button.getAttribute('aria-label')
      );
    open(cpStep('step-linked'), true);
    show(<DiagramPageStepInspector step={cpStep('step-linked')} />);
    const linked = icons();
    expect(linked).toEqual(expect.arrayContaining(['Adjust Pose', 'Annotate', 'Reset Layout']));
    expect(host.textContent).toContain('Side');
    open(OWNED, true);
    show(<DiagramPageStepInspector step={OWNED} />);
    // Its own pattern first, before the ways into its picture.
    expect(icons().slice(0, 3)).toEqual(['Edit Pattern…', ...linked.slice(0, 2)]);
    expect(ways().map(([way]) => way)).toEqual(['Crease Pattern', 'Folded', 'Simulated']);
    expect(host.textContent).toContain('Side');
  });

  it('opens in Pose with a linked step’s verbs, but for its layer orders and copying a view', () => {
    const later = ['Previous Layer Order', 'Next Layer Order', 'Edit order…'];
    const rows = ['Layer order', 'Copy view from'];
    const pick = () =>
      [...host.querySelectorAll('button')].some((button) => button.textContent === 'Pick');
    const linked = cpStep('step-linked', FLAT);
    open(linked, true, { inPose: true });
    show(<InPose step={linked} />);
    const all = toolbar();
    expect(all).toEqual(expect.arrayContaining(later));
    for (const name of rows) expect(host.textContent, name).toContain(name);
    expect(pick()).toBe(true);

    act(() => open(FOLDED, false, { inPose: true }));
    show(<InPose step={FOLDED} />);
    expect(host.querySelector('img')).not.toBeNull();
    expect(toolbar()).toEqual(all.filter((name) => !later.includes(name!)));
    for (const name of rows) expect(host.textContent, name).not.toContain(name);
    expect(pick()).toBe(false);
    for (const name of ['Rotation', 'Side', 'Held face', 'Spread layers'])
      expect(host.textContent, name).toContain(name);
  });

  it.each([
    ['in 3D', IN_3D, 'Turn Model'],
    ['Simulated', SIMULATED, 'Fold a Step'],
  ])('has a linked step’s verbs and its light when it is shown %s', (_how, render, verb) => {
    const verbs = [cpStep('step-linked', render), ownedStep(OWNED.id, PATTERN.id, render)].map(
      (step) => {
        act(() => open(step, true, { inPose: true }));
        show(<InPose step={step} />);
        expect(host.querySelector('[data-step-light]')).not.toBeNull();
        return toolbar();
      }
    );
    expect(verbs[0]).toEqual(expect.arrayContaining(['Set Upright', verb]));
    expect(verbs[1]).toEqual(verbs[0]!.filter((name) => name !== 'Edit order…'));
  });

  it('holds the face at the middle of its paper, where a linked step holds Edit’s', () => {
    for (const [step, hint] of [
      [cpStep('step-linked', FLAT), 'Holds the same face as Edit'],
      [FOLDED, 'Holds the face at the middle of the paper'],
    ] as const) {
      act(() => open(step, true, { inPose: true }));
      show(<InPose step={step} />);
      expect(
        said().some((words) => words.includes(hint)),
        hint
      ).toBe(true);
    }
  });
});
