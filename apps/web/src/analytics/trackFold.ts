import type { LayerSpreadOptions } from '../cp-workspace/folded/foldedLayerSpread';
import type { FoldRebaseReport } from '../fold/document/foldRebase';
import type {
  FoldCollapseOp,
  FoldCpOrigin,
  FoldOpKind,
} from '../fold/document/foldSequenceDocument';
import type { FoldInsertOutcome, FoldInsertProgress } from '../fold/session/foldSessionInsert';
import type { FoldLineToolId } from '../fold/tools/foldToolCatalog';
import {
  ANALYTICS_EVENTS,
  bucketCount,
  COUNT_BUCKETS,
  FOLD_CHOICE_COUNT_BUCKETS,
  FOLD_NEW_CREASE_COUNT_BUCKETS,
} from './events';
import type {
  DiagramStyleChoiceName,
  FoldChoiceKind,
  FoldInsertAsked,
  FoldInsertCancelledDuring,
  FoldInsertEndOutcome,
  FoldInsertFailureReason,
  FoldInsertOpKind,
  FoldInsertReportKind,
  FoldStepCollapseDrawnOn,
  FoldStepCollapseHold,
  FoldMarkDivideMode,
  FoldRepeatPaper,
  FoldSheetSetting,
  FoldSheetShape,
  FoldSpreadAction,
  FoldSpreadVia,
  FoldStepAddedOpKind,
  FoldStepAngle,
  FoldStepAngleInput,
  FoldStepExtent,
  FoldStepLayerScope,
  FoldStepPlacement,
  FoldStepPlane,
  FoldStepPleatEnd,
  FoldStepPrecreaseLayers,
  FoldStepRotationAmount,
  FoldStepVertexForm,
  FoldStepVia,
} from './events';
import { track } from './runtime';
import { spreadProperties, spreadTracking } from './trackDiagram';

/**
 * A 3D step's angle and plane (`implementation-plans/fold-3d-folds.md`,
 * "Downstream"): how far its fold goes, bucketed, never the number; where
 * its line was picked; and which part of the angle control set it, once the
 * control says so.
 */
export interface FoldStep3dDetails {
  angle: FoldStepAngle;
  /** Absent where the plane its line was picked on is not known. */
  plane?: FoldStepPlane;
  angleInput?: FoldStepAngleInput;
}

/** How a Collapse was made, beyond what its step stores. */
export interface FoldCollapseMade {
  /** How many layer orders it had to choose among. */
  orders: number;
  /** Crease through all layers was on for a click or a line. */
  throughAllLayers: boolean;
  /** Where its lines were drawn. */
  drawnOn: FoldStepCollapseDrawnOn;
  /** What it held still: the paper picked with the pin, or its own. */
  hold: FoldStepCollapseHold;
}

/** What a committed step says beyond its kind: how its line was located, how far it turned, or how it named its lines. */
type FoldStepAddedDetails =
  | {
      layerScope: FoldStepLayerScope;
      via: FoldStepVia;
      extent?: FoldStepExtent;
      precreaseLayers?: FoldStepPrecreaseLayers;
      targetCount?: number;
      pleatEnd?: FoldStepPleatEnd;
      /** A 3D step's: a valley or mountain fold with an angle, or made on 3D paper. */
      fold3d?: FoldStep3dDetails;
    }
  | { amount: FoldStepRotationAmount }
  | { vertex: FoldStepVertexForm }
  /**
   * A Collapse: how many stretches of the paper's creases it changed, how
   * many new lines it adds (folds and auxiliary marks, as stored), how many
   * of its folds stop short of flat (stretches and new folds with an angle,
   * as stored), how many orders it had to choose among, whether Crease
   * through all layers was on for any click or line, the panes its lines
   * were drawn on, and what it held still.
   */
  | {
      collapse: FoldCollapseMade & {
        creases: number;
        newCreases: number;
        openCreases: number;
      };
    }
  | {
      repeat: {
        mode: 'grouped' | 'individual';
        count: number;
        /** Where its axis came from: offered and taken, or drawn on the crease pattern or the folded pane. */
        axisSource?: 'listed' | 'drawn_cp' | 'drawn_folded';
        /** Whether the mirror kept the layer order (the other side) or reversed it (behind). */
        side?: 'same' | 'behind';
        /** Whether the range ended at the step it was added after, or at an earlier one (repeated again, across another axis). */
        rangeEnd?: 'current' | 'earlier';
        /** Whether it folds flat paper only, or folds from, passes through or lands a 3D state. */
        paper?: FoldRepeatPaper;
      };
    };

