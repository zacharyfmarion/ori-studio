/**
 * Steps pulled from a Fold sequence into the Diagram (plan D17), as the
 * References browser pulls a plan's cards (D20): the shown sequence's active
 * path as cards, and what each adds.
 *
 * - **A fold** becomes a step showing the state before it, folded, its line
 *   and arrow as the step's marks, its kind as the step's words
 *   (`foldDiagramSentence`) — as a References card shows its step.
 * - **A turn or a rotation** becomes a turn between steps (D22), as a
 *   References turn-over card does; so does a 3D turn that is one of them.
 *   Any other 3D turn becomes a step that pictures the model it leaves, in
 *   the turn's words (`foldTurnTarget`).
 * - **Finished**, after the last fold, is the state the path ends at, with no
 *   words of Fold's: as References' Finished card ends a plan.
 *
 * Every picture is captured from the Fold session's replay
 * (`captureFoldStep`), a card's as the step it adds is
 * (`foldPullPreviews.ts`); nothing is folded here.
 *
 * React-free and store-free: the session is injected.
 */

import type { TFunction } from 'i18next';
import {
  isFoldTurnOp,
  isLockedStep,
  type FoldSequenceDocument,
} from '../../fold/document/foldSequenceDocument';
import { foldedLineOf } from '../../fold/engine/foldEngineCompoundWire';
import { foldCardHandleKey } from '../../fold/sequence/foldCardPictureSource';
import { foldNodeSentenceStep } from '../../fold/sequence/foldSentenceStep';
import type { FoldSequenceView } from '../../fold/sequence/useFoldSequenceView';
import type { FoldSession } from '../../fold/session/foldSession';
import type { TurnKind } from '../../lib/steps/turn';
import { turnName } from '../../lib/steps/turnWords';
import { spreadFailedPicture } from '../capture/captureFolded';
import {
  randomDiagramId,
  spreadFailedOf,
  spreadFailedRender,
  type DiagramCpRender,
  type DiagramFoldMoment,
  type DiagramIdFactory,
  type DiagramStyle,
  type SentDiagramEntry,
  type SentFoldStep,
} from '../document/diagramDocument';
import { storedFoldStepSource } from '../document/diagramFile';
import type { PullCard } from '../references/referencesBrowserSelection';
import { diagramFoldConstruction } from './foldCreaseConstruction';
import {
  diagramCreaseWords,
  foldDiagramMergedSentence,
  foldDiagramSentence,
} from './foldDiagramSentence';
import type { FoldJoinOffer, FoldMergeKind } from './foldMergeLayout';
import { captureFoldStep, foldShownSpread, type FoldStepCaptureResult } from './foldStepCapture';
import type { FoldMergedRun } from './foldStepMerge';
import { foldTurnTarget, picturesItsTurn } from './foldTurnTarget';

/**
 * What pulling a Fold card adds: a step at a moment — or a run of steps drawn
 * as one, from `step` through `through`, before the first folds
 * (`foldStepMerge.ts`, `foldPrecreaseMerge.ts`) — or a turn between steps.
 */
export type FoldPullTarget =
  | {
      readonly kind: 'step';
      readonly step: string;
      readonly through?: string;
      readonly moment: DiagramFoldMoment;
    }
  | { readonly kind: 'turn'; readonly turn: TurnKind };

/** A step target: a step at a moment, or a run of steps drawn as one. */
export type FoldPullStepTarget = Extract<FoldPullTarget, { kind: 'step' }>;

/**
 * What a Fold browser card's picture is captured from (`foldPullPreviews.ts`):
 * the step the card adds — a turn's card, the state after the turn — in the
 * render a pull gives it ({@link foldPullRender}).
 */
export interface FoldPullPreviewRequest {
  readonly sequence: string;
  readonly target: FoldPullStepTarget;
  readonly render: Extract<DiagramCpRender, { mode: 'folded-flat' }>;
  /**
   * What names the picture whatever the engine's handles: the sequence, the
   * target, the path to the state it is drawn from (`fh1`, which names every
   * fold before it: a run's last step's names the run) and the render.
   */
  readonly key: string;
}

/**
 * A Fold browser card's picture: once its state has landed, the step it
 * adds, captured as the pull captures it — with its fold's line and arrow,
 * spread as the step will be; `pending` while the replay has still to land
 * it; `none` when nothing will — the step broke, is a newer build's, or the
 * replay stopped short.
 */
export type FoldBrowserPicture =
  | { readonly status: 'landed'; readonly preview: FoldPullPreviewRequest }
  | { readonly status: 'pending' }
  | { readonly status: 'none' };

