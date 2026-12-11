import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { trackDiagramViewCopied, type DiagramViewCopiedRender } from '../../analytics';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { TurnKind } from '../../lib/steps/turn';
import {
  buildDiagramCopyViewRow,
  chosenCopyViewSource,
  type DiagramCopyViewApply,
  type DiagramCopyViewChoice,
  type DiagramCopyViewRow,
  type DiagramCopyViewTarget,
} from '../actions/diagramCopyViewActions';
import {
  stepById,
  type DiagramCpRender,
  type DiagramDocument,
  type DiagramStep,
} from '../document/diagramDocument';
import { applyDiagramFoldStepView } from '../fold/foldStepActions';
import { copyViewSourcesOf, type CopyViewSources } from './copyViewSources';
import { openLinkedPoseOf, useOpenLinkedPose } from './openLinkedPose';
import { cardsBetween } from './stepCards';
import { queueStepPoseEdit } from './stepPoseQueue';
import { carriedStepView, type StepViewEnd } from './stepViewCarry';
import { readStepView, stepViewNow, type StepViewNow } from './stepViewModels';
import { useDiagramLinkStatuses } from './useLinkStatus';

/**
 * The Step pane's Copy view from row, bound (`implementation-plans/diagram-copy-step-view.md`):
 * the entry chosen — Previous step until another is, never saved, and
 * Previous step again for each step opened, the row being keyed by its step —
 * what Apply would come to, worked out before the press wherever both steps'
 * models are cheap to read (never a linked pattern's 3D source, which folds),
 * and Apply itself: queued behind any capture of the step as a pose's edits
 * are (`queueStepPoseEdit`), through the step's own pose path, one undo step
 * "Apply view". What a press finds holds Apply, said beside it, until the
 * choice or either step changes.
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
  // How its link stands, as the Step pane tells it: a stale or missing one holds Apply first.
  const linked = useMemo(() => [step], [step]);
  const link = useDiagramLinkStatuses(linked).get(step.id) ?? null;

  const [choice, setChoice] = useState<DiagramCopyViewChoice>({ kind: 'previous' });
  const [applying, setApplying] = useState(false);
  const [found, setFound] = useState<Found | null>(null);

  const sources = useMemo(
    () =>
      document && target !== 'perspective'
        ? copyViewSourcesOf(document, step.id, target)
        : NO_SOURCES,
    [document, step.id, target]
  );
  const chosen = useMemo(
    () => (target === 'perspective' ? null : chosenCopyViewSource(choice, sources)),
    [target, choice, sources]
  );
  const sourceStep = document && chosen ? stepById(document, chosen.source.id) : null;

  // Each end as far as it can be had without a fold; a Fold step's 3D state is replayed below.
  const now = useMemo(
    () =>
      sourceStep
        ? {
            source: stepViewNow(sourceStep, 'source'),
            target: stepViewNow(step, 'target', { open: openSpatial, link }),
          }
        : null,
    [sourceStep, step, openSpatial, link]
  );
  const replay = now !== null && (now.source.status === 'replay' || now.target.status === 'replay');
  const [replayed, setReplayed] = useState<Replayed | null>(null);
  useEffect(() => {
    if (!now || !replay || !sourceStep) return;
    let current = true;
    // Only the Fold states: a linked pattern's ends stay as they are, read on a press.
    void Promise.all([
      now.source.status === 'replay' ? readStepView(sourceStep, 'source') : now.source,
      now.target.status === 'replay' ? readStepView(step, 'target') : now.target,
    ]).then(([source, read]) => {
      if (current) setReplayed({ step, sourceStep, source, target: read });
    });
    return () => {
      current = false;
    };
  }, [now, replay, step, sourceStep]);

  const ahead = useMemo((): DiagramCopyViewApply => {
    if (!now || !document || !sourceStep) return { kind: 'ready' };
    if (!replay) return applyOf(document, sourceStep.id, step.id, now.source, now.target).apply;
    return replayed?.step === step && replayed.sourceStep === sourceStep
      ? applyOf(document, sourceStep.id, step.id, replayed.source, replayed.target).apply
      : { kind: 'reading' };
  }, [now, document, sourceStep, step, replay, replayed]);
  const shownFound =
    found &&
    sameChoice(found.choice, choice) &&
    found.step === step &&
    found.sourceStep === sourceStep
      ? found.apply
      : null;

  const apply = useCallback(async () => {
    if (!chosen) return;
    const pressed = { choice, step, sourceStep };
    const press: { found: DiagramCopyViewApply | null; copied: Copied | null } = {
      found: null,
      copied: null,
    };
    setApplying(true);
    setFound(null);
    try {
      // The source first, outside the queue: a linked pattern's 3D source folds, which can take seconds.
      const from = currentStep(chosen.source.id);
      const source = from ? await readStepView(from, 'source') : null;
      if (source?.status !== 'read') {
        press.found = { kind: 'unread', whose: 'source' };
        return;
      }
      await queueStepPoseEdit(step.id, 'apply-view', async (current) => {
        const onto = currentStep(step.id);
        const diagram = useWorkspaceStore.getState().diagram;
        if (!onto || !diagram || !current()) return;
        const read = await readStepView(onto, 'target');
        if (read.status !== 'read') {
          press.found =
            read.status === 'needs-refresh'
              ? { kind: 'refresh-target' }
              : { kind: 'unread', whose: 'target' };
          return;
        }
        const carry = applyOf(diagram, chosen.source.id, step.id, source, read);
        if (!carry.render) {
          press.found = carry.apply;
          return;
        }
        const applied =
          onto.source?.kind === 'fold-step'
            ? await applyDiagramFoldStepView(step.id, carry.render, current)
            : ((await openLinkedPoseOf(step.id)?.applyView?.(carry.render, current)) ??
              'not-applied');
        if (applied === 'same') press.found = { kind: 'same' };
        // Its creases fold another way than when it was posed: a Refresh first.
        if (applied === 'refused') press.found = { kind: 'refresh-target' };
        if (applied === 'applied')
          press.copied = { render: carry.render, acrossTurn: carry.cards.length > 0 };
      });
    } finally {
      setApplying(false);
      const { found: apply } = press;
      if (apply) setFound({ ...pressed, apply });
    }
    const render = press.copied && renderNameOf(press.copied.render);
    if (press.copied && render)
      trackDiagramViewCopied({ from: chosen.from, render, acrossTurn: press.copied.acrossTurn });
  }, [chosen, choice, step, sourceStep]);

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

/** What a press found, for the choice and the two steps it was pressed on. */
interface Found {
  choice: DiagramCopyViewChoice;
  step: DiagramStep;
  sourceStep: DiagramStep | null;
  apply: DiagramCopyViewApply;
}

