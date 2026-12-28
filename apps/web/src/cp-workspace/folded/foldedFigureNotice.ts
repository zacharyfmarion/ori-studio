/**
 * What a placed 3D figure has to say about itself, if anything.
 *
 * Of the kernel's verdicts only `folded` is silent. A refusal is a different
 * type entirely — it means *no figure*, and it is answered at the fold, not on
 * the canvas (see `fold3dRefusalMessage`); this module speaks only for a figure
 * that **exists and draws**.
 *
 * None of these is an error and none destroys the figure — the principle the
 * flat path already states for a layer-ordering contradiction. They ride on the
 * entry, so deleting or refolding the figure clears them for free.
 *
 * React-free and store-free: it takes an entry and a `t`, and returns a plain
 * descriptor that the toolbar renders as a chip, the context menu as a disabled
 * header, and the folded-models dropdown as a subtitle. One definition, three
 * surfaces, no drift.
 */

import type { TFunction } from 'i18next';
import type {
  OristudioCpDiagnosticEntry,
  OristudioCpFlatFoldabilityRuleCode,
  OristudioCpFold3dCrossing,
  OristudioCpFold3dOrderReason,
  OristudioCpFold3dRefusal,
  OristudioCpFoldedFigureEntry,
} from '../../engine/oristudioCpTypes';
import type { Point } from '../../lib/geometry';
import { cpDiagnosticEntryMessage } from '../diagnostics/foldabilityMessages';
import { cpDiagnosticClass } from '../diagnostics/severity';
import { cpDiagnosticEntryAt } from '../diagnostics/visibleEntries';
import { documentLineIdsForKernelLines, kernelLineOrder } from './foldRoute';
import {
  foldedFigureLayerOrderBlock,
  foldedFigureLayerOrderFlag,
  type FoldedFigureLayerOrderFlag,
} from './foldedFigureLayerOrderState';

/** What a notice asks the user to do about it. */
export type FoldedFigureNoticeActionId =
  'show-issues' | 'select-creases' | 'simulate-instead' | 'review-layer-order';

export interface FoldedFigureNoticeAction {
  id: FoldedFigureNoticeActionId;
  label: string;
  /**
   * The document line ids this action operates on — the creases
   * `select-creases` selects, and the region `simulate-instead` resolves a
   * simulation from. Empty only for `show-issues`, which turns on the CAMV
   * overlay and lets it name its own vertices.
   *
   * One field rather than one per action id because there is exactly one
   * consumer and it reads this; a second, unread list beside it is how the two
   * doors onto the simulator drifted apart in the first place.
   */
  lineIds: number[];
}

export interface FoldedFigureNotice {
  id:
    | 'local-crossing'
    | 'transversal-crossing'
    | 'face-crossing'
    | 'no-layer-order'
    | 'layer-order-attention';
  tone: 'warn' | 'error';
  /** Short, for the toolbar chip and the dropdown subtitle. */
  label: string;
  /** One sentence, for a tooltip and the context-menu header. */
  detail: string;
  action: FoldedFigureNoticeAction | null;
}

/**
 * The creases a crossing names, as document line ids.
 *
 * Every crossing arm carries kernel slice indices, which are positions in the
 * ascending, deduped, foldable-colour-filtered selection — never document ids.
 * Derived at read time from the entry's own `sourceLineIds` rather than stored a
 * second time.
 */
export function crossingLineIds(
  figure: Pick<OristudioCpFoldedFigureEntry, 'sourceLineIds'>,
  crossings: readonly OristudioCpFold3dCrossing[]
): number[] {
  const order = kernelLineOrder(figure.sourceLineIds ?? []);
  const indices: number[] = [];
  for (const crossing of crossings) {
    switch (crossing.code) {
      case 'chords':
        indices.push(crossing.lines[0], crossing.lines[1]);
        break;
      case 'transversal':
      case 'sheets':
        indices.push(crossing.line);
        break;
    }
  }
  return documentLineIdsForKernelLines(order, indices);
}

/**
 * The ids a simulation of this figure would be resolved from.
 *
 * The **scoped** selection, not the folded one. `resolveInlineSimulationRegion`
 * matches a border-enclosed region by *every* crease inside it, auxiliary
 * construction lines included, while `sourceLineIds` is filtered to the foldable
 * colours the kernel was handed — so a region holding one Cyan3 line resolves to
 * null from the filtered list and the simulation opens in the Simulate panel
 * instead of inline. The refusal dialog has always passed the scoped ids
 * (`creasePatternSlice.ts`, `simulateNonFlatRegion`); this is the same list, so
 * the two doors onto the simulator cannot answer differently.
 *
 * Falls back to the folded ids for a figure written before the scoped list was
 * recorded: still the best available answer, and no worse than the old
 * behaviour.
 */
