/**
 * The step strip's cards (plan D14, shot-0's top): the flat sheet, every step
 * of the active path, and the step a tool is folding — each a picture of its
 * state, a number or a badge, its sentence, and its branches.
 *
 * - **Pictures** are the state each step lands at, painted as the folded
 *   pane paints it (`useFoldCardPicture`); a step with no state yet, or none
 *   at all, has none.
 * - **Standing** is a card state and a word: broken, changed, locked, or
 *   still folding; the step being folded is a preview, a blocked one when the
 *   engine refused it, and a new branch when it folds from a step that is not
 *   the tip and goes on a branch of its own.
 * - **The active card** is the step on screen — or the step being folded,
 *   which is drawn after it and whose sentence the caption then reads, tagged
 *   with where it goes: "Next", "Insert", "New branch".
 * - **The path's later steps** read as committing the step being folded
 *   would leave them: numbered on by one past an insert, their sentences
 *   too; receded (`dimmed`) under a new branch, which leaves them where they
 *   are. While an insert folds them again, each stands as its refold says
 *   ({@link foldRefoldedStatus}): still folding until it has, then changed,
 *   broken, or as it will once the insert is written.
 *
 * Pure: words in, cards out.
 */
import type { TFunction } from 'i18next';
import type {
  StepFilmstripCard,
  StepFilmstripCardState,
} from '../../components/steps/StepFilmstrip';
import type { FoldRebaseNode, FoldRebaseOutcome } from '../document/foldRebase';
import type { FoldStepStatus } from '../document/foldReplay';
import {
  foldStepLandsAtTurnView,
  type FoldPaper,
  type FoldSequenceDocument,
} from '../document/foldSequenceDocument';
import { foldStepSpread } from '../document/foldStepSpread';
import type { FoldEngineStateHandle } from '../engine/foldEnginePort';
import {
  foldNextStepNumber,
  foldNumberAfterInsert,
  type FoldCommitPlacement,
} from '../insert/foldInsertPlacement';
import { foldStepSentence, isTurnSentence, type FoldSentenceStep } from '../stepSentence';
import { operationBadge } from '../stepWords';
import type { FoldEntryStatus, FoldPathEntry } from './foldSequencePath';
import {
  pendingBadge,
  pendingTag,
  sheetBadge,
  sheetSentence,
  statusBadge,
} from './foldSequenceWords';
import { foldCardPictureSource, type FoldCardPictureSource } from './foldCardPictureSource';

/** A card, and what it is a card of. */
export interface FoldStripCard extends StepFilmstripCard {
  /** Part of the source range being repeated, independently of the cursor. */
  repeatSource?: boolean;
  /** The path entry it shows, by index; null for the step being folded. */
  entry: number | null;
  /** The state its picture is of; null for none. */
  picture: FoldCardPictureSource | null;
}

/** The step a tool is folding, as the strip draws it. */
export interface FoldStripPending {
  /** The engine refused it: there is nothing to commit. */
  refused: boolean;
  words: FoldSentenceStep;
  picture: FoldCardPictureSource | null;
  /**
   * Where committing it puts it (`foldCommitPlacement`): after the path's tip,
   * in before the next step, or on a new branch. Null for a step rebuilt in
   * place, which starts nothing.
   */
  placement: FoldCommitPlacement | null;
}

export interface FoldStripInput {
  paper: FoldPaper;
  entries: readonly FoldPathEntry[];
  /** Each entry's words, by index; the sheet's is unused. */
  words: readonly FoldSentenceStep[];
  /** Each entry's picture, by index. */
  pictures: readonly (FoldCardPictureSource | null)[];
  /** The step on screen, by entry index. */
  cursor: number;
  pending: FoldStripPending | null;
  /**
   * While an insert is under way: what its refold has said so far of the
   * steps it folds again, by id. The path's steps after the one on screen
   * stand as it says ({@link foldRefoldedStatus}); null or absent while no
   * insert runs.
   */
  refolded?: ReadonlyMap<string, FoldRefoldedNode> | null;
}

/** What an insert's refold says of a step it folded again: how it came out, and what the written sequence's replay will say of it. */
export interface FoldRefoldedNode {
  readonly outcome: FoldRebaseOutcome;
  readonly replay: { readonly status: FoldStepStatus };
}

/**
 * A later step's standing while an insert folds it again: still folding
 * until the refold reaches it; changed where it lands otherwise, broken
 * where it no longer folds, broken above where it folds from a step that
 * broke; else as the written sequence's replay will say of it — a step that
 * lands with nothing to judge it by included.
 */
export function foldRefoldedStatus(node: FoldRefoldedNode | undefined): FoldEntryStatus {
  if (!node) return 'pending';
  switch (node.outcome) {
    case 'differs':
      return 'changed';
    case 'broken':
      return 'broken';
    case 'inherited':
      return 'brokenAbove';
    case 'same':
    case 'unchecked':
      return node.replay.status;
  }
}

/**
 * Each entry's picture, by index: the state it landed at, kept by its
 * fingerprint across replays, with the layer spread the folded pane shows it
 * with, and at the turn view where a 3D turn landed it (L28). While an insert
 * folds the path's later steps again (`refolded`), each is shown as its
 * refold landed it — none until the refold reaches it, nor where it broke.
 */
