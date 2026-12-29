/**
 * The creases a step tells to make that its own crease pattern has already.
 *
 * A step's pattern is the paper as the step finds it. But a diagram is also
 * drawn with it as the step leaves it: "fold and unfold", a dashed line, and
 * under that line the crease, there from the start. By the patterns alone, it
 * is the step before that made the crease.
 *
 * What tells the two apart are the mountain and valley lines the author drew.
 * A new crease that lies flat under one of a step's is that step's to make, and
 * the line says which way it is folded. A line the app drew says nothing here:
 * it was drawn by the patterns (`foldLinesBetween.ts`).
 *
 * The step before made it after all in two cases:
 *
 * - **It has a line along it too.** Not one with a crease under it already,
 *   which is all that one makes: "repeat behind" creases the other layer.
 * - **The next step has it folded, and the one before only makes creases.**
 *   Then the line shows that fold, along a crease it was given. Lines on the
 *   one before that make none of its creases say that it is about something
 *   else.
 *
 * Pure but for what it keeps of each step.
 */
import {
  alongOneLine,
  shareOf,
  uncoveredStretches,
  type Ends,
  type Stretch,
} from '../../fold/sequence/creaseStretches';
import { BoundsIndex } from '../../lib/boundsIndex';
import type { PicturePoint } from '../annotate/annotationModel';
import { isFoldKind, isFoldLine } from '../document/cardMarks';
import {
  isKnownAnnotation,
  isLockedStep,
  type DiagramDocument,
  type DiagramStep,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { cutsAlong, layersAlong, partsBetween, ringBounds } from '../zoom/faceStretches';
import { stepAsDrawn } from '../zoom/stepView';
import { fromBox, stepWindow } from '../zoom/zoomFrames';
import {
  paperFacesOnce,
  pointToScene,
  scaleOf,
  topDrawn,
  unitOf,
  unspreadOn,
  type StepFaces,
} from '../zoom/zoomImprint';
import { distanceOutside, ZOOM_LINE_OVERSHOOT } from '../zoom/zoomModel';
import {
  boundsOf,
  changedCreases,
  lengthOf,
  patternLookup,
  saysSomething,
  toleranceOf,
} from './changedCreases';
import {
  CREASE_ROLES,
  FOLDED_ROLES,
  isShownAsPattern,
  stepPatternOf,
  type StepPattern,
} from './stepPattern';

type Pt = PicturePoint;
type Assets = DiagramDocument['assets'];

/** Asked of a crease by its ends, as a pattern has them (`stepPattern.ts`). */
type OfCrease = (crease: Ends) => boolean;

/** The kind of line that tells to make a crease: which way that is folded, as the step's picture is seen. */
export type CreaseLine = 'valley' | 'mountain';

/** A step and the ones that its paper comes from and goes on to (`neighbourSteps.ts`). */
export interface StepBetween {
  before: DiagramStep | null;
  step: DiagramStep;
  after: DiagramStep | null;
}

/**
 * Which of the flat creases of its pattern a step tells to make, and by what
 * kind of line. Null where nothing on it could say so: no mountain or valley
 * line of its author's, or a picture that does not show how its paper lies.
 */
export function creasesToMake(
  { before, step, after }: StepBetween,
  assets: Assets
): ((crease: Ends) => CreaseLine | null) | null {
  const told = paperUnderLines(step);
  const now = patternOf(step, assets);
  if (!told || !now) return null;
  const last = before && stepBeforeOf(before, now, assets);
  // One shown as its crease pattern has yet to fold what is drawn on it.
  const next = after && !isShownAsPattern(after) ? patternOf(after, assets) : null;
  const later = next && patternLookup(next, toleranceOf(next, now));
  let onlyCreases: boolean | null = null;
  return (crease) => {
    const lines = alongCrease(told, crease);
    if (lines.length === 0 || last?.has(crease) || last?.tells(crease)) return null;
    const isFoldedNext = later !== null && isMostlyCovered(later.uncovered(crease, FOLDED_ROLES));
    if (isFoldedNext && last && (onlyCreases ??= last.onlyCreases())) return null;
    return lines.every(({ line }) => line.kind === 'mountain-line') ? 'mountain' : 'valley';
  };
}

const patternOf = (step: DiagramStep, assets: Assets) =>
  isLockedStep(step) ? null : stepPatternOf(step.source, assets);

const isMostlyCovered = (left: readonly Stretch[]) => shareOf(left) <= 0.5;

/** What the step before one says of the creases that this one's pattern has. */
interface StepBefore {
  /** Whether its paper has one already. */
  has: OfCrease;
  /** Whether it tells to make one. */
  tells: OfCrease;
  /** Whether it makes creases and does nothing else, as far as is known. */
  onlyCreases: () => boolean;
}

/** Null for a step of another design, which says nothing of this paper. */
function stepBeforeOf(last: DiagramStep, now: StepPattern, assets: Assets): StepBefore | null {
  const was = patternOf(last, assets);
  const change = was && changedCreases(was, now);
  if (was && !change) return null;
  const had = was && patternLookup(was, toleranceOf(was, now));
  const told = paperUnderLines(last);
  const toldAnew = told && was ? withoutLinesAlong(told, was) : told;
  const tells: OfCrease = (crease) => toldAnew !== null && isUnder(toldAnew, crease);
  return {
    has: (crease) => had !== null && isMostlyCovered(had.uncovered(crease, CREASE_ROLES)),
    tells,
    onlyCreases: () => {
      if (!was || !change) return false;
      const opened = changedCreases(now, was)?.folds ?? [];
      if ([change.folds, change.turned, opened].some(saysSomething)) return false;
      return foldLinesOfAuthor(last).length === 0 || change.creases.some(tells);
    },
  };
}

// ---------------------------------------------------------------------------
// The paper under a step's lines

/** The mountain and valley lines that a step shows of its author's: all that tells which creases it is to make. */
export const foldLinesOfAuthor = (step: DiagramStep): KnownDiagramAnnotation[] =>
  stepAsDrawn(step).annotations.filter(
    (mark): mark is KnownDiagramAnnotation =>
      isKnownAnnotation(mark) &&
      mark.hidden === undefined &&
      isFoldKind(mark.kind) &&
      !isFoldLine(step, mark)
  );

/** A stretch of paper that one of a step's lines lies along, in shares of the sheet about its middle, as a pattern's creases are. */
interface PaperUnderLine extends Ends {
  line: KnownDiagramAnnotation;
}

/** The paper that a step's lines lie along, on every layer: a fold there creases them all. */
interface PaperUnderLines {
  stretches: readonly PaperUnderLine[];
  index: BoundsIndex;
  /** How far beside a line a crease still lies under it. */
  within: number;
}

const paperUnder = (stretches: readonly PaperUnderLine[], within: number): PaperUnderLines => ({
  stretches,
  index: new BoundsIndex(stretches.map((stretch) => boundsOf(stretch))),
  within,
});

/**
 * How near a crease a line drawn along it is, as a share of what its step
 * shows: a hand's slip, or a pen's width. Another crease can lie not much
 * farther off.
 */
const BESIDE = 0.007;

/**
 * How much of a crease is under a line for it to be that line's. The rest may
 * be hidden behind another layer, where no line is drawn. A line drawn a
 * little too long is over less than this of the next crease.
 */
const LEAST_UNDER = 0.25;

/** The paper a crease lies along that is under a step's lines; none where that is too little of it. */
function alongCrease(
  { stretches, index, within }: PaperUnderLines,
  crease: Ends
): PaperUnderLine[] {
  const along = index
    .intersecting(boundsOf(crease, within))
    .map((id) => stretches[id]!)
    .filter((stretch) => runTheSameWay(stretch, crease) && alongOneLine(stretch, crease, within));
  const left = shareOf(uncoveredStretches(crease, along, within));
  return left <= 1 - LEAST_UNDER ? along : [];
}

const isUnder = (told: PaperUnderLines, crease: Ends) => alongCrease(told, crease).length > 0;

/** The same without the lines that a flat crease of `pattern` lies along. */
function withoutLinesAlong(told: PaperUnderLines, pattern: StepPattern): PaperUnderLines {
  const creases = pattern.creases.filter(({ role }) => role === 'flat');
  const along = new Set(
    creases.flatMap((crease) => alongCrease(told, crease).map(({ line }) => line))
  );
  if (along.size === 0) return told;
  return paperUnder(
    told.stretches.filter(({ line }) => !along.has(line)),
    told.within
  );
}

/** The sine of the most a crease turns off a line it lies under. One that turns off more crosses it, however short. */
const ONE_WAY = 0.05;

function runTheSameWay(a: Ends, b: Ends): boolean {
  const cross =
    (a.to.x - a.from.x) * (b.to.y - b.from.y) - (a.to.y - a.from.y) * (b.to.x - b.from.x);
  return Math.abs(cross) < ONE_WAY * lengthOf(a) * lengthOf(b);
}

const known = new WeakMap<DiagramStep, PaperUnderLines | null>();

/** Null for a step without lines of its author's, or whose picture does not show how its paper lies. */
function paperUnderLines(step: DiagramStep): PaperUnderLines | null {
  let kept = known.get(step);
  if (kept === undefined) known.set(step, (kept = readPaperUnderLines(step)));
  return kept;
}

function readPaperUnderLines(step: DiagramStep): PaperUnderLines | null {
  const lines = foldLinesOfAuthor(step);
  const faces = lines.length > 0 ? paperFacesOnce(step) : null;
  if (!faces) return null;
  const scale = scaleOf(faces);
  const sheet = unitOf(ringBounds(faces.paper.flat()));
  if (!(scale > 0 && sheet > 0)) return null;
  const { width, height } = stepWindow(step) ?? { width: 1, height: 1 };
  const share = ([x, y]: Pt) => ({ x: x / sheet, y: y / sheet });
  const stretches = lines.flatMap((line) => {
    const [a, b] = inPicture(step, line.from, line.to);
    return offTheSpread(faces, pointToScene(faces, a), pointToScene(faces, b))
      .flatMap((part) => layersAlong(faces, ...part))
      .map(([start, end]): PaperUnderLine => ({ from: share(start), to: share(end), line }));
  });
  const within = (BESIDE * Math.max(width, height) * unitOf(faces.bounds)) / (scale * sheet);
  return paperUnder(stretches, within);
}

/** Longer than any line across a picture, in its units. */
const ACROSS = 2;

/** A line's ends, in picture units. Where it runs to an enlarged step's frame it is only cut off, and goes on across the paper. */
function inPicture(step: DiagramStep, start: Pt, stop: Pt): [Pt, Pt] {
  const window = stepWindow(step);
  const frame = step.zoom?.frame;
  if (!window || !frame) return [start, stop];
  const [from, to] = [fromBox(window, start), fromBox(window, stop)];
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  if (!(length > 0)) return [from, to];
  const rim = ZOOM_LINE_OVERSHOOT * Math.max(window.width, window.height);
  const end = (at: Pt, other: Pt): Pt => {
    const on = (by: number): Pt => [
      at[0] + ((at[0] - other[0]) * by) / length,
      at[1] + ((at[1] - other[1]) * by) / length,
    ];
    return distanceOutside(frame, on(rim)) > 0 ? on(ACROSS) : at;
  };
  return [end(from, to), end(to, from)];
}

/** A line drawn on a picture where it lies before the layers are spread: by the layer it is drawn on, part by part. */
function offTheSpread(faces: StepFaces, a: Pt, b: Pt): [Pt, Pt][] {
  if (!faces.spread) return [[a, b]];
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const at = (share: number): Pt => [a[0] + share * (b[0] - a[0]), a[1] + share * (b[1] - a[1])];
  const layers = partsBetween(cutsAlong(faces, a, b, 'painted'), faces.epsilon / length, (middle) =>
    topDrawn(faces, at(middle))
  );
  return layers.map(({ start, end, is }) => [
    unspreadOn(faces, is, at(start)),
    unspreadOn(faces, is, at(end)),
  ]);
}
