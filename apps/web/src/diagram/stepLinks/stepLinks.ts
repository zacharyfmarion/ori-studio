/**
 * The linked step numbers of a diagram
 * (`implementation-plans/diagram-linked-step-numbers.md`): which of its texts
 * hold them, and the one rule that keeps them right, run as every edit lands
 * ({@link settleStepLinks}), so no verb can forget it.
 *
 * Links are kept on the document by the id of the text they are in, not on
 * the step or the mark that holds it: a build that does not know them carries
 * them and still edits the steps. Each entry keeps the text its links were
 * placed in, so one changed by an edit that says nothing of links is followed
 * as typing is.
 *
 * Pure: each returns the very document it was given where nothing changes.
 */
import {
  isKnownAnnotation,
  isLockedStep,
  isTurn,
  stepById,
  stepsOf,
  type DiagramDocument,
  type DiagramStep,
} from '../document/diagramDocument';
import type { StepOrderGesture } from '../document/orderGesture';
import {
  followed,
  hasBrokenLink,
  linkedAt,
  movedBetween,
  plainText,
  refitted,
  renumbered,
  reordered,
  sameLinkedText,
  type LinkedText,
} from './stepLinkText';

/** The diagram's steps, in order, by id: what a step's number is read from. */
export const stepOrder = (document: DiagramDocument): readonly string[] => {
  const steps = stepsOf(document);
  let order = orders.get(steps);
  if (!order) orders.set(steps, (order = steps.map(({ id }) => id)));
  return order;
};

const orders = new WeakMap<readonly DiagramStep[], readonly string[]>();

/** `text`, the words of the instruction or mark `id`, with the numbers linked in it. */
export function linkedTextOf(
  document: Pick<DiagramDocument, 'stepLinks'>,
  id: string,
  text: string
): LinkedText {
  const linked = linkedAt(document.stepLinks, id);
  return linked ? followed(linked, text) : plainText(text);
}

/** `document` with the text `id` linked as `linked` says; its words are set by the edit that makes this. */
export function withStepLinks(
  document: DiagramDocument,
  id: string,
  linked: LinkedText
): DiagramDocument {
  const was = linkedAt(document.stepLinks, id);
  if (was ? sameLinkedText(was, linked) : linked.links.length === 0) return document;
  return withLinkedTexts(document, { ...document.stepLinks, [id]: linked });
}

/** `document` with the texts of the step's marks linked as `links` says, by the mark's id. */
export function withMarkLinks(
  document: DiagramDocument,
  stepId: string,
  links: Readonly<Record<string, LinkedText>>
): DiagramDocument {
  const marks = stepById(document, stepId)?.annotations ?? [];
  return marks.reduce((next, { id }) => {
    const linked = linkedAt(links, id);
    return linked ? withStepLinks(next, id, linked) : next;
  }, document);
}

/** `document` with `texts` its linked texts, those with no link left out. */
function withLinkedTexts(
  document: DiagramDocument,
  texts: Readonly<Record<string, LinkedText>>
): DiagramDocument {
  const { stepLinks: _were, ...rest } = document;
  const linked = Object.entries(texts).filter(([, { links }]) => links.length > 0);
  return linked.length > 0 ? { ...rest, stepLinks: Object.fromEntries(linked) } : rest;
}

/** A step with each of its texts as `read` gives it, by its id: its instruction, and its marks' words. */
function mapTexts(step: DiagramStep, read: (id: string, text: string) => string): DiagramStep {
  if (isLockedStep(step)) return step;
  const text = read(step.id, step.text);
  let annotations = step.annotations;
  step.annotations.forEach((annotation, index) => {
    if (!isKnownAnnotation(annotation) || annotation.text === undefined) return;
    const words = read(annotation.id, annotation.text);
    if (words === annotation.text) return;
    if (annotations === step.annotations) annotations = [...step.annotations];
    annotations[index] = { ...annotation, text: words };
  });
  return text === step.text && annotations === step.annotations
    ? step
    : { ...step, text, annotations };
}

