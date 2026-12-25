import type { PreparedConnectedSpread } from '../../layer-spread/connectedScene';
/**
 * A Fold step's picture as a Diagram step keeps it (fold-workspace plan D11,
 * D17): made from what the Fold engine says of the step's states, through
 * the same paper-scene route every captured picture takes, so it is drawn in
 * the diagram's pens, measured, anchored and posed as a linked pattern's is.
 *
 * - **Units.** A Fold sheet's longer side is drawn as long as Edit draws its
 *   paper ({@link PATTERN_PER_SHEET_UNIT} pattern units), y down as Edit's
 *   model is — what every canvas shows of Fold's y-up frames — so a page
 *   sizes a Fold step and an Edit capture alike (D10).
 * - **Crease pattern.** The step's own state's creases (`creasePatternPaperScene`,
 *   Fold's own builder): the folds earlier steps made in the fold pens, the
 *   precreases in the aux pen, and — for the state before the step — the
 *   creases the step makes in the diagram pens, its instruction. About the
 *   sheet's middle, turned, on either side's colour; with Flip creases on
 *   the back, turned over side to side as a linked pattern's is.
 * - **Folded.** The state shown — the one the step folds from (`before`), or
 *   the one it lands (`after`) — is the kernel scene's shape already
 *   (`FoldScene`), taken into pattern units and, for the back, turned over:
 *   mirrored, every stack read from the other end, every face's other side
 *   up. Then `flatScenePicture`, with its faces on the paper.
 * - **Marks.** Before a fold, its line and its arrow, from the engine's
 *   picture of the step (`FoldActionGeometry`) — before a collapse, every
 *   mountain and valley it folds — as the Diagram's own
 *   annotations, tagged as the source's (`imported: 'untouched'`) so a
 *   refresh brings the step's own again and the author's stay. Drawn on the
 *   folded picture, which is in the frame they are given in. Every fold
 *   arrow of the step — a run's every step's — is then laid as diagrams draw
 *   it, all of them on the one picture together (`foldArrowLooks.ts`).
 *
 * Pure: no React, no store, no engine.
 */

import type { OristudioCpFoldedPaperScene } from '../../engine/oristudioCpTypes';
import { insideConvex, polygonArea } from '../../fold/canvas/foldCanvasGeometry';
import { creasePatternPaperScene } from '../../fold/canvas/foldPaneScenes';
import {
  flatSceneOf,
  type FoldGrip,
  type FoldScene,
  type FoldSceneCrease,
  type FoldStateScene,
} from '../../fold/engine/foldEngineWire';
import { overlap } from '../../fold/repeat/repeatGeometry';
import { foldStatePatternThumbnail } from '../../fold/sequence/foldStateFrame';
import { ORIEDITA_PAPER_SIZE } from '../../lib/creasePatternViewport';
import { turnClockwise, type Point } from '../../lib/geometry';
import type { PaperLineRole, PaperScene, ScenePoint } from '../../lib/paper/paperScene';
import {
  storedSheetThumbnail,
  type SheetThumbnail,
} from '../../cp-workspace/sheets/sheetThumbnail';
import { pictureMove } from '../annotate/annotationCarry';
import {
  arrowApex,
  bendAwayFrom,
  carryAnnotation,
  createAnnotation,
  MAX_BEHIND_LAYERS,
  MAX_SHADE_CORNERS,
  shadeHasArea,
  sinkArrowOf,
  withPushLook,
  withShadeCorners,
  type PictureFrame,
  type PicturePoint,
} from '../annotate/annotationModel';
import { mmInPictureUnits } from '../annotate/canvasInk';
import { pictureGeometry, type PictureLayers } from '../annotate/pictureGeometry';
import { flatScenePicture, storeScene, type CapturedPicture } from '../capture/captureFolded';
import { CAPTURE_PX_PER_UNIT } from '../capture/captureGeometry';
import {
  creasePatternSide,
  creasesFlipped,
  randomDiagramId,
  type DiagramAnnotationKind,
  type DiagramCpRender,
  type DiagramFoldMoment,
  type DiagramIdFactory,
  type DiagramPleatKinks,
  type DiagramScenePicture,
  type DiagramStep,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { storedAnnotations } from '../document/diagramFile';
import { storedScene } from '../pictures/storedScene';
import {
  arcOverPaper,
  circledPoints,
  clearedReturns,
  drawnPathLength,
  facingItsCorner,
  FEWEST_TURNED,
  footWithin,
  isCircled,
  laidFoldArrows,
  SHORTEST_ARROW_PATH,
  shortOfCircles,
  standsOnTip,
  tipLoopInSight,
  TURNED,
  turnBetween,
  turnedBy,
  turnsOnto,
  type ArrowTail,
  type PictureEdge,
  type PictureLine,
  type PictureTip,
  type StepFoldArrow,
  type StepUnfold,
  type Turn,
} from './foldArrowLooks';
import { withDepths, type FoldMark } from './foldArrowUnder';
import { linesRunOn, type FoldMarkIds } from './foldLineRunOn';
import { repeatCalloutMark, type FoldRepeatCallout } from './foldRepeatCallout';
import type {
  FoldArrowTail,
  FoldFarthestCorner,
  FoldFreeEdge,
  FoldStepAction,
  FoldTipAcross,
} from './foldStepMarkPlan';
import { keepsMostOfItsLength, landsOffThePocket, tuckTail, type TuckTail } from './foldTuckTail';

/** Pattern units per Fold sheet unit: a Fold sheet the size Edit draws its paper. */
export const PATTERN_PER_SHEET_UNIT = ORIEDITA_PAPER_SIZE;

/** A Fold frame's point in pattern units, y down. */
export function sheetToPattern({ x, y }: Point): Point {
  return { x: x * PATTERN_PER_SHEET_UNIT, y: -y * PATTERN_PER_SHEET_UNIT };
}

/** A point of a scene seen from `side`: the back is the front mirrored left to right. */
function seenFrom(side: 'front' | 'back'): (point: Point) => Point {
  return side === 'back' ? ({ x, y }) => ({ x: -x, y }) : (point) => point;
}

/**
 * A Fold state's scene as the kernel's paper scene, in pattern units, seen
 * from `side`: the front as Fold shows it (its view applied), or the model
 * turned over — every point mirrored, every stack read from the other end and
 * every face showing its other side — as the kernel's back pass is. Where
 * each point lies on the sheet is the paper's, whichever side shows.
 */
export function foldScenePattern(
  scene: FoldScene,
  side: 'front' | 'back'
): OristudioCpFoldedPaperScene {
  const look = seenFrom(side);
  const place = (point: Point): Point => look(sheetToPattern(point));
  const back = side === 'back';
  return {
    schema_version: scene.schema_version,
    flipped: back ? !scene.flipped : scene.flipped,
    sheet: scene.sheet * PATTERN_PER_SHEET_UNIT,
    faces: scene.faces.map((face) => ({
      outline: face.outline.map(place),
      points: [...face.points],
      front_up: back ? !face.front_up : face.front_up,
      edges: face.edges.map((edge) => ({
        from: place(edge.from),
        to: place(edge.to),
        kind: edge.kind,
      })),
    })),
    subfaces: scene.subfaces.map((subface) => ({
      polygon: subface.polygon.map(place),
      faces_top_to_bottom: back
        ? [...subface.faces_top_to_bottom].reverse()
        : [...subface.faces_top_to_bottom],
    })),
    aux_lines: scene.aux_lines.map((line) => ({
      from: place(line.from),
      to: place(line.to),
      face: line.face,
    })),
    sheet_points: scene.sheet_points.map(sheetToPattern),
  };
}

/** The step's own state, whose creases its crease pattern and thumbnail draw: flat or 3D, whose creases are read alike. */
export interface FoldStepOwnState {
  scene: FoldStateScene;
  /** How many steps led to it (`FoldStateSummary.step`): what its creases' `made_at` counts. */
  step: number;
  /** The sheet's outline, counter-clockwise, in sheet coordinates. */
  sheet: readonly (readonly [number, number])[];
  /**
   * How many steps led to the state the step folds from — for a run of steps
   * drawn as one (`foldPrecreaseMerge.ts`), its last step's state `own`, the
   * state its first folds from. Every crease made since is the step's own (a
   * Repeat's every operation's, a run's every precrease's), and its crease
   * pattern draws them all as the instruction. One step before `step` when
   * absent.
   */
  since?: number;
  /**
   * The creases its crease pattern draws, where the engine's dates do not say
   * which are the step's own: a collapse's (`collapseCreases`). The scene's
   * when absent.
   */
  creases?: FoldSceneCrease[];
}

export interface FoldStepPictureInput {
  /**
   * The state the picture shows: the step's parent's for `before`, its own for
   * `after`. A flat state is drawn flat here; a 3D one in 3D
   * (`foldStep3dPicture.ts`).
   */
  shown: FoldStateScene;
  own: FoldStepOwnState;
  moment: DiagramFoldMoment;
  /**
   * What the step does — a run's first — on the state it folds from, its
   * marks placed by its references (`foldStepMarkPlan.ts`), or a collapse's
   * creases; null for a turn or a rotation.
   */
  action: FoldStepAction | null;
  /** Repeat's affected material in the starting pose, with localized callout words. */
  repeat?: FoldRepeatCallout;
  /**
   * What a run's later steps do, each in the frame `shown` is drawn in
   * (`foldPrecreaseMerge.ts`): their lines and arrows join the first's, on
   * the one picture. Absent for one step.
   */
  merged?: readonly FoldStepAction[];
}

export interface FoldStepPicture {
  captured: CapturedPicture;
  /** The step's own marks, in the picture's units, tagged as its source's; empty when it brings none. */
  marks: KnownDiagramAnnotation[];
  /** The step's crease pattern, small, as a step keeps it. */
  thumbnail: SheetThumbnail;
}

/** The step's crease pattern as a thumbnail, as the Fold strip draws it. */
export function foldStepThumbnail(own: FoldStepOwnState): SheetThumbnail {
  return foldStatePatternThumbnail(own.scene) ?? storedSheetThumbnail(null);
}

/** The middle of the sheet's box, in pattern units: what a crease pattern is turned about. */
function sheetMiddle(sheet: FoldStepOwnState['sheet']): Point {
  const placed = sheet.map(([x, y]) => sheetToPattern({ x, y }));
  const xs = placed.map((point) => point.x);
  const ys = placed.map((point) => point.y);
  return xs.length > 0
    ? { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }
    : { x: 0, y: 0 };
}

/**
 * The step's crease pattern, as `render` poses it: about the sheet's middle,
 * turned, on its side's colour. With Flip creases on the back the paper is
 * turned over side to side, as a linked pattern's is (`creasePatternScene`):
 * mirrored about the sheet's vertical middle before it is turned, and every
 * mountain drawn as a valley and every valley as a mountain.
 */
function creasePatternPicture(
  input: Pick<FoldStepPictureInput, 'own' | 'moment'>,
  render: Extract<DiagramCpRender, { mode: 'crease-pattern' }>
): CapturedPicture {
  const { own, moment } = input;
  const middle = sheetMiddle(own.sheet);
  const turn = turnClockwise(render.rotationDeg);
  const flipped = creasesFlipped(render);
  const across = flipped ? -1 : 1;
  const toScenePx = (point: Point): ScenePoint => {
    const placed = sheetToPattern(point);
    const turned = turn({ x: across * (placed.x - middle.x), y: placed.y - middle.y });
    return [turned.x * CAPTURE_PX_PER_UNIT, turned.y * CAPTURE_PX_PER_UNIT];
  };
  const { creases = own.scene.creases } = own;
  const pattern = { creases, crease_marks: own.scene.crease_marks };
  const scene = creasePatternPaperScene(pattern, {
    // Before the step its creases are its instruction; after it, folds like any.
    display: { stepCreases: moment === 'before', precreases: true },
    sheet: own.sheet,
    step: own.step,
    ...(own.since !== undefined ? { since: own.since } : {}),
    place: { toScenePx, sheetPx: PATTERN_PER_SHEET_UNIT * CAPTURE_PX_PER_UNIT },
    side: creasePatternSide(render),
  });
  return storeScene(flipped ? withFoldsTurnedOver(scene) : scene, CAPTURE_PX_PER_UNIT, null);
}

/** A fold's pen seen from the paper's other side: a mountain is a valley there, and a valley a mountain. */
const TURNED_OVER_ROLE: Partial<Record<PaperLineRole, PaperLineRole>> = {
  mountain: 'valley',
  valley: 'mountain',
  'diagram-mountain': 'diagram-valley',
  'diagram-valley': 'diagram-mountain',
};

/** `scene` with every mountain and valley swapped, the instruction's with them; every item where it was. */
function withFoldsTurnedOver(scene: PaperScene): PaperScene {
  return {
    ...scene,
    items: scene.items.map((item) =>
      item.kind === 'line' ? { ...item, role: TURNED_OVER_ROLE[item.role] ?? item.role } : item
    ),
  };
}

/** The stored scene a captured picture draws, for the frame its marks are in. */
function capturedScene(captured: CapturedPicture): PaperScene | null {
  if (captured.kind === 'over-budget') return captured.scene;
  return captured.picture.kind === 'scene' ? storedScene(captured.picture) : null;
}

/** Whether a point of the picture, in its units, lies on its paper: on a face of the scene it is drawn from. */
function paperTest(scene: PaperScene, longer: number): (point: PicturePoint) => boolean {
  const { minX, minY } = scene.bounds;
  const rings = scene.items.flatMap((item) => (item.kind === 'face' ? item.rings : []));
  return ([u, v]) => {
    const [x, y] = [minX + u * longer, minY + v * longer];
    let inside = false;
    for (const ring of rings) {
      for (let k = 0, j = ring.length - 1; k < ring.length; j = k, k += 1) {
        const [ax, ay] = ring[k]!;
        const [bx, by] = ring[j]!;
        if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside;
      }
      if (inside) return true;
    }
    return false;
  };
}

/**
 * The lines the picture draws, in its units — every line of the scene, and
 * the outline of every face that draws its own, each said an edge of the
 * paper or not (`foldArrowLooks.ts`, rules 10 and 11, which keep heads and
 * arcs off them). Only the pieces the page shows: a face painted after a line
 * covers what of it lies inside that face, more than a hair from its outline.
 */
function pictureLines(scene: PaperScene, longer: number): PictureLine[] {
  const { minX, minY } = scene.bounds;
  const at = ([x, y]: ScenePoint): PicturePoint => [(x - minX) / longer, (y - minY) / longer];
  const faces = scene.items.flatMap((item, index) => {
    if (item.kind !== 'face' || item.hidden) return [];
    const rings = item.rings.map((ring) => ring.map(at));
    const points = rings.flat();
    const box = {
      minU: Math.min(...points.map(([u]) => u)),
      maxU: Math.max(...points.map(([u]) => u)),
      minV: Math.min(...points.map(([, v]) => v)),
      maxV: Math.max(...points.map(([, v]) => v)),
    };
    return [{ index, rings, box }];
  });
  const hair = mmInPictureUnits(0.1);
  const covered = (point: PicturePoint, after: number) =>
    faces.some(({ index, rings, box }) => {
      const [u, v] = point;
      if (index <= after || u < box.minU || u > box.maxU || v < box.minV || v > box.maxV)
        return false;
      let inside = false;
      let near = Infinity;
      for (const ring of rings) {
        for (let k = 0, j = ring.length - 1; k < ring.length; j = k, k += 1) {
          const [au, av] = ring[k]!;
          const [bu, bv] = ring[j]!;
          if (av > v !== bv > v && u < au + ((v - av) / (bv - av)) * (bu - au)) inside = !inside;
          near = Math.min(near, distanceToSegment(point, ring[k]!, ring[j]!));
        }
      }
      return inside && near > hair;
    });
  const lines: PictureLine[] = [];
  const shown = (a: PicturePoint, b: PicturePoint, edge: boolean, after: number) => {
    const count = Math.max(
      1,
      Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / mmInPictureUnits(0.5))
    );
    let start: PicturePoint | null = null;
    let last: PicturePoint = a;
    for (let k = 0; k <= count; k += 1) {
      const point: PicturePoint = [
        a[0] + ((b[0] - a[0]) * k) / count,
        a[1] + ((b[1] - a[1]) * k) / count,
      ];
      const shows = !covered(point, after);
      if (shows && !start) start = point;
      if (!shows && start) {
        lines.push({ a: start, b: last, edge });
        start = null;
      }
      last = point;
    }
    if (start) lines.push({ a: start, b, edge });
  };
  for (const [index, item] of scene.items.entries()) {
    if (item.kind === 'line' && !item.hidden) {
      shown(at(item.a), at(item.b), item.role === 'edge', index);
    } else if (item.kind === 'face' && !item.hidden && item.outline) {
      for (const ring of item.rings) {
        for (const [k, point] of ring.entries()) {
          shown(at(point), at(ring[(k + 1) % ring.length]!), item.outline === 'edge', index);
        }
      }
    }
  }
  return lines;
}