/** A card of the Fold browser: a step of the active path, a run of them merged, a turn, or Finished. */
export interface FoldBrowserCard extends PullCard<FoldPullTarget> {
  /** The step's number on the path, as Fold numbers it — a merged run's first; null for a turn or Finished. */
  readonly number: number | null;
  /** What it shows of the path: its step's id, a merged run's every step, Finished's own mark — what a selection follows when cards merge or part. */
  readonly ids: readonly string[];
  /** A merged run's last step's number; absent for one step. */
  readonly through?: number;
  /** A merged run: how it is one step, and how many steps it draws. */
  readonly merged?: { readonly kind: FoldMergeKind; readonly count: number };
  /** The offer to join this card with the next one, where they would be one step. */
  readonly join?: FoldJoinOffer;
  /** The step's words, or the turn's. */
  readonly sentence: string;
  readonly picture: FoldBrowserPicture;
}

const PICTURE_PENDING: FoldBrowserPicture = Object.freeze({ status: 'pending' });
const PICTURE_NONE: FoldBrowserPicture = Object.freeze({ status: 'none' });

/**
 * A card's picture: the step `target` adds, once `entry` — the step whose
 * landing it waits for, a run's last — has landed; else whether it is still
 * to come.
 */
function entryPicture(
  document: FoldSequenceDocument,
  entry: FoldSequenceView['entries'][number],
  target: FoldPullStepTarget,
  replayFailed: boolean
): FoldBrowserPicture {
  const { state, path, fingerprint } = entry.session;
  if (!state) return entry.status === 'pending' && !replayFailed ? PICTURE_PENDING : PICTURE_NONE;
  const render = foldPullRender(document, document.id, target);
  const named = path ?? fingerprint ?? foldCardHandleKey(state);
  const key = [
    document.id,
    target.step,
    target.through ?? '',
    target.moment,
    named,
    JSON.stringify(render),
  ].join('|');
  return { status: 'landed', preview: { sequence: document.id, target, render, key } };
}

/** How a pulled Fold step is shown: folded, as Fold shows it, from the front at no turn. */
export const FOLD_PULL_RENDER: Extract<DiagramCpRender, { mode: 'folded-flat' }> = {
  mode: 'folded-flat',
  side: 'front',
  rotationDeg: 0,
  foldCase: 1,
};

/**
 * How a pulled Fold step is shown: folded, its layers spread as Fold spreads
 * the state it shows, else at the Diagram's default spread
 * (`foldShownSpread`). A 3D state is drawn in 3D at its default view, spread
 * by the same share (`foldStepRenderFor`): the capture turns this into its
 * `folded-3d` render.
 */
export function foldPullRender(
  document: FoldSequenceDocument | null,
  sequence: string,
  target: Pick<FoldPullStepTarget, 'step' | 'moment'>
): Extract<DiagramCpRender, { mode: 'folded-flat' }> {
  return { ...FOLD_PULL_RENDER, spread: foldShownSpread(document, sequence, target) };
}

const NO_OFFERS: ReadonlyMap<string, FoldJoinOffer> = new Map();

/** The state a step leaves, as a step target. */
const afterStep = (step: string): FoldPullStepTarget => ({ kind: 'step', step, moment: 'after' });

/** Whether a path entry's state has landed, so a capture can be drawn from it. */
function landed(entry: FoldSequenceView['entries'][number]): boolean {
  return entry.session.state !== null && (entry.status === 'ok' || entry.status === 'changed');
}

/**
 * The cards of the sequence's active path, in order: every step after the
 * sheet, a turn as a turn card (`foldTurnTarget`), and Finished after the
 * last when the path folds at all — unless it ends in a 3D turn whose card
 * pictures the state it ends at already. A step that has not landed — still
 * replaying, broken, a newer build's — is listed, and cannot be added; its
 * picture says which (`FoldBrowserPicture`). `failed` is the replay's having
 * stopped short: a step still pending then will not land.
 *
 * Each card's picture is the step it adds; a turn's, the state the turn
 * leaves, which only a 3D turn with no 2D symbol adds a step for.
 *
 * Each of `merges` — precreases and their Repeat, or steps that mirror or
 * turn each other (`foldStepMerge.ts`) — is one card, the step it becomes:
 * numbered from its first step to its last, every step's line on the
 * picture, its sentence the merged step's, pictured and added once every
 * step of it has landed. A run that no longer matches the path is drawn step
 * by step. `offers` names, by the last step of a card, the offer to join it
 * with the next (`foldMergeLayout`).
 */