/**
 * A step committed from the Fold canvas (plan D18). Hand-placed: a commit is
 * the session's verb, reached from the tool window, Enter and the chooser,
 * none of which dispatches a `MENU_ACTION_ID`. A turn takes no layers and
 * locates no line, so it carries `op_kind` alone, and a rotation how far it
 * turned (`amount`: its preset, or `other` for an exact angle — never the
 * angle); a precrease says how much of its line it creased (`extent`) and
 * whether through the layers its seed carries or only those chosen
 * (`precrease_layers`). A
 * vertex fold locates no line either: a petal fold says how its hinge was
 * named (`hinge`), a swivel its form — by its edge at a free vertex, by its
 * edge on a folded edge, or by its rays — and, by its edge, its target
 * (`swivel_form`, `target`), and on a folded edge whether it is the open
 * swivel or the inside one (`swivel_kind`); a squash its hinge, folded or
 * a drawn line (`squash_hinge`). Two swivels made together say which crease
 * they share (`swivel_shared`); a swivel by its valley and mountain, the
 * layer its valley was read on (`swivel_valley`). A pleat says which end moved (`pleat_end`).
 * A 3D step — a valley or mountain fold with an angle, or made on 3D paper —
 * says how far it went, bucketed (`fold_angle`, never the number), whether
 * its line was picked on paper on the table or standing (`fold_plane`), and,
 * once the angle control reports it, which part set the angle
 * (`fold_angle_input`); a flat-only step carries none of them.
 * Any step says where it went on the path, when the caller read it before the
 * commit moved the reader onto the step (`placement`): after the last step, or
 * in before the next step.
 */
export function trackFoldStepAdded(
  opKind: FoldStepAddedOpKind,
  details?: FoldStepAddedDetails,
  placement?: FoldStepPlacement
): void {
  track(ANALYTICS_EVENTS.foldStepAdded, {
    op_kind: opKind,
    ...detailProperties(details),
    ...(placement ? { placement } : {}),
  });
}

/** What {@link trackFoldStepAdded} says of a Collapse: what its step changes and adds, and how it was made. */
export function foldCollapseDetails(
  { creases, newCreases = [], newMarks = [] }: FoldCollapseOp,
  made: FoldCollapseMade
): FoldStepAddedDetails {
  return {
    collapse: {
      creases: creases.length,
      newCreases: newCreases.length + newMarks.length,
      // Its folds short of flat, as stored: an entry carries an angle only then.
      openCreases: [...creases, ...newCreases].filter(({ angle }) => angle !== undefined).length,
      ...made,
    },
  };
}