/**
 * The creases and edges the picture draws, in its units — each line the scene
 * shows, and each edge of a face that draws its own outline, whole — which a
 * plain arc keeps off (`foldArrowLooks.ts`, rule 9).
 */
function drawnLines(scene: PaperScene, longer: number): [PicturePoint, PicturePoint][] {
  const { minX, minY } = scene.bounds;
  const at = ([x, y]: ScenePoint): PicturePoint => [(x - minX) / longer, (y - minY) / longer];
  return scene.items.flatMap((item): [PicturePoint, PicturePoint][] => {
    if (item.hidden) return [];
    if (item.kind === 'line') return [[at(item.a), at(item.b)]];
    if (item.kind !== 'face' || !item.outline) return [];
    return item.rings.flatMap((ring) =>
      ring.map((point, k): [PicturePoint, PicturePoint] => [
        at(point),
        at(ring[(k + 1) % ring.length]!),
      ])
    );
  });
}

/** How close to a line, in picture units, an arrow's arc runs along it rather than past it. */
const ALONG_A_LINE = 0.012;

function distanceToSegment(
  [x, y]: PicturePoint,
  [ax, ay]: PicturePoint,
  [bx, by]: PicturePoint
): number {
  const length2 = (bx - ax) ** 2 + (by - ay) ** 2;
  const t =
    length2 > 0
      ? Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length2))
      : 0;
  return Math.hypot(x - (ax + (bx - ax) * t), y - (ay + (by - ay) * t));
}

/**
 * A fold arrow bowed the way that keeps more of it over the paper, and then
 * the way that runs along fewer of the step's lines: the way a new arrow bows
 * (away from the picture's middle), unless the other way does better. Over
 * the paper means its arc's apex and the stretch beyond it, and beside its
 * ends on the bowed side, where a fold-and-unfold arrow's return runs; along
 * a line, the points of its arc that lie on one of `lines`.
 */
function bowedOverPaper(
  arrow: KnownDiagramAnnotation,
  onPaper: (point: PicturePoint) => boolean,
  lines: readonly (readonly [PicturePoint, PicturePoint])[]
): KnownDiagramAnnotation {
  const { bend, from, to } = arrow;
  if (bend === undefined) return arrow;
  const chord = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const middle: PicturePoint = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
  const score = (sagitta: number) => {
    const apex = arrowApex(from, to, sagitta);
    if (!(Math.hypot(apex[0] - middle[0], apex[1] - middle[1]) > 0) || !(chord > 0)) return 0;
    const kept = arcOverPaper(from, to, sagitta, onPaper);
    // The arc, near enough: the parabola through its ends and its apex.
    const control: PicturePoint = [2 * apex[0] - middle[0], 2 * apex[1] - middle[1]];
    let along = 0;
    for (let k = 1; k < 10; k += 1) {
      const t = k / 10;
      const point: PicturePoint = [
        (1 - t) ** 2 * from[0] + 2 * t * (1 - t) * control[0] + t ** 2 * to[0],
        (1 - t) ** 2 * from[1] + 2 * t * (1 - t) * control[1] + t ** 2 * to[1],
      ];
      if (lines.some(([a, b]) => distanceToSegment(point, a, b) < ALONG_A_LINE)) along += 1;
    }
    return kept * 10 - along;
  };
  return score(-bend) > score(bend) ? { ...arrow, bend: -bend } : arrow;
}

/**
 * A tuck's pocket on the picture (`foldTuckPocket.ts`): each ring of the scene
 * frame placed by `toPicture`. Null when no ring closes an area.
 */
function picturePocket(
  rings: readonly (readonly Point[])[],
  toPicture: StepPlace['toPicture']
): [number, number][][] | null {
  const closed = rings.filter((ring) => polygonArea(ring) > 0);
  if (closed.length === 0) return null;
  return closed.map((ring) => ring.map((point): [number, number] => [...toPicture(point)]));
}

/**
 * A shade on `corners`, its colour Auto: null when they close no area, or more
 * corners than a shade has, which a pushed-in area of any point should never
 * need — none, rather than a shape cut short.
 */
function shadeOn(
  corners: readonly PicturePoint[],
  newId: DiagramIdFactory
): KnownDiagramAnnotation | null {
  const first = corners[0];
  if (!first || corners.length > MAX_SHADE_CORNERS || !shadeHasArea(corners)) return null;
  return withShadeCorners(
    { id: newId('annotation'), kind: 'shade', from: [...first], to: [...first] },
    corners
  );
}

/**
 * The step's marks on the flat picture `captured` is: each of `actions`' —
 * one step's, or a run's every step's — in turn ({@link actionMarks}), or
 * with a Repeat's callout its own first. Folds that mirror each other draw
 * mirror-image arrows ({@link mirroredFolds}), and a turn of folds whose
 * arrows the engine's grips do not all turn — one arrow short, or two
 * mirrored pairs — is completed ({@link completedTurns}). Then every fold
 * arrow among them laid as diagrams draw it, against all the rest
 * (`foldArrowLooks.ts`): hooked or not, on its side, a mountain fold's round
 * the free edge of the paper it moves, a rabbit ear's stopped short where two
 * heads land on one point, a mirrored pair kept mirror images
 * ({@link keptMirrorImages}). An arrow then drawn too short, its ends set in
 * and every move made, is left out ({@link shortArrows}) — but only once it is
 * placed where its paper gives it the most room: one too short where it was
 * placed is drawn from there instead, where the plan says one
 * ({@link RoomierArrow}), and the step drawn again. `cells` are the cells of
 * the state the picture shows, in its scene
 * frame: the paper it draws, which a fold's share of the paper it moves is
 * measured against. With the marks, the ids of each fold's own: what a fold
 * line runs on across ({@link withLinesRunOn}).
 */
export function foldStepMarks(
  actions: readonly FoldStepAction[],
  captured: CapturedPicture,
  render: Extract<DiagramCpRender, { mode: 'folded-flat' }>,
  newId: DiagramIdFactory = randomDiagramId,
  repeat?: FoldRepeatCallout,
  cells: readonly { polygon: readonly Point[] }[] = []
): FoldStepMarks {
  const scene = capturedScene(captured);
  const framed = scene && sceneFrame(scene);
  if (!scene || !framed) return { marks: [], folds: [] };
  const { minX, minY } = scene.bounds;
  const { longer, frame } = framed;
  const look = seenFrom(render.side);
  const turn = turnClockwise(render.rotationDeg);
  const toPicture = (point: Point): PicturePoint => {
    const turned = turn(look(sheetToPattern(point)));
    return [
      (turned.x * CAPTURE_PX_PER_UNIT - minX) / longer,
      (turned.y * CAPTURE_PX_PER_UNIT - minY) / longer,
    ];
  };
  const marks: KnownDiagramAnnotation[] = [];
  const arrows: PlacedArrow[] = [];
  if (repeat) {
    const callout = repeatCalloutMark(repeat, frame, toPicture, render.side, newId);
    if (callout) marks.push(callout);
  }
  const place: StepPlace = {
    frame,
    toPicture,
    onPaper: paperTest(scene, longer),
    back: render.side === 'back',
  };
  // One ear's arrows start where its incircle touches its legs; two or more ears' at their legs' middles.
  const ears = actions.filter((action) => action.earGrips).length;
  const shared = sharedCorners(actions, place);
  const leftOutIfShort: number[] = [];
  const roomier: RoomierArrow[] = [];
  const unfolds: UnfoldArrow[] = [];
  const folds: FoldMarkIds[] = [];
  for (const action of actions) {
    const own = actionMarks(action, place, newId, ears, shared);
    const placed = own.arrows.map((arrow) => ({ ...arrow, index: arrow.index + marks.length }));
    arrows.push(...placed);
    leftOutIfShort.push(...own.leftOutIfShort.map((index) => index + marks.length));
    roomier.push(...own.roomier.map((each) => ({ ...each, index: each.index + marks.length })));
    marks.push(...own.marks);
    // Laid, mirrored, turned or drawn where there is more room, every mark keeps its id.
    folds.push(new Set(own.marks.map(({ id }) => id)));
    if (action.kind === 'precrease' && action.line) {
      const line = [toPicture(action.line[0]), toPicture(action.line[1])] as const;
      for (const arrow of placed)
        unfolds.push({ index: arrow.index, line, corner: arrow.tail?.on === 'corner' });
    }
  }
  const looks = {
    frame,
    onPaper: place.onPaper,
    front: !place.back,
    paperArea: cells.reduce(
      (sum, { polygon }) => sum + polygonArea(polygon.map(toPicture).map(([x, y]) => ({ x, y }))),
      0
    ),
    lines: pictureLines(scene, longer),
    drawnLines: drawnLines(scene, longer),
  };
  const lines = sceneLines(scene, longer);
  // The step's marks as drawn from its arrows as placed, and the ids of the arrows left out as too short.
  const drawn = (
    stepMarks: readonly KnownDiagramAnnotation[],
    stepArrows: readonly PlacedArrow[],
    placedUnfolds: readonly UnfoldArrow[]
  ) => {
    const halves = ownHalves(stepMarks, stepArrows, placedUnfolds, place);
    const lands = landingLines(halves.marks, halves.unfolds, lines);
    const crossed = crossedAtTheMiddle(halves.marks, halves.unfolds, place.onPaper);
    const mirroredSet = mirroredFolds(crossed, halves.arrows, halves.unfolds, place);
    const turned = completedTurns(mirroredSet.marks, mirroredSet.arrows);
    const { pairs } = mirroredSet;
    const mirroredIds = pairs.map(({ ids }) => ids);
    const unfoldsLaid = stepUnfolds(halves.marks, halves.unfolds, lands, halves.arrows);
    // Laid, each fold-and-unfold arrow's turn stopped short of the line it lands on and its return kept off the
    // lines, and mirrored folds' arrows kept mirror images.
    const laidAndTurned = (
      laidMarks: readonly KnownDiagramAnnotation[],
      laidArrows: readonly PlacedArrow[]
    ) =>
      keptMirrorImages(
        clearedReturns(
          turnsShort(
            laidFoldArrows(laidMarks, laidArrows, looks, mirroredIds, longEnoughToDraw),
            lands
          ),
          unfoldsLaid,
          looks,
          mirroredIds,
          longEnoughToDraw
        ),
        turned.marks,
        pairs
      );
    const firstLaid = laidAndTurned(turned.marks, turned.arrows);
    // An arrow whose whole path, as laid, is drawn shorter than 1.5 of its head is left out, its line saying the
    // fold alone; the step's other arrows are then laid again without it. Measured once laid — its look chosen, its
    // ends set in, and every move made — so an arrow its set-in or its head's clearance shortens may be left out: none
    // is laid again to keep it drawn (owner, round 7). Found by id: the looks leave out a reverse fold's arc wholly
    // over the model, so a mark's place among them is not its place.
    const short = shortArrows(
      firstLaid,
      leftOutIfShort.map((index) => turned.marks[index]!.id),
      pairs
    );
    const kept =
      short.size > 0
        ? withoutMarks(
            turned.marks,
            turned.arrows,
            new Set(turned.marks.flatMap((mark, k) => (short.has(mark.id) ? [k] : [])))
          )
        : null;
    return { laid: kept ? laidAndTurned(kept.marks, kept.arrows) : firstLaid, short };
  };
  const first = drawn(marks, arrows, unfolds);
  // Room before removal: an arrow too short where it was placed is drawn where its paper gives it the most room
  // instead, and the step drawn again; only one too short there too is left out.
  const roomy = roomier.filter(({ mark }) => first.short.has(mark.id));
  const laid =
    roomy.length > 0 ? drawn(...withRoomierArrows(marks, arrows, unfolds, roomy)).laid : first.laid;
  return { marks: laid, folds };
}