export function foldedFigureSimulationLineIds(
  figure: Pick<OristudioCpFoldedFigureEntry, 'sourceLineIds' | 'sourceScopedLineIds'>
): number[] {
  const scoped = figure.sourceScopedLineIds ?? [];
  return scoped.length > 0 ? [...scoped] : [...(figure.sourceLineIds ?? [])];
}

/** Why a placed figure has no stacking, in one sentence. */
export function orderReasonDetail(t: TFunction, reason: OristudioCpFold3dOrderReason): string {
  // Literal keys so the i18n extractor can see them (see apps/web/CLAUDE.md).
  switch (reason.code) {
    case 'contradictory_seeds':
    case 'contradictory_layers':
      return t(
        'panels:fold3dVerdict.noLayerOrderContradictorySeeds',
        'Two faces each have to be above the other, so no stacking can satisfy both.'
      );
    // "We stopped looking" is not "there is nothing to find", and the figure
    // says so rather than blaming the crease pattern for our budget.
    case 'search_exhausted':
      return t(
        'panels:fold3dVerdict.noLayerOrderExhausted',
        'Ori Studio stopped searching before it found a layer order for this figure.'
      );
    case 'overlap_without_cell':
    case 'cell_without_overlap':
    case 'arrangement_refused':
    case 'no_layer_order':
    case 'face_id_out_of_range':
    case 'search_failed':
      return t(
        'panels:fold3dVerdict.noLayerOrderGeneric',
        'The layers of this figure could not be put in order.'
      );
  }
}

/**
 * The notice for `figure`, or `null` when there is nothing to say.
 *
 * `null` on a flat figure whose layer constraints need nothing and on a 3D
 * figure whose verdict is `folded` — silence is the right report for success,
 * and a chip that always shows is a chip nobody reads. A figure whose layer
 * order is flagged — its constraints need a look since an edit, or a reload
 * detached them — says so first, with Review…
 * ({@link foldedFigureLayerOrderAttentionNotice}).
 */
export function foldedFigureNotice(
  t: TFunction,
  figure: OristudioCpFoldedFigureEntry | null | undefined
): FoldedFigureNotice | null {
  const snapshot = figure?.folded3d ?? null;
  if (!figure) return null;
  // A flagged layer order leads: it is what the user acts on, and a 3D figure
  // flagged so is one whose creases fold flat again (its verdict is the old picture's).
  const flagged = foldedFigureLayerOrderAttentionNotice(t, figure);
  if (flagged || !snapshot) return flagged;
  const verdict = snapshot.verdict;
  switch (verdict.verdict) {
    case 'folded':
      return null;
    case 'local_crossing':
      return {
        id: 'local-crossing',
        tone: 'warn',
        label: t('panels:fold3dVerdict.localCrossingLabel', 'Passes through itself'),
        detail: t('panels:fold3dVerdict.localCrossing', {
          defaultValue_one: 'The paper passes through itself at one vertex.',
          defaultValue_other: 'The paper passes through itself at {{count}} vertices.',
          count: verdict.vertices,
        }),
        action: {
          id: 'show-issues',
          label: t('panels:fold3dVerdict.showIssues', 'Show issues'),
          lineIds: [],
        },
      };
    case 'transversal_crossing': {
      const lineIds = crossingLineIds(figure, snapshot.crossings);
      return {
        id: 'transversal-crossing',
        tone: 'warn',
        label: t('panels:fold3dVerdict.transversalCrossingLabel', 'Crease cuts a face'),
        detail: t('panels:fold3dVerdict.transversalCrossing', {
          defaultValue_one: 'One folded crease passes through a face of the figure.',
          defaultValue_other: '{{count}} folded creases pass through faces of the figure.',
          count: verdict.crossings,
        }),
        // Nothing to select is not an action: the kernel lists at most 16
        // crossings and can report a count with none of them resolvable.
        action:
          lineIds.length > 0
            ? {
                id: 'select-creases',
                label: t('panels:fold3dVerdict.selectCreases', 'Select the creases'),
                lineIds,
              }
            : null,
      };
    }
    case 'face_crossing':
      return {
        id: 'face-crossing',
        tone: 'warn',
        label: t('panels:fold3dVerdict.localCrossingLabel', 'Passes through itself'),
        detail: t('panels:fold3dVerdict.faceCrossing', {
          defaultValue_one: 'The paper passes through itself along one line.',
          defaultValue_other: 'The paper passes through itself along {{count}} lines.',
          count: verdict.crossings,
        }),
        // The red on the figure says where, and no crease is the one at fault.
        action: null,
      };
    case 'no_layer_order':
      return {
        id: 'no-layer-order',
        tone: 'error',
        label: t('panels:fold3dVerdict.noLayerOrderLabel', 'Layers not ordered'),
        detail: orderReasonDetail(t, verdict.reason),
        action: {
          id: 'simulate-instead',
          label: t('panels:fold3dVerdict.simulateInstead', 'Simulate instead'),
          lineIds: foldedFigureSimulationLineIds(figure),
        },
      };
  }
}

