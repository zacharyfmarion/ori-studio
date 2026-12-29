/**
 * A step drawn from a crease pattern as the Fold engine is told of it, to say
 * what was done to the paper since the step before
 * (`implementation-plans/recognise-folds-between-patterns.md`): the lines of
 * the pattern, and what the step's own picture shows of the paper they fold.
 * That is how each face lies and which side of it is up, and what was painted
 * over what.
 *
 * Pure.
 */
import { creaseRoleOf } from '../../cp-workspace/references/creaseRole';
import type { SheetStrokeRole } from '../../cp-workspace/sheets/sheetThumbnail';
import type { OristudioCpLineSegment } from '../../engine/oristudioCpTypes';
import { polygonArea, polygonCentroid, toPoint } from '../../fold/canvas/foldCanvasGeometry';
import { FOLD_DRAWN_LINE, type FoldDrawnStep } from '../../fold/engine/foldEngineRecogniseWire';
import { partialFoldDegrees } from '../../lib/foldAngle';
import type { Point } from '../../lib/geometry';
import type { PicturePoint } from '../annotate/annotationModel';
import {
  creasePatternSide,
  creasesFlipped,
  isLockedStep,
  type DiagramCpRender,
  type DiagramCpSource,
  type DiagramStep,
} from '../document/diagramDocument';
import type { creasesToMake } from '../foldLines/creasesToMake';
import { inSharesOf, sheetBoxOf } from '../foldLines/stepPattern';
import {
  facePlacement,
  holds,
  paperFacesOnce,
  poleOf,
  unspreadOn,
  type StepFaces,
} from '../zoom/zoomImprint';
import { facesSeenOver } from './seenOver';
import type { StepLines } from './stepLines';

/** A step that is drawn from a crease pattern. */
export type PatternStep = DiagramStep & { source: DiagramCpSource };

export interface StepPaper {
  /** What the engine is told, its places in pattern units about the middle of the sheet. */
  drawn: FoldDrawnStep;
  /** The same once the creases are made that the step tells to make; null for a step that tells of none. */
  creased: FoldDrawnStep | null;
  /** How many px of its picture a pattern unit is. */
  scale: number;
  /** Some places of the paper, and where the picture draws them: by these it is found on the paper once that is folded. */
  places: readonly PaperPlace[];
}

export interface PaperPlace {
  /** On the pattern, as in {@link StepPaper.drawn}. */
  at: PicturePoint;
  /** On the picture with no layers spread, in px, y down. */
  seen: PicturePoint;
}

/**
 * Whether a step is drawn from a crease pattern and its picture shows how its
 * paper lies: folded flat, or the pattern itself, which is the sheet. No
 * picture in 3D says so, nor one taken before pictures kept the faces of their
 * paper.
 */
export function showsItsPaper(step: DiagramStep): step is PatternStep {
  const { source, picture } = step;
  if (isLockedStep(step) || source?.kind !== 'cp' || picture?.kind !== 'scene') return false;
  const { mode } = source.render;
  return mode === 'crease-pattern' || (mode === 'folded-flat' && picture.paperFaces !== undefined);
}

/** Which creases the step tells to make ({@link creasesToMake}). */
export type CreasesToMake = ReturnType<typeof creasesToMake>;

/**
 * The paper of a step whose pattern has these lines; null where its faces do
 * not read, or some of them are folded part way. One shown as its crease
 * pattern is read as the sheet lying open (`openSheet.ts`), its folds still to
 * be made. So are the creases that the step tells to make.
 */
export function stepPaperOf(
  step: PatternStep,
  stepLines: StepLines,
  toMake: CreasesToMake = null
): StepPaper | null {
  const { render } = step.source;
  const open = render.mode === 'crease-pattern';
  const behind = isBackUnderFrontLines(render);
  if (!open && stepLines.lines.some(isFoldedPartWay)) return null;
  const pattern = patternTold(stepLines, { open, behind }, toMake);
  const faces = paperFacesOnce(step);
  const seen = faces ? facesSeen(faces, behind) : [];
  if (!pattern || !faces || seen.length === 0) return null;
  const painted = open ? [] : outlinesPainted(faces);
  let corners = 0;
  const rowOf = new Map(seen.map(({ face }, row) => [face, row]));
  // Where all it paints comes in an order, that says as much.
  const over = faces.clipped
    ? facesSeenOver(faces).map((pair) => pair.map((k) => rowOf.get(k)))
    : [];
  const largest = [...seen].sort((a, b) => b.area - a.area).slice(0, PLACES);
  const drawn: FoldDrawnStep = {
    lines: pattern.lines,
    kinds: pattern.kinds,
    faces: Float64Array.from(
      seen.flatMap(({ at, turn, level, front }) => [...at, turn, level, front ? 1 : 0])
    ),
    painted: Float64Array.from(painted.flat(2)),
    paintedEnds: Uint32Array.from(painted, (outline) => (corners += outline.length)),
    over: Uint32Array.from(
      over.flatMap(([upper, lower]) =>
        upper === undefined || lower === undefined ? [] : [upper, lower]
      )
    ),
  };
  return {
    drawn,
    creased: pattern.creased && { ...drawn, kinds: pattern.creased },
    scale: largest[0]!.scale,
    places: largest.map(({ at, seen }) => ({ at, seen })),
  };
}

// ---------------------------------------------------------------------------
// The pattern

/** How many places a picture is found by: the middles of its largest faces. */
const PLACES = 8;

/** As {@link FoldDrawnStep} has it. */
interface PatternTold extends Pick<FoldDrawnStep, 'lines' | 'kinds'> {
  /** Its kinds once the creases are made that the step tells to make; null where it tells of none. */
  creased: Uint8Array | null;
}