export function foldBrowserCards(
  t: TFunction,
  {
    document,
    entries,
    words,
    frames,
    failed,
  }: Pick<FoldSequenceView, 'document' | 'entries' | 'words' | 'frames' | 'failed'>,
  merges: readonly FoldMergedRun[] = [],
  offers: ReadonlyMap<string, FoldJoinOffer> = NO_OFFERS
): FoldBrowserCard[] {
  const cards: FoldBrowserCard[] = [];
  const mergeAt = new Map(merges.map((merge) => [merge.steps[0], merge]));
  // The words each card's step will take: the Diagram's (`foldDiagramSentence`), not the strip's lettered ones.
  const wordsAt = (index: number) => {
    const entry = entries[index]!;
    const parent = frames[index - 1] ?? null,
      child = frames[index] ?? null;
    if (entry.node) {
      // Constructed only between flat states (`diagramFoldConstruction`), so its letter is read off the parent's frame.
      const constructed = diagramFoldConstruction(document.steps, entry.node, parent, child);
      if (constructed !== entry.node) {
        return foldNodeSentenceStep(constructed, {
          parent,
          child,
          report: foldedLineOf(entry.session),
          spatial: entry.session.spatial ?? null,
        });
      }
    }
    return diagramCreaseWords(words[index] ?? { op: 'unknown' }, parent, child);
  };
  const joinAfter = (id: string) => {
    const join = offers.get(id);
    return join ? { join } : {};
  };
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]!;
    const node = entry.node;
    if (!node || entry.id === null) continue;
    const merge = mergeAt.get(entry.id);
    const run = merge ? entries.slice(index, index + merge.steps.length) : [];
    if (
      merge &&
      run.length === merge.steps.length &&
      run.every((step, k) => step.id === merge.steps[k])
    ) {
      const last = run.at(-1)!;
      const target: FoldPullStepTarget = {
        kind: 'step',
        step: entry.id,
        through: last.id!,
        moment: 'before',
      };
      // A Repeat run's words are its steps' but the Repeat, for both sides; a merged run's, its first step's, for every place.
      const said =
        merge.kind === 'repeat'
          ? foldDiagramMergedSentence(
              t,
              run.slice(0, -1).map((_, k) => wordsAt(index + k))
            )
          : foldDiagramMergedSentence(t, [wordsAt(index)], run.length);
      cards.push({
        index: cards.length,
        kind: 'fold',
        number: entry.number,
        ids: merge.steps,
        ...(last.number !== null ? { through: last.number } : {}),
        merged: { kind: merge.kind, count: run.length },
        ...joinAfter(last.id!),
        sentence: said,
        picture: entryPicture(document, last, target, failed),
        step: run.every(landed) ? target : null,
      });
      index += run.length - 1;
      continue;
    }
    if (entry.kind === 'turn' && !isLockedStep(node) && isFoldTurnOp(node.op)) {
      const target = foldTurnTarget(entry.id, node.op);
      cards.push({
        index: cards.length,
        kind: 'turn-over',
        number: null,
        ids: [entry.id],
        // A 2D turn says its name; a 3D turn drawn as its picture, its words (L19).
        sentence:
          target.kind === 'turn'
            ? turnName(target.turn, t)
            : foldDiagramSentence(t, wordsAt(index)),
        picture: entryPicture(document, entry, afterStep(entry.id), failed),
        step: landed(entry) ? target : null,
      });
      continue;
    }
    const target: FoldPullStepTarget = { kind: 'step', step: entry.id, moment: 'before' };
    cards.push({
      index: cards.length,
      kind: 'fold',
      number: entry.number,
      ids: [entry.id],
      ...joinAfter(entry.id),
      sentence: foldDiagramSentence(t, wordsAt(index)),
      picture: entryPicture(document, entry, target, failed),
      step: landed(entry) ? target : null,
    });
  }
  const tip = entries.at(-1);
  // A path that ends in a 3D turn drawn as its picture ends on that picture already.
  if (
    tip &&
    tip.id !== null &&
    !picturesItsTurn(tip.node) &&
    entries.some((entry) => entry.kind === 'fold')
  ) {
    const target = afterStep(tip.id);
    cards.push({
      index: cards.length,
      kind: 'done',
      number: null,
      ids: [`${tip.id}:finished`],
      sentence: t('panels:diagram.fold.finishedSentence', 'The model as the steps leave it.'),
      picture: entryPicture(document, tip, target, failed),
      step: landed(tip) ? target : null,
    });
  }
  return cards;
}

/** What a pull of Fold targets came to: the entries to add, and how many steps could not be captured. */
export interface FoldPulled {
  sent: SentDiagramEntry[];
  /** Steps that could not be captured (gone, no longer folding, the engine stopped), left out. */
  failed: number;
  /**
   * Steps spread by Default added unspread, their spread kept to say so: their
   * layers could not be spread, or the spread picture was too detailed to keep
   * as a drawing ({@link captureFoldTarget}).
   */
  spreadFailed: number;
  /**
   * The targets left out because their paper stands up out of flat where the
   * Diagram cannot picture it — a run of steps drawn as one through a 3D state
   * (`foldRunCapture.ts`) — in order; counted among `failed` too. A notice
   * names their steps, each run from its first to its last.
   */
  placed: FoldPullStepTarget[];
}

