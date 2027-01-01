/**
 * The crease patterns next to the steps of a diagram's video that Fold does
 * not have the paper of, and which of its creases each step folds: those are
 * bright, from before they move until they have.
 *
 * A step drawn from a crease pattern keeps that of its picture, which is the
 * paper before the step is done. So next to it goes the pattern of the next
 * picture, where its folds take the paper, and its own creases are the ones
 * that changes. Some steps say otherwise:
 *
 * - One shown as its crease pattern draws the folds it makes, and the step
 *   before it makes none of them (`foldLinesBetween.ts`).
 * - One may have a crease already that its author's line tells to make
 *   (`creasesToMake.ts`).
 * - A model posed halfway is still making the folds of the step before.
 *
 * A step linked to Fold keeps the pattern that it folds to, so its own creases
 * are what the last one had not.
 *
 * A picture with no pattern says nothing of what was folded: the step before it
 * is at rest, and the one after it goes on from the last that has one.
 */
import { HAIRLINE, type Ends } from '../../fold/sequence/creaseStretches';
import type { PaperScene } from '../../lib/paper/paperScene';
import {
  isStep,
  isTurn,
  posedRenderOf,
  type DiagramDocument,
  type DiagramEntry,
} from '../document/diagramDocument';
import {
  changedCreases,
  isLaterStep,
  laterStep,
  lengthOf,
  lengthOfAll,
  SPECK,
  type ChangedCrease,
  type CreaseChange,
} from '../foldLines/changedCreases';
import { creasesToMake } from '../foldLines/creasesToMake';
import {
  drawnPattern,
  FOLDED_ROLES,
  isShownAsPattern,
  stepPatternOf,
  type StepPattern,
} from '../foldLines/stepPattern';
import { givesPattern } from '../pages/titleBlockContent';
import { stepPatternScene } from './diagramVideoPatternScene';

/** What a step does to its crease pattern. */
interface Folding {
  /** The pattern it comes to. */
  pattern: StepPattern;
  /** The creases of it that are the step's own. */
  own: readonly ChangedCrease[];
}

/** The pattern a step goes on to. */
interface NextPattern {
  pattern: StepPattern;
  /** The next step makes the folds of it, and not this one. */
  isToFold: boolean;
}

/**
 * What goes next to an entry, if a link keeps a pattern for it. Next to a turn
 * it is what the last step came to, with nothing folding. `to` is the pattern
 * that a step's folds take its paper to, where that is not one its next picture
 * keeps.
 */
export type DiagramVideoPatterns = (
  entry: DiagramEntry,
  to?: StepPattern | null
) => PaperScene | undefined;

/** `entries` are the video's, in order: asked for one after the other, each pattern is read once. */
export function diagramVideoPatterns(
  entries: readonly DiagramEntry[],
  assets: DiagramDocument['assets']
): DiagramVideoPatterns {
  const steps = entries.filter(isStep);
  const patternOf = lately((k) => {
    const step = steps[k];
    if (!step || !givesPattern(step)) return null;
    const { source } = step;
    const kept = source.kind === 'cp' ? stepPatternOf(source, assets) : null;
    return kept ? onItsSheet(kept) : drawnPattern(source.thumbnail);
  });
  /** The last step before one that has a pattern, which its own goes on from; -1 where none has. */
  const lastBefore = (k: number): number => {
    let last = k - 1;
    while (last >= 0 && !patternOf(last)) last -= 1;
    return last;
  };
  const toldBy = lately((k) => {
    const step = steps[k];
    const [before, after] = [steps[k - 1] ?? null, steps[k + 1] ?? null];
    return step ? creasesToMake({ before, step, after }, assets) : null;
  });

  const nextOf = (k: number): NextPattern | null => {
    const [then, pattern] = [steps[k + 1], patternOf(k + 1)];
    if (!then || !pattern) return null;
    // Fold's keeps the folds that its step makes, also of a picture from before them.
    if (then.source?.kind === 'fold-step' && then.source.moment === 'before') return null;
    return { pattern, isToFold: isShownAsPattern(then) };
  };

  /** Of a step whose pattern has its folds already: what the last one had not. */
  const foldingSince = (k: number, now: StepPattern): Folding => {
    const before = lastBefore(k);
    const last = patternOf(before);
    return {
      pattern: now,
      own: last && isSame(last, now) ? foldingOf(before)!.own : newIn(now, last),
    };
  };

  const foldingTo = (k: number, next: NextPattern | null): Folding | null => {
    const [step, now] = [steps[k]!, patternOf(k)];
    if (!now) return null;
    if (step.source?.kind === 'fold-step') return foldingSince(k, now);
    const later = next && laterStep(now, next.pattern);
    const goesOn = later && !next.isToFold ? later : null;
    const comesTo = goesOn?.pattern ?? now;
    const ahead = goesOn ? foldsOf(goesOn.change) : [];
    const folds = isShownAsPattern(step)
      ? foldsOfOpenSheet({ now, last: patternOf(lastBefore(k)), comesTo, ahead })
      : ahead;
    if (folds.length > 0) return { pattern: comesTo, own: folds };

    const [tells, nextTells] = [toldBy(k), toldBy(k + 1)];
    const told = now.creases.filter((crease) => crease.role === 'flat' && tells?.(crease));
    const made = lines(later?.change.creases ?? []).filter(
      (crease) => !nextTells?.(later!.asDrawn(crease))
    );
    const own = [...lines(told.map(leftFlat)), ...made];
    if (own.length === 0 && isHalfway(k, now))
      return lastBefore(k) === k - 1 ? foldingOf(k - 1) : foldingSince(k, now);
    return { pattern: comesTo === now ? withCreases(now, made) : comesTo, own };
  };
  const foldingOf: (k: number) => Folding | null = lately((k) => foldingTo(k, nextOf(k)));

  /** Whether a model is posed on its way, in the folds of the step before. */
  const isHalfway = (k: number, now: StepPattern): boolean => {
    const render = posedRenderOf(steps[k]!.source);
    const last = patternOf(lastBefore(k));
    const isOnItsWay = render?.mode === 'simulated' && render.foldPercent < 100;
    return isOnItsWay && last !== null && isLaterStep(last, now);
  };

  let isOne: boolean | null = null;
  /** Whether the steps show one pattern all through, so that there is no telling what each folds: it is all drawn as theirs. */
  const isOnePattern = () =>
    (isOne ??= steps.every((_, k) => {
      const [now, last] = [patternOf(k), patternOf(lastBefore(k))];
      return !foldingOf(k)?.own.length && (!now || !last || isSame(last, now));
    }));

  return (entry, to) => {
    const k = entries.slice(0, entries.indexOf(entry) + 1).filter(isStep).length - 1;
    if (k < 0) return undefined;
    const folding = to ? foldingTo(k, { pattern: to, isToFold: false }) : foldingOf(k);
    if (!folding) return undefined;
    const { pattern, own } = folding;
    if (own.length === 0 && isOnePattern()) return stepPatternScene(pattern, newIn(pattern, null));
    return stepPatternScene(pattern, isTurn(entry) ? [] : own);
  };
}

