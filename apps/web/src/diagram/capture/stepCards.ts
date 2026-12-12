/**
 * The cards between two steps of a diagram (`implementation-plans/
 * diagram-copy-step-view.md`): the turn and rotate symbols a reader follows
 * from one step to the other, for a pose carried between them.
 *
 * Pure: no React, no store.
 */
import { withTurnDirection, type TurnKind } from '../../lib/steps/turn';
import {
  isTurn,
  stepById,
  stepIndex,
  type DiagramDocument,
  type DiagramTurn,
} from '../document/diagramDocument';

/** The card a turn entry is, without its id; null for a newer build's, which this build cannot turn by. */
export function cardOf(turn: DiagramTurn): TurnKind | null {
  if (turn.unknown) return null;
  return turn.kind === 'turn-over'
    ? { kind: 'turn-over', axis: turn.axis }
    : { kind: 'rotate', rotate: turn.rotate };
}

/**
 * Cards undone: the ones that take the model back from where `cards` left
 * it to where they found it — in reverse, each rotation the other way, each
 * turn-over its own undoing.
 */
export function undoneCards(cards: readonly TurnKind[]): TurnKind[] {
  return [...cards].reverse().map((card): TurnKind =>
    card.kind === 'turn-over'
      ? card
      : {
          kind: 'rotate',
          rotate: withTurnDirection(card.rotate, card.rotate.direction === 'cw' ? 'ccw' : 'cw'),
        }
  );
}

/**
 * The cards from the step `fromStepId` to the step `toStepId`, in the order
 * a reader meets them going from the one to the other: the symbols between
 * them in diagram order when the source comes first, and undone when it comes
 * after — reversed, each rotation the other way, each turn-over its own undoing.
 * Steps in between are passed over. `'unknown-turn'` when a newer build's
 * card lies between; `'missing'` when either step is not in the diagram.
 */
export function cardsBetween(
  document: DiagramDocument,
  fromStepId: string,
  toStepId: string
): readonly TurnKind[] | 'unknown-turn' | 'missing' {
  if (!stepById(document, fromStepId) || !stepById(document, toStepId)) return 'missing';
  const from = stepIndex(document, fromStepId);
  const to = stepIndex(document, toStepId);
  const cards: TurnKind[] = [];
  for (let at = Math.min(from, to) + 1; at < Math.max(from, to); at += 1) {
    const entry = document.steps[at];
    if (!isTurn(entry)) continue;
    const card = cardOf(entry);
    if (!card) return 'unknown-turn';
    cards.push(card);
  }
  return from <= to ? cards : undoneCards(cards);
}