/**
 * A figure's layer order flag (`foldedFigureLayerOrderFlag`), as the toolbar's
 * chip and the context menu's first row say it: a short label, within the
 * chip's 16 characters, so the count is the sentence's; the sentence the
 * Properties pane's notice says in full; and Review…, which opens the Layer
 * order dialog on them, unless the figure's fold found no layer order for it
 * to open on. Read from saved data, never the engine. Null when nothing needs
 * a look.
 */
export function foldedFigureLayerOrderAttentionNotice(
  t: TFunction,
  figure: OristudioCpFoldedFigureEntry
): FoldedFigureNotice | null {
  const flag = foldedFigureLayerOrderFlag(figure);
  if (!flag) return null;
  return {
    id: 'layer-order-attention',
    tone: 'warn',
    // Literal keys so the i18n extractor can see them (see apps/web/CLAUDE.md).
    label:
      flag.kind === 'detached'
        ? t('panels:foldedFigureActions.layerOrderDetachedLabel', 'Not applied')
        : t('panels:foldedFigureActions.layerOrderAttentionLabel', 'Needs attention'),
    detail: foldedFigureLayerOrderFlagSentence(t, flag),
    action:
      foldedFigureLayerOrderBlock(figure) === 'undetermined'
        ? null
        : {
            id: 'review-layer-order',
            label: t('panels:foldedFigureActions.reviewLayerOrder', 'Review…'),
            lineIds: [],
          },
  };
}

/**
 * A figure's layer order flag as one sentence: a reload detached its
 * constraints because an older build folded it again (the approved
 * "Detached by an older build" frame); they couldn't be checked in time; or
 * they need attention since its creases changed — clashing, split or gone,
 * which the dialog tells apart row by row when it opens. A record with no
 * constraint says so of its chosen order (D16).
 */
export function foldedFigureLayerOrderFlagSentence(
  t: TFunction,
  flag: FoldedFigureLayerOrderFlag
): string {
  const chosen = flag.constraints === 0;
  if (flag.kind === 'detached') {
    return chosen
      ? t(
          'panels:cpProperties.folded.chosenOrderDetached',
          'An older Ori Studio refolded this figure, so its chosen layer order isn’t applied.'
        )
      : t('panels:cpProperties.folded.layerConstraintsDetached', {
          count: flag.constraints,
          defaultValue_one:
            'An older Ori Studio refolded this figure, so its layer constraint isn’t applied.',
          defaultValue_other:
            'An older Ori Studio refolded this figure, so its {{count}} layer constraints aren’t applied.',
        });
  }
  const { attention } = flag;
  const { count } = attention;
  if (attention.reason === 'timeout') {
    return chosen
      ? t(
          'panels:cpProperties.folded.chosenOrderTimedOut',
          'This figure’s chosen layer order couldn’t be checked in time.'
        )
      : t('panels:cpProperties.folded.layerConstraintsTimedOut', {
          count,
          defaultValue_one: '{{count}} layer constraint couldn’t be checked in time.',
          defaultValue_other: '{{count}} layer constraints couldn’t be checked in time.',
        });
  }
  return chosen
    ? t(
        'panels:cpProperties.folded.chosenOrderNeedsAttention',
        'This figure’s chosen layer order needs attention since the creases changed.'
      )
    : t('panels:cpProperties.folded.layerConstraintsNeedAttention', {
        count,
        defaultValue_one: '{{count}} layer constraint needs attention since the creases changed.',
        defaultValue_other: '{{count}} layer constraints need attention since the creases changed.',
      });
}

