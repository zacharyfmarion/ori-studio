/**
 * The mountain and valley lines a step takes from the step after it, or why
 * it takes none (`implementation-plans/diagram-fold-lines-between-steps.md`,
 * "The rule"): the folds the next step makes, where this step's picture shows
 * them; when it folds nothing, the creases it adds.
 *
 * A next step shown as its crease pattern draws its folds itself, so only the
 * creases it adds are taken. Of those, one it tells to make by a line of its
 * author's (`creasesToMake.ts`) is drawn there too, and not a step early.
 *
 * Asked as often as wanted: worked out once for the same steps.
 *
 * Pure but for the memos.
 */
import type { Ends } from '../../fold/sequence/creaseStretches';
import { MAX_STEP_ANNOTATIONS, type PicturePoint } from '../annotate/annotationModel';
import {
  drawnInPerspective,
  isLockedStep,
  ownsPattern,
  posedRenderOf,
  type DiagramAsset,
  type DiagramDocument,
  type DiagramStep,
} from '../document/diagramDocument';
import { stepAfter } from '../document/neighbourSteps';
import { leastLineLength } from '../fold/foldLineLength';
import { intoBox, outlineIntoBox, stepWindow, trimmedAtFrame } from '../zoom/zoomFrames';
import { paperFacesOnce, type StepFaces } from '../zoom/zoomImprint';
import { stretchInside } from '../zoom/zoomModel';
import { changedCreases, saysSomething, type ChangedCrease } from './changedCreases';
import { creasesToMake, foldLinesOfAuthor } from './creasesToMake';
import { foldedSheet } from './foldedSheet';
import { placeFoldLines, type CreasesOnPaper, type PlacedFoldLine } from './placeFoldLines';
import { isShownAsPattern, stepPatternOf, type StepPattern } from './stepPattern';

/** A line drawn on a step from the next one, in the units its marks are in. */
export interface FoldLine {
  kind: 'mountain-line' | 'valley-line';
  from: PicturePoint;
  to: PicturePoint;
  /** The stretches of the sheet it is drawn for, in shares of the sheet about its middle. */
  paper: readonly Ends[];
}

/** Why a step takes no lines. */
export type NoFoldLines =
  /** Its picture is 3D, simulated or in perspective. */
  | 'not-flat'
  /** Its picture is one its paper cannot be found on: a saved view, or kept as an image. */
  | 'no-paper'
  /** Its picture was made before its faces were kept with it: Refresh keeps them. */
  | 'needs-refresh'
  /** It is shown as a crease pattern, its own folds drawn. */
  | 'shows-folds'
  /** No step follows. */
  | 'no-next'
  /** The next step has no crease pattern to compare. */
  | 'nothing-to-compare'
  /** The next step's crease pattern is of another sheet, or another design. */
  | 'another-design'
  /** The next step makes no new fold or crease. */
  | 'no-new-fold'
  /** The next step shows all it makes itself: in its crease pattern, or by lines of its author's. */
  | 'next-shows-folds'
  /** All it folds or creases is hidden in this picture. */
  | 'hidden'
  /** More than a step's marks may be. */
  | 'too-many';

export type FoldLines = { readonly lines: readonly FoldLine[] } | { readonly none: NoFoldLines };

type Assets = Readonly<Record<string, DiagramAsset>>;

/** The shortest line drawn, as a share of what the step shows: shorter, it is a speck. */
const SHORTEST = 0.01;

/**
 * The shortest of one that shows only on a strip the spread opened: long
 * enough to read as its letter at the size of a page's picture. Shorter, it
 * is a tick, and the fold is drawn on the layer in front, or hidden.
 */
const SHORTEST_BARED: Readonly<Record<FoldLine['kind'], number>> = {
  'mountain-line': leastLineLength('mountain-line', 1),
  'valley-line': leastLineLength('valley-line', 1),
};

const isFold = ({ role }: StepPattern['creases'][number]) =>
  role === 'mountain' || role === 'valley';