/**
 * Capture a step target as a pull adds it, in `render`. A Default spread its
 * layers can't take is drawn unspread, its spread kept and the picture marked
 * so (`captureFoldStep`).
 *
 * So is a Default spread whose picture is too detailed to keep as a drawing,
 * which a pull has no bitmap for: it is captured again unspread, and the step
 * is added rather than left out. Every pulled step is spread
 * (`foldPullRender`), and a dense step came in unspread before that. A step
 * too detailed unspread as well is left out, as before.
 *
 * The browser's cards are captured here too (`foldPullPreviews.ts`), so a
 * card shows the step Add makes.
 */
export async function captureFoldTarget(
  session: FoldSession,
  sequence: string,
  target: FoldPullStepTarget,
  render: Extract<DiagramCpRender, { mode: 'folded-flat' }>,
  options: { t: TFunction; newId?: DiagramIdFactory; style?: DiagramStyle }
): Promise<FoldStepCaptureResult> {
  const { through } = target;
  const request = {
    sequence,
    step: target.step,
    ...(through !== undefined ? { through } : {}),
    moment: target.moment,
  };
  const result = await captureFoldStep(session, { ...request, render }, options);
  if (
    render.spread?.kind !== 'connected' ||
    result.status !== 'captured' ||
    result.captured.kind !== 'over-budget'
  )
    return result;
  // A 3D state drawn in 3D has no flat spread to drop: one too detailed is left out, as one unspread is.
  if (result.source.render.mode !== 'folded-flat') return result;
  const { spread: _spread, presentation: _presentation, ...unspread } = render;
  const drawn = await captureFoldStep(session, { ...request, render: unspread }, options);
  if (
    drawn.status !== 'captured' ||
    drawn.captured.kind !== 'picture' ||
    drawn.captured.picture.kind !== 'scene'
  )
    return result;
  // Kept as a step whose layers its Default spread can't take is (`captureFoldStep`).
  const source = storedFoldStepSource({ ...drawn.source, render: spreadFailedRender(render) });
  if (!source) throw new Error('The capture made a link the file cannot read');
  return { ...drawn, source, captured: spreadFailedPicture(drawn.captured) };
}

/** A captured Fold step as a pull sends it: its picture, its marks lifted, its words. Null for one with no stored drawing. */
export function sentFoldStep(result: FoldStepCaptureResult): SentFoldStep | null {
  if (
    result.status !== 'captured' ||
    result.captured.kind !== 'picture' ||
    result.captured.picture.kind !== 'scene'
  )
    return null;
  const picture = result.captured.picture;
  return {
    source: result.source,
    picture,
    lifted: { picture, annotations: result.marks },
    text: result.source.sentence ?? '',
  };
}

/**
 * What pulling `targets` adds, in order: each step captured from the
 * session's replay folded, as Fold shows it, spread as Fold spreads it or
 * else at the default ({@link foldPullRender}) — its marks lifted, its words
 * the Diagram's — and each turn as a turn. A step whose capture fails is left
 * out and counted; so is one too detailed to keep as a drawing even unspread,
 * which a pull has no bitmap for. One whose layers could not be spread, or
 * whose spread picture is too detailed, is added unspread, its spread kept,
 * and counted ({@link captureFoldTarget}). A 3D state is drawn in 3D, in
 * `style`'s light; one the Diagram cannot picture is left out and named
 * (`placed`).
 */
export async function pullFoldTargets(
  session: FoldSession,
  sequence: string,
  targets: readonly FoldPullTarget[],
  {
    t,
    newId = randomDiagramId,
    style,
  }: { t: TFunction; newId?: DiagramIdFactory; style?: DiagramStyle }
): Promise<FoldPulled> {
  const sent: SentDiagramEntry[] = [];
  let failed = 0;
  let spreadFailed = 0;
  const placed: FoldPullStepTarget[] = [];
  // Held across every capture, so the engine is not started and stopped once a step.
  const release = session.retain();
  try {
    for (const target of targets) {
      if (target.kind === 'turn') {
        sent.push(target.turn);
        continue;
      }
      const render = foldPullRender(session.store.getState().sequence, sequence, target);
      const result = await captureFoldTarget(session, sequence, target, render, {
        t,
        newId,
        ...(style ? { style } : {}),
      });
      const step = sentFoldStep(result);
      if (!step) {
        failed += 1;
        if (result.status === 'unknown' && result.why === 'placed') placed.push(target);
        continue;
      }
      if (spreadFailedOf(step.picture)) spreadFailed += 1;
      sent.push(step);
    }
  } finally {
    release();
  }
  return { sent, failed, spreadFailed, placed };
}
