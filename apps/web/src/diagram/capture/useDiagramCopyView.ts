import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { trackDiagramViewCopied } from '../../analytics';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  buildDiagramCopyViewRow,
  chosenCopyViewSource,
  leftApply,
  unreadApply,
  type DiagramCopyViewApply,
  type DiagramCopyViewChoice,
  type DiagramCopyViewRow,
  type DiagramCopyViewTarget,
} from '../actions/diagramCopyViewActions';
import type { PaperLight } from '../../lib/paper/paperStyle';
import { stepById, type DiagramCpRender, type DiagramStep } from '../document/diagramDocument';
import { applyDiagramFoldStepView } from '../fold/foldStepActions';
import { lightAlike, spreadAlike } from './applyView';
import { copyViewSourcesOf, type CopyViewSources } from './copyViewSources';
import {
  openLinkedPoseOf,
  openSimulatorOf,
  useOpenLinkedPose,
  useOpenSimulator,
  type OpenSimulator,
} from './openLinkedPose';
import { passedStepViews, type PassedStepViews } from './passedStepViews';
import { cardsBetween } from './stepCards';
import { queueStepPoseEdit } from './stepPoseQueue';
import { readStepView, stepViewNow, type StepViewNow } from './stepViewModels';
import { walkedAtOnce, walkedByReading, type StepViewReads } from './stepViewWalk';
import { useDiagramLinkStatuses } from './useLinkStatus';
import { usePassing, useStepViewWalk, type Passing } from './useStepViewWalk';
import { viewCopiedRender } from './viewCopied';
import { dropWaitingOrbit } from './waitingOrbit';

/**
 * The Step pane's Copy view from row, bound (`implementation-plans/diagram-copy-step-view.md`):
 * the entry chosen — Previous step until another is, never saved, and
 * Previous step again for each step opened, the row being keyed by its step —
 * what Apply would come to, worked out before the press wherever the steps'
 * models are cheap to read (never a linked pattern's 3D source, which folds,
 * nor a simulated model, which is put back),
 * and Apply itself: queued behind any capture of the step as a pose's edits
 * are (`queueStepPoseEdit`), through the step's own pose path, the chosen
 * step's view and its layer spread as one undo step "Apply view"
 * (`implementation-plans/diagram-copy-view-spread.md`), and in 3D or
 * Simulated its light (`implementation-plans/diagram-step-light.md`, D9).
 * What a press finds holds Apply, said beside it, until the choice or either
 * step changes.
 *
 * A step shown as Simulated takes it in Pose's simulator, which is not where
 * the step is saved until Pose is left: turned away from it, Apply turns it
 * back even where the step has the view already.
 *
 * The view reaches the step passed along the steps between the two, as it
 * does with several steps selected (`passedStepViews.ts`), so a step gets the
 * same view alone or among them; from the step before it, straight.
 *
 * What Apply would come to is worked out again only when something it is
 * read from changes: a step's source, picture or light, or a card, on the way
 * (`passedViewsKey`), the live view of the step, or how its link stands. An
 * edit elsewhere — a step's text, its marks, a step further off — replays no
 * Fold state, and leaves Apply as it was.
 */