/** The Properties pane's subtitle for a figure whose layer order is flagged: the count, in full. */
function layerOrderFlagSubtitle(t: TFunction, flag: FoldedFigureLayerOrderFlag): string {
  const chosen = flag.constraints === 0;
  if (flag.kind === 'detached') {
    return chosen
      ? t('panels:cpProperties.folded.chosenOrderNotApplied', 'Chosen layer order isn’t applied')
      : t('panels:cpProperties.folded.layerConstraintsNotApplied', {
          count: flag.constraints,
          defaultValue_one: '1 layer constraint isn’t applied',
          defaultValue_other: '{{count}} layer constraints aren’t applied',
        });
  }
  if (chosen)
    return t(
      'panels:cpProperties.folded.chosenOrderAttention',
      'Chosen layer order needs attention'
    );
  return t('panels:cpProperties.folded.layerConstraintsAttention', {
    count: flag.attention.count,
    defaultValue_one: '1 layer constraint needs attention',
    defaultValue_other: '{{count}} layer constraints need attention',
  });
}

/**
 * The tone the Properties pane draws its subtitle in: a warning while the
 * figure's layer order is flagged (the Properties board's state C), the
 * quiet default otherwise.
 */
export function foldedFigureSubtitleTone(
  figure: OristudioCpFoldedFigureEntry
): 'warning' | undefined {
  return figure.status === 'ready' && foldedFigureLayerOrderFlag(figure) ? 'warning' : undefined;
}

/**
 * What the Properties pane says under a figure's title: a state, or nothing.
 *
 * Layer constraints that need a look first, since the figure was kept as it
 * was for them (D10), and in the warning tone ({@link foldedFigureSubtitleTone});
 * then stale (it is the one the user can act on), then a verdict if there is
 * one. Which solution the figure shows is the Layer order row's to say (D11:
 * the header's subtitle keeps states only), so a figure that folded cleanly
 * has no subtitle, as the board draws it. The non-`ready` arms used to render
 * `figure.status` — a raw identifier, untranslated, reading `loading` or
 * `error` in eight locales.
 */
export function foldedFigureSubtitle(
  t: TFunction,
  figure: OristudioCpFoldedFigureEntry,
  stale: boolean
): string | undefined {
  const flag = figure.status === 'ready' ? foldedFigureLayerOrderFlag(figure) : null;
  if (flag) return layerOrderFlagSubtitle(t, flag);
  if (stale) return t('panels:creasePattern.stale', 'Stale');
  // Literal keys so the i18n extractor can see them (see apps/web/CLAUDE.md).
  switch (figure.status) {
    case 'loading':
      return t('panels:creasePattern.foldedModelStatus.loading', 'Folding…');
    case 'error':
      return t('panels:creasePattern.foldedModelStatus.error', 'Failed');
    case 'stale':
      return t('panels:creasePattern.stale', 'Stale');
    case 'ready':
      return foldedFigureNotice(t, figure)?.label;
  }
}

/**
 * Why a crease pattern has no 3D folded figure at all, as one sentence.
 *
 * Budgeted by measured frequency rather than by novelty. Over the 65 measurable
 * files of the external non-flat corpus the whole distribution is 21
 * `flat_foldability`, 8 `vertex_closure`, 7 `interior_cut` and 1 `disconnected`
 * — those are file counts, not model counts, since ten basenames appear twice,
 * so it is a ranking and not a rate. The other six arms are reachable in
 * principle and reached by nothing, and they get one plain line each.
 *
 * The three most common arms cost **no new translation**: their sentences
 * already exist, worded and translated in all eight locales, for the flat
 * foldability panel and the disconnected-fold error.
 */
