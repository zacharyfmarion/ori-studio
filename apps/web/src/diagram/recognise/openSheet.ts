/**
 * Whether a step shown as its crease pattern shows its sheet lying open, with
 * the folds drawn on it still to be made.
 *
 * The same picture can stand for a model that is folded already, as all of its
 * crease pattern at once. The steps on either side tell: what is to be folded
 * is not folded before, and is there after. Where they do not say, it is not
 * taken for an open sheet.
 *
 * Pure.
 */
import type { DiagramDocument } from '../document/diagramDocument';
import { stepAfter, stepBefore } from '../document/neighbourSteps';
import { lengthOf, patternLookup, SPECK, toleranceOf } from '../foldLines/changedCreases';
import { stepPatternOf, type CreaseRole, type StepPattern } from '../foldLines/stepPattern';
import { isBackUnderFrontLines, type PatternStep } from './stepPaper';

const FOLDED: readonly CreaseRole[] = ['mountain', 'valley'];
const ANY: readonly CreaseRole[] = [...FOLDED, 'flat', 'edge'];

export function showsOpenSheet(document: DiagramDocument, step: PatternStep): boolean {
  const pattern = stepPatternOf(step.source, document.assets);
  if (!pattern) return false;
  // Seen from behind, its creases are not where they are drawn, unless they are the same there.
  if (isBackUnderFrontLines(step.source.render) && !isSymmetric(creasesOf(pattern, false)))
    return false;
  const toFold = creasesOf(pattern, true);
  return toFold.creases.length === 0 || areFoldedNext(document, step, toFold);
}

function areFoldedNext(document: DiagramDocument, { id }: PatternStep, toFold: StepPattern) {
  const [before, after] = [stepBefore(document, id), stepAfter(document, id)];
  const patternOf = (step: typeof before) => step && stepPatternOf(step.source, document.assets);
  const next = patternOf(after);
  if (!after || !next || !hasAllOf(next, toFold, ANY)) return false;
  // As two pictures of one crease pattern, they show how it stands rather than what is done to it.
  const nextIsPattern =
    after.source?.kind === 'cp' && after.source.render.mode === 'crease-pattern';
  if (nextIsPattern && !hasNoneOf(next, toFold, FOLDED)) return false;
  // A step from References is of a sheet that lies flat.
  if (!before || before.source?.kind === 'references-step') return true;
  const last = patternOf(before);
  return last !== null && hasNoneOf(last, toFold, FOLDED);
}

/** The folds of a pattern, or the rest of it. */
const creasesOf = (pattern: StepPattern, folds: boolean): StepPattern => ({
  ...pattern,
  creases: pattern.creases.filter(({ role }) => FOLDED.includes(role) === folds),
});

function isSymmetric(pattern: StepPattern): boolean {
  const over = <T extends { x: number; y: number }>(point: T): T => ({ ...point, x: -point.x });
  const mirrored = pattern.creases.map((crease) => ({
    ...crease,
    from: over(crease.from),
    to: over(crease.to),
  }));
  return hasAllOf({ ...pattern, creases: mirrored }, pattern, ANY);
}

/** Whether a pattern has every crease of `part`, all but specks of them, as one of `roles`. */
const hasAllOf = (pattern: StepPattern, part: StepPattern, roles: readonly CreaseRole[]) =>
  shares(pattern, part, roles).every(({ missing }) => missing <= SPECK);

/** Whether it has none of them so, but for specks. */
const hasNoneOf = (pattern: StepPattern, part: StepPattern, roles: readonly CreaseRole[]) =>
  shares(pattern, part, roles).every(({ length, missing }) => length - missing <= SPECK);

/** For each crease of `part`, how long it is, and how much of that `pattern` does not have as one of `roles`. */
function shares(pattern: StepPattern, part: StepPattern, roles: readonly CreaseRole[]) {
  const { uncovered } = patternLookup(pattern, toleranceOf(pattern, part));
  return part.creases.map((crease) => {
    const length = lengthOf(crease);
    const share = uncovered(crease, roles).reduce((sum, [start, end]) => sum + end - start, 0);
    return { length, missing: length * share };
  });
}