export function useDiagramCopyView(
  step: DiagramStep,
  target: DiagramCopyViewTarget
): DiagramCopyViewRow {
  const { t } = useTranslation();
  const document = useWorkspaceStore((state) => state.diagram);
  const readOnly = useWorkspaceStore((state) => state.diagramReadOnly);
  const busy = useWorkspaceStore((state) => Object.hasOwn(state.diagramCaptures, step.id));
  const openSpatial = useOpenLinkedPose(step.id)?.spatial ?? null;
  const simulator = useOpenSimulator(step.id);

  const [choice, setChoice] = useState<DiagramCopyViewChoice>({ kind: 'previous' });
  const [applying, setApplying] = useState(false);
  const [found, setFound] = useState<Found | null>(null);

  const asked = useMemo((): ReadonlySet<string> => new Set([step.id]), [step.id]);
  const sources = useMemo(
    () => (document && target !== 'perspective' ? copyViewSourcesOf(document, asked) : NO_SOURCES),
    [document, asked, target]
  );
  const chosen = useMemo(
    () => (target === 'perspective' ? null : chosenCopyViewSource(choice, sources)),
    [target, choice, sources]
  );

  // The step as the diagram the view is passed along holds it, as far as its view goes, and how its
  // link stands, as the Step pane tells it: a stale or missing one holds Apply first.
  const onto = useViewOf((document && stepById(document, step.id)) ?? step);
  const linked = useMemo(() => [onto], [onto]);
  const link = useDiagramLinkStatuses(linked).get(onto.id) ?? null;
  const simulating = simulator !== null;
  const own = useMemo(
    () => stepViewNow(onto, 'target', { open: openSpatial, link, simulating }),
    [onto, openSpatial, link, simulating]
  );

  const passing = usePassing(document, chosen?.source.id ?? null, asked);
  const reads = useMemo(
    (): StepViewReads => ({
      now: (each) => (each.id === onto.id ? own : stepViewNow(each, 'source')),
      replay: (each) => readStepView(each, each.id === onto.id ? 'target' : 'source'),
    }),
    [onto, own]
  );
  const passed = useStepViewWalk(passing?.walk ?? null, reads);

  const ahead = useMemo(
    (): DiagramCopyViewApply =>
      passing ? applyOf(passed, own, onto.id, simulator).apply : { kind: 'ready' },
    [passing, passed, own, onto, simulator]
  );
  const shownFound =
    found &&
    sameChoice(found.choice, choice) &&
    found.passing === passing &&
    found.own === own &&
    found.simulator === simulator
      ? found.apply
      : null;

  const apply = useCallback(async () => {
    if (!chosen) return;
    const pressed = { choice, passing, own, simulator };
    const press: { found: DiagramCopyViewApply | null; copied: Copied | null } = {
      found: null,
      copied: null,
    };
    setApplying(true);
    setFound(null);
    try {
      // An orbit of a Fold step's live view waiting to rest would land over the view applied:
      // dropped, as Pose's own verbs drop it. A linked pattern's controller drops its own.
      dropWaitingOrbit(step.id);
      // The diagram as it is pressed on, the chosen step's view and light as they are read. Those and
      // the steps the view passes along first, outside the queue: a linked pattern's 3D source folds,
      // which can take seconds. The step itself, which the walk asks for last, as it then stands.
      const diagram = useWorkspaceStore.getState().diagram;
      if (!diagram) return;
      const sourceId = chosen.source.id;
      const ends = new Map<string, StepViewNow>();
      const before = await walkedByReading(
        passedStepViews(diagram, sourceId, asked),
        async (each) => {
          if (each.id === step.id) return { status: 'unread' };
          const now = stepViewNow(each, 'source');
          const read =
            each.id === sourceId || now.status === 'replay'
              ? await readStepView(each, 'source')
              : now;
          ends.set(each.id, read);
          return read;
        }
      );
      if (before.status !== 'passed') {
        press.found = unreadApply(before.status);
        return;
      }
      await queueStepPoseEdit(step.id, 'apply-view', async (current) => {
        const targetNow = currentStep(step.id);
        if (!targetNow || !current()) return;
        const read = await readStepView(targetNow, 'target');
        const now = {
          ...diagram,
          steps: diagram.steps.map((entry) => (entry.id === step.id ? targetNow : entry)),
        };
        const carry = applyOf(
          walkedAtOnce(passedStepViews(now, sourceId, asked), (each) =>
            each.id === step.id ? read : (ends.get(each.id) ?? { status: 'unread' })
          ),
          read,
          step.id,
          openSimulatorOf(step.id)
        );
        if (!carry.render || read.status !== 'read') {
          press.found = carry.apply;
          return;
        }
        const applied =
          targetNow.source?.kind === 'fold-step'
            ? await applyDiagramFoldStepView(step.id, carry.render, current, carry.light)
            : ((await openLinkedPoseOf(step.id)?.applyView?.(carry.render, current, carry.light)) ??
              'not-applied');
        if (applied === 'same') press.found = { kind: 'same' };
        // Its creases fold another way than when it was posed: a Refresh first.
        if (applied === 'refused') press.found = { kind: 'refresh-target' };
        // Its model is one only a simulator has, and Pose has none up here.
        if (applied === 'needs-pose') press.found = { kind: 'unread', whose: 'target' };
        if (applied === 'applied')
          press.copied = {
            render: carry.render,
            acrossTurn: cardsBetween(now, sourceId, step.id).length > 0,
            spreadChanged: !spreadAlike(carry.render, read.end.render),
            lightChanged: !lightAlike(targetNow.light ?? null, carry.light),
          };
      });
    } finally {
      setApplying(false);
      const { found: apply } = press;
      if (apply) setFound({ ...pressed, apply });
    }
    const render = press.copied && viewCopiedRender(press.copied.render);
    if (press.copied && render)
      trackDiagramViewCopied({
        from: chosen.from,
        render,
        acrossTurn: press.copied.acrossTurn,
        spreadChanged: press.copied.spreadChanged,
        lightChanged: press.copied.lightChanged,
      });
  }, [chosen, choice, passing, own, simulator, asked, step.id]);

  return useMemo(
    () =>
      buildDiagramCopyViewRow(
        {
          target,
          sources,
          chosen: choice,
          apply: shownFound ?? ahead,
          readOnly,
          busy,
          applying,
        },
        {
          t,
          choose: (next) => {
            setChoice(next);
            setFound(null);
          },
          apply: () => void apply(),
        }
      ),
    [target, sources, choice, shownFound, ahead, readOnly, busy, applying, t, apply]
  );
}