/** How many of a diagram's patterns are held: all those of a long one would take much room. */
const KEPT = 4;

/** `make`, with what it made of the last few it was asked for. */
function lately<Made>(make: (k: number) => Made): (k: number) => Made {
  const made = new Map<number, Made>();
  return (k) => {
    if (!made.has(k)) {
      made.set(k, make(k));
      if (made.size > KEPT) made.delete(made.keys().next().value!);
    }
    return made.get(k) as Made;
  };
}

/** A pattern without what is beside its sheet, told by the middle of each line: a key can be drawn there, or a line left lying. */
function onItsSheet(pattern: StepPattern): StepPattern {
  const { width, height } = pattern;
  const isOn = ({ from, to }: Ends) =>
    Math.abs(from.x + to.x) <= width + HAIRLINE && Math.abs(from.y + to.y) <= height + HAIRLINE;
  return { ...pattern, creases: pattern.creases.filter(isOn) };
}

const leftFlat = ({ from, to }: Ends): ChangedCrease => ({ from, to, letter: null });

/** A pattern with these creases in it as well, lying flat. */
const withCreases = (pattern: StepPattern, creases: readonly Ends[]): StepPattern => ({
  ...pattern,
  creases: [
    ...pattern.creases,
    ...creases.map(({ from, to }) => ({ from, to, role: 'flat' as const })),
  ],
});

const lines = (creases: readonly ChangedCrease[]) =>
  creases.filter((crease) => lengthOf(crease) > SPECK);
const foldsOf = ({ folds, turned }: CreaseChange) => lines([...folds, ...turned]);

/** What it takes to get from `last` to `now`: all of it after none, or one of another design. */
function changeTo(now: StepPattern, last: StepPattern | null): CreaseChange {
  const later = last && laterStep(last, now);
  if (!later) return changedCreases({ ...now, creases: [] }, now)!;
  const { folds, turned, creases } = later.change;
  const asDrawn = (each: readonly ChangedCrease[]) => each.map(later.asDrawn);
  return { folds: asDrawn(folds), turned: asDrawn(turned), creases: asDrawn(creases) };
}

/** The folds in that or, where nothing is folded, the creases made. */
function newIn(now: StepPattern, last: StepPattern | null): readonly ChangedCrease[] {
  const change = changeTo(now, last);
  const folds = foldsOf(change);
  return folds.length > 0 ? folds : lines(change.creases);
}

/** Whether two patterns are one, however their lines are listed. */
const isSame = (one: StepPattern, other: StepPattern) =>
  newIn(one, other).length === 0 && newIn(other, one).length === 0;

/**
 * The folds of a step shown as its crease pattern: those drawn on it that the
 * last one had not, and what else it folds `ahead`, to the pattern it comes to.
 * Shown with no folds between two pictures of the paper folded, it is there for
 * its creases, and folds only what the last had not.
 */
function foldsOfOpenSheet({
  now,
  last,
  comesTo,
  ahead,
}: {
  now: StepPattern;
  last: StepPattern | null;
  comesTo: StepPattern;
  ahead: readonly ChangedCrease[];
}): readonly ChangedCrease[] {
  const sinceLast = foldsOf(changeTo(comesTo, last));
  const all = foldsOf(changeTo(comesTo, null));
  const wasFolded = 2 * lengthOfAll(sinceLast) < lengthOfAll(all);
  const showsFolds = now.creases.some(({ role }) => FOLDED_ROLES.includes(role));
  return wasFolded && !showsFolds ? sinceLast : [...foldsOf(changeTo(now, last)), ...ahead];
}