export function fold3dRefusalMessage(t: TFunction, refusal: OristudioCpFold3dRefusal): string {
  // Literal keys so the i18n extractor can see them (see apps/web/CLAUDE.md).
  switch (refusal.code) {
    case 'flat_foldability':
      return flatFoldabilityRuleMessage(t, refusal.rule);
    // **No residual, deliberately.** `residual_degrees` is measured on the
    // segments the folder was handed, and `selected_folding_segments` keeps only
    // `is_folding_line()` colours — so every undecided crease is dropped before
    // the fan is built, and the number is the vertex's residual with its unknown
    // read as zero. On `solve/failure_case.osf` that reports 70.53° at a vertex
    // whose real bracket is 65.96°, and the whole-document check says something
    // else again: no angle for the undecided crease closes it at all. Printing
    // the folder's number sends the user to adjust angles that are not the
    // problem, which is exactly what `ClosureUnreachable` exists to prevent.
    //
    // The trustworthy number is on the diagnostic entry at this point, measured
    // over the document the user actually has — so the sentence states the fact
    // and {@link fold3dRefusalNotice} hands over the row that carries the
    // measurement.
    case 'vertex_closure':
      return t('dialogs:fold3dRefused.vertexClosure', 'The creases at one vertex do not close up.');
    case 'interior_cut':
      return t(
        'panels:creasePattern.foldability.interiorBorder',
        'Edge with paper on both sides — foldability is not checked along it'
      );
    case 'disconnected':
      return t(
        'errors:fold.disconnected',
        "This selection falls into separate pieces that don't touch, so it can't be folded as one model. Select one piece and fold again."
      );
    case 'no_faces':
      return t('dialogs:fold3dRefused.noFaces', 'These creases enclose no piece of paper to fold.');
    case 'faces_unresolved':
      return t(
        'dialogs:fold3dRefused.facesUnresolved',
        'The faces of this crease pattern could not be worked out. Creases that cross without a vertex, or stop short of one, are the usual cause.'
      );
    case 'non_crease_join':
      return t(
        'dialogs:fold3dRefused.nonCreaseJoin',
        'Two faces meet along an edge that is not a crease.'
      );
    case 'vertex_indeterminate':
      return refusal.cause === 'unassigned_crease'
        ? t(
            'dialogs:fold3dRefused.vertexUnassignedCrease',
            'A crease at one vertex has no fold assigned, so the vertex cannot be folded.'
          )
        : t(
            'dialogs:fold3dRefused.vertexUnsplitJunction',
            'Creases meet at a point that is not a vertex, so the vertex cannot be folded.'
          );
    case 'loop_not_closed':
      return t(
        'dialogs:fold3dRefused.loopNotClosed',
        'Folding around a loop of faces does not return to where it started, so these angles cannot all hold at once.'
      );
    case 'tolerance_window_closed':
      return t(
        'dialogs:fold3dRefused.toleranceWindowClosed',
        'Two faces are too close to the same plane to tell apart.'
      );
  }
}

/**
 * The flat-foldability rule a refusal names, worded as the foldability panel
 * already words it.
 *
 * Maps the kernel's snake_case refusal codes onto the phrases
 * `foldabilityMessages.ts` publishes for Oriedita's rule enum. Deliberately not
 * a second table: the same theorem failing must not read two ways depending on
 * which check found it.
 */
export function flatFoldabilityRuleMessage(
  t: TFunction,
  rule: OristudioCpFlatFoldabilityRuleCode
): string {
  // Literal keys so the i18n extractor can see them (see apps/web/CLAUDE.md).
  switch (rule) {
    case 'number_of_folds':
      return t('panels:creasePattern.foldability.oddFolds', 'Odd number of folds');
    case 'angles':
      return t('panels:creasePattern.foldability.incorrectAngles', 'Incorrect angles');
    case 'maekawa':
      return t('panels:creasePattern.foldability.incorrectFoldTypes', 'Incorrect fold types');
    case 'big_little_big':
      return t(
        'panels:creasePattern.foldability.bigLittleBig',
        'Angles cannot nest (big-little-big)'
      );
    case 'none':
      return t(
        'dialogs:fold3dRefused.flatFoldabilityGeneric',
        'One vertex of this crease pattern cannot fold.'
      );
  }
}

/**
 * What a refusal is saying about the place it names.
 *
 * Two of the four placed refusals say something is **wrong** there; two say
 * something is **undetermined** there — an interior cut publishes the coverage
 * sentence ("foldability is not checked along it"), and `vertex_indeterminate`
 * says a crease has no assignment. {@link fold3dRefusalNotice} compares the
 * diagnostic row against this, so the split is load-bearing rather than
 * descriptive.
 */
export type Fold3dRefusalClaim = 'violation' | 'undetermined';