/**
 * `open` is whether the step is shown as its pattern, and `behind` whether
 * that is with each line across the sheet's middle from the paper that it
 * creases ({@link isBackUnderFrontLines}). A crease is told of by what is
 * drawn where its paper is seen.
 */
function patternTold(
  { lines, sheet }: StepLines,
  { open, behind }: { open: boolean; behind: boolean },
  toMake: CreasesToMake
): PatternTold | null {
  const box = sheetBoxOf(sheet.flat());
  if (!box) return null;
  const inShares = inSharesOf(box);
  const seenAt = ({ x, y }: Point) => inShares({ x: behind ? 2 * box.middle.x - x : x, y });
  const fromMiddle = ({ x, y }: Point) => [x - box.middle.x, y - box.middle.y];
  const kinds = lines.map((line) => kindOf(line, open));
  const told = lines.map(({ a, b }, k) =>
    kinds[k] === FOLD_DRAWN_LINE.crease && toMake
      ? toMake({ from: seenAt(a), to: seenAt(b) })
      : null
  );
  return {
    lines: Float64Array.from(lines.flatMap(({ a, b }) => [...fromMiddle(a), ...fromMiddle(b)])),
    kinds: Uint8Array.from(kinds, (kind, k) => (told[k] ? FOLD_DRAWN_LINE.toMake : kind)),
    creased: told.some((by) => by !== null)
      ? Uint8Array.from(kinds, (kind, k) =>
          told[k] === 'mountain' ? FOLD_DRAWN_LINE.creaseBehind : kind
        )
      : null,
  };
}

const KIND_OF: Record<SheetStrokeRole, number> = {
  edge: FOLD_DRAWN_LINE.edge,
  mountain: FOLD_DRAWN_LINE.mountain,
  valley: FOLD_DRAWN_LINE.valley,
  aux: FOLD_DRAWN_LINE.crease,
  unassigned: FOLD_DRAWN_LINE.crease,
};

const degreesOf = ({ fold_magnitude }: OristudioCpLineSegment) =>
  partialFoldDegrees(fold_magnitude);

/** A line as the engine names it: a fold of 0° lies flat, and any other on the open sheet is still to be made. */
function kindOf(line: OristudioCpLineSegment, open: boolean): number {
  const kind = degreesOf(line) === 0 ? FOLD_DRAWN_LINE.crease : KIND_OF[creaseRoleOf(line)];
  const isFold = kind === FOLD_DRAWN_LINE.mountain || kind === FOLD_DRAWN_LINE.valley;
  return open && isFold ? FOLD_DRAWN_LINE.toMake : kind;
}

const isFoldedPartWay = (line: OristudioCpLineSegment) => (degreesOf(line) ?? 0) > 0;

// ---------------------------------------------------------------------------
// The picture

interface SeenFace extends PaperPlace {
  /** Its number in the picture. */
  face: number;
  area: number;
  scale: number;
  /** As {@link FoldDrawnStep.faces} has them. */
  turn: number;
  level: number;
  front: boolean;
}

/**
 * Whether a crease pattern is drawn as from the front on the colour of the
 * paper's back. The sheet is seen from behind all the same, so what lies under
 * a line of it is the paper across the sheet's middle.
 */
export const isBackUnderFrontLines = (render: DiagramCpRender): boolean =>
  render.mode === 'crease-pattern' &&
  creasePatternSide(render) === 'back' &&
  !creasesFlipped(render);

function facesSeen(faces: StepFaces, behind: boolean): SeenFace[] {
  return faces.paper.flatMap((ring, face): SeenFace[] => {
    const area = polygonArea(ring.map(toPoint));
    const placement = area > 0 ? facePlacement(faces, face) : null;
    if (!placement) return [];
    const { a, reflected, scale } = placement;
    const at = middleOf(ring);
    const lies = { face, area, scale, seen: placement.apply(at), level: faces.levels[face]! };
    const turn = Math.atan2(-a[1], a[0]);
    return behind
      ? [{ ...lies, at: [-at[0], at[1]], turn: turn + Math.PI, front: false }]
      : [{ ...lies, at, turn, front: !reflected }];
  });
}

/** A place well inside a face. */
function middleOf(ring: PicturePoint[]): PicturePoint {
  const { x, y } = polygonCentroid(ring.map(toPoint));
  return holds(ring, [x, y], 0) ? [x, y] : poleOf(ring);
}

/**
 * The outlines a picture paints, each where it is on the paper, back to front.
 * None for a picture that keeps only the parts of its faces that show, which
 * come in no order (`seenOver.ts`).
 */
function outlinesPainted(faces: StepFaces): PicturePoint[][] {
  if (faces.clipped) return [];
  const whole = new Set<number>();
  const outlines: PicturePoint[][] = [];
  for (const { face, ring } of faces.pieces) {
    if (!whole.has(face)) {
      whole.add(face);
      if (!isRingOf(faces, face, ring)) return [];
      outlines.push(faces.paper[face]!);
      continue;
    }
    // A layer woven through others is painted once more where it comes out over one of them.
    const placement = facePlacement(faces, face);
    if (placement)
      outlines.push(ring.map((corner) => placement.invert(unspreadOn(faces, face, corner))));
  }
  return outlines;
}

/** Whether a piece of a picture is all of a face, as it is drawn. */
function isRingOf({ drawn, epsilon }: StepFaces, face: number, ring: readonly PicturePoint[]) {
  const whole = drawn[face] ?? [];
  return (
    whole.length === ring.length &&
    ring.every(([x, y], corner) => {
      const [u, v] = whole[corner]!;
      return Math.hypot(x - u, y - v) <= epsilon;
    })
  );
}