function detailProperties(
  details: FoldStepAddedDetails | undefined
): Record<string, string | boolean> {
  if (!details) return {};
  if ('repeat' in details) {
    const { mode, count, axisSource, side, rangeEnd, paper } = details.repeat;
    return {
      repeat_mode: mode,
      count_bucket: bucketCount(count, COUNT_BUCKETS),
      ...(axisSource ? { axis_source: axisSource } : {}),
      ...(side ? { side } : {}),
      ...(rangeEnd ? { range_end: rangeEnd } : {}),
      ...(paper ? { repeat_paper: paper } : {}),
    };
  }
  if ('amount' in details) return { amount: details.amount };
  if ('vertex' in details) return vertexFormProperties(details.vertex);
  if ('collapse' in details) {
    const { creases, newCreases, openCreases, orders, throughAllLayers, drawnOn, hold } =
      details.collapse;
    return {
      crease_count_bucket: bucketCount(creases, COUNT_BUCKETS),
      new_creases: bucketCount(newCreases, FOLD_NEW_CREASE_COUNT_BUCKETS),
      open_creases: bucketCount(openCreases, FOLD_NEW_CREASE_COUNT_BUCKETS),
      order_count_bucket: bucketCount(orders, FOLD_CHOICE_COUNT_BUCKETS),
      through_all_layers: throughAllLayers,
      drawn_on: drawnOn,
      hold,
    };
  }
  return {
    layer_scope: details.layerScope,
    via: details.via,
    ...(details.extent ? { extent: details.extent } : {}),
    ...(details.precreaseLayers ? { precrease_layers: details.precreaseLayers } : {}),
    ...(details.targetCount !== undefined
      ? { target_count_bucket: bucketCount(details.targetCount, COUNT_BUCKETS) }
      : {}),
    ...(details.pleatEnd ? { pleat_end: details.pleatEnd } : {}),
    ...(details.fold3d
      ? {
          fold_angle: details.fold3d.angle,
          ...(details.fold3d.plane ? { fold_plane: details.fold3d.plane } : {}),
          ...(details.fold3d.angleInput ? { fold_angle_input: details.fold3d.angleInput } : {}),
        }
      : {}),
  };
}

/** The Fold angle slider's detents (plan D7), below which an angle is one of them: 1e-6°, finer than Edit's unit reads. */
const ANGLE_DETENT_TOLERANCE = 1e-6;

/**
 * A 3D step's angle as `fold_angle` buckets it: `flat` at 180°, `open` at
 * 0°, a detent of the slider by name, and `other` for anything else — never
 * the number.
 */
export function foldStepAngleBucket(degrees: number): FoldStepAngle {
  const near = (detent: number) => Math.abs(degrees - detent) <= ANGLE_DETENT_TOLERANCE;
  if (near(180)) return 'flat';
  if (near(0)) return 'open';
  if (near(45)) return 'deg45';
  if (near(90)) return 'deg90';
  if (near(135)) return 'deg135';
  return 'other';
}

/** A vertex fold's form as `fold step added`'s properties: enums only. */
function vertexFormProperties(form: FoldStepVertexForm): Record<string, string> {
  if ('hinge' in form) return { hinge: form.hinge };
  if ('squashHinge' in form) return { squash_hinge: form.squashHinge };
  if (form.swivelForm === 'valley_mountain') {
    return {
      swivel_form: 'valley_mountain',
      swivel_kind: form.swivelKind,
      ...(form.swivelShared ? { swivel_shared: form.swivelShared } : {}),
      swivel_valley: form.swivelValley,
      ...(form.swivelValleyFrom ? { swivel_valley_from: form.swivelValleyFrom } : {}),
    };
  }
  if (form.swivelForm === 'rays') return { swivel_form: 'rays' };
  if (form.swivelForm === 'fold')
    return { swivel_form: 'fold', target: form.target, swivel_kind: form.swivelKind };
  return { swivel_form: form.swivelForm, target: form.target };
}

/**
 * A refusal shown to the folder, by the engine's stable code: never a face, a
 * vertex or a line. A Repeat's refusal names its op (`op_kind: repeat`, as
 * `fold step added` spells it), since the steps it mirrors refuse in the
 * canvas tools' own codes, and the paper it would fold (`repeat_paper`, as
 * its step added says it); a canvas tool's carries neither.
 */
export function trackFoldRefused(
  code: string,
  opKind?: FoldStepAddedOpKind,
  repeatPaper?: FoldRepeatPaper
): void {
  track(ANALYTICS_EVENTS.foldRefused, {
    code,
    ...(opKind ? { op_kind: opKind } : {}),
    ...(repeatPaper ? { repeat_paper: repeatPaper } : {}),
  });
}

/**
 * A refused line's last click made again on another target, the clicks
 * before it kept (`FoldTools.retake`): the line tool in hand, by its id, and
 * the refusal's code as `fold refused` sent it. Never the point clicked, or
 * the one it took the place of.
 */