/** `document` with `settle` run on each linked text, its links and its words as that leaves them. */
function settleTexts(
  document: DiagramDocument,
  settle: (linked: LinkedText) => LinkedText
): DiagramDocument {
  const were = document.stepLinks;
  if (!were) return document;
  const texts = new Map<string, LinkedText>();
  const steps = document.steps.map((entry) =>
    isTurn(entry)
      ? entry
      : mapTexts(entry, (id, text) => {
          const linked = linkedAt(were, id);
          if (!linked) return text;
          const settled = settle(followed(linked, text));
          texts.set(id, settled);
          return settled.text;
        })
  );
  const ids = Object.keys(were);
  const same = ids.length === texts.size && ids.every((id) => texts.get(id) === were[id]);
  const settled = same ? document : withLinkedTexts(document, Object.fromEntries(texts));
  return steps.every((entry, index) => entry === document.steps[index])
    ? settled
    : { ...settled, steps };
}

/**
 * `edited`, the document an edit of `base` makes, with its linked numbers
 * following their steps. `gesture` is what the edit says it picked up and put
 * down (`orderGestureBetween`): the two orders alone cannot always say whether
 * a step was dragged out of a range or the rest dragged past it.
 */
export function settleStepLinks(
  base: DiagramDocument,
  edited: DiagramDocument,
  gesture: StepOrderGesture | null
): DiagramDocument {
  if (!edited.stepLinks) return edited;
  if (base.steps === edited.steps && base.stepLinks === edited.stepLinks) return edited;
  const was = stepOrder(base);
  const now = stepOrder(edited);
  const moved = gesture ? pickedUp(gesture) : movedBetween(was, now);
  return settleTexts(edited, (linked) => reordered(linked, was, now, moved));
}

/** The steps an order edit says it picked up and put down. */
const pickedUp = (gesture: StepOrderGesture): ReadonlySet<string> =>
  gesture.kind === 'moved' ? gesture.ids : new Set(gesture.swaps.flatMap(({ run }) => run));

/** `document` as read from a file, its linked numbers as its steps are numbered. */
export const renumberedDocument = (document: DiagramDocument): DiagramDocument =>
  settleTexts(document, (linked) => renumbered(linked, stepOrder(document)));

/**
 * `document` with each copied step's texts linked as its original's are:
 * `copies` pairs a copy's id with the id of the step it copies.
 */
export function copyStepLinks(
  document: DiagramDocument,
  copies: readonly (readonly [copyId: string, originalId: string])[]
): DiagramDocument {
  const were = document.stepLinks;
  if (!were) return document;
  const texts = { ...were };
  const copyText = (copyId: string, originalId: string) => {
    const linked = linkedAt(were, originalId);
    if (linked) texts[copyId] = linked;
  };
  for (const [copyId, originalId] of copies) {
    copyText(copyId, originalId);
    const originals = stepById(document, originalId)?.annotations ?? [];
    stepById(document, copyId)?.annotations.forEach(({ id }, index) => {
      if (originals[index]) copyText(id, originals[index].id);
    });
  }
  return withLinkedTexts(document, texts);
}

/** The steps with a linked number whose steps are gone, in their instruction or in a mark's text, by id. */
export function stepsWithBrokenLinks(document: DiagramDocument): ReadonlySet<string> {
  const broken = new Set(
    Object.entries(document.stepLinks ?? {}).flatMap(([id, linked]) =>
      hasBrokenLink(linked) ? [id] : []
    )
  );
  if (broken.size === 0) return broken;
  return new Set(
    stepsOf(document).flatMap(({ id, annotations }) =>
      broken.has(id) || annotations.some((annotation) => broken.has(annotation.id)) ? [id] : []
    )
  );
}

/**
 * `linked`, words copied when the steps stood as `was`, as they are pasted in
 * `document`, not renumbered yet. In another diagram, which has none of those
 * steps, their numbers are plain; one that had lost its steps is still marked so.
 */
export function linkedHere(
  document: DiagramDocument,
  linked: LinkedText,
  was: readonly string[]
): LinkedText {
  const now = stepOrder(document);
  const here = new Set(now);
  const elsewhere = !was.some((id) => here.has(id));
  const moved = movedBetween(was, now);
  return {
    ...linked,
    links: linked.links.flatMap((link) => {
      if (!link.steps) return [link];
      return elsewhere ? [] : [{ ...link, steps: refitted(link.steps, was, now, moved) }];
    }),
  };
}