/**
 * The place a refusal names, what kind of thing is there, and what is being
 * claimed about it.
 *
 * Four of the eleven arms carry a `point`, and they are the four whose sentences
 * say "one vertex" or "an edge" without ever saying *which* — the complaint this
 * exists to answer. The other seven describe the pattern as a whole (no faces,
 * disconnected pieces, a loop that does not close), so there is no place to jump
 * to and none is invented. The `claim` rides here rather than on its own total
 * function for that reason: the seven place-less arms make no claim about a
 * place, and returning one for them would be a value with nothing to mean.
 *
 * The `subject` is not decoration either: an interior cut is a segment with
 * paper on both sides, and offering to show "the vertex" would name the wrong
 * object.
 */
export function fold3dRefusalPlace(
  refusal: OristudioCpFold3dRefusal
): { point: Point; subject: 'vertex' | 'edge'; claim: Fold3dRefusalClaim } | null {
  switch (refusal.code) {
    case 'interior_cut':
      return { point: refusal.point, subject: 'edge', claim: 'undetermined' };
    case 'vertex_indeterminate':
      return { point: refusal.point, subject: 'vertex', claim: 'undetermined' };
    case 'flat_foldability':
    case 'vertex_closure':
      return { point: refusal.point, subject: 'vertex', claim: 'violation' };
    case 'no_faces':
    case 'faces_unresolved':
    case 'disconnected':
    case 'non_crease_join':
    case 'loop_not_closed':
    case 'tolerance_window_closed':
      return null;
  }
}

/**
 * Where "Show me the …" goes, and by which route.
 *
 * `entry` is the good case: the overlay is already reporting on this place, so
 * the offer hands the user its row. `entryId` is what
 * `setOristudioCpActiveDiagnostic` takes — it frames the canvas on the entry and
 * marks its row active — so acting on it reuses the HUD's own click-to-locate
 * rather than adding a second way to reach a vertex.
 *
 * `point` is the fallback, and it is the *common* case rather than the exotic
 * one. See {@link fold3dRefusalNotice} for the measurement.
 */
export type Fold3dRefusalTarget =
  { kind: 'entry'; entryId: string } | { kind: 'point'; point: Point };

/**
 * The offer attached to a refusal: one place, one label, one sentence.
 *
 * `description` is a function of `target.kind` **alone** — one key per distinct
 * action — and a disagreement is prefixed to it rather than selecting a second
 * copy of it. That is deliberate and it is the fix for a real drift: the
 * disagreeing branch used to carry its own whole sentence, which said the action
 * zooms and omitted that it also switches the overlay on. Two strings describing
 * one action will always eventually disagree; one string cannot.
 */
export interface Fold3dRefusalLocate {
  target: Fold3dRefusalTarget;
  label: string;
  description: string;
}

/** Why a fold produced no figure, and how to show the user where. */
export interface Fold3dRefusalNotice {
  /** One sentence: what is wrong. */
  message: string;
  /** `null` only for a refusal that names no place at all. */
  locate: Fold3dRefusalLocate | null;
}