export function trackFoldLineRetried(tool: FoldLineToolId, code: string): void {
  track(ANALYTICS_EVENTS.foldLineRetried, { tool, code });
}

/** A saved Repeat updated from its source steps: no step, no range, no axis. */
export function trackFoldRepeatRebuilt(): void {
  track(ANALYTICS_EVENTS.foldRepeatRebuilt);
}

/** The Divide line marked a segment: how it divided it, never the segment, the parts or the ratio. */
export function trackFoldMarkAdded(divideMode: FoldMarkDivideMode): void {
  track(ANALYTICS_EVENTS.foldMarkAdded, { divide_mode: divideMode });
}

/**
 * The sheet a Fold sequence starts from changed in the Paper pane: which
 * setting, and the sheet after it — its shape by kind (never a size or a
 * side count) and the side that starts up. A new shape comes from Import
 * starting sheet, and says where its outline came from (`origin`, the closed
 * enum `fold cp imported` names a pattern's by: a format or `project_cp`).
 */
export function trackFoldSheetChanged(
  setting: FoldSheetSetting,
  sheet: { shape: FoldSheetShape; startSide: 'front' | 'back' },
  origin?: FoldCpOrigin
): void {
  track(ANALYTICS_EVENTS.foldSheetChanged, {
    setting,
    sheet_shape: sheet.shape,
    start_side: sheet.startSide,
    ...(origin ? { origin } : {}),
  });
}

/**
 * The sequence's paper style was picked in the Paper pane: which kind of
 * choice, as the Diagram names its style (`DiagramStyleChoiceName`) — never a
 * preset's name or a colour.
 */
export function trackFoldPaperStyleChanged(style: DiagramStyleChoiceName): void {
  track(ANALYTICS_EVENTS.foldPaperStyleChanged, { style });
}

/**
 * A Fold step's layer spread changed, from where, and — when it leaves the
 * layers spread — how, as the Diagram counts a spread (`spreadProperties`):
 * enums and buckets, never a value.
 */
export function trackFoldSpreadChanged(
  action: FoldSpreadAction,
  via: FoldSpreadVia,
  spread: LayerSpreadOptions | null
): void {
  track(ANALYTICS_EVENTS.foldSpreadChanged, {
    action,
    via,
    ...(spread ? spreadProperties(spreadTracking(spread)) : {}),
  });
}

/**
 * The engine offered more than one answer to choose between: which choice
 * (`choice_kind` — a bare `kind` already names an optimizer, a design and a
 * solve surface on other events), and how many, bucketed.
 */
export function trackFoldChoiceOffered(choiceKind: FoldChoiceKind, count: number): void {
  track(ANALYTICS_EVENTS.foldChoiceOffered, {
    choice_kind: choiceKind,
    count_bucket: bucketCount(count, FOLD_CHOICE_COUNT_BUCKETS),
  });
}

/**
 * How an order accepted on the canvas was chosen: paged to in its review and
 * taken with Use this order (`pager`), or chosen in the Layer order dialog
 * that a Collapse's Edit layer order… opens, from its review (`dialog`) or
 * from Collapse's own window, no review asked (`window`).
 */
export type FoldOrderResolvedVia = 'pager' | 'dialog' | 'window';

/**
 * Explicit order review, without model data or candidate indices. The callers'
 * `canceled` is sent as `cancelled`, as every other event spells it. `via` is
 * how an accepted order on the canvas was chosen; Import CP's and a cancel
 * send none.
 */
export function trackFoldOrderResolved(
  result: 'accepted' | 'canceled',
  source: 'tool' | 'cp',
  count: number,
  via?: FoldOrderResolvedVia
): void {
  track(ANALYTICS_EVENTS.foldOrderResolved, {
    result: result === 'canceled' ? 'cancelled' : result,
    source,
    count_bucket: bucketCount(count, FOLD_CHOICE_COUNT_BUCKETS),
    ...(via ? { via } : {}),
  });
}