/** A step's marks as laid, and the ids of each of its folds' own marks: its lines, and the arrows that cross them. */
interface FoldStepMarks {
  marks: readonly FoldMark[];
  folds: FoldMarkIds[];
}

/**
 * Where the space a flat picture's marks are drawn in, y up, lies on the Fold
 * state it shows from the front: the point its origin is at, and how long one
 * of its units is; and how far the picture goes in it. Null for a picture with
 * no extent.
 */
export function pictureOnState(
  captured: CapturedPicture
): { origin: Point; unit: number; frame: PictureFrame } | null {
  const scene = capturedScene(captured);
  const framed = scene && sceneFrame(scene);
  if (!scene || !framed) return null;
  const pxPerUnit = PATTERN_PER_SHEET_UNIT * CAPTURE_PX_PER_UNIT;
  const { minX, minY } = scene.bounds;
  return {
    origin: { x: minX / pxPerUnit, y: -minY / pxPerUnit },
    unit: framed.longer / pxPerUnit,
    frame: framed.frame,
  };
}

/** A scene's picture frame, its longer side 1, and how long that side is in the scene's units; null for a scene with no extent. */
function sceneFrame(scene: PaperScene): { longer: number; frame: PictureFrame } | null {
  const { minX, minY, maxX, maxY } = scene.bounds;
  const longer = Math.max(maxX - minX, maxY - minY);
  if (!(longer > 0)) return null;
  return { longer, frame: { width: (maxX - minX) / longer, height: (maxY - minY) / longer } };
}

/**
 * `marks` with every fold line too short to read at the smallest print run on
 * past its ends (`foldLineRunOn.ts`), measured on the picture as `captured`
 * draws it — spread, where it is — so the paper past a line's ends, and the
 * marks in its way, are the ones the page shows; each across its own fold's
 * arrows, `folds` saying which those are.
 */
function withLinesRunOn(
  marks: KnownDiagramAnnotation[],
  captured: CapturedPicture,
  folds: readonly FoldMarkIds[]
): KnownDiagramAnnotation[] {
  const scene = capturedScene(captured);
  const framed = scene && sceneFrame(scene);
  if (!scene || !framed) return marks;
  return linesRunOn(marks, { onPaper: paperTest(scene, framed.longer) }, folds);
}

/** How far short of the line it lands on a there-and-back arrow turns, at a 50 mm frame: 1.5 mm. */
const TURN_SHORT = mmInPictureUnits(1.5);
/** How near a line, in picture units, a landing point lies on it. */
const ON_A_LINE = mmInPictureUnits(0.3);
/** How far off the line it landed on a turn may have been moved since, and still be turned short of it. */
const STILL_ON_THE_LINE = mmInPictureUnits(1);
/** How far a plain arc's tail on an edge is set in square from it (`foldArrowLooks.ts`, rule 1). */
const TAIL_SET_IN = mmInPictureUnits(3);
/** The shortest arrow, before its ends are set in, that a fold drawn in its own half takes over a shared tip. */
const SHORTEST_OWN_HALF = mmInPictureUnits(8);

/** The lines a step's picture draws — creases and edges — in its units. */
function sceneLines(scene: PaperScene, longer: number): (readonly [PicturePoint, PicturePoint])[] {
  const { minX, minY } = scene.bounds;
  const at = ([x, y]: ScenePoint): PicturePoint => [(x - minX) / longer, (y - minY) / longer];
  return scene.items.flatMap((item): (readonly [PicturePoint, PicturePoint])[] => {
    if (item.kind === 'line')
      return item.role.startsWith('diagram-') ? [] : [[at(item.a), at(item.b)]];
    if (item.kind !== 'face' || !item.outline) return [];
    return item.rings.flatMap((ring) =>
      ring.map((point, k) => [at(point), at(ring[(k + 1) % ring.length]!)] as const)
    );
  });
}

/**
 * The line each fold-and-unfold arrow lands on, by its mark's id — a line the
 * picture draws through where its paper lands, the one it meets most squarely
 * where several do.
 */
function landingLines(
  marks: readonly KnownDiagramAnnotation[],
  unfolds: readonly UnfoldArrow[],
  lines: readonly (readonly [PicturePoint, PicturePoint])[]
): Map<string, readonly [PicturePoint, PicturePoint]> {
  const lands = new Map<string, readonly [PicturePoint, PicturePoint]>();
  for (const { index } of unfolds) {
    const mark = marks[index];
    if (!mark) continue;
    const chord = distance(mark.from, mark.to);
    if (!(chord > 0)) continue;
    const way: PicturePoint = [
      (mark.to[0] - mark.from[0]) / chord,
      (mark.to[1] - mark.from[1]) / chord,
    ];
    let best: { line: readonly [PicturePoint, PicturePoint]; square: number } | null = null;
    for (const line of lines) {
      const length = distance(line[0], line[1]);
      if (!(length > 0) || distanceToSegment(mark.to, line[0], line[1]) > ON_A_LINE) continue;
      const along: PicturePoint = [
        (line[1][0] - line[0][0]) / length,
        (line[1][1] - line[0][1]) / length,
      ];
      const square = Math.abs(along[0] * way[1] - along[1] * way[0]);
      if (!best || square > best.square) best = { line, square };
    }
    if (best) lands.set(mark.id, best.line);
  }
  return lands;
}

/**
 * The step's fold-and-unfold arrows as rule 12 keeps their returns clear
 * (`foldArrowLooks.ts`): each by its mark's id, with its fold's line, the
 * line it lands on and, for a segment precrease, the segment its arrow
 * crosses (`creased`).
 */
function stepUnfolds(
  marks: readonly KnownDiagramAnnotation[],
  unfolds: readonly UnfoldArrow[],
  lands: ReadonlyMap<string, readonly [PicturePoint, PicturePoint]>,
  arrows: readonly PlacedArrow[]
): StepUnfold[] {
  return unfolds.flatMap(({ index, line }) => {
    const mark = marks[index];
    const creased = arrows.find((arrow) => arrow.index === index)?.creased;
    return mark
      ? [{ id: mark.id, line, lands: lands.get(mark.id) ?? null, ...(creased ? { creased } : {}) }]
      : [];
  });
}

/**
 * Every fold-and-unfold arrow's turn — its far end, where it turns back —
 * stopped {@link TURN_SHORT} short of the line it lands on, on its own side:
 * the side its tail is on, or for an arrow that runs along the line, the side
 * it bows or loops to. Not one at a circle marking that exact point, which it
 * stays joined to, nor one that already turns as far short.
 */
function turnsShort(
  marks: readonly KnownDiagramAnnotation[],
  lands: ReadonlyMap<string, readonly [PicturePoint, PicturePoint]>
): KnownDiagramAnnotation[] {
  const circles = circledPoints(marks);
  return marks.map((mark) => {
    const line = lands.get(mark.id);
    if (mark.kind !== 'fold-unfold-arrow' || !line) return mark;
    if (isCircled(circles, mark.to)) return mark;
    const [a, b] = line;
    const length = distance(a, b);
    const chord = distance(mark.from, mark.to);
    if (!(length > 0) || !(chord > 0)) return mark;
    const along: PicturePoint = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    const normal: PicturePoint = [-along[1], along[0]];
    const across = (point: PicturePoint) =>
      (point[0] - a[0]) * normal[0] + (point[1] - a[1]) * normal[1];
    const off = across(mark.to);
    if (Math.abs(off) > STILL_ON_THE_LINE) return mark;
    const way: PicturePoint = [
      (mark.to[0] - mark.from[0]) / chord,
      (mark.to[1] - mark.from[1]) / chord,
    ];
    const tail = across(mark.from);
    // Along the line, the side it bows or loops to: a positive bend's, the left of its travel as the page shows it.
    const bows = (mark.bend ?? 1) < 0 ? -1 : 1;
    const out: PicturePoint = [way[1] * bows, -way[0] * bows];
    const crosses = Math.abs(along[0] * way[1] - along[1] * way[0]) > Math.sin(Math.PI / 9);
    const side = Math.sign(
      crosses && Math.abs(tail) > TURN_SHORT ? tail : out[0] * normal[0] + out[1] * normal[1]
    );
    if (side === 0 || side * off >= TURN_SHORT) return mark;
    const by = side * TURN_SHORT - off;
    return { ...mark, to: [mark.to[0] + normal[0] * by, mark.to[1] + normal[1] * by] };
  });
}

/**
 * Fold-and-unfold arrows that would share their farthest tip, their lines
 * each other's mirror image, run each in its own half: from the edge of its
 * own flap, across its own line — within the segment it creases, for a
 * precrease of a segment (`creased`) — to where its own fold lands that edge,
 * {@link TURN_SHORT} or more short of the mirror between them — the longest
 * such arrow, its tail and head both on its own side of the mirror. A pair
 * whose lines no mirror lays on each other, in a mirror the paper is its own
 * image in, keeps its tip.
 */
function ownHalves(
  marks: readonly KnownDiagramAnnotation[],
  arrows: readonly PlacedArrow[],
  unfolds: readonly UnfoldArrow[],
  place: StepPlace
): { marks: KnownDiagramAnnotation[]; arrows: PlacedArrow[]; unfolds: UnfoldArrow[] } {
  const out = { marks: [...marks], arrows: [...arrows], unfolds: [...unfolds] };
  for (const [i, own] of unfolds.entries()) {
    const mark = marks[own.index];
    const k = arrows.findIndex((arrow) => arrow.index === own.index);
    const placed = arrows[k];
    if (!mark || !placed || placed.tail?.on !== 'corner') continue;
    const partner = unfolds.find((other, j) => {
      const theirs = marks[other.index];
      return j !== i && theirs !== undefined && distance(theirs.from, mark.from) <= TURNED;
    });
    if (!partner) continue;
    // A mirror pair as rule 3's symmetric set reads one: the paper is its own image in the mirror too. Read with a
    // hair's give, as on a square's diagonal the grid's points fall on the paper's edges and either side of them.
    const nearly: StepPlace = { ...place, onPaper: (point) => nearPaper(point, place) };
    const mirror = mirrorsBetween(own.line, partner.line).find((each) =>
      paperMirrored(each, nearly)
    );
    if (!mirror) continue;
    const normal: PicturePoint = [-mirror.along[1], mirror.along[0]];
    const across = (point: PicturePoint) =>
      (point[0] - mirror.at[0]) * normal[0] + (point[1] - mirror.at[1]) * normal[1];
    const middle: PicturePoint = [
      (own.line[0][0] + own.line[1][0]) / 2,
      (own.line[0][1] + own.line[1][1]) / 2,
    ];
    const side = Math.sign(across(middle));
    if (side === 0) continue;
    // Its own fold, as a mirror: the line itself.
    const length = distance(own.line[0], own.line[1]);
    if (!(length > 0)) continue;
    const fold: Mirror = {
      at: own.line[0],
      along: [
        (own.line[1][0] - own.line[0][0]) / length,
        (own.line[1][1] - own.line[0][1]) / length,
      ],
    };
    let best: { from: PicturePoint; to: PicturePoint; inward: PicturePoint } | null = null;
    for (const ring of placed.tail.flap) {
      for (const [n, p] of ring.entries()) {
        const q = ring[(n + 1) % ring.length]!;
        const edge = distance(p, q);
        if (!(edge > 0)) continue;
        // Square in from the edge, into its flap.
        const middleOfEdge: PicturePoint = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        const square: PicturePoint = [-(q[1] - p[1]) / edge, (q[0] - p[0]) / edge];
        const probe: PicturePoint = [
          middleOfEdge[0] + square[0] * 1e-4,
          middleOfEdge[1] + square[1] * 1e-4,
        ];
        const inward: PicturePoint = insideRing(probe, ring) ? square : [-square[0], -square[1]];
        for (let s = 0; s <= 48; s += 1) {
          const from: PicturePoint = [
            p[0] + ((q[0] - p[0]) * s) / 48,
            p[1] + ((q[1] - p[1]) * s) / 48,
          ];
          const to = inMirror(from, fold);
          // Its tail as it is drawn, set in square from the edge, stays on its own side too.
          const setIn: PicturePoint = [
            from[0] + inward[0] * TAIL_SET_IN,
            from[1] + inward[1] * TAIL_SET_IN,
          ];
          if (side * across(from) < TURN_SHORT || side * across(to) < TURN_SHORT) continue;
          if (side * across(setIn) < TURN_SHORT || !place.onPaper(setIn)) continue;
          if (!nearPaper(to, place)) continue;
          // Square across its line, it crosses where `from`'s foot is: a segment's, within it.
          if (placed.creased && !footWithin(placed.creased, from)) continue;
          if (!best || distance(from, to) > distance(best.from, best.to))
            best = { from, to, inward };
        }
      }
    }
    // Too short to be read as an arrow in its own half: it keeps the tip it shares.
    if (!best || !(distance(best.from, best.to) >= SHORTEST_OWN_HALF)) continue;
    out.marks[own.index] = { ...mark, from: best.from, to: best.to };
    out.arrows[k] = { ...placed, tail: { on: 'edge', inward: best.inward } };
    out.unfolds[i] = { ...own, corner: false };
  }
  return out;
}

/** Whether a point lies inside a ring, by the even-odd rule. */
function insideRing([x, y]: PicturePoint, ring: readonly PicturePoint[]): boolean {
  let inside = false;
  for (let k = 0, j = ring.length - 1; k < ring.length; j = k, k += 1) {
    const [ax, ay] = ring[k]!;
    const [bx, by] = ring[j]!;
    if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside;
  }
  return inside;
}

/** A fold-and-unfold arrow of a step, with its fold's line on the picture and whether its tail is at a corner. */
interface UnfoldArrow {
  index: number;
  line: readonly [PicturePoint, PicturePoint];
  corner: boolean;
}

/** How near, as a share of the longer side of a step's picture, two lines cross to their middles to cross at them. */
const AT_THE_MIDDLE = 0.02;