/** Whether a step's picture lies flat, seen straight on, as one with fold lines does. */
export function isShownFlat({ source }: Pick<DiagramStep, 'source'>): boolean {
  const render = posedRenderOf(source);
  if (render?.mode === 'folded-3d' || render?.mode === 'simulated') return false;
  return !render || !drawnInPerspective(render);
}

/** The picture's faces, to draw lines on; or why it has none. */
function facesOf(step: DiagramStep, pattern: StepPattern | null): StepFaces | NoFoldLines {
  if (!isShownFlat(step)) return 'not-flat';
  if (step.picture && step.picture.kind !== 'scene') return 'no-paper';
  const faces = paperFacesOnce(step);
  if (!faces) return 'needs-refresh';
  // A flat sheet shown as its crease pattern is the paper itself; one with folds draws them.
  return faces.kind === 'crease-pattern' && pattern?.creases.some(isFold) ? 'shows-folds' : faces;
}

/**
 * Placed lines in the units a step's marks are in, without specks. An
 * enlarged step's are cut at its frame, as any line it takes from its whole
 * picture is; one outside the frame is not in its picture.
 */
function onStep(step: DiagramStep, placed: readonly PlacedFoldLine[]): FoldLine[] {
  const window = stepWindow(step);
  const frame = window && step.zoom?.frame ? outlineIntoBox(window, step.zoom.frame) : null;
  return placed.flatMap(({ letter, from, to, paper, bared }): FoldLine[] => {
    const line: FoldLine = {
      kind: letter === 'mountain' ? 'mountain-line' : 'valley-line',
      from: window ? intoBox(window, from) : from,
      to: window ? intoBox(window, to) : to,
      paper,
    };
    const length = Math.hypot(line.to[0] - line.from[0], line.to[1] - line.from[1]);
    const [start, end] = frame ? (stretchInside(frame, line.from, line.to) ?? [0, 0]) : [0, 1];
    if ((end - start) * length < (bared ? SHORTEST_BARED[line.kind] : SHORTEST)) return [];
    return [frame ? trimmedAtFrame(line, frame) : line];
  });
}

function workedOut(
  step: DiagramStep,
  next: DiagramStep | null,
  assets: Assets,
  beyond: DiagramStep | null
): FoldLines {
  const now = stepPatternOf(step.source, assets);
  const faces = facesOf(step, now);
  if (typeof faces === 'string') return { none: faces };
  if (!next) return { none: 'no-next' };
  const then = isLockedStep(next) ? null : stepPatternOf(next.source, assets);
  if (!now || !then) return { none: 'nothing-to-compare' };
  const change = changedCreases(now, then);
  if (!change) return { none: 'another-design' };
  const nextTells = creasesToMake({ before: step, step: next, after: beyond }, assets);
  const creases = change.creases.filter((crease) => !nextTells?.(crease));

  const onPaper = { unit: now.unit, rounding: then.rounding };
  const drawn = (creases: readonly ChangedCrease[], by: Partial<CreasesOnPaper>) =>
    onStep(step, placeFoldLines(faces, creases, { ...onPaper, ...by }));
  const showsFolds = isShownAsPattern(next);
  const folds = showsFolds ? [] : drawn(change.folds, { folded: foldedSheet(then) });
  const folding = !showsFolds && (saysSomething(change.turned) || saysSomething(change.folds));
  const had = now.creases.filter(({ role }) => role === 'flat');
  const lines = folds.length > 0 || folding ? folds : drawn(creases, { had });
  if (lines.length > MAX_STEP_ANNOTATIONS) return { none: 'too-many' };
  if (lines.length > 0) return { lines };
  if (saysSomething(folding ? change.folds : creases)) return { none: 'hidden' };
  const nextShows = [change.creases, showsFolds ? change.folds : []].some(saysSomething);
  return { none: !folding && nextShows ? 'next-shows-folds' : 'no-new-fold' };
}