/** The two ends a Fold state's replay read, for the steps it read them of. */
interface Replayed {
  step: DiagramStep;
  sourceStep: DiagramStep;
  source: StepViewNow;
  target: StepViewNow;
}

/** An Apply that changed the step, for its event. */
interface Copied {
  render: DiagramCpRender;
  acrossTurn: boolean;
}

const NO_SOURCES: CopyViewSources = { previous: null, listed: [] };

/** How the step shows its paper, as `diagram view copied` names it. */
function renderNameOf(render: DiagramCpRender): DiagramViewCopiedRender | null {
  switch (render.mode) {
    case 'folded-3d':
      return 'folded_3d';
    case 'folded-flat':
      return 'folded_flat';
    case 'crease-pattern':
      return 'crease_pattern';
    default:
      return null;
  }
}

function sameChoice(a: DiagramCopyViewChoice, b: DiagramCopyViewChoice): boolean {
  return a.kind === 'previous' ? b.kind === 'previous' : b.kind === 'step' && a.stepId === b.stepId;
}

function currentStep(stepId: string): DiagramStep | null {
  const { diagram } = useWorkspaceStore.getState();
  return diagram ? stepById(diagram, stepId) : null;
}

/**
 * What Apply comes to from the step `sourceId` onto the step `targetId`, each
 * end as far as it is read: the carried render when both are read and the
 * view carries and changes the step, with the cards between; otherwise why
 * not, or that the press is still to work it out.
 */
function applyOf(
  document: DiagramDocument,
  sourceId: string,
  targetId: string,
  source: StepViewNow,
  target: StepViewNow
): { apply: DiagramCopyViewApply; render?: DiagramCpRender; cards: readonly TurnKind[] } {
  const held = (apply: DiagramCopyViewApply) => ({ apply, cards: [] });
  if (target.status === 'needs-refresh') return held({ kind: 'refresh-target' });
  if (source.status === 'unread' || source.status === 'needs-refresh')
    return held({ kind: 'unread', whose: 'source' });
  if (target.status === 'unread') return held({ kind: 'unread', whose: 'target' });
  if (source.status === 'read' && target.status === 'read')
    return carriedOnto(document, sourceId, targetId, source.end, target.end);
  // A Fold state still being replayed waits; an end left to the press leaves Apply to find out.
  const replaying = source.status === 'replay' || target.status === 'replay';
  return held(replaying ? { kind: 'reading' } : { kind: 'ready' });
}

function carriedOnto(
  document: DiagramDocument,
  sourceId: string,
  targetId: string,
  source: StepViewEnd,
  target: StepViewEnd
): { apply: DiagramCopyViewApply; render?: DiagramCpRender; cards: readonly TurnKind[] } {
  const cards = cardsBetween(document, sourceId, targetId);
  // Past a newer build's card, or gone: the list holds neither, so only an edit since the choice.
  if (typeof cards === 'string') return { apply: { kind: 'unread', whose: 'source' }, cards: [] };
  const carry = carriedStepView(source, target, cards);
  if (carry.status === 'not-carried')
    return { apply: { kind: 'not-carried', why: carry.why }, cards };
  if (carry.same) return { apply: { kind: 'same' }, cards };
  return { apply: { kind: 'ready' }, render: carry.render, cards };
}
