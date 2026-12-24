/**
 * Marks lifted from a References card (17d, §6 of
 * `implementation-plans/diagram-references-annotations.md`): a pulled step's
 * paper is its picture, and its folds, reference lines, rings, letters and
 * arrows are annotations, each tagged `untouched` as it arrived and `edited`
 * once the author changes it. The tag says the mark is the card's: Replace
 * from References and another way swap every tagged mark for the new card's,
 * and keep the author's own.
 *
 * A tag means something only on a step that shows a card: once its picture
 * stops being one (Remove Picture, a capture or an upload in its place) the
 * marks are released, and every one is the author's. Tagged marks are never
 * out of step with their picture — each arrives with the picture it was made
 * for, and every carry takes it along — so the "picture changed" notice
 * counts the author's marks alone, and only touching one of those puts them
 * in step again.
 *
 * On a step made from a crease pattern the tag has a second meaning: an
 * `untouched` mountain or valley line is one the app drew for the fold the
 * next step makes (`foldLines/`), and it goes with the picture as a card's
 * marks do. Changed, it is the author's, and `edited` says only where it came
 * from. When the pattern goes, so do the lines drawn for it.
 *
 * Pure, and a leaf: types only from the document, so the document, the
 * carries and the clipboard can all read it.
 */
import { sameAnnotation } from '../annotate/annotationModel';
import type {
  DiagramAnnotation,
  DiagramAnnotationKind,
  DiagramImportedMark,
  DiagramStep,
  KnownDiagramAnnotation,
} from './diagramDocument';

/** A mark the card brought: one this build reads, tagged. */
export type CardMark = KnownDiagramAnnotation & { imported: DiagramImportedMark };

/**
 * Whether a step shows its source's own picture, whose marks it can carry as
 * the source's: a References card, or a Fold step's state (fold-workspace
 * plan D17), whose fold's line and arrow arrive tagged as a card's do.
 */
export function showsCard(step: Pick<DiagramStep, 'source' | 'picture'>): boolean {
  if (step.source?.kind === 'fold-step') return step.picture !== null;
  return step.source?.kind === 'references-step' && step.picture?.kind === 'step-diagram';
}

/** Whether a mark carries the tag a mark lifted from a card does, whatever its step shows: one this build reads. */
export function isTagged(annotation: DiagramAnnotation): annotation is CardMark {
  return annotation.unknown === undefined && annotation.imported !== undefined;
}

/** Whether `annotation` is a mark the step's card brought (17d): tagged, on a step that shows a card. */
export function isCardMark(
  step: Pick<DiagramStep, 'source' | 'picture'>,
  annotation: DiagramAnnotation
): annotation is CardMark {
  return isTagged(annotation) && showsCard(step);
}

/** The kinds of line a fold is drawn with. */
export function isFoldKind(kind: DiagramAnnotationKind): kind is 'mountain-line' | 'valley-line' {
  return kind === 'mountain-line' || kind === 'valley-line';
}

/** Whether `annotation` is a fold line as the app drew it on the step (`foldLines/`), and its author has not changed it. */
export function isFoldLine(
  step: Pick<DiagramStep, 'source'>,
  annotation: DiagramAnnotation
): annotation is CardMark {
  return (
    step.source?.kind === 'cp' &&
    isTagged(annotation) &&
    annotation.imported === 'untouched' &&
    isFoldKind(annotation.kind)
  );
}

/** Whether `annotation` is made for the step's picture, and goes with it: one its card brought, or a fold line the app drew. */
export function isPictureMark(
  step: Pick<DiagramStep, 'source' | 'picture'>,
  annotation: DiagramAnnotation
): annotation is CardMark {
  return isCardMark(step, annotation) || isFoldLine(step, annotation);
}

/** The author's marks: every mark but those made for the step's picture, one this build cannot read among them. */
export function authorMarksOf(
  step: Pick<DiagramStep, 'source' | 'picture' | 'annotations'>
): DiagramAnnotation[] {
  return step.annotations.filter((annotation) => !isPictureMark(step, annotation));
}

const idOf = ({ id }: DiagramAnnotation) => id;

/**
 * Whether an edit, `before` to `after`, touched the author's marks: added,
 * changed, took away or reordered one. Changing only marks made for the
 * picture does not (17d), so it leaves a "picture changed" notice on the
 * author's own as it was — a fold line that becomes the author's by it among
 * them.
 */
export function authorMarksChanged(
  before: Pick<DiagramStep, 'source' | 'picture' | 'annotations'>,
  after: Pick<DiagramStep, 'source' | 'picture' | 'annotations'>
): boolean {
  const drawn = new Set(before.annotations.filter((mark) => isFoldLine(before, mark)).map(idOf));
  const was = authorMarksOf(before);
  const now = authorMarksOf(after).filter(({ id }) => !drawn.has(id));
  return (
    was.length !== now.length ||
    was.some((mark, index) => mark !== now[index] && !sameAnnotation(mark, now[index]))
  );
}