/** What a press found, for the choice, the steps the view passes along and the step it was pressed on. */
interface Found {
  choice: DiagramCopyViewChoice;
  passing: Passing | null;
  own: StepViewNow;
  simulator: OpenSimulator | null;
  apply: DiagramCopyViewApply;
}

/** An Apply that changed the step, for its event. */
interface Copied {
  render: DiagramCpRender;
  acrossTurn: boolean;
  /** It asked the step's layers spread another way than they were. */
  spreadChanged: boolean;
  /** It gave a step shown lit another light than its own (D9). */
  lightChanged: boolean;
}

const NO_SOURCES: CopyViewSources = { previous: null, listed: [], toPose: null };

/**
 * `step` as far as its view goes: the same object for as long as its source
 * and picture are, which are all a view is read from (`stepViewNow`), and its
 * light, which a view shown lit gives with it (D9).
 */
function useViewOf(step: DiagramStep): DiagramStep {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- held by what a view is read from
  return useMemo(() => step, [step.id, step.source, step.picture, step.light]);
}

function sameChoice(a: DiagramCopyViewChoice, b: DiagramCopyViewChoice): boolean {
  return a.kind === 'previous' ? b.kind === 'previous' : b.kind === 'step' && a.stepId === b.stepId;
}

function currentStep(stepId: string): DiagramStep | null {
  const { diagram } = useWorkspaceStore.getState();
  return diagram ? stepById(diagram, stepId) : null;
}

/** What Apply comes to: the render and light it gives, or why it gives none. */
interface CarryOutcome {
  apply: DiagramCopyViewApply;
  render?: DiagramCpRender;
  /** The light it gives (`appliedLightOf`): undefined leaves the step's own. */
  light?: PaperLight | null;
}

/**
 * What Apply comes to for the step `stepId`, its own end as far as it is
 * read, once the view is passed along to it (`passed`, null while it is still
 * being): the carried render, and the source's light where it is shown lit,
 * when it changes the step, or the `simulator` Pose shows it in; otherwise
 * why not, or that the press is still to work it out.
 */
function applyOf(
  passed: PassedStepViews | null,
  own: StepViewNow,
  stepId: string,
  simulator: OpenSimulator | null
): CarryOutcome {
  if (simulator?.state === 'loading') return { apply: { kind: 'reading' } };
  if (simulator?.state === 'outdated') return { apply: { kind: 'fold-again' } };
  if (own.status === 'needs-refresh') return { apply: { kind: 'refresh-target' } };
  if (!passed) return { apply: { kind: 'reading' } };
  if (passed.status !== 'passed') return { apply: unreadApply(passed.status) };
  // In Pose with no simulator to show it: nothing here has the model it needs.
  if (own.status === 'unread' || own.status === 'needs-pose')
    return { apply: { kind: 'unread', whose: 'target' } };
  const view = passed.views.get(stepId);
  // A step or the source read only on a press, which finds out.
  if (!view || view.kind === 'on-press') return { apply: { kind: 'ready' } };
  if (view.kind === 'left') return { apply: leftApply(view.why) };
  if (view.same && !simulator?.turned) return { apply: { kind: 'same' } };
  return { apply: { kind: 'ready' }, render: view.render, light: view.light };
}
