/**
 * The cards between two steps of a diagram (`implementation-plans/
 * diagram-copy-step-view.md`): the turn and rotate symbols a reader follows
 * from one step to the other, for a pose carried between them.
 *
 * CONTRACT STUB: the signatures and the doc comments are the contract the
 * Copy view from build codes against; the bodies are built in its core lane.
 *
 * Pure: no React, no store.
 */
import type { TurnKind } from '../../lib/steps/turn';
import type { DiagramDocument } from '../document/diagramDocument';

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
  void document;
  void fromStepId;
  void toStepId;
  throw new Error('cardsBetween: contract stub, built in the core lane');
}
