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
import type { PaperLight } from '../../lib/paper/paperStyle';
import { stepById, type DiagramCpRender, type DiagramStep } from '../document/diagramDocument';
import { applyDiagramFoldStepView } from '../fold/foldStepActions';
import { appliedLightOf, lightAlike, spreadAlike } from './applyView';
import { copyViewSourcesOf, type CopyViewSources } from './copyViewSources';
import { openLinkedPoseOf, useOpenLinkedPose } from './openLinkedPose';
import { cardsBetween } from './stepCards';
import { queueStepPoseEdit } from './stepPoseQueue';
import { carriedStepView, type StepViewEnd } from './stepViewCarry';
import { readStepView, stepViewNow, type StepViewNow } from './stepViewModels';
import { useDiagramLinkStatuses } from './useLinkStatus';
import { dropWaitingOrbit } from './waitingOrbit';

/**
 * The Step pane's Copy view from row, bound (`implementation-plans/diagram-copy-step-view.md`):
 * the entry chosen — Previous step until another is, never saved, and
 * Previous step again for each step opened, the row being keyed by its step —
 * what Apply would come to, worked out before the press wherever both steps'
 * models are cheap to read (never a linked pattern's 3D source, which folds),
 * and Apply itself: queued behind any capture of the step as a pose's edits
 * are (`queueStepPoseEdit`), through the step's own pose path, the chosen
 * step's view and its layer spread as one undo step "Apply view"
 * (`implementation-plans/diagram-copy-view-spread.md`), and in 3D its light
 * (`implementation-plans/diagram-step-light.md`, D9). What a press finds
 * holds Apply, said beside it, until the choice or either step changes.
 *
 * What Apply would come to is worked out again only when something it is
 * read from changes: either step's source, picture or light, the cards between them,
 * the live 3D view of the step, or how its link stands. An edit elsewhere —
 * a step's text, its marks, another step — replays no Fold state, and leaves
 * Apply as it was.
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
  const sourceId = chosen?.source.id ?? null;

  // The two steps as far as their views go, and the cards between them by value.
  const onto = useViewOf(step);
  const from = useViewOf(document && sourceId ? stepById(document, sourceId) : null);
  const cardsKey =
    document && sourceId ? JSON.stringify(cardsBetween(document, sourceId, step.id)) : null;
  const cards = useMemo(
    (): Cards | null => (cardsKey === null ? null : (JSON.parse(cardsKey) as Cards)),
    [cardsKey]
  );
  // How its link stands, as the Step pane tells it: a stale or missing one holds Apply first.
  const linked = useMemo(() => [onto], [onto]);
  const link = useDiagramLinkStatuses(linked).get(onto.id) ?? null;

  // Each end as far as it can be had without a fold; a Fold step's 3D state is replayed below.
  const now = useMemo(
    (): Ends | null =>
      from
        ? {
            from,
            onto,
            source: stepViewNow(from, 'source'),
            target: stepViewNow(onto, 'target', { open: openSpatial, link }),
          }
        : null,
    [from, onto, openSpatial, link]
  );
  const replay = now !== null && (now.source.status === 'replay' || now.target.status === 'replay');
  const [replayed, setReplayed] = useState<Replayed | null>(null);
  useEffect(() => {
    if (!now || !replay) return;
    let current = true;
    // Only the Fold states: a linked pattern's ends stay as they are, read on a press.
    void Promise.all([
      now.source.status === 'replay' ? readStepView(now.from, 'source') : now.source,
      now.target.status === 'replay' ? readStepView(now.onto, 'target') : now.target,
    ]).then(([source, read]) => {
      if (current) setReplayed({ now, source, target: read });
    });
    return () => {
      current = false;
    };
  }, [now, replay]);

  const ahead = useMemo((): DiagramCopyViewApply => {
    if (!now || !cards) return { kind: 'ready' };
    const lights = lightsOf(now.from, now.onto);
    if (!replay) return applyOf(cards, now.source, now.target, lights).apply;
    // The last replay stands while what it read does.
    return replayed?.now === now
      ? applyOf(cards, replayed.source, replayed.target, lights).apply
      : { kind: 'reading' };
  }, [now, cards, replay, replayed]);
  const shownFound =
    found && sameChoice(found.choice, choice) && found.now === now && found.cards === cards
      ? found.apply
      : null;

  const apply = useCallback(async () => {
    if (!chosen) return;
    const pressed = { choice, now, cards };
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
      // The source first, outside the queue: a linked pattern's 3D source folds, which can take seconds.
      const sourceNow = currentStep(chosen.source.id);
      const source = sourceNow ? await readStepView(sourceNow, 'source') : null;
      if (source?.status !== 'read') {
        press.found = { kind: 'unread', whose: 'source' };
        return;
      }
      // Its light as its view was read: a view in 3D gives it with it (D9).
      const fromLight = sourceNow?.light ?? null;
      await queueStepPoseEdit(step.id, 'apply-view', async (current) => {
        const targetNow = currentStep(step.id);
        const diagram = useWorkspaceStore.getState().diagram;
        if (!targetNow || !diagram || !current()) return;
        const read = await readStepView(targetNow, 'target');
        if (read.status !== 'read') {
          press.found =
            read.status === 'needs-refresh'
              ? { kind: 'refresh-target' }
              : { kind: 'unread', whose: 'target' };
          return;
        }
        const carry = applyOf(cardsBetween(diagram, chosen.source.id, step.id), source, read, {
          from: fromLight,
          onto: targetNow.light ?? null,
        });
        if (!carry.render) {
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
        if (applied === 'applied')
          press.copied = {
            render: carry.render,
            acrossTurn: carry.cards.length > 0,
            spreadChanged: !spreadAlike(carry.render, read.end.render),
            lightChanged: !lightAlike(targetNow.light ?? null, carry.light),
          };
      });
    } finally {
      setApplying(false);
      const { found: apply } = press;
      if (apply) setFound({ ...pressed, apply });
    }
    const render = press.copied && renderNameOf(press.copied.render);
    if (press.copied && render)
      trackDiagramViewCopied({
        from: chosen.from,
        render,
        acrossTurn: press.copied.acrossTurn,
        spreadChanged: press.copied.spreadChanged,
        lightChanged: press.copied.lightChanged,
      });
  }, [chosen, choice, now, cards, step.id]);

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

/** The cards between two steps (`cardsBetween`), or why there are none to turn by. */
type Cards = ReturnType<typeof cardsBetween>;