/** Where the whole lines through two pairs of points cross; null where they run parallel. */
function linesCross(
  [a, b]: readonly [PicturePoint, PicturePoint],
  [c, d]: readonly [PicturePoint, PicturePoint]
): PicturePoint | null {
  const r: PicturePoint = [b[0] - a[0], b[1] - a[1]];
  const s: PicturePoint = [d[0] - c[0], d[1] - c[1]];
  const across = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(across) < 1e-12) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / across;
  return [a[0] + r[0] * t, a[1] + r[1] * t];
}

/**
 * A step's fold-and-unfold arrows as a symmetric set: where two of its lines
 * cross at their middles, each arrow not drawn from a corner slides along its
 * line until its chord crosses the line where the two lines cross — so the two
 * arrows cross at the middle, as a sheet's two middle lines are drawn. An
 * arrow from a corner keeps its corner, the longest way its paper travels; a
 * diagonal's corner already lies square across from the middle. One that
 * starts on a circled point stays on it.
 */
function crossedAtTheMiddle(
  marks: readonly KnownDiagramAnnotation[],
  unfolds: readonly UnfoldArrow[],
  onPaper: (point: PicturePoint) => boolean
): KnownDiagramAnnotation[] {
  const out = [...marks];
  const circles = circledPoints(marks);
  const middle = ([a, b]: readonly [PicturePoint, PicturePoint]): PicturePoint => [
    (a[0] + b[0]) / 2,
    (a[1] + b[1]) / 2,
  ];
  for (const [i, own] of unfolds.entries()) {
    if (own.corner || isCircled(circles, out[own.index]!.from)) continue;
    for (const [j, other] of unfolds.entries()) {
      if (i === j) continue;
      const at = linesCross(own.line, other.line);
      if (!at) continue;
      if (distance(at, middle(own.line)) > AT_THE_MIDDLE) continue;
      if (distance(at, middle(other.line)) > AT_THE_MIDDLE) continue;
      const mark = out[own.index]!;
      const chord = linesCross([mark.from, mark.to], own.line);
      if (!chord) continue;
      const by: PicturePoint = [at[0] - chord[0], at[1] - chord[1]];
      const from: PicturePoint = [mark.from[0] + by[0], mark.from[1] + by[1]];
      const to: PicturePoint = [mark.to[0] + by[0], mark.to[1] + by[1]];
      if (!onPaper(from) || !onPaper(to)) continue;
      out[own.index] = { ...mark, from, to };
      break;
    }
  }
  return out;
}

/** A mirror on the picture: a point on it, and the unit way along it. */
interface Mirror {
  at: PicturePoint;
  along: PicturePoint;
}

/** A point's mirror image in `mirror`. */
function inMirror([x, y]: PicturePoint, { at, along }: Mirror): PicturePoint {
  const t = (x - at[0]) * along[0] + (y - at[1]) * along[1];
  return [2 * (at[0] + along[0] * t) - x, 2 * (at[1] + along[1] * t) - y];
}

/** A way's mirror image in `mirror`: a unit vector stays one. */
function wayInMirror(v: PicturePoint, { along }: Mirror): PicturePoint {
  const t = 2 * (v[0] * along[0] + v[1] * along[1]);
  return [along[0] * t - v[0], along[1] * t - v[1]];
}

/** The mirrors that lay line `a` on line `b`, each end on one of the other's, to within {@link TURNED}. */
function mirrorsBetween(
  a: readonly [PicturePoint, PicturePoint],
  b: readonly [PicturePoint, PicturePoint]
): Mirror[] {
  const mirrors: Mirror[] = [];
  for (const [p, q] of [
    [b[0], b[1]],
    [b[1], b[0]],
  ] as const) {
    // The square bisector of an end and the end it lands on: of the first ends, or the second where the first meet.
    const [from, to] = distance(a[0], p) > TURNED ? [a[0], p] : [a[1], q];
    const length = distance(from, to);
    if (!(length > TURNED)) continue;
    const mirror: Mirror = {
      at: [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2],
      along: [-(to[1] - from[1]) / length, (to[0] - from[0]) / length],
    };
    if (
      distance(inMirror(a[0], mirror), p) <= TURNED &&
      distance(inMirror(a[1], mirror), q) <= TURNED
    )
      mirrors.push(mirror);
  }
  return mirrors;
}

/** The share of the paper a mirror must lay on paper for the paper to be its own mirror image: a hair of a fold off. */
const PAPER_MIRRORED = 0.97;

/** Whether the paper the picture draws is its own mirror image in `mirror`: read on a grid over the frame. */
function paperMirrored(mirror: Mirror, { frame, onPaper }: StepPlace): boolean {
  const count = 24;
  let [on, kept] = [0, 0];
  for (let i = 0; i < count; i += 1) {
    for (let j = 0; j < count; j += 1) {
      const point: PicturePoint = [
        ((i + 0.5) / count) * frame.width,
        ((j + 0.5) / count) * frame.height,
      ];
      if (!onPaper(point)) continue;
      on += 1;
      if (onPaper(inMirror(point, mirror))) kept += 1;
    }
  }
  return on > 0 && kept >= PAPER_MIRRORED * on;
}

/** Whether a point is on the paper or within {@link TURNED} of it: an end at a corner or on an edge counts. */
function nearPaper([x, y]: PicturePoint, { onPaper }: StepPlace): boolean {
  return [
    [0, 0],
    [TURNED, 0],
    [-TURNED, 0],
    [0, TURNED],
    [0, -TURNED],
  ].some(([dx, dy]) => onPaper([x + dx!, y + dy!]));
}

/** What an arrow's look is decided by, mirrored in `mirror`, as its mirrored copy's would be: its fold's too. */
function mirroredFacts(arrow: PlacedArrow, mirror: Mirror): Omit<PlacedArrow, 'index'> {
  const point = (at: PicturePoint) => inMirror(at, mirror);
  const { under, fold } = arrow;
  return {
    ...carriedFacts(arrow, { point, way: (v) => wayInMirror(v, mirror) }),
    ...(under ? { under: under.map((ring) => ring.map(point)) } : {}),
    ...(fold
      ? {
          fold: {
            line: [point(fold.line[0]), point(fold.line[1])] as const,
            paper: fold.paper.map((ring) => ring.map(point)),
          },
        }
      : {}),
  };
}

/** Two fold arrows of a step whose folds mirror each other, by their marks' ids, and the mirror between them. */
interface MirroredPair {
  ids: readonly [string, string];
  mirror: Mirror;
}

/** The fold arrows a mirrored pair is drawn as mirror images of ({@link mirroredFolds}). */
const MIRRORED_KINDS: ReadonlySet<DiagramAnnotationKind> = new Set([
  'valley-arrow',
  'mountain-arrow',
  'fold-unfold-arrow',
]);

/**
 * Whether an arrow's ends lie either side of `mirror`, each more than
 * {@link TURNED} from it: such an arrow crosses its own mirror image there.
 */
function acrossTheMirror({ from, to }: KnownDiagramAnnotation, { at, along }: Mirror): boolean {
  const side = ([x, y]: PicturePoint) => along[0] * (y - at[1]) - along[1] * (x - at[0]);
  const [a, b] = [side(from), side(to)];
  return Math.abs(a) > TURNED && Math.abs(b) > TURNED && Math.sign(a) !== Math.sign(b);
}

/** Whether `mirror` lays `a`'s tail and head on `b`'s, to within {@link TURNED}. */
function endsMirrored(
  a: KnownDiagramAnnotation,
  b: KnownDiagramAnnotation,
  mirror: Mirror
): boolean {
  return (
    distance(inMirror(a.from, mirror), b.from) <= TURNED &&
    distance(inMirror(a.to, mirror), b.to) <= TURNED
  );
}

/**
 * Whether two folds whose lines `mirror` lays on each other mirror each
 * other: for a fold-and-unfold, which half it moves not changing its result,
 * where the paper the picture draws is its own image in the mirror; for a
 * plain fold, where the paper each moves is the other's mirrored (to within
 * {@link SAME_PAPER}).
 */
function foldsMirror(
  a: PlacedArrow,
  b: PlacedArrow,
  kind: DiagramAnnotationKind,
  mirror: Mirror,
  place: StepPlace
): boolean {
  if (kind === 'fold-unfold-arrow') return paperMirrored(mirror, place);
  if (!a.fold || !b.fold) return false;
  const mirrored = a.fold.paper.map((ring) => ring.map((point) => inMirror(point, mirror)));
  const most = Math.max(paperArea(mirrored), paperArea(b.fold.paper));
  return most > 0 && sharedArea(mirrored, b.fold.paper) >= (1 - SAME_PAPER) * most;
}

/**
 * The arrows, by their place among `arrows`, that a turn takes: three or more
 * of one kind that are one arrow turned ({@link FEWEST_TURNED}), and the plain
 * folds {@link foldTurns} finds one fold turned. A pinwheel keeps its turn.
 */
function turnedArrows(
  marks: readonly KnownDiagramAnnotation[],
  arrows: readonly PlacedArrow[]
): Set<number> {
  const markOf = (k: number) => marks[arrows[k]!.index]!;
  const inTurn = new Set(foldTurns(marks, arrows).flatMap(({ chain }) => chain));
  for (const i of arrows.keys()) {
    for (const j of arrows.keys()) {
      if (i === j || markOf(i).kind !== markOf(j).kind) continue;
      const turn = turnBetween(markOf(i), markOf(j));
      if (!turn) continue;
      const chain = [i, j];
      for (;;) {
        const last = chain[chain.length - 1]!;
        const next = [...arrows.keys()].find(
          (m) =>
            !chain.includes(m) &&
            markOf(m).kind === markOf(i).kind &&
            turnsOnto(markOf(last), markOf(m), turn)
        );
        if (next === undefined) break;
        chain.push(next);
      }
      if (chain.length >= FEWEST_TURNED) for (const k of chain) inTurn.add(k);
    }
  }
  return inTurn;
}

/**
 * Mirrored folds draw mirror-image arrows (round 6): where two folds of a
 * step mirror each other — their lines one line mirrored, end onto end, and
 * the paper they move too ({@link foldsMirror}) — their arrows are drawn as
 * mirror images: one shape, mirrored places, mirrored sides. Where they are
 * not mirror images already, one is mirrored onto the other's fold, in turn
 * pair by pair, where its copy keeps its head on the paper if its own is:
 *
 * - a plain fold's, placed as a pair where the shorter of the two is
 *   longest: the longer, where its copy's tail is on the paper the other
 *   fold moves and it lies in its own half of the picture, as one across
 *   the mirror would cross its image ({@link acrossTheMirror}) — the shorter
 *   otherwise;
 * - a fold-and-unfold's, as round 4 laid its symmetric sets: the shorter, the
 *   fold that moves its paper less far, as which half it moves does not
 *   change its result — but the longer, where it starts on a circled point.
 *
 * An arrow that starts on a circled point is never the copy, which would take
 * it off the point: two that each start on their own stay as placed.
 *
 * Two arrows of a turn ({@link turnedArrows}) keep it, a pinwheel's. Every
 * pair whose arrows then mirror, made so or already, is said (`pairs`): the
 * looks lay it on mirrored sides and keep it mirror images
 * ({@link keptMirrorImages}), and it is kept or left out together
 * ({@link shortArrows}).
 */
function mirroredFolds(
  marks: readonly FoldMark[],
  arrows: readonly PlacedArrow[],
  unfolds: readonly UnfoldArrow[],
  place: StepPlace
): { marks: FoldMark[]; arrows: PlacedArrow[]; pairs: MirroredPair[] } {
  const out = { marks: [...marks], arrows: [...arrows] };
  const circles = circledPoints(marks);
  const markOf = (k: number) => out.marks[out.arrows[k]!.index]!;
  const startsOnACircle = (k: number) => isCircled(circles, markOf(k).from);
  const inTurn = turnedArrows(marks, arrows);
  // Each fold arrow, by its place among the arrows, with its fold's line: a precrease's, or a plain fold's.
  const folds = arrows.flatMap((arrow, k) => {
    const mark = marks[arrow.index];
    const line =
      mark?.kind === 'fold-unfold-arrow'
        ? unfolds.find(({ index }) => index === arrow.index)?.line
        : arrow.fold?.line;
    return mark && line && MIRRORED_KINDS.has(mark.kind) && !mark.pocket ? [{ k, line }] : [];
  });
  // The pairs of one kind whose lines are one line mirrored, with the mirrors their folds mirror in.
  const candidates = folds.flatMap((one, n) =>
    folds.slice(n + 1).flatMap((other) => {
      const [i, j] = [one.k, other.k];
      const kind = markOf(i).kind;
      if (markOf(j).kind !== kind || (inTurn.has(i) && inTurn.has(j))) return [];
      const mirrors = mirrorsBetween(one.line, other.line);
      const fair = mirrors.filter((mirror) =>
        foldsMirror(arrows[i]!, arrows[j]!, kind, mirror, place)
      );
      return fair.length > 0 ? [{ i, j, kind, mirrors, fair }] : [];
    })
  );
  for (const { i, j, kind, mirrors, fair } of candidates) {
    if (mirrors.some((mirror) => endsMirrored(markOf(i), markOf(j), mirror))) continue;
    const mirror = fair[0]!;
    // `source`'s arrow mirrored onto `copy`'s fold, where it is true to it: its head on the paper where the source's
    // is; a plain fold's tail on the paper that fold moves, and the source in its own half of the picture, as one
    // across the mirror would cross its image.
    const copied = (source: number, copy: number) => {
      if (startsOnACircle(copy)) return null;
      const from = markOf(source);
      const [tail, head] = [inMirror(from.from, mirror), inMirror(from.to, mirror)];
      if (nearPaper(from.to, place) && !nearPaper(head, place)) return null;
      if (kind === 'fold-unfold-arrow') return { source, copy, from, tail, head };
      const paper = out.arrows[copy]!.fold?.paper;
      if (acrossTheMirror(from, mirror) || !paper || !onThePaper(paper, tail)) return null;
      return { source, copy, from, tail, head };
    };
    const length = (k: number) => distance(markOf(k).from, markOf(k).to);
    const [shorter, longer] = length(i) <= length(j) ? [i, j] : [j, i];
    const made =
      kind === 'fold-unfold-arrow' && !startsOnACircle(longer)
        ? copied(shorter, longer)
        : (copied(longer, shorter) ?? copied(shorter, longer));
    if (!made) continue;
    const { index } = out.arrows[made.copy]!;
    const { behind: _own, ...mark } = out.marks[index]!;
    out.marks[index] = {
      ...mark,
      from: made.tail,
      to: made.head,
      ...(made.from.bend !== undefined ? { bend: -made.from.bend } : {}),
      ...(made.from.behind ? { behind: { ...made.from.behind } } : {}),
    };
    out.arrows[made.copy] = { index, ...mirroredFacts(out.arrows[made.source]!, mirror) };
  }
  // Every pair mirror images once placed, made so or already, in a mirror its folds mirror in.
  const pairs = candidates.flatMap(({ i, j, fair }): MirroredPair[] => {
    const mirror = fair.find((each) => endsMirrored(markOf(i), markOf(j), each));
    return mirror ? [{ ids: [markOf(i).id, markOf(j).id], mirror }] : [];
  });
  return { ...out, pairs };
}