/**
 * What the "can't be folded" dialog should say and offer.
 *
 * The dialog used to re-word the refusal into a sentence with a number in it and
 * no location, which left the one question a user actually has — *which* vertex?
 * — unanswered, while the HUD behind the modal was already naming that vertex
 * correctly and marking it on the canvas. So the sentence stops carrying a
 * measurement (see the `vertex_closure` arm above for why the folder's is not
 * the document's) and the dialog carries a way to get there instead.
 *
 * `entries` is what `visibleCpDiagnosticEntries` returns **with the overlay
 * treated as on**, because the action turns it on: asking with the toggle off
 * would find nothing and drop the offer for a user whose only mistake was hiding
 * the markers.
 *
 * # When there is no row, the place is still worth showing
 *
 * A refusal that names a point used to produce **no offer at all** unless a row
 * sat on that exact point, which is the original complaint — *"then I was like
 * what the fuck, which vertex?"* — surviving inside the fix for it.
 *
 * Measured, that is the majority of the time, not the margin. Folding
 * region-shaped selections across the Tier A corpus (5,177 box selections over
 * 10 documents; 5,100 refused, all 5,100 naming a place) the overlay had a row
 * within `SAME_VERTEX` of that place **121 times**. The other 4,979 got nothing.
 * And 3,778 of those are in documents where `CheckCamv` emits **no rows at all**:
 * the whole pattern is clean, a *scoped* fold still refuses, and no lookup of any
 * radius can ever produce a row. That is not a lookup that failed, it is a
 * question the overlay was never asked — the fold is scoped to a selection and
 * the overlay reports on the document.
 *
 * So a missing row withholds the label, the sentence and the jump; it should
 * withhold only the row. The offer is made either way, and a `point` target
 * frames the place on the canvas. A location with no row still beats no
 * location.
 *
 * Widening `SAME_VERTEX` was the other candidate and the measurement rules it
 * out: **zero** of the 5,100 landed in the band the epsilon's narrowing removed,
 * and where a row exists at all but misses, the closest miss anywhere is 14.3
 * paper units — a different vertex, not a rounding difference. See
 * `visibleEntries.ts`.
 *
 * # When the row does not back the sentence up
 *
 * The two are measured on different things and can therefore say different
 * things about one vertex. `selected_folding_segments` drops every undecided
 * crease before the folder builds its fan, so a refusal reading "the creases at
 * one vertex do not close up" can land on a row reading "set this crease to
 * −70.53° and this vertex closes" — the document's own answer, with the crease
 * the folder threw away put back. Letting a paper edge be unassigned makes that
 * pairing *more* likely, not less: a rim vertex moves off
 * `Unknowable::PaperEdge`, the one verdict that emits no row at all, onto
 * `TooManyUnknowns`, which emits one apiece.
 *
 * The offer is **not withheld** for it. Withholding trades this defect for the
 * one that started the whole thread — a dialog that names no vertex — and the
 * row is the better-measured of the two answers anyway, so the user should go
 * and read it. What changes is that the offer stops implying the row will agree:
 * it hands over that row's own sentence up front, so the disagreement is read
 * before the click rather than discovered after it.
 *
 * The test is whether the row makes the refusal's **kind** of claim, not whether
 * it uses its words: two different errors at one vertex are more detail, not a
 * contradiction, and a user who came to fix a broken vertex is not ambushed by a
 * second thing broken there. A row that reports no problem where the refusal
 * says there is one — or the reverse — is the contradiction, and it is exactly
 * `cpDiagnosticClass(entry) === 'error'` against {@link Fold3dRefusalClaim}.
 *
 * The disagreement is a **prefix** to the action's own sentence, never a
 * replacement for it. See {@link Fold3dRefusalLocate}.
 */
export function fold3dRefusalNotice(
  t: TFunction,
  refusal: OristudioCpFold3dRefusal,
  entries: readonly OristudioCpDiagnosticEntry[]
): Fold3dRefusalNotice {
  const message = fold3dRefusalMessage(t, refusal);
  const place = fold3dRefusalPlace(refusal);
  // Seven of the eleven refusals describe the pattern as a whole, so there is no
  // place to jump to and none is invented.
  if (!place) return { message, locate: null };
  // Literal keys so the i18n extractor can see them (see apps/web/CLAUDE.md).
  const label =
    place.subject === 'edge'
      ? t('dialogs:fold3dRefused.showEdge', 'Show me the edge')
      : t('dialogs:fold3dRefused.showVertex', 'Show me the vertex');

  const entry = cpDiagnosticEntryAt(entries, place.point);
  if (!entry) {
    return {
      message,
      locate: {
        target: { kind: 'point', point: place.point },
        label,
        // Says what this action does and, in the same breath, what will not be
        // waiting there — because on a clean document the answer to "show me
        // the vertex" is a bare piece of paper, and a user who expected a
        // marker would read that as the jump having failed.
        description: t(
          'dialogs:fold3dRefused.showPointDescription',
          'Zooms to it on the crease pattern. The foldability check lists no issue there.'
        ),
      },
    };
  }

  const rowStatesAProblem = cpDiagnosticClass(entry) === 'error';
  const agrees = rowStatesAProblem === (place.claim === 'violation');
  const action = t(
    'dialogs:fold3dRefused.showDescription',
    'Zooms to it on the crease pattern and turns on the foldability issues.'
  );
  const disagreement = agrees
    ? null
    : t(
        'dialogs:fold3dRefused.showDisagreement',
        'The foldability check reads it differently: {{finding}}.',
        // The row's sentence as the HUD words it, through the same function the
        // list renders with, so the dialog cannot quote it one way and the row
        // show it another.
        { finding: cpDiagnosticEntryMessage(t, entry) }
      );
  return {
    message,
    locate: {
      target: { kind: 'entry', entryId: entry.id },
      label,
      description: disagreement ? `${disagreement} ${action}` : action,
    },
  };
}