export function foldStripPictures(
  document: FoldSequenceDocument,
  entries: readonly FoldPathEntry[],
  cursor: number,
  refolded: ReadonlyMap<string, FoldRebaseNode<FoldEngineStateHandle>> | null
): (FoldCardPictureSource | null)[] {
  return entries.map((entry, index) => {
    const spread = foldStepSpread(document, entry.id);
    const atTurnView = foldStepLandsAtTurnView(entry.node);
    if (refolded && index > cursor) {
      const node = entry.id === null ? undefined : refolded.get(entry.id);
      if (!node) return null;
      return foldCardPictureSource(node.replay.state, node.replay.fingerprint, spread, atTurnView);
    }
    return foldCardPictureSource(
      entry.session.state,
      entry.session.fingerprint,
      spread,
      atTurnView
    );
  });
}

/** The card state for an entry's standing; none for a step that stands as it should. */
function cardState(status: FoldEntryStatus, imported: boolean): StepFilmstripCardState | undefined {
  switch (status) {
    case 'broken':
    case 'brokenAbove':
      return 'blocked';
    case 'changed':
      return 'changed';
    case 'locked':
      return 'locked';
    case 'pending':
      return 'pending';
    case 'ok':
      return imported ? 'imported' : undefined;
  }
}

export function foldStripCards(
  t: TFunction,
  { paper, entries, words, pictures, cursor, pending, refolded = null }: FoldStripInput
): { cards: FoldStripCard[]; active: number } {
  const cards: FoldStripCard[] = entries.map((entry, index): FoldStripCard => {
    const picture = pictures[index] ?? null;
    const ways = entry.branches
      ? { count: entry.branches.ids.length, index: entry.branches.index }
      : null;
    if (entry.kind === 'sheet') {
      return {
        key: entry.key,
        kind: 'fold',
        number: 0,
        badge: sheetBadge(t),
        sentence: sheetSentence(t, paper),
        ways: null,
        state: entry.status === 'ok' ? undefined : cardState(entry.status, false),
        entry: index,
        picture,
      };
    }
    const stepWords = words[index] ?? { op: 'unknown' as const };
    // A step an insert is folding again stands as its refold says.
    const status =
      refolded && index > cursor && entry.id !== null
        ? foldRefoldedStatus(refolded.get(entry.id))
        : entry.status;
    return {
      key: entry.key,
      kind: entry.kind === 'turn' ? 'turn-over' : 'fold',
      number: entry.number,
      badge: statusBadge(t, status) ?? operationBadge(t, stepWords),
      sentence: foldStepSentence(t, stepWords),
      ways,
      state: cardState(status, stepWords.op === 'cp-jump'),
      entry: index,
      picture,
    };
  });
  if (!pending) return { cards, active: Math.min(cursor, cards.length - 1) };

  // Drawn straight after the step it folds from, which a branch or an insert
  // makes a step in the middle of the path.
  const from = entries[cursor];
  const turn = isTurnSentence(pending.words);
  const next = foldNextStepNumber(entries, cursor);
  // A refused step goes nowhere: the path after it stays as it is.
  const placement = pending.refused ? null : pending.placement;
  for (let index = cursor + 1; index < cards.length; index += 1) {
    const card = cards[index];
    if (!card) continue;
    if (placement === 'branch') cards[index] = { ...card, dimmed: true };
    // An insert that takes a number moves every later one on, and the sentences that name them,
    // as its review numbers them.
    else if (placement === 'insert' && !turn)
      cards[index] = {
        ...card,
        number: foldNumberAfterInsert(entries, cursor, index),
        sentence: foldStepSentence(t, numberedOn(words[index] ?? { op: 'unknown' }, next)),
      };
  }
  cards.splice(cursor + 1, 0, {
    key: `pending:${from?.key ?? ''}`,
    kind: turn ? 'turn-over' : 'fold',
    number: turn ? null : next,
    badge: pendingBadge(t, pending.refused),
    sentence: foldStepSentence(t, pending.words),
    ways: null,
    state: pending.refused ? 'blocked' : placement === 'branch' ? 'new-branch' : 'preview',
    // What it will be once committed; a refused one will not be.
    ...(pending.refused ? {} : { tag: pendingTag(t, placement) }),
    entry: null,
    picture: pending.refused ? null : pending.picture,
  });
  return { cards, active: cursor + 1 };
}

/**
 * A later step's words once a step goes in as step `from`: every step number
 * from `from` on moves on by one. Only an Unfold's "to step n" and a Repeat's
 * range name other steps.
 */
function numberedOn(words: FoldSentenceStep, from: number): FoldSentenceStep {
  const on = (number: number) => (number >= from ? number + 1 : number);
  switch (words.op) {
    case 'unfold-to':
      return words.number === undefined ? words : { ...words, number: on(words.number) };
    case 'repeat': {
      if (!words.earlier) return words;
      const { first, last } = words.earlier;
      return {
        ...words,
        earlier: {
          first: first === null ? null : on(first),
          last: last === null ? null : on(last),
        },
      };
    }
    default:
      return words;
  }
}