/** `source` as laid, mirrored in `mirror` as the mark `id`: its ends, the tip a U stands on and its pocket mirrored, on the mirrored side. */
function mirroredMark(source: FoldMark, mirror: Mirror, id: string): FoldMark {
  const point = (at: readonly [number, number]): [number, number] =>
    inMirror([at[0], at[1]], mirror);
  return {
    ...source,
    id,
    from: point(source.from),
    to: point(source.to),
    ...(source.bend !== undefined ? { bend: -source.bend } : {}),
    ...(source.standsOn ? { standsOn: point(source.standsOn) } : {}),
    ...(source.pocket ? { pocket: source.pocket.map((ring) => ring.map(point)) } : {}),
  };
}

/** Whether two laid arrows are one mirrored in `mirror`: ends, side and look. */
function laidMirrored(
  a: KnownDiagramAnnotation,
  b: KnownDiagramAnnotation,
  mirror: Mirror
): boolean {
  const sides = (a.bend ?? 0) * (b.bend ?? 0) < 0 || (a.bend === undefined && b.bend === undefined);
  return endsMirrored(a, b, mirror) && sides && a.hook === b.hook;
}

/**
 * Mirrored pairs kept mirror images once laid (round 6): where the looks laid
 * the two on mirrored sides but moved one's ends or gave it another look —
 * set in, moved off a line, a head cleared, a turn stopped short — the one
 * they moved farther from where it was placed (`placed`, by id) is drawn
 * mirrored as the other. One that starts on a circled point is never redrawn,
 * which would take it off the point: the other is drawn mirrored as it. A
 * pair the looks laid on one side, as a mirror breaks to keep two arrows from
 * crossing (rule 3), stays as laid.
 */
function keptMirrorImages(
  laid: readonly KnownDiagramAnnotation[],
  placed: readonly KnownDiagramAnnotation[],
  pairs: readonly MirroredPair[]
): KnownDiagramAnnotation[] {
  if (pairs.length === 0) return [...laid];
  const out = [...laid];
  const circles = circledPoints(laid);
  const at = new Map(out.map((mark, k) => [mark.id, k]));
  const placedById = new Map(placed.map((mark) => [mark.id, mark]));
  // How far the looks moved an arrow's ends from where it was placed.
  const moved = (mark: KnownDiagramAnnotation) => {
    const was = placedById.get(mark.id);
    return was ? distance(was.from, mark.from) + distance(was.to, mark.to) : 0;
  };
  // The arrows not redrawn: ones that start on a circled point, and each drawn as another's mirror image, or its source.
  const settled = new Set(out.flatMap((mark) => (isCircled(circles, mark.from) ? [mark.id] : [])));
  for (const { ids, mirror } of pairs) {
    const [i, j] = ids.map((id) => at.get(id));
    if (i === undefined || j === undefined) continue;
    const [a, b] = [out[i]!, out[j]!];
    if (laidMirrored(a, b, mirror)) continue;
    // On one side: the looks broke the mirror to keep the two from crossing.
    if (!((a.bend ?? 0) * (b.bend ?? 0) < 0)) continue;
    const [source, copy] = moved(a) >= moved(b) ? [i, j] : [j, i];
    if (settled.has(out[source]!.id) && settled.has(out[copy]!.id)) continue;
    const [from, to] = settled.has(out[copy]!.id) ? [copy, source] : [source, copy];
    out[to] = mirroredMark(out[from]!, mirror, out[to]!.id);
    settled.add(out[from]!.id).add(out[to]!.id);
  }
  return out;
}

/**
 * The ids of `candidates` whose whole path, as laid (`laid`), is drawn
 * shorter than {@link SHORTEST_ARROW_PATH}. A mirrored pair's two go only
 * together: where one is long enough, so is the move they mirror, and both
 * are kept.
 */
function shortArrows(
  laid: readonly KnownDiagramAnnotation[],
  candidates: readonly string[],
  pairs: readonly MirroredPair[]
): Set<string> {
  const byId = new Map(laid.map((each) => [each.id, each]));
  const short = new Set(
    candidates.filter((id) => {
      const each = byId.get(id);
      return each !== undefined && drawnPathLength(each) < SHORTEST_ARROW_PATH;
    })
  );
  for (const { ids } of pairs) {
    const [a, b] = ids;
    if (short.has(a) !== short.has(b) && byId.has(a) && byId.has(b)) {
      short.delete(a);
      short.delete(b);
    }
  }
  return short;
}

/**
 * The step's marks, arrows and fold-and-unfold arrows with each of `roomy`'s
 * arrows drawn from where its paper gives it the most room, a fold-and-unfold
 * arrow from a corner where its tail is now at one.
 */
function withRoomierArrows(
  marks: readonly KnownDiagramAnnotation[],
  arrows: readonly PlacedArrow[],
  unfolds: readonly UnfoldArrow[],
  roomy: readonly RoomierArrow[]
): [KnownDiagramAnnotation[], PlacedArrow[], UnfoldArrow[]] {
  const out: [KnownDiagramAnnotation[], PlacedArrow[], UnfoldArrow[]] = [
    [...marks],
    [...arrows],
    [...unfolds],
  ];
  for (const { index, mark, tail } of roomy) {
    out[0][index] = mark;
    const k = arrows.findIndex((arrow) => arrow.index === index);
    if (k >= 0) {
      const { tail: _placed, ...arrow } = arrows[k]!;
      out[1][k] = { ...arrow, ...(tail ? { tail } : {}) };
    }
    const u = unfolds.findIndex((unfold) => unfold.index === index);
    if (u >= 0) out[2][u] = { ...unfolds[u]!, corner: tail?.on === 'corner' };
  }
  return out;
}

/** Where a step's marks go: its picture's frame, a scene point's place on it, its paper, and the side it shows. */
interface StepPlace {
  frame: PictureFrame;
  toPicture: (point: Point) => PicturePoint;
  onPaper: (point: PicturePoint) => boolean;
  back: boolean;
}

/**
 * A free edge as the picture shows it: its stretch through where the walk
 * left the paper, and the way out of the paper across it — the way the walk
 * out from the fold line went. Null for a stretch of no length.
 */
function pictureEdge(edge: FoldFreeEdge, toPicture: StepPlace['toPicture']): PictureEdge | null {
  const at = toPicture(edge.at);
  const [a, b] = [toPicture(edge.ends[0]), toPicture(edge.ends[1])];
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!(length > 0)) return null;
  const along: PicturePoint = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const reach = (end: PicturePoint) => (end[0] - at[0]) * along[0] + (end[1] - at[1]) * along[1];
  const from = toPicture(edge.from);
  const normal: PicturePoint = [-along[1], along[0]];
  const walked = normal[0] * (at[0] - from[0]) + normal[1] * (at[1] - from[1]);
  const out = Math.hypot(at[0] - from[0], at[1] - from[1]);
  return {
    at,
    along,
    out: walked >= 0 ? normal : [-normal[0], -normal[1]],
    reach: [Math.min(0, reach(a)), Math.max(0, reach(b))],
    ...(out > 0 ? { walk: [(at[0] - from[0]) / out, (at[1] - from[1]) / out] as const } : {}),
  };
}

/**
 * How far clear of the paper that stays still the fold lands a tip, more than
 * which a reader sees it land: 1 mm at the 50 mm frame. Its arrow loops over
 * the tip to where it lands (`foldArrowLooks.ts`, rule 5); a tip landing
 * nearer — behind that paper, or on its outline, as folding in half lands
 * it — has the U standing on it (rule 4). Over the external corpus every tip
 * the walk out from the middle of the fold finds lands on that paper or
 * 12.5 mm and more clear of it. A corner that travels farthest
 * (`FoldFreeEdge.farthest`) landing clear keeps its edge hook instead, unless
 * a loop over it goes behind no paper one way round.
 */
const CLEAR_OF_THE_PAPER = mmInPictureUnits(1);

/** Whether the fold lands a free edge's tip clear of the paper that stays still ({@link CLEAR_OF_THE_PAPER}). */
function landsClear(edge: FoldFreeEdge, toPicture: StepPlace['toPicture']): boolean {
  if (!edge.tip || !edge.landsOff) return false;
  const [lands, paper] = [toPicture(edge.tip.image), toPicture(edge.landsOff)];
  return Math.hypot(lands[0] - paper[0], lands[1] - paper[1]) > CLEAR_OF_THE_PAPER;
}

/**
 * A tip as the picture shows it, for the U standing across it: the tip, `at`,
 * the way the walk out to it went from the fold line, and its two edges. Null
 * for a walk of no length.
 */
function pictureTip(
  at: Point,
  across: FoldTipAcross,
  toPicture: StepPlace['toPicture']
): PictureTip | null {
  const [tip, from] = [toPicture(at), toPicture(across.from)];
  const out = Math.hypot(tip[0] - from[0], tip[1] - from[1]);
  if (!(out > 0)) return null;
  return {
    at: tip,
    walk: [(tip[0] - from[0]) / out, (tip[1] - from[1]) / out],
    sides: [toPicture(across.sides[0]), toPicture(across.sides[1])],
  };
}

/** A way in the scene frame as the picture shows it, from `at`: a unit vector; null for no way. */
function pictureWay(at: Point, way: Point, toPicture: StepPlace['toPicture']): PicturePoint | null {
  const [from, to] = [toPicture(at), toPicture({ x: at.x + way.x, y: at.y + way.y })];
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  return length > 0 ? [(to[0] - from[0]) / length, (to[1] - from[1]) / length] : null;
}

/** How near a stack's side a tuck's tail on its flap's edge lies, in picture units, to be on it. */
const ON_A_SIDE = 1e-6;

/**
 * The way square in from the edge of a tuck's flap its tail lies on, into
 * that paper: its stacks `rings`, convex polygons in the picture, whose sides
 * the flap's edges run along — each side through `at` turned toward its
 * stack's middle, added up. Null where none runs through it, or two stacks
 * either side of it cancel out.
 */
function inwardFrom(
  rings: readonly (readonly PicturePoint[])[],
  at: PicturePoint
): PicturePoint | null {
  let [x, y] = [0, 0];
  for (const ring of rings) {
    const middle = ring.reduce<PicturePoint>(
      (sum, [u, v]) => [sum[0] + u / ring.length, sum[1] + v / ring.length],
      [0, 0]
    );
    for (const [k, a] of ring.entries()) {
      const b = ring[(k + 1) % ring.length]!;
      const length = distance(a, b);
      if (!(length > 0) || distanceToSegment(at, a, b) > ON_A_SIDE) continue;
      const normal: PicturePoint = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
      const toward =
        Math.sign(normal[0] * (middle[0] - a[0]) + normal[1] * (middle[1] - a[1])) || 1;
      [x, y] = [x + normal[0] * toward, y + normal[1] * toward];
    }
  }
  const length = Math.hypot(x, y);
  return length > 1e-9 ? [x / length, y / length] : null;
}

/**
 * The corner an arrow runs from (`foldStepMarkPlan.ts`, `tails`): a valley
 * arrow's, as the viewer sees the fold, and a squash's either way, whose
 * look is a plain arc. A mountain arrow of a plain fold keeps its grip, and
 * so does a fold whose corner another arrow of the step would run from to
 * where it lands too (`together`, {@link sharedCorners}). A precrease of a
 * segment of its line runs from the corner that travels farthest that it set
 * aside (`farthest`) where another arrow fans out from it too (`fanned`), to
 * keep to its own half ({@link ownHalves}).
 */
function arrowCorner(
  tail: FoldArrowTail | undefined,
  kind: DiagramAnnotationKind,
  action: FoldStepAction,
  shared: SharedCorners = NONE_SHARED,
  hooks = false
): FoldFarthestCorner | null {
  const corner = tail?.farthest && shared.fanned.has(tail.farthest) ? tail.farthest : tail?.corner;
  if (!corner || shared.together.has(corner)) return null;
  // A mountain arrow that hooks round no edge and loops over no tip, a plain arc, runs from it too; a reverse fold's
  // arrow, inside or outside, from the tip that moves; and a fold-and-unfold arrow, as a valley arrow does.
  return kind === 'valley-arrow' ||
    kind === 'fold-unfold-arrow' ||
    action.squash ||
    action.reverse !== undefined ||
    (kind === 'mountain-arrow' && !hooks)
    ? corner
    : null;
}

/**
 * Where a tuck's arrow runs from instead, as the side the picture shows sees
 * its flap (`foldTuckTail.ts`): only where the arrow it would draw, `own`,
 * lands its head off its `pocket`, and some of the flap as drawn goes in.
 * Null otherwise: the arrow is drawn as it would be, a tuck's. `'stub'` where
 * the arrow from the paper that goes in would not keep most of the length of
 * `own` (`keepsMostOfItsLength`): the fold's own arrow stays, drawn as any
 * fold's, with no pocket.
 */
function tuckedTail(
  action: FoldStepAction,
  seen: 'front' | 'back',
  pocket: readonly (readonly PicturePoint[])[],
  own: readonly [PicturePoint, PicturePoint],
  toPicture: StepPlace['toPicture']
): TuckTail | 'stub' | null {
  const flap = action.tuckFlap?.[seen];
  if (!flap || !action.line || !landsOffThePocket(own[1], pocket)) return null;
  const tail = tuckTail(
    {
      corners: flap.corners.map(toPicture),
      edges: flap.edges.map(([a, b]) => [toPicture(a), toPicture(b)] as const),
    },
    [toPicture(action.line[0]), toPicture(action.line[1])],
    pocket
  );
  if (!tail) return null;
  return keepsMostOfItsLength(tail, own) ? tail : 'stub';
}