/** What is read of a step's pattern: its lines, and the sheet they are on. */
function patternParts(
  step: DiagramStep | null,
  assets: Assets
): readonly [lines: object | undefined, sheet: object | undefined] {
  const source = step?.source;
  if (source?.kind !== 'cp') return [undefined, undefined];
  return [
    ownsPattern(source) ? assets[source.pattern] : source.thumbnail,
    source.scope.region.boundary,
  ];
}

/** What is read of a step to know which creases it tells to make: nothing, where it tells of none. */
function tellingParts(
  step: DiagramStep | null,
  after: DiagramStep | null,
  assets: Assets
): readonly unknown[] {
  const lines = step ? foldLinesOfAuthor(step) : [];
  if (!step || lines.length === 0) return [];
  return [
    ...lines,
    step.picture,
    posedRenderOf(step.source),
    step.zoom?.frame,
    ...patternParts(after, assets),
    after !== null && (isLockedStep(after) || isShownAsPattern(after)),
  ];
}

/**
 * What the lines `step` takes from `next` are worked out from, part by part,
 * but for the lines of its author's on `step` itself: while each is the same
 * object, so are the lines. A next step turned, or given another picture of
 * the same pattern, changes none, unless its author drew mountain or valley
 * lines on it.
 */
function partsRead(
  step: DiagramStep,
  next: DiagramStep | null,
  assets: Assets,
  beyond: DiagramStep | null
): readonly unknown[] {
  return [
    step.picture,
    posedRenderOf(step.source),
    step.zoom?.frame,
    ...patternParts(step, assets),
    next === null,
    ...patternParts(next, assets),
    posedRenderOf(next?.source)?.mode,
    next?.importStatus,
    next !== null && isLockedStep(next),
    ...tellingParts(next, beyond, assets),
  ];
}

export const samePartsAs = (a: readonly unknown[], b: readonly unknown[]) =>
  a.length === b.length && a.every((part, index) => part === b[index]);

/** The answers given, by the step's picture and the next one's lines. */
const answers = new WeakMap<object, WeakMap<object, { from: readonly unknown[]; is: FoldLines }>>();
const NONE = {};

/**
 * The lines `step` takes from `next`, the step after it ({@link stepAfter}).
 * `beyond`, the one after that, is asked only where `next` has lines of its
 * author's.
 */
export function foldLinesBetween(
  step: DiagramStep,
  next: DiagramStep | null,
  assets: Assets,
  beyond: DiagramStep | null = null
): FoldLines {
  let given = answers.get(step.picture ?? NONE);
  if (!given) answers.set(step.picture ?? NONE, (given = new WeakMap()));
  const read = partsRead(step, next, assets, beyond);
  // Lines of its author's on the step itself say only which creases are not the next one's.
  const isAsked = next !== null && foldLinesOfAuthor(next).length > 0;
  const from = isAsked ? [...read, ...foldLinesOfAuthor(step)] : read;
  const [nextLines = NONE] = patternParts(next, assets);
  const last = given.get(nextLines);
  if (last && samePartsAs(last.from, from)) return last.is;
  const is = workedOut(step, next, assets, beyond);
  given.set(nextLines, { from, is });
  return is;
}

/** The two steps after `step`: the one it takes its lines from, and the one after that. */
function stepsAhead(document: DiagramDocument, { id }: DiagramStep) {
  const next = stepAfter(document, id);
  return { next, beyond: next && stepAfter(document, next.id) };
}

/** The lines `step`, as `document` has it or is about to, takes from the step after it there. */
export function foldLinesOf(document: DiagramDocument, step: DiagramStep): FoldLines {
  const { next, beyond } = stepsAhead(document, step);
  return foldLinesBetween(step, next, document.assets, beyond);
}

/** What those lines are worked out from ({@link partsRead}), to see whether an edit of anything but the step's own marks changed them. */
export function foldLinesFrom(document: DiagramDocument, step: DiagramStep): readonly unknown[] {
  const { next, beyond } = stepsAhead(document, step);
  return partsRead(step, next, document.assets, beyond);
}