/**
 * A press of Find more orders ended: the search finished (`exhausted`), ran
 * out of the press's time (`incomplete`), or was stopped; whether it found
 * orders the review did not have before it (`found`), and how many there are
 * now, bucketed. Never which orders.
 */
export function trackFoldOrdersSearched(
  result: 'exhausted' | 'incomplete' | 'stopped',
  foundMore: boolean,
  count: number
): void {
  track(ANALYTICS_EVENTS.foldOrdersSearched, {
    result,
    found: foundMore ? 'more' : 'none',
    count_bucket: bucketCount(count, FOLD_CHOICE_COUNT_BUCKETS),
  });
}

/**
 * The worst of what an insert's refold found beyond the crease, as `fold
 * insert ended` reports it: a step that no longer folds, then the Import CP
 * the crease stops at, then a step that folds differently, then one it could
 * not check — another branch's counted as the path's — else `clean`. Never
 * which steps.
 */
export function foldInsertReportKind({ path, offPath }: FoldRebaseReport): FoldInsertReportKind {
  if (path.broken !== null || offPath.brokenBranches > 0) return 'broken';
  if (path.stopsAt !== null) return 'stops';
  if (path.differs.length > 0 || offPath.differsBranches > 0) return 'differs';
  if (path.unchecked.length > 0 || offPath.uncheckedBranches > 0) return 'unchecked';
  return 'clean';
}

export interface FoldInsertEnded {
  outcome: FoldInsertEndOutcome;
  /** What it asked before it ended: nothing, its review, or whether to insert anyway once it failed. */
  asked: FoldInsertAsked;
  /** Why it failed, where it asked whether to insert anyway. */
  reason?: FoldInsertFailureReason;
  /** The kind of step it put in, where the session said. */
  opKind?: FoldInsertOpKind;
  /** The worst its refold found (`foldInsertReportKind`); null where its refold did not finish, or could not keep the step. */
  report: FoldInsertReportKind | null;
  /** Where a cancelled insert was when it was cancelled. */
  cancelledDuring?: FoldInsertCancelledDuring;
  /** How many steps it folded again: every step under the crease, whatever branch. */
  laterSteps: number;
  /**
   * How many steps Insert anyway deleted, every branch's included, where it
   * deleted some (D9): absent for any other end.
   */
  deleted?: number;
}

/** An op's kind as `fold insert ended` names it: as {@link foldOpKindName}, and Import CP's too. */
export function foldInsertOpKind(kind: FoldOpKind): FoldInsertOpKind {
  return foldOpKindName(kind) ?? 'import_cp';
}

/**
 * What `fold insert ended` says of an insert once `insertStep` answers, or
 * null where it sends nothing. `refold` — the last of its progress the
 * session showed, as the snapshot is idle again by the time insertStep
 * answers — says what it asked (D3, D9), why it failed, the step it put in,
 * and how many steps it folded again. Written, its report says the rest, and
 * written by Insert anyway once it failed, how many steps it deleted.
 * Cancelled once it had begun to fold the later steps again, the refold's
 * report says what it found, where it finished: never while it refolded, nor
 * where it could not keep the step. Any other end sends nothing: one stopped
 * while it waited for the replay, before it refolded anything; X refused,
 * the insert not possible there, a failure, or the document gone on
 * meanwhile.
 */