/**
 * The arrow a fold's grip draws, as the side the picture shows sees the fold:
 * a reverse fold's, inside (owner, round 6) or outside (2026-12-22), is the
 * valley arrow from either side, whatever its line says.
 */
function arrowKind(action: FoldStepAction, back: boolean): DiagramAnnotationKind {
  if (action.kind === 'precrease') return 'fold-unfold-arrow';
  if (action.reverse) return 'valley-arrow';
  return (action.direction === 'valley') !== back ? 'valley-arrow' : 'mountain-arrow';
}

/** How near, as a share of the longer side of a step's picture, two tails are to start at one point. */
const ONE_POINT = 0.02;

/**
 * Two arrows from one point whose heads land nearer each other than this
 * share of the shorter of them land together: one arrow drawn twice, the two
 * curves a lens. Over the external corpus, arrows that share a tip land
 * either within 0.3 of their length of each other or 0.9 of it and more
 * apart.
 */
const LAND_TOGETHER = 0.5;

/** The corners two or more of a step's arrows would run from ({@link sharedCorners}). */
interface SharedCorners {
  /** Their arrows fan out from the tip they share: each runs from it, a plain arc set in along its own flap. */
  fanned: ReadonlySet<FoldFarthestCorner>;
  /** Their arrows would land together: each fold keeps its grip, on its own flap ({@link arrowCorner}). */
  together: ReadonlySet<FoldFarthestCorner>;
}

/** No corner shared. */
const NONE_SHARED: SharedCorners = { fanned: new Set(), together: new Set() };

/**
 * The corners two or more of a step's arrows would run from
 * ({@link arrowCorner}) as the side its picture shows sees them — a pair of
 * flaps' common tip, folded down or apart together, or four flaps whose tips
 * meet at the middle. Where their arrows fan out from it, each still runs
 * from the corner, the longest way its paper travels, to where the fold lands
 * it, but as a plain arc: a tail buried in paper never loops, and set in
 * along its own flap (`foldArrowLooks.ts`, `setInEnds`) the tails stand
 * apart. Where two of them would land together ({@link LAND_TOGETHER}) —
 * both halves of a flap folded up to one point — they are one arrow drawn
 * twice, so each fold keeps its grip instead. A precrease of a segment of its
 * line shares the corner that travels farthest, which it set aside
 * (`farthest`), as it would before keeping to its segment.
 */