/** A mark with no tag: the author's, as one pasted where its card is not becomes. */
export function untagged(annotation: KnownDiagramAnnotation): KnownDiagramAnnotation {
  if (annotation.imported === undefined) return annotation;
  const { imported: _was, ...own } = annotation;
  return own;
}

/**
 * A step whose picture stopped being its card, `was` to `next` (Remove
 * Picture, a capture or an upload in its place): every mark released from it,
 * the author's now, and so under the "picture changed" notice.
 */
export function releaseCardMarks(was: DiagramStep, next: DiagramStep): DiagramStep {
  if (!showsCard(was) || !next.annotations.some(isTagged)) return next;
  return {
    ...next,
    annotations: next.annotations.map((annotation) =>
      isTagged(annotation) ? untagged(annotation) : annotation
    ),
  };
}

/**
 * A step whose crease pattern an edit took away, `was` to `next`: the fold
 * lines drawn for it go with it, and one its author changed is theirs alone.
 */
export function releaseFoldLines(was: DiagramStep, next: DiagramStep): DiagramStep {
  if (was.source?.kind !== 'cp' || next.source?.kind === 'cp') return next;
  const drawn = new Set(was.annotations.filter((mark) => isFoldLine(was, mark)).map(idOf));
  const changed = new Set(was.annotations.filter(isTagged).map(idOf));
  if (changed.size === 0) return next;
  return {
    ...next,
    annotations: next.annotations
      .filter(({ id }) => !drawn.has(id))
      .map((mark) => (isTagged(mark) && changed.has(mark.id) ? untagged(mark) : mark)),
  };
}

/**
 * Marks an edit returned, `after`, with their tags brought up to date against
 * what they were, `before` (17d): a mark the card brought untouched becomes
 * `edited` once it says anything else. Each is compared with its prior self
 * in the same normal form, `normal` (as the edit cleans it), so the cleaning
 * and a reach's clamp on an unrelated edit never count as edits. A mark the
 * edit did not change, a new one and one already edited keep their tags.
 */
export function withEditTags(
  before: readonly KnownDiagramAnnotation[],
  after: readonly KnownDiagramAnnotation[],
  normal: (annotation: KnownDiagramAnnotation) => KnownDiagramAnnotation
): KnownDiagramAnnotation[] {
  const untouched = new Map(
    before.filter((mark) => mark.imported === 'untouched').map((mark) => [mark.id, mark])
  );
  if (untouched.size === 0) return [...after];
  return after.map((mark) => {
    const prior = untouched.get(mark.id);
    if (
      !prior ||
      mark.imported !== 'untouched' ||
      sameAnnotation(untagged(normal(prior)), untagged(mark))
    )
      return mark;
    return { ...mark, imported: 'edited' };
  });
}

/** What an edit did to a mark the app made, by its kind: changed for the first time, or taken away. */
export interface CardMarkEdit {
  kind: DiagramAnnotationKind;
  annotation: KnownDiagramAnnotation;
  edit: 'changed' | 'deleted';
}

/** What an edit, `before` to `after`, did to the marks `made` says are the app's. */
function editsOf(
  before: DiagramStep,
  after: DiagramStep,
  made: (mark: DiagramAnnotation) => mark is CardMark
): CardMarkEdit[] {
  const now = new Map(after.annotations.map((annotation) => [annotation.id, annotation]));
  const edits: CardMarkEdit[] = [];
  for (const mark of before.annotations) {
    if (!made(mark)) continue;
    const next = now.get(mark.id);
    if (!next) edits.push({ kind: mark.kind, annotation: mark, edit: 'deleted' });
    else if (
      mark.imported === 'untouched' &&
      next.unknown === undefined &&
      next.imported === 'edited'
    ) {
      edits.push({ kind: mark.kind, annotation: mark, edit: 'changed' });
    }
  }
  return edits;
}

/**
 * The card's marks an edit of a step's marks touched (17d), `before` to
 * `after`: one tagged `untouched` that is `edited` now, and one taken away,
 * edited or not. What `diagram imported mark edited` counts.
 */
export function cardMarkEdits(before: DiagramStep, after: DiagramStep): CardMarkEdit[] {
  return showsCard(before) ? editsOf(before, after, isTagged) : [];
}

/**
 * The fold lines an edit of a step's marks touched, `before` to `after`: those
 * the app drew that are its author's now, and those deleted. What `diagram
 * fold lines edited` counts.
 */
export function foldLineEdits(before: DiagramStep, after: DiagramStep): CardMarkEdit[] {
  return editsOf(before, after, (mark): mark is CardMark => isFoldLine(before, mark));
}

/**
 * How many marks the card brought that the author had edited are gone,
 * `before` to `after`: what a Replace or another way swapped away, for the
 * toast that offers them back.
 */
export function editedCardMarksGone(before: DiagramStep, after: DiagramStep): number {
  if (!showsCard(before)) return 0;
  const kept = new Set(after.annotations.map((annotation) => annotation.id));
  return before.annotations.filter(
    (mark) => isCardMark(before, mark) && mark.imported === 'edited' && !kept.has(mark.id)
  ).length;
}