/** The two steps as their views are read, and each end as far as it is had without a fold. */
interface Ends {
  from: DiagramStep;
  onto: DiagramStep;
  source: StepViewNow;
  target: StepViewNow;
}

/** What a press found, for the choice, the two ends and the cards it was pressed on. */
interface Found {
  choice: DiagramCopyViewChoice;
  now: Ends | null;
  cards: Cards | null;
  apply: DiagramCopyViewApply;
}

/** The two ends a Fold state's replay read, for the ends it read them of. */
interface Replayed {
  now: Ends;
  source: StepViewNow;
  target: StepViewNow;
}

/** An Apply that changed the step, for its event. */
interface Copied {
  render: DiagramCpRender;
  acrossTurn: boolean;
  /** It asked the step's layers spread another way than they were. */
  spreadChanged: boolean;
  /** It gave a 3D step another light than its own (D9). */
  lightChanged: boolean;
}

const NO_SOURCES: CopyViewSources = { previous: null, listed: [] };

/**
 * `step` as far as its view goes: the same object for as long as its source
 * and picture are, which are all a view is read from (`stepViewNow`), and its
 * light, which a view in 3D gives with it (D9).
 */
function useViewOf<T extends DiagramStep | null>(step: T): T {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- held by what a view is read from
  return useMemo(() => step, [step?.id, step?.source, step?.picture, step?.light]);
}

/** The lights a carry compares, each step's own; null where it follows the diagram's. */
interface CarryLights {
  from: PaperLight | null;
  onto: PaperLight | null;
}

function lightsOf(from: DiagramStep, onto: DiagramStep): CarryLights {
  return { from: from.light ?? null, onto: onto.light ?? null };
}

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

/** What Apply comes to: the render and light it gives, with the cards it crossed, or why it gives none. */
interface CarryOutcome {
  apply: DiagramCopyViewApply;
  render?: DiagramCpRender;
  /** The light it gives (`appliedLightOf`): undefined leaves the step's own. */
  light?: PaperLight | null;
  cards: readonly TurnKind[];
}

/**
 * What Apply comes to over the cards between two steps, each end as far as
 * it is read: the carried render, and in 3D the source's light, when both
 * are read and the view carries and changes the step, with the cards;
 * otherwise why not, or that the press is still to work it out.
 */
function applyOf(
  cards: Cards,
  source: StepViewNow,
  target: StepViewNow,
  lights: CarryLights
): CarryOutcome {
  const held = (apply: DiagramCopyViewApply) => ({ apply, cards: [] });
  if (target.status === 'needs-refresh') return held({ kind: 'refresh-target' });
  if (source.status === 'unread' || source.status === 'needs-refresh')
    return held({ kind: 'unread', whose: 'source' });
  if (target.status === 'unread') return held({ kind: 'unread', whose: 'target' });
  if (source.status === 'read' && target.status === 'read')
    return carriedOnto(cards, source.end, target.end, lights);
  // A Fold state still being replayed waits; an end left to the press leaves Apply to find out.
  const replaying = source.status === 'replay' || target.status === 'replay';
  return held(replaying ? { kind: 'reading' } : { kind: 'ready' });
}

function carriedOnto(
  cards: Cards,
  source: StepViewEnd,
  target: StepViewEnd,
  lights: CarryLights
): CarryOutcome {
  // Past a newer build's card, or gone: the list holds neither, so only an edit since the choice.
  if (typeof cards === 'string') return { apply: { kind: 'unread', whose: 'source' }, cards: [] };
  const carry = carriedStepView(source, target, cards);
  if (carry.status === 'not-carried')
    return { apply: { kind: 'not-carried', why: carry.why }, cards };
  const light = appliedLightOf(carry.render, lights.from);
  if (carry.same && lightAlike(lights.onto, light)) return { apply: { kind: 'same' }, cards };
  return {
    apply: { kind: 'ready' },
    render: carry.render,
    ...(light !== undefined ? { light } : {}),
    cards,
  };
}