function sharedCorners(
  actions: readonly FoldStepAction[],
  { toPicture, back }: StepPlace
): SharedCorners {
  const seen = back ? 'back' : 'front';
  const corners = actions.flatMap((action) =>
    [action.tails?.grip, action.tails?.secondGrip].flatMap((tails, k) => {
      const free = (k === 0 ? action.freeEdges?.grip : action.freeEdges?.secondGrip)?.[seen];
      const tail = tails?.[seen];
      const farthest = tail?.farthest ? { ...tail, corner: tail.farthest } : tail;
      const corner = arrowCorner(farthest, arrowKind(action, back), action, NONE_SHARED, !!free);
      // A whole edge's grip is inside the paper, no corner to share.
      return corner && !corner.along ? [corner] : [];
    })
  );
  const at = corners.map((corner) => toPicture(corner.grip.at));
  const lands = corners.map((corner) => toPicture(corner.grip.image));
  const apart = (a: PicturePoint, b: PicturePoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const fanned = new Set<FoldFarthestCorner>();
  const together = new Set<FoldFarthestCorner>();
  corners.forEach((corner, k) => {
    const others = at.flatMap((other, j) =>
      j !== k && apart(other, at[k]!) <= ONE_POINT ? [j] : []
    );
    if (others.length === 0) return;
    const length = (i: number) => apart(at[i]!, lands[i]!);
    const landsWith = others.some(
      (j) => apart(lands[j]!, lands[k]!) < LAND_TOGETHER * Math.min(length(j), length(k))
    );
    (landsWith ? together : fanned).add(corner);
  });
  return { fanned, together };
}

/** A plain fold as a step's picture shows it: its line, and the paper it moves (`movingPaper`), each stack's polygon. */
interface PictureFold {
  line: readonly [PicturePoint, PicturePoint];
  paper: readonly (readonly PicturePoint[])[];
}

/** A fold arrow as an action lays it, with its plain fold where it has one ({@link completedTurns}). */
interface PlacedArrow extends StepFoldArrow {
  fold?: PictureFold;
}

/**
 * A fold arrow drawn where its paper gives it the most room — along a whole
 * edge, from the edge itself — which one too short where it was placed is
 * drawn as before it is left out ({@link foldStepMarks}, room before removal).
 */
interface RoomierArrow {
  /** Where the arrow's mark is among the step's marks. */
  index: number;
  /** The same mark, from there. */
  mark: KnownDiagramAnnotation;
  /** Where its tail lies on the paper that moves; none inside it. */
  tail?: ArrowTail;
}

/**
 * Where the paper gives an arrow more room on its line than where it is placed
 * (`foldStepMarkPlan.ts`): along a whole edge, the arrow from the edge itself,
 * its tail set in from it toward the line (`inward`); for an arrow left at the
 * engine's grip, where its paper travels farthest among the paper whose
 * landing is within reach — from the edge itself there too along a whole
 * edge, and otherwise from the point that travels farthest, as from a corner
 * (`flap`) — and for a segment precrease's arrow from the nearest corner whose
 * way crosses its segment, the farthest such corner. Null where the paper
 * gives no more.
 */
function roomOnTheLine(
  corner: FoldFarthestCorner | null,
  tail: FoldArrowTail | undefined
): { grip: FoldGrip; inward?: Point; flap?: FoldFarthestCorner['flap'] } | null {
  if (corner?.fromEdge) return corner.fromEdge;
  // Otherwise only the tail's own has room elsewhere: a segment's — from its nearest corner the farthest that crosses
  // it, from its middle the quarter that reaches farther.
  if (corner && corner !== tail?.corner) return null;
  const room = tail?.roomier;
  if (!room) return null;
  if (room.along) return room.fromEdge ?? { grip: room.grip };
  return { grip: room.grip, flap: room.flap };
}

/**
 * How much of either's area a fold's paper, turned onto another's, may miss
 * of it and still be the same paper: a hair of a model folded a hair
 * unevenly, far under what a different flap misses — half of it, or all.
 */
const SAME_PAPER = 0.05;

/** A ring of picture points as the fold canvas's points. */
const canvasRing = (ring: readonly PicturePoint[]): Point[] => ring.map(([x, y]) => ({ x, y }));

/**
 * How much paper two sets of stacks share: the areas their polygons, convex
 * each, overlap by. A polygon of no area — a stack cut down to a point where
 * the fold line crosses it — shares none: its edges name no line to clip by,
 * so clipping by it would keep all of the other.
 */
function sharedArea(
  a: readonly (readonly PicturePoint[])[],
  b: readonly (readonly PicturePoint[])[]
): number {
  let shared = 0;
  for (const p of a)
    for (const q of b) {
      const ring = canvasRing(q);
      if (polygonArea(ring) > NO_AREA) shared += polygonArea(overlap(canvasRing(p), ring));
    }
  return shared;
}

/** An area, in picture units squared, under which a polygon has none ({@link sharedArea}). */
const NO_AREA = 1e-12;

const paperArea = (rings: readonly (readonly PicturePoint[])[]) =>
  rings.reduce((sum, ring) => sum + polygonArea(canvasRing(ring)), 0);

/** How far a point is from the whole line through `line`'s two points. */
function offLine(
  [x, y]: PicturePoint,
  [[ax, ay], [bx, by]]: readonly [PicturePoint, PicturePoint]
): number {
  const length = Math.hypot(bx - ax, by - ay);
  return length > 0 ? Math.abs((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / length : Infinity;
}

/** A point's mirror image in the whole line through `line`'s two points: where a fold along it lands the point. */
function mirrored(
  [x, y]: PicturePoint,
  [[ax, ay], [bx, by]]: readonly [PicturePoint, PicturePoint]
): PicturePoint {
  const length2 = (bx - ax) ** 2 + (by - ay) ** 2;
  const t = length2 > 0 ? ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length2 : 0;
  return [2 * (ax + (bx - ax) * t) - x, 2 * (ay + (by - ay) * t) - y];
}

/** Whether a point lies on paper: in one of its stacks, or within {@link TURNED} of one. */
function onThePaper(paper: readonly (readonly PicturePoint[])[], [x, y]: PicturePoint): boolean {
  return paper.some((ring) => insideConvex(canvasRing(ring), { x, y }, TURNED));
}

const distance = (a: PicturePoint, b: PicturePoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * Whether `turn` takes fold `a` onto fold `b`: its line onto theirs, and the
 * paper it moves onto theirs ({@link SAME_PAPER}).
 */
function foldOnto(a: PictureFold, b: PictureFold, turn: Turn): boolean {
  if (a.line.some((end) => offLine(turnedBy(end, turn), b.line) > TURNED)) return false;
  const turned = a.paper.map((ring) => ring.map((point) => turnedBy(point, turn)));
  const most = Math.max(paperArea(turned), paperArea(b.paper));
  return most > 0 && sharedArea(turned, b.paper) >= (1 - SAME_PAPER) * most;
}

/** A copy's place on the picture — turned or mirrored — as a point and a way go there. */
interface Carry {
  point: (at: PicturePoint) => PicturePoint;
  way: (v: PicturePoint) => PicturePoint;
}

/** What an arrow's look is decided by beyond its mark, turned by `turn`, as its turned copy's would be. */
function turnedFacts(arrow: StepFoldArrow, turn: Turn): Omit<StepFoldArrow, 'index'> {
  return carriedFacts(arrow, {
    point: (at) => turnedBy(at, turn),
    way: (v) => turnedBy(v, { angle: turn.angle, centre: [0, 0] }),
  });
}

/**
 * What an arrow's look is decided by beyond its mark — plain, a reverse
 * fold's and a sweep, from a tip, the tip a U stands across, the edge it
 * hooks round, where its tail lies — carried as its copy's would be.
 */
function carriedFacts(
  { plain, reverse, sweep, tip, across, edge, tail }: StepFoldArrow,
  { point, way }: Carry
): Omit<StepFoldArrow, 'index'> {
  return {
    ...(plain ? { plain } : {}),
    ...(reverse ? { reverse } : {}),
    ...(sweep ? { sweep } : {}),
    ...(tip ? { tip } : {}),
    ...(across
      ? {
          across: {
            at: point(across.at),
            walk: way(across.walk),
            sides: [point(across.sides[0]), point(across.sides[1])] as const,
          },
        }
      : {}),
    ...(edge
      ? {
          edge: {
            at: point(edge.at),
            along: way(edge.along),
            out: way(edge.out),
            reach: edge.reach,
            ...(edge.walk ? { walk: way(edge.walk) } : {}),
          },
        }
      : {}),
    ...(tail
      ? {
          tail:
            tail.on === 'corner'
              ? { on: 'corner' as const, flap: tail.flap.map((ring) => ring.map(point)) }
              : tail.inward
                ? { on: 'edge' as const, inward: way(tail.inward) }
                : tail,
        }
      : {}),
  };
}

/**
 * A turn whose arrows the engine's grips do not all turn, completed
 * (`foldArrowLooks.ts`, rule 3): where {@link FEWEST_TURNED} or more of a
 * step's plain folds are one fold turned about a point by equal steps — each
 * one's line and the paper it moves ({@link foldOnto}) turned onto the next
 * one's — but their arrows are not all turned copies of one another, as rule
 * 3 tells them (`turnsOnto`). The engine's grips, which a corner the folds
 * land together falls back to ({@link sharedCorners}), can turn three flaps of four one
 * way and mirror the fourth, or turn two and mirror the other two. Some arrows
 * are then drawn as turned copies of another — its tail, its head, the side it
 * was laid with, and what its look is decided by ({@link offTheTurn}):
 *
 * - a turn one arrow short, every arrow but one turned copies of one another:
 *   that one, as its neighbour's;
 * - a turn split evenly in two, two mirrored pairs of four: the half the
 *   step's first fold is not in, as that fold's arrow, as rule 3 lays a turn
 *   tied between two sides on its first arrow's.
 *
 * Only where every copy is true to its own fold: its tail on the paper that
 * fold moves as the picture shows it, its head where the fold lands that
 * point, its mirror image in the line; otherwise the turn is left as it is.
 * The looks then lay the turn's arrows on one side, as every turn's: one
 * pinwheel.
 */
function completedTurns(
  marks: readonly KnownDiagramAnnotation[],
  arrows: readonly PlacedArrow[]
): { marks: KnownDiagramAnnotation[]; arrows: PlacedArrow[] } {
  const out = { marks: [...marks], arrows: [...arrows] };
  const markOf = (k: number) => out.marks[out.arrows[k]!.index]!;
  const foldOf = (k: number) => out.arrows[k]!.fold!;
  const taken = new Set<number>();
  for (const { chain, turn } of foldTurns(marks, arrows)) {
    if (chain.some((k) => taken.has(k))) continue;
    for (const k of chain) taken.add(k);
    // The turn taken `steps` times: from the n-th of the chain to the (n + steps)-th.
    const by = (steps: number): Turn => ({ angle: turn.angle * steps, centre: turn.centre });
    const lays = (n: number, m: number) =>
      turnsOnto(markOf(chain[n]!), markOf(chain[m]!), by(m - n));
    // The step's first fold: of the chain's, the one whose arrow the step laid first.
    const first = chain.indexOf(Math.min(...chain));
    // Each copy, the n-th of the chain drawn as the s-th's turned: where it lands, and true to its own fold.
    const copies = offTheTurn(chain.length, lays, first).map(([n, s]) => {
      const copy = by(n - s);
      const source = markOf(chain[s]!);
      const [tail, head] = [turnedBy(source.from, copy), turnedBy(source.to, copy)];
      const fold = foldOf(chain[n]!);
      const lands = distance(head, mirrored(tail, fold.line)) <= TURNED;
      const onItsPaper = onThePaper(fold.paper, tail);
      return lands && onItsPaper ? { n, s, copy, source, tail, head, fold } : null;
    });
    // Every copy true to its own fold, or the turn left as it is.
    if (copies.length === 0 || copies.some((each) => each === null)) continue;
    for (const each of copies) {
      const { n, s, copy, source, tail, head, fold } = each!;
      const { index } = out.arrows[chain[n]!]!;
      const { behind: _own, ...mark } = out.marks[index]!;
      out.marks[index] = {
        ...mark,
        from: tail,
        to: head,
        ...(source.bend !== undefined ? { bend: source.bend } : {}),
        ...(source.behind ? { behind: { ...source.behind } } : {}),
      };
      out.arrows[chain[n]!] = { index, fold, ...turnedFacts(out.arrows[chain[s]!]!, copy) };
    }
  }
  return out;
}

/**
 * Every turn of a step's plain folds, longest first, by the arrows' places
 * among `arrows`: {@link FEWEST_TURNED} or more folds, each one's line and the
 * paper it moves turned onto the next one's ({@link foldOnto}) by the turn
 * that lays two of their arrows on each other, laid alike as rule 3 takes a
 * turn's arrows — of one kind, round a free edge both or neither, from a tip
 * both or neither — each chain in the order the turn takes them.
 */
function foldTurns(
  marks: readonly KnownDiagramAnnotation[],
  arrows: readonly PlacedArrow[]
): { chain: number[]; turn: Turn }[] {
  const markOf = (k: number) => marks[arrows[k]!.index]!;
  const foldOf = (k: number) => arrows[k]!.fold!;
  const plain = arrows.flatMap((arrow, k) => (arrow.fold ? [k] : []));
  const alike = (i: number, j: number) =>
    markOf(i).kind === markOf(j).kind &&
    !arrows[i]!.edge === !arrows[j]!.edge &&
    !arrows[i]!.tip === !arrows[j]!.tip;
  const found: { chain: number[]; turn: Turn }[] = [];
  for (const i of plain) {
    for (const j of plain) {
      if (i === j || !alike(i, j)) continue;
      const turn = turnBetween(markOf(i), markOf(j));
      if (!turn || !foldOnto(foldOf(i), foldOf(j), turn)) continue;
      const chain = [i, j];
      const next = (k: number, back: boolean) =>
        plain.find(
          (m) =>
            !chain.includes(m) &&
            alike(k, m) &&
            (back ? foldOnto(foldOf(m), foldOf(k), turn) : foldOnto(foldOf(k), foldOf(m), turn))
        ) ?? -1;
      for (let m = next(j, false); m >= 0; m = next(chain.at(-1)!, false)) chain.push(m);
      for (let m = next(i, true); m >= 0; m = next(chain[0]!, true)) chain.unshift(m);
      if (chain.length >= FEWEST_TURNED) found.push({ chain, turn });
    }
  }
  return found.sort((p, q) => q.chain.length - p.chain.length);
}

/**
 * Which arrows of a turn of `length` folds ({@link completedTurns}) are drawn
 * as another's turned copy, as places in its chain — `[n, s]`, the n-th as the
 * s-th's — by which of them `lays` says are turned copies of one another:
 *
 * - none where all are, or where they split some other way;
 * - a turn one arrow short: the one off the turn the others keep, as its
 *   neighbour's — the one before it, or after it where it is first;
 * - a turn split evenly in two: the half `first` is not in, each as `first`'s.
 */
export function offTheTurn(
  length: number,
  lays: (n: number, m: number) => boolean,
  first: number
): [number, number][] {
  const places = Array.from({ length }, (_, n) => n);
  const odd = places.filter((o) => {
    const others = places.filter((n) => n !== o);
    return others.every((n) => lays(others[0]!, n)) && !lays(others[0]!, o);
  });
  if (odd.length === 1) {
    const o = odd[0]!;
    return [[o, o > 0 ? o - 1 : 1]];
  }
  // In halves of turned copies, each by its first arrow.
  const halves: number[][] = [];
  for (const n of places) {
    const own = halves.find((half) => lays(half[0]!, n));
    if (own) own.push(n);
    else halves.push([n]);
  }
  const [one, other] = halves;
  if (halves.length !== 2 || !one || !other || one.length !== other.length) return [];
  return (one.includes(first) ? other : one).map((n) => [n, first]);
}

/**
 * Whether a fold arrow is long enough to be drawn ({@link SHORTEST_ARROW_PATH}),
 * which a move that keeps its head clear on a small page never changes.
 */
function longEnoughToDraw(mark: KnownDiagramAnnotation): boolean {
  return drawnPathLength(mark) >= SHORTEST_ARROW_PATH;
}

/**
 * The step's marks and arrows with the marks at `leftOut` taken away, and
 * every arrow that stays pointing at its mark where it now is.
 */
function withoutMarks(
  marks: readonly KnownDiagramAnnotation[],
  arrows: readonly PlacedArrow[],
  leftOut: ReadonlySet<number>
): { marks: KnownDiagramAnnotation[]; arrows: PlacedArrow[] } {
  const moved = new Map<number, number>();
  const kept = marks.filter((_, k) => {
    if (leftOut.has(k)) return false;
    moved.set(k, moved.size);
    return true;
  });
  return {
    marks: kept,
    arrows: arrows.flatMap((arrow) => {
      const index = moved.get(arrow.index);
      return index === undefined ? [] : [{ ...arrow, index }];
    }),
  };
}

/** A free edge's ends are read a hair inside it ({@link FoldFreeEdge}): a corner this near one, in sheet units, is its. */
const AN_EDGES_END = 1e-5;

/** Whether two grips' arrows would loop round one place: their walks out leave the paper that moves at one point. */
function loopTogether(one: FoldFreeEdge | undefined, other: FoldFreeEdge | undefined): boolean {
  return !!one && !!other && Math.hypot(one.at.x - other.at.x, one.at.y - other.at.y) < 1e-9;
}

/**
 * One action's marks, and what its fold arrows' looks are decided by, each
 * by where its mark is among them: its fold's line — the stretches of it the
 * moving paper is creased along that the viewer sees, a stretch under a
 * layer that stays not drawn, and a pinch's rest of it dotted
 * (`uncreased-line`); every crease of a rabbit ear, a petal fold, a squash
 * or a swivel the viewer sees — the points it names circled
 * (`foldStepMarkPlan.ts`), and its arrow from the paper it moves to where it
 * lands — a valley arrow's, and a squash's, from the corner of that paper
 * that travels farthest where there is one ({@link arrowCorner}) — dotted
 * from an end under layers (15e), bowed over the paper rather
 * than off it where it can be; a rabbit ear's two, from where its incircle
 * touches its legs where it is the step's one ear (`ears`), from their middles
 * otherwise; a precrease's arrow comes back. A compound fold's push too —
 * the fishtail push arrow (`withPushLook`), or for a sink the Solid Arrow
 * (`sinkArrowOf`), the solid "push paper in" diagrams push a sink with —
 * its tip where the engine puts it, coming the way the engine's push comes,
 * at its own print size — or its pleat arrow, and a sink's pushed-in paper
 * toned in Auto's colour (`sunkArea`), first, as a shade is painted under
 * every other mark. Which of them a step keeps is the plan's
 * (`foldStepMarkPlan.ts`): a sink only its tone and its push, a reverse fold
 * no push beside its fold arrow. Seen from the back, every fold is named
 * from there (RM7) and its layers are not the front's, so no end is marked
 * behind.
 */
function actionMarks(
  action: FoldStepAction,
  place: StepPlace,
  newId: DiagramIdFactory,
  ears: number,
  shared: SharedCorners
): {
  marks: KnownDiagramAnnotation[];
  arrows: PlacedArrow[];
  leftOutIfShort: number[];
  roomier: RoomierArrow[];
} {
  const { frame, toPicture, onPaper, back } = place;
  // As the viewer sees it, from the side the picture shows.
  const kind = arrowKind(action, back);
  const mark = (markKind: DiagramAnnotationKind, from: Point, to: Point): KnownDiagramAnnotation =>
    createAnnotation(markKind, toPicture(from), toPicture(to), frame, newId);
  const marks: KnownDiagramAnnotation[] = [];
  const arrows: PlacedArrow[] = [];
  // The fold arrows left out where their path is drawn too short, as `foldStepMarks` measures them once laid — only
  // a fold whose valley or mountain line the viewer sees, so no fold is left unmarked — and where the paper gives
  // one more room, the arrow from there.
  const leftOutIfShort: number[] = [];
  const roomier: RoomierArrow[] = [];
  // A sink's pushed-in paper, as the side the picture shows sees it.
  for (const ring of (back ? action.sunk?.back : action.sunk?.front) ?? []) {
    const shade = shadeOn(ring.map(toPicture), newId);
    if (shade) marks.push(shade);
  }
  const spans =
    action.spans.length > 0
      ? action.spans
      : action.line
        ? [{ from: action.line[0], to: action.line[1], hidden: false }]
        : [];
  // Only the stretches the viewer sees: one under a layer that stays is not drawn.
  for (const span of spans) {
    if (span.hidden) continue;
    const spanValley = ((span.direction ?? action.direction) === 'valley') !== back;
    marks.push(mark(spanValley ? 'valley-line' : 'mountain-line', span.from, span.to));
  }
  // A pinch's line where it is not creased, dotted.
  for (const stretch of action.uncreased ?? [])
    marks.push(mark('uncreased-line', stretch.from, stretch.to));
  // The points it names — a crease's ends, the points a fold brings together — as the Diagram's point circles.
  for (const ring of action.rings ?? []) {
    const circle = mark('circle', ring.at, ring.at);
    const behind = back ? 0 : Math.min(ring.behind, MAX_BEHIND_LAYERS);
    marks.push(behind > 0 ? { ...circle, behind: { from: behind } } : circle);
  }
  const lines = marks
    .filter((each) => each.kind.endsWith('-line'))
    .map((each) => [each.from, each.to] as const);
  const ear = action.earGrips;
  const seen = back ? 'back' : 'front';
  const edges = ear ? [] : [action.freeEdges?.grip, action.freeEdges?.secondGrip];
  // A flap folded behind takes one loop, however many pairs of points the fold brings together.
  const oneLoop = kind === 'mountain-arrow' && loopTogether(edges[0]?.[seen], edges[1]?.[seen]);
  const grips: readonly (FoldStepAction['grip'] | undefined)[] = ear
    ? ears > 1
      ? ear.middle
      : ear.tangent
    : [action.grip, oneLoop ? null : action.secondGrip];
  const tails = ear
    ? ((ears > 1 ? action.tails?.middle : action.tails?.tangent) ?? [])
    : [action.tails?.grip, action.tails?.secondGrip];
  // A point the step names, circled: an arrow from or to one joins it, but a mountain fold's loop.
  const circled = (point: Point, within = 1e-9) =>
    (action.rings ?? []).some(
      (ring) => Math.hypot(ring.at.x - point.x, ring.at.y - point.y) < within
    );
  // A corner a mountain fold's U stands on: one the step circles faces the corner, to keep its ends off the circle.
  const cornerOf = (at: Point, across: FoldTipAcross) => {
    const corner = pictureTip(at, across, toPicture);
    return corner && circled(at) ? facingItsCorner(corner) : corner;
  };
  for (const [index, held] of grips.entries()) {
    if (!held) continue;
    const tail = tails[index]?.[seen];
    const free = kind === 'mountain-arrow' ? edges[index]?.[seen] : undefined;
    // A valley fold's or a squash's arrow from the corner that travels farthest, unless another lands it there too.
    const corner = arrowCorner(tail, kind, action, shared, !!free);
    // A tip folded behind: the arrow from the tip to where it lands, looped over it, or standing on it as a U.
    const tipped = free?.tip ?? null;
    // A tip the fold lands behind the paper that stays still, or on its outline: the U stands on it where it fits.
    // One it lands clear of that paper, where a reader sees it land, keeps the loop to where it lands.
    const standing =
      tipped && free?.across && !landsClear(free, toPicture)
        ? cornerOf(tipped.at, free.across)
        : null;
    // The corner that travels farthest, past where the walk from the middle of the fold leaves the paper, is the
    // arrow's only as the U standing on it, or as a loop over it that goes behind no paper one way round: elsewhere
    // the arrow hooks round the edge, as it did.
    const standsUp = standing !== null && standsOnTip(standing);
    const inSight =
      tipped !== null &&
      free?.farthest === true &&
      !standsUp &&
      tipLoopInSight(toPicture(tipped.at), toPicture(tipped.image), onPaper);
    // The loop only where the corner lands clear of the paper that stays still. Landing on that paper or its outline,
    // it keeps the edge U (`foldArrowLooks.ts`, rule 4).
    const loopsInSight = inSight && free !== undefined && landsClear(free, toPicture);
    const tip = tipped && (!free?.farthest || standsUp || loopsInSight) ? tipped : null;
    const across = tip && !loopsInSight ? standing : null;
    const grip = corner?.grip ?? tip ?? held;
    // A tuck's pocket as the side the picture shows sees it, which its arrow is dotted over (`foldArrowLooks.ts`).
    const pocket = picturePocket(
      (back ? action.pocket?.back : action.pocket?.front) ?? [],
      toPicture
    );
    // A tuck's arrow ends in its pocket: one that would land off it runs from the flap's paper that goes in, where
    // that keeps most of its length, and stays a plain fold's otherwise. A mountain arrow hooked round its free
    // edge, or looped over its tip, keeps its look, which goes behind already.
    const into =
      pocket && !free && kind !== 'fold-unfold-arrow'
        ? tuckedTail(action, seen, pocket, [toPicture(grip.at), toPicture(grip.image)], toPicture)
        : null;
    const tucked = into === 'stub' ? null : into;
    const { at, image } = grip;
    // The paired Axiom 6 arrows, and a rabbit ear's two, bow apart so each can be followed on its own.
    const other = grips[1 - index];
    // A reverse fold's arrow from its tip is bowed, or dropped where it lies wholly over the model, by the looks
    // (`foldArrowLooks.ts`); one whose tip is not clear keeps the engine's grip and its arc.
    const sweeps = action.reverse !== undefined && corner !== null && !tucked;
    // The arrow as drawn, `over` layers over its tail and `overImage` over its head: bowed, and dotted from an end
    // under layers.
    const laidOut = (
      drawn: KnownDiagramAnnotation,
      over: number,
      overImage: number | null
    ): KnownDiagramAnnotation => {
      const arrow = other
        ? { ...drawn, bend: bendAwayFrom(drawn.from, drawn.to, toPicture(other.at)) }
        : sweeps
          ? drawn
          : bowedOverPaper(drawn, onPaper, lines);
      const from = back ? 0 : Math.min(over, MAX_BEHIND_LAYERS);
      const to = back || overImage === null ? 0 : Math.min(overImage, MAX_BEHIND_LAYERS);
      return {
        ...arrow,
        ...(from > 0 || to > 0
          ? { behind: { ...(from > 0 ? { from } : {}), ...(to > 0 ? { to } : {}) } }
          : {}),
        ...(pocket && into !== 'stub' ? { pocket } : {}),
      };
    };
    // The paper of the flap the tail is on is in front, and the paper over the pocket over the head.
    marks.push(
      tucked
        ? laidOut(createAnnotation(kind, tucked.at, tucked.image, frame, newId), 0, 1)
        : laidOut(mark(kind, at, image), grip.hidden_at, grip.hidden_image)
    );
    if (marks.some((each) => each.kind === 'valley-line' || each.kind === 'mountain-line'))
      leftOutIfShort.push(marks.length - 1);
    // A precrease's arrow is laid with the step's others, by the valley rules.
    const whole = !tip && free ? pictureEdge(free, toPicture) : null;
    const edge =
      whole && free
        ? shortOfCircles(whole, [
            circled(free.ends[0], AN_EDGES_END),
            circled(free.ends[1], AN_EDGES_END),
          ])
        : null;
    // An edge U whose walk from the middle of the fold leaves at a corner wider than a tip stands across it.
    const wide = edge && free?.wide ? cornerOf(free.wide.at, free.wide) : null;
    // A plain fold's line and paper, which a turned copy of another arrow is checked against; not between named points.
    const paper =
      index === 0 && (tucked || (!circled(at) && !circled(image)))
        ? action.movingPaper?.[seen]
        : null;
    // Round a corner its loop keeps off the paper that moves, as the corner that travels farthest's does; a tip folded
    // behind is a corner of that paper too, along whose middle a short loop drawn as a plain arc is set in
    // (`foldArrowLooks.ts`, rule 5). A whole edge's grip is inside the paper: no corner, and nothing said of the
    // engine's grip.
    const flap = (
      tucked
        ? action.movingPaper?.[seen]
        : corner
          ? corner.along
            ? undefined
            : corner.flap
          : tip
            ? action.movingPaper?.[seen]
            : undefined
    )?.map((ring) => ring.map(toPicture));
    const ownTail = !corner;
    // A corner another of the step's arrows fans out from too: its arrow a plain arc, set in along its own flap.
    const sharesTip = !tucked && corner !== null && shared.fanned.has(corner);
    // On an edge, the way square in from it, where a plain arc's tail is set in to.
    const inward = tucked
      ? inwardFrom(flap ?? [], tucked.at)
      : tail?.inward
        ? pictureWay(at, tail.inward, toPicture)
        : null;
    arrows.push({
      index: marks.length - 1,
      ...(action.bareSheetFold || action.squash || sharesTip ? { plain: true as const } : {}),
      // A reverse fold's own arrow keeps its own bend (`foldArrowLooks.ts`, rule 8); a tuck's goes in its pocket.
      ...(action.reverse && !tucked ? { reverse: action.reverse } : {}),
      ...(sweeps ? { sweep: true as const } : {}),
      ...(tip
        ? { tip: true as const, ...(across ? { across } : {}) }
        : edge
          ? { edge, ...(wide ? { across: wide } : {}) }
          : {}),
      // What a U's head may tuck under — not paper beside it the flap is folded in front of.
      ...(free?.under ? { under: picturePocket(free.under, toPicture) ?? [] } : {}),
      ...((tucked ? tucked.on === 'corner' : corner !== null || tip !== null) && flap
        ? { tail: { on: 'corner' as const, flap } }
        : tucked || (ownTail && tail?.onEdge)
          ? { tail: { on: 'edge' as const, ...(inward ? { inward } : {}) } }
          : {}),
      ...(paper && action.line
        ? {
            fold: {
              line: [toPicture(action.line[0]), toPicture(action.line[1])] as const,
              paper: paper.map((ring) => ring.map(toPicture)),
            },
          }
        : {}),
      // A precrease of a segment of its line: the segment, which its arrow crosses within (`foldArrowLooks.ts`, rule 2).
      ...(action.creasesSegment && action.line
        ? { creased: [toPicture(action.line[0]), toPicture(action.line[1])] as const }
        : {}),
    });
    // Where the paper gives the arrow more room on its line: what one too short to draw is drawn as before it is left
    // out. One mark, so the same id.
    const room = tucked || pocket || tip ? null : roomOnTheLine(corner, tail);
    if (room && leftOutIfShort.includes(marks.length - 1)) {
      const drawnAt = marks[marks.length - 1]!;
      const roomMark = createAnnotation(
        kind,
        toPicture(room.grip.at),
        toPicture(room.grip.image),
        frame,
        () => drawnAt.id
      );
      const roomInward = room.inward ? pictureWay(room.grip.at, room.inward, toPicture) : null;
      roomier.push({
        index: marks.length - 1,
        mark: laidOut(roomMark, room.grip.hidden_at, room.grip.hidden_image),
        ...(room.flap
          ? { tail: { on: 'corner' as const, flap: room.flap.map((ring) => ring.map(toPicture)) } }
          : room.inward
            ? { tail: { on: 'edge' as const, ...(roomInward ? { inward: roomInward } : {}) } }
            : {}),
      });
    }
  }
  if (action.push) {
    // Laid at its own length however near the engine's tail is to its tip, as long as it points a way: Lang's
    // fishtail, or a sink's Solid Arrow.
    const push = createAnnotation(
      'push-arrow',
      toPicture(action.push.at),
      toPicture(action.push.toward),
      frame,
      newId
    );
    const drawn = action.solidPush ? sinkArrowOf(push) : withPushLook(push, 'fishtail');
    if (drawn) marks.push(drawn);
  }
  if (action.pleat) {
    const kinks = Math.min(5, Math.max(1, Math.round(action.pleat.kinks))) as DiagramPleatKinks;
    marks.push({
      ...mark('pleat-arrow', action.pleat.from, action.pleat.to),
      ...(kinks > 1 ? { kinks } : {}),
    });
  }
  return { marks, arrows, leftOutIfShort, roomier };
}

/**
 * A Fold step's picture in `render`'s pose, without its marks: what
 * {@link foldStepPicture} lays the step's marks on, and all a Pose slider's
 * preview draws as the slider moves (`useDiagramFoldStepPose.ts`), so that
 * no move lays an arrow. A crease pattern, of a flat state or a 3D one, and
 * a flat fold of a flat state, spread or not, are drawn; any other pose is
 * not drawn here (null): a 3D state in 3D is `foldStep3dPicture`'s, and is
 * never drawn flat.
 */
export function foldStepCapturedPicture(
  input: Pick<FoldStepPictureInput, 'shown' | 'own' | 'moment'>,
  render: Extract<DiagramCpRender, { mode: 'crease-pattern' }>
): CapturedPicture;
export function foldStepCapturedPicture(
  input: Pick<FoldStepPictureInput, 'own' | 'moment'> & { shown: FoldScene },
  render: Extract<DiagramCpRender, { mode: 'folded-flat' }>,
  connected?: PreparedConnectedSpread
): CapturedPicture;
export function foldStepCapturedPicture(
  input: Pick<FoldStepPictureInput, 'shown' | 'own' | 'moment'>,
  render: DiagramCpRender,
  connected?: PreparedConnectedSpread
): CapturedPicture | null;
export function foldStepCapturedPicture(
  input: Pick<FoldStepPictureInput, 'shown' | 'own' | 'moment'>,
  render: DiagramCpRender,
  connected?: PreparedConnectedSpread
): CapturedPicture | null {
  if (render.mode === 'crease-pattern') return creasePatternPicture(input, render);
  const shown = flatSceneOf(input.shown);
  if (render.mode !== 'folded-flat' || !shown) return null;
  return flatScenePicture(foldScenePattern(shown, render.side), render.rotationDeg, render.spread, {
    connected,
    presentation: render.presentation,
  });
}

/**
 * A Fold step's picture in `render`'s pose, its marks, and its thumbnail.
 * `render` is a crease pattern, of a flat state or a 3D one, or a flat fold
 * of a flat state; the marks are a flat fold's, before the step, when it
 * folds. A 3D state in 3D is `foldStep3dPicture`'s.
 *
 * A spread picture's marks are placed on the picture as it lies flat — the
 * engine says where the fold's line and arrow are on the paper unspread — and
 * carried onto the spread one as a pose that spreads a step carries every
 * mark (`withCarriedAnnotations`): each point with the face it lies on. So a
 * step pulled with its spread, and one spread in the Diagram after it was
 * pulled, show their marks in one place. How deep a mark goes in the folds
 * (`foldArrowUnder.ts`), and how a fold line too short to read runs on
 * ({@link withLinesRunOn}), are measured last, on the picture as it is drawn.
 */
export function foldStepPicture(
  input: FoldStepPictureInput,
  render: DiagramCpRender,
  newId: DiagramIdFactory = randomDiagramId,
  connected?: PreparedConnectedSpread,
  capturedOverride?: CapturedPicture
): FoldStepPicture {
  const thumbnail = foldStepThumbnail(input.own);
  if (render.mode === 'crease-pattern') {
    return { captured: foldStepCapturedPicture(input, render), marks: [], thumbnail };
  }
  if (render.mode !== 'folded-flat')
    throw new Error(`A Fold step is not shown ${render.mode} here`);
  // A 3D state is never drawn flat (`foldStep3dPicture.ts` draws it).
  const shown = flatSceneOf(input.shown);
  if (!shown) throw new Error('A 3D Fold state is not shown flat');
  const captured =
    capturedOverride ?? foldStepCapturedPicture({ ...input, shown }, render, connected);
  const merged = input.merged ?? [];
  if (input.moment !== 'before' || (!input.action && !input.repeat && merged.length === 0)) {
    return { captured, marks: [], thumbnail };
  }
  // A run's later steps' lines and arrows join the first's, on the one picture; a Repeat's callout
  // stands for the first's.
  const drawn = input.repeat || !input.action ? merged : [input.action, ...merged];
  const marksOn = (
    picture: CapturedPicture,
    pose: Extract<DiagramCpRender, { mode: 'folded-flat' }>
  ) => foldStepMarks(drawn, picture, pose, newId, input.repeat, shown.subfaces);
  const finished = (laid: FoldStepMarks): FoldStepPicture => ({
    captured,
    marks: storedFoldMarks(laid, captured, render),
    thumbnail,
  });
  if (!render.spread) return finished(marksOn(captured, render));
  const { spread: _spread, ...flatRender } = render;
  const flat = flatScenePicture(foldScenePattern(shown, render.side), render.rotationDeg);
  const { marks, folds } = marksOn(flat, flatRender);
  // Carried with the faces they lie on, every mark keeps its id.
  return finished({
    marks: marksCarriedOntoSpread(marks, { flat, flatRender }, { captured, render }),
    folds,
  });
}

/**
 * A step's marks as the file holds them, laid on the picture `captured` is:
 * every one Fold's own, its Depths those of that picture, and a fold line too
 * short to read run on.
 */
export function storedFoldMarks(
  { marks, folds }: FoldStepMarks,
  captured: CapturedPicture,
  render: DiagramCpRender
): KnownDiagramAnnotation[] {
  const stored = storedAnnotations(
    withDepths(marks, pictureLayers(captured, render)).map((annotation) => ({
      ...annotation,
      imported: 'untouched' as const,
    }))
  );
  return withLinesRunOn(stored, captured, folds);
}

/**
 * `marks`, placed on the unspread picture, carried onto the spread one with
 * the faces they lie on: the carry a diagram step's own spread verb makes,
 * run on the two pictures as one step would hold them. Left where they were
 * when either picture is not a stored scene (one too detailed to keep as a
 * drawing), which no carry can read.
 */
function marksCarriedOntoSpread(
  marks: readonly FoldMark[],
  from: { flat: CapturedPicture; flatRender: Extract<DiagramCpRender, { mode: 'folded-flat' }> },
  to: { captured: CapturedPicture; render: Extract<DiagramCpRender, { mode: 'folded-flat' }> }
): readonly FoldMark[] {
  const [flat, spread] = [scenePicture(from.flat), scenePicture(to.captured)];
  const move =
    flat &&
    spread &&
    pictureMove(stepShowing(flat, from.flatRender), stepShowing(spread, to.render), {});
  if (!move) return marks;
  return marks.map((mark): FoldMark => {
    const carried = carryAnnotation(mark, move);
    // A pocket is paper the picture shows: every corner where its point went.
    return mark.pocket
      ? { ...carried, pocket: mark.pocket.map((ring) => ring.map(move.point)) }
      : carried;
  });
}

/** The layers a flat picture is painted in; null for one too detailed to keep as a drawing. */
export function pictureLayers(
  captured: CapturedPicture,
  render: DiagramCpRender
): PictureLayers | null {
  const picture = scenePicture(captured);
  return picture && pictureGeometry(stepShowing(picture, render), {}).layers;
}

function scenePicture(captured: CapturedPicture): DiagramScenePicture | null {
  return captured.kind === 'picture' && captured.picture.kind === 'scene' ? captured.picture : null;
}

/** A step that shows `picture`, for what reads one: only its pose and its picture are asked of it, never which step it links to. */
function stepShowing(picture: DiagramScenePicture, render: DiagramCpRender): DiagramStep {
  return {
    id: 'step-shown',
    revision: 0,
    source: {
      kind: 'fold-step',
      sequence: '',
      step: '',
      moment: 'before',
      path: '',
      state: '',
      engine: 0,
      thumbnail: { viewBox: '', strokes: [] },
      render,
    },
    picture,
    annotations: [],
    annotatedPictureKey: picture.key,
    text: '',
    breakBefore: false,
  };
}