export function foldInsertEndedOf(
  outcome: FoldInsertOutcome,
  refold: FoldInsertProgress
): FoldInsertEnded | null {
  const asked: FoldInsertAsked =
    refold.status === 'review' || refold.status === 'failed' ? refold.status : 'none';
  const said = {
    asked,
    ...(refold.status === 'failed' ? { reason: refold.failure.cause } : {}),
    ...(refold.status !== 'idle' ? { opKind: foldInsertOpKind(refold.op.kind) } : {}),
  };
  if (outcome.status === 'inserted') {
    // A failed insert is written only by Insert anyway, which deletes what its failure names.
    const deleted = refold.status === 'failed' ? refold.failure.deletes.count : 0;
    return {
      outcome: 'inserted',
      ...said,
      report: outcome.report ? foldInsertReportKind(outcome.report) : null,
      laterSteps: outcome.report?.total ?? (refold.status === 'idle' ? 0 : refold.total),
      ...(deleted > 0 ? { deleted } : {}),
    };
  }
  if (refold.status === 'idle') return null;
  const found = refold.report ? foldInsertReportKind(refold.report) : null;
  if (outcome.status !== 'cancelled') return null;
  return {
    outcome: 'cancelled',
    ...said,
    report: outcome.during === 'refolding' ? null : found,
    cancelledDuring: outcome.during,
    laterSteps: refold.total,
  };
}

/**
 * An insert that refolded the later steps ended, once, from the verb that
 * added its step: written or cancelled, what it asked first and why it
 * failed, the kind of step it put in, the worst its refold found, where a
 * cancel came, how many steps it folded again (`later_steps_bucket`) and,
 * where Insert anyway deleted steps, how many (`deleted_bucket`), bucketed
 * alike. Enums and buckets only: never a step, a number or a line.
 */
export function trackFoldInsertEnded({
  outcome,
  asked,
  reason,
  opKind,
  report,
  cancelledDuring,
  laterSteps,
  deleted,
}: FoldInsertEnded): void {
  track(ANALYTICS_EVENTS.foldInsertEnded, {
    outcome,
    asked,
    ...(reason ? { reason } : {}),
    ...(opKind ? { op_kind: opKind } : {}),
    ...(report ? { report } : {}),
    ...(cancelledDuring ? { cancelled_during: cancelledDuring } : {}),
    later_steps_bucket: bucketCount(laterSteps, COUNT_BUCKETS),
    ...(deleted && deleted > 0 ? { deleted_bucket: bucketCount(deleted, COUNT_BUCKETS) } : {}),
  });
}

/**
 * A Fold op's kind as the Fold events name it (`op_kind`): snake_case, as
 * their enums are. Null for Import CP's, which no event names by its op.
 */
export function foldOpKindName(kind: FoldOpKind): FoldStepAddedOpKind | null {
  switch (kind) {
    case 'cp-jump':
      return null;
    case 'unfold-to':
      return 'unfold_to';
    case 'rotate-3d':
      return 'rotate_3d';
    case 'adjust-order':
      return 'adjust_order';
    case 'inside-reverse':
      return 'inside_reverse';
    case 'outside-reverse':
      return 'outside_reverse';
    case 'rabbit-ear':
      return 'rabbit_ear';
    case 'open-sink':
      return 'open_sink';
    case 'closed-sink':
      return 'closed_sink';
    default:
      return kind;
  }
}

/** Only the setting's state is reported, never the selected references. */
export function trackFoldFreeLineSnapChanged(enabled: boolean): void {
  track(ANALYTICS_EVENTS.foldFreeLineSnapChanged, { state: enabled ? 'on' : 'off' });
}

/**
 * A drag turned a 3D state on the folded pane: once per drag, on release, and
 * only for one that left the click slop. No properties: never the angles.
 */
export function trackFoldViewOrbited(): void {
  track(ANALYTICS_EVENTS.foldViewOrbited);
}

/** What made a 3D turn (`fold model turned`'s `input`): one of the Rotate tool's inputs, or `mixed` for more than one. */
export type FoldModelTurnedInput = 'rings' | 'fields' | 'set_upright' | 'mixed';

/** Which of a 3D turn's angles it turned (`fold model turned`'s `axes`). */
export type FoldModelTurnedAxes = 'front_back' | 'left_right' | 'spin' | 'several';

/**
 * A 3D turn applied with the Rotate tool, once per step it added: what made
 * it and which angles it turned, enums only. Never the angles.
 */
export function trackFoldModelTurned(input: FoldModelTurnedInput, axes: FoldModelTurnedAxes): void {
  track(ANALYTICS_EVENTS.foldModelTurned, { input, axes });
}
