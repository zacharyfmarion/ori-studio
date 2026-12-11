/**
 * What an insert's words call the step it puts in
 * (`implementation-plans/fold-insert-step.md`, D8): "this crease" for a
 * precrease, "these creases" for a Repeat of precreases, "this fold" for a
 * fold of any family, and "this step" for anything else — a turn, an Unfold
 * to step, an Import CP, an order, a Collapse, an unfold, a Repeat of other
 * steps. The review, a failed insert and the Step pane say it alike.
 *
 * Pure.
 */
import type { FoldOpKind } from '../document/foldSequenceDocument';

export type FoldInsertSubject = 'crease' | 'creases' | 'fold' | 'step';

/** The kinds that fold paper along a line or about a vertex: each is "this fold". */
const FOLDS: ReadonlySet<FoldOpKind> = new Set<FoldOpKind>([
  'valley',
  'mountain',
  'pleat',
  'refold',
  'inside-reverse',
  'outside-reverse',
  'crimp',
  'tuck',
  'squash',
  'petal',
  'rabbit-ear',
  'swivel',
  'open-sink',
  'closed-sink',
  'unsink',
]);

/** A step as far as its subject reads it: its kind, and a Repeat's entries when they are known. */
export interface FoldInsertSubjectOp {
  readonly kind: FoldOpKind;
  readonly steps?: readonly { readonly op: { readonly kind: FoldOpKind } }[];
}

export function foldInsertSubject(op: FoldInsertSubjectOp): FoldInsertSubject {
  if (op.kind === 'precrease') return 'crease';
  if (op.kind === 'repeat') {
    const entries = op.steps ?? [];
    return entries.length > 0 && entries.every((entry) => entry.op.kind === 'precrease')
      ? 'creases'
      : 'step';
  }
  return FOLDS.has(op.kind) ? 'fold' : 'step';
}
