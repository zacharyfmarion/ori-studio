/**
 * The mountain and valley lines a step takes from the step after it, or why
 * it takes none (`implementation-plans/diagram-fold-lines-between-steps.md`,
 * "The rule"): the folds the next step makes, where this step's picture shows
 * them; when it folds nothing, the creases it adds.
 *
 * A next step shown as its crease pattern draws its folds itself, so only the
 * creases it adds are taken.
 *
 * Asked as often as wanted: worked out once for the same two steps.
 *
 * Pure but for the memos.
 */
import type { Ends } from '../../fold/sequence/creaseStretches';
import { MAX_STEP_ANNOTATIONS, type PicturePoint } from '../annotate/annotationModel';
import {
  drawnInPerspective,
  isLockedStep,
  isTurn,
  ownsPattern,
  posedRenderOf,
  stepHasPicture,
  type DiagramAsset,
  type DiagramDocument,
  type DiagramEntry,
  type DiagramStep,
} from '../document/diagramDocument';
import { leastLineLength } from '../fold/foldLineLength';
import { intoBox, outlineIntoBox, stepWindow, trimmedAtFrame } from '../zoom/zoomFrames';
import { paperFacesOnce, type StepFaces } from '../zoom/zoomImprint';
import { stretchInside } from '../zoom/zoomModel';
import { changedCreases, lengthOf, SPECK, type ChangedCrease } from './changedCreases';
import { foldedSheet } from './foldedSheet';
import { placeFoldLines, type CreasesOnPaper, type PlacedFoldLine } from './placeFoldLines';
import { stepPatternOf, type StepPattern } from './stepPattern';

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
  /** The next step is shown as its crease pattern, which draws its new folds. */
  | 'next-shows-folds'
  /** All it folds or creases is hidden in this picture. */
  | 'hidden'
  /** More than a step's marks may be. */
  | 'too-many';

export type FoldLines = { readonly lines: readonly FoldLine[] } | { readonly none: NoFoldLines };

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

/** For each step, by its id, the one after it; once per order. */
const following = new WeakMap<readonly DiagramEntry[], ReadonlyMap<string, DiagramStep>>();

/**
 * The step whose creases say what a step folds: the first after it with a
 * picture, turns and steps with none yet passed over; null for the last.
 */
export function stepAfter(document: DiagramDocument, stepId: string): DiagramStep | null {
  const { steps } = document;
  let after = following.get(steps);
  if (!after) {
    const found = new Map<string, DiagramStep>();
    let next: DiagramStep | null = null;
    for (let at = steps.length - 1; at >= 0; at -= 1) {
      const entry = steps[at]!;
      if (isTurn(entry)) continue;
      if (next) found.set(entry.id, next);
      if (isLockedStep(entry) || stepHasPicture(entry)) next = entry;
    }
    following.set(steps, (after = found));
  }
  return after.get(stepId) ?? null;
}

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

const some = (creases: readonly ChangedCrease[]) =>
  creases.some((crease) => lengthOf(crease) > SPECK);

function workedOut(
  step: DiagramStep,
  next: DiagramStep | null,
  assets: Readonly<Record<string, DiagramAsset>>
): FoldLines {
  const now = stepPatternOf(step.source, assets);
  const faces = facesOf(step, now);
  if (typeof faces === 'string') return { none: faces };
  if (!next) return { none: 'no-next' };
  const then = isLockedStep(next) ? null : stepPatternOf(next.source, assets);
  if (!now || !then) return { none: 'nothing-to-compare' };
  const change = changedCreases(now, then);
  if (!change) return { none: 'another-design' };

  const onPaper = { unit: now.unit, rounding: then.rounding };
  const drawn = (creases: readonly ChangedCrease[], by: Partial<CreasesOnPaper>) =>
    onStep(step, placeFoldLines(faces, creases, { ...onPaper, ...by }));
  // A step its import has not folded yet shows its pattern for want of a picture.
  const showsFolds =
    posedRenderOf(next.source)?.mode === 'crease-pattern' && next.importStatus === undefined;
  const folds = showsFolds ? [] : drawn(change.folds, { folded: foldedSheet(then) });
  const folding = !showsFolds && (some(change.turned) || some(change.folds));
  const had = now.creases.filter(({ role }) => role === 'flat');
  const lines = folds.length > 0 || folding ? folds : drawn(change.creases, { had });
  if (lines.length > MAX_STEP_ANNOTATIONS) return { none: 'too-many' };
  if (lines.length > 0) return { lines };
  if (showsFolds && !some(change.creases) && some(change.folds))
    return { none: 'next-shows-folds' };
  return {
    none: some(folding ? change.folds : change.creases) ? 'hidden' : 'no-new-fold',
  };
}

/** What is read of a step's pattern: its lines, and the sheet they are on. */
function patternParts(
  step: DiagramStep | null,
  assets: Readonly<Record<string, DiagramAsset>>
): readonly [lines: object | undefined, sheet: object | undefined] {
  const source = step?.source;
  if (source?.kind !== 'cp') return [undefined, undefined];
  return [
    ownsPattern(source) ? assets[source.pattern] : source.thumbnail,
    source.scope.region.boundary,
  ];
}

/**
 * What the lines `step` takes from `next` are worked out from, part by part:
 * while each is the same object, so are the lines. A next step turned, or
 * given another picture of the same pattern, changes none.
 */
export function foldLinesFrom(
  step: DiagramStep,
  next: DiagramStep | null,
  assets: Readonly<Record<string, DiagramAsset>>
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
  ];
}

export const samePartsAs = (a: readonly unknown[], b: readonly unknown[]) =>
  a.every((part, index) => part === b[index]);

/** The answers given, by the step's picture and the next one's lines. */
const answers = new WeakMap<object, WeakMap<object, { from: readonly unknown[]; is: FoldLines }>>();
const NONE = {};

/** The lines `step` takes from `next`, the step after it ({@link stepAfter}). */
export function foldLinesBetween(
  step: DiagramStep,
  next: DiagramStep | null,
  assets: Readonly<Record<string, DiagramAsset>>
): FoldLines {
  let given = answers.get(step.picture ?? NONE);
  if (!given) answers.set(step.picture ?? NONE, (given = new WeakMap()));
  const from = foldLinesFrom(step, next, assets);
  const [nextLines = NONE] = patternParts(next, assets);
  const last = given.get(nextLines);
  if (last && samePartsAs(last.from, from)) return last.is;
  const is = workedOut(step, next, assets);
  given.set(nextLines, { from, is });
  return is;
}

/** The lines `step`, as `document` has it or is about to, takes from the step after it there. */
export function foldLinesOf(document: DiagramDocument, step: DiagramStep): FoldLines {
  return foldLinesBetween(step, stepAfter(document, step.id), document.assets);
}
