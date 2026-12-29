/**
 * Annotations that follow their picture (D8). A pose the app applied — a
 * quarter turn or a flip of an upload, a References step turned over, a
 * linked picture turned about its middle, a crease pattern turned over on its
 * back (Flip creases) — moves what the picture shows by a known amount, and
 * every annotation is moved with it. A References step or a crease pattern
 * turned over also shows the paper's other side, so a valley line or arrow
 * becomes a mountain and a mountain a valley, as the card's own folds and the
 * pattern's do (RM7; Zach, 2026-10-12). A crease pattern's paper put on the
 * other side's colour moves nothing and renames nothing (Zach, 2026-10-06),
 * nor does painting a simulated view otherwise, its paper and its camera where
 * they were: every annotation stays where it is, in step with the new picture.
 * Anything else — a refold, a Refresh, a new camera, the other side of a fold,
 * a new picture — leaves them where they were, and Annotate says the picture
 * changed.
 *
 * No DOM, no store; pure but for what a spread's carry remembers of the
 * pictures it carried marks to ({@link placesOnFaces}).
 */
import { meanValueWeights } from '../../cp-workspace/folded/foldedLayerSpread';
import { barycentric } from '@oristudio/layer-spread';
import { readPaperFaces, NEWER_PAPER_FACES } from '../document/paperFacesFile';
import type { DiagramPaperFaces } from '../document/diagramDocument';
import { storedSceneStep } from '../capture/captureGeometry';
import {
  boundariesMatchMoved,
  isRelativeFingerprint,
} from '../../cp-workspace/regions/regionIdentity';
import { turnClockwise } from '../../lib/geometry';
import { layerOrderKeyOf } from '../capture/captureLayerOrder';
import type {
  PaperFaceItem,
  PaperScene,
  SceneBounds,
  ScenePoint,
} from '../../lib/paper/paperScene';
import { isPictureMark } from '../document/cardMarks';
import {
  creasePatternSide,
  creasesFlipped,
  isKnownAnnotation,
  isPictureAsset,
  isPosedSource,
  sameSpread,
  type DiagramAnnotation,
  type DiagramAsset,
  type DiagramCpRender,
  type DiagramCpSource,
  type DiagramPosedSource,
  type DiagramScenePicture,
  type DiagramStep,
  type KnownDiagramAnnotation,
  type QuarterTurns,
} from '../document/diagramDocument';
import { stepPictureFrame } from '../pictures/pictureFrame';
import { scenesDrawAlike } from '../pictures/scenesDrawAlike';
import { paintedAlike, storedScene } from '../pictures/storedScene';
import { followOwnPicture, type OwnPictureChange } from '../zoom/zoomFrames';
import {
  carryAnnotation,
  mirrorMove,
  type PictureMove,
  type PicturePoint,
} from './annotationModel';

interface Pose {
  rotationQuarterTurns: QuarterTurns;
  mirrored: boolean;
}

/** An asset's point as a pose shows it: flipped first, then turned clockwise, inside its box. */
function posed(pose: Pose, width: number, height: number, [x, y]: PicturePoint): PicturePoint {
  let point: PicturePoint = [pose.mirrored ? width - x : x, y];
  let boxHeight = height;
  let boxWidth = width;
  for (let turn = 0; turn < pose.rotationQuarterTurns; turn += 1) {
    point = [boxHeight - point[1], point[0]];
    [boxWidth, boxHeight] = [boxHeight, boxWidth];
  }
  return point;
}

/** The asset's own point for one a pose shows: {@link posed} undone. */
function unposed(pose: Pose, width: number, height: number, [x, y]: PicturePoint): PicturePoint {
  const sideways = pose.rotationQuarterTurns % 2 === 1;
  let boxWidth = sideways ? height : width;
  let boxHeight = sideways ? width : height;
  let point: PicturePoint = [x, y];
  for (let turn = 0; turn < pose.rotationQuarterTurns; turn += 1) {
    point = [point[1], boxWidth - point[0]];
    [boxWidth, boxHeight] = [boxHeight, boxWidth];
  }
  return [pose.mirrored ? width - point[0] : point[0], point[1]];
}

/** An upload re-posed: from what one pose shows to what the other does, in picture units. */
export function poseMove(width: number, height: number, before: Pose, after: Pose): PictureMove {
  const longer = Math.max(width, height);
  const mirrors = before.mirrored !== after.mirrored;
  const turns = mirrors
    ? before.rotationQuarterTurns + after.rotationQuarterTurns
    : after.rotationQuarterTurns - before.rotationQuarterTurns;
  return {
    point: ([u, v]) => {
      const [x, y] = posed(
        after,
        width,
        height,
        unposed(before, width, height, [u * longer, v * longer])
      );
      return [x / longer, y / longer];
    },
    mirrors,
    turnDeg: (((turns % 4) + 4) % 4) * 90,
  };
}

/**
 * A scene turned clockwise by `turnDeg` about its own origin — where a linked
 * capture turns its pattern or flat model (`creasePatternScene`,
 * `readFlatPicture`) — from one frame to the other.
 */
export function sceneTurnMove(
  before: SceneBounds,
  after: SceneBounds,
  turnDeg: number,
  quarterTurns?: number
): PictureMove | null {
  return sceneMove(before, after, turnDeg, false, quarterTurns);
}

/**
 * A crease pattern's scene turned over side to side (Flip creases): mirrored
 * about its own origin's vertical line — the paper's centre, which
 * `creasePatternScene` draws it about — then turned clockwise by `turnDeg`,
 * from one frame to the other. Its folds are named from the paper's other
 * side, as References' Turn over names a card's (RM7).
 */
function sceneTurnOverMove(
  before: SceneBounds,
  after: SceneBounds,
  turnDeg: number,
  quarterTurns: number
): PictureMove | null {
  const move = sceneMove(before, after, turnDeg, true, quarterTurns);
  return move && { ...move, otherSide: true };
}

function sceneMove(
  before: SceneBounds,
  after: SceneBounds,
  turnDeg: number,
  mirrors: boolean,
  quarterTurns: number | undefined
): PictureMove | null {
  const longerBefore = Math.max(before.maxX - before.minX, before.maxY - before.minY);
  const longerAfter = Math.max(after.maxX - after.minX, after.maxY - after.minY);
  if (!(longerBefore > 0) || !(longerAfter > 0)) return null;
  const turn = turnClockwise(turnDeg);
  const across = mirrors ? -1 : 1;
  return {
    point: ([u, v]) => {
      const { x, y } = turn({
        x: across * (before.minX + u * longerBefore),
        y: before.minY + v * longerBefore,
      });
      return [(x - after.minX) / longerAfter, (y - after.minY) / longerAfter];
    },
    mirrors,
    turnDeg,
    ...(quarterTurns !== undefined ? { quarterTurns } : {}),
  };
}

/**
 * Whether two captures are of one region: the same scope, or — for a crease
 * pattern, drawn about its paper's centre wherever the paper is — the region
 * where it moved to, its outline the same shape (its creases are the same: the
 * fingerprints are compared beside this). A capture that finds a moved sheet
 * follows it (`followedScope`), and its first turn is still a turn. A folded
 * picture sits where its sheet sits, so it keeps the strict test.
 */
function sameRegion(from: DiagramCpSource, to: DiagramCpSource): boolean {
  if (JSON.stringify(from.scope) === JSON.stringify(to.scope)) return true;
  return (
    from.render.mode === 'crease-pattern' &&
    to.render.mode === 'crease-pattern' &&
    isRelativeFingerprint(from.fingerprint) &&
    boundariesMatchMoved(from.scope.region.boundary, to.scope.region.boundary)
  );
}

/**
 * Whether two posed captures are of one thing, so a change of pose alone
 * moves what they show by a known amount: a linked pattern's same region and
 * creases, or a Fold step's — or run of steps' — same state seen at the same
 * moment.
 */
function samePosedLink(from: DiagramPosedSource, to: DiagramPosedSource): boolean {
  if (from.kind === 'fold-step' || to.kind === 'fold-step') {
    return (
      from.kind === 'fold-step' &&
      to.kind === 'fold-step' &&
      from.sequence === to.sequence &&
      from.step === to.step &&
      from.through === to.through &&
      from.moment === to.moment &&
      from.state === to.state
    );
  }
  return from.fingerprint === to.fingerprint && sameRegion(from, to);
}

/**
 * Whether two flat poses show one layer order, so a change between them is
 * a turn, not a new picture (layer order H7): the kernel's same case, with
 * no record on either; or, where a record is (`DiagramCpSource.layerOrder`),
 * the same faces in the same order — what its constraints say, or whether
 * they need a look, draws nothing. A record put on or taken off is another
 * order, whatever case either says.
 */
function sameLayerOrder(
  was: Extract<DiagramCpRender, { mode: 'folded-flat' }>,
  is: Extract<DiagramCpRender, { mode: 'folded-flat' }>,
  from: DiagramPosedSource,
  to: DiagramPosedSource
): boolean {
  const [before, after] = [recordedOrderOf(from), recordedOrderOf(to)];
  if (before === null && after === null) return was.foldCase === is.foldCase;
  return before !== null && before === after;
}

/** The order a source's record draws, as a key (`layerOrderKeyOf`); null for a source with none. */
function recordedOrderOf(source: DiagramPosedSource): string | null {
  return source.kind === 'cp' ? layerOrderKeyOf(source) : null;
}

/**
 * Whether `after`'s picture is `before`'s in another colour and nothing else:
 * a crease pattern's paper put on the other side's colour (the Step pane's
 * Front | Back), of the same region and creases at the same turn, turned over
 * or not as it was — so every line, and the frame, is where it was. Flip
 * creases kept on the front, where it draws nothing, counts as the colour.
 */
function recolouredOnly(before: DiagramStep, after: DiagramStep): boolean {
  const [from, to] = [before.source, after.source];
  const [was, is] = [before.picture, after.picture];
  if (!isPosedSource(from) || !isPosedSource(to) || !was || !is || was.kind !== is.kind)
    return false;
  if (was.kind === 'scene' && is.kind === 'scene' && was.paperScale !== is.paperScale) return false;
  const [wasRender, isRender] = [from.render, to.render];
  return (
    wasRender.mode === 'crease-pattern' &&
    isRender.mode === 'crease-pattern' &&
    wasRender.rotationDeg === isRender.rotationDeg &&
    creasesFlipped(wasRender) === creasesFlipped(isRender) &&
    (creasePatternSide(wasRender) !== creasePatternSide(isRender) ||
      (wasRender.flipCreases === true) !== (isRender.flipCreases === true)) &&
    samePosedLink(from, to)
  );
}

/** Preserve marks when a scale upgrade in the same pose actually preserves the drawing. */
function equalOpeningKept(before: DiagramStep, after: DiagramStep): boolean {
  const [from, to] = [before.source, after.source];
  const [was, is] = [before.picture, after.picture];
  if (!isPosedSource(from) || !isPosedSource(to) || was?.kind !== 'scene' || is?.kind !== 'scene')
    return false;
  if (was.paperScale !== is.paperScale || !samePosedLink(from, to)) return false;
  const [a, b] = [from.render, to.render];
  if (a.mode === 'folded-3d' && b.mode === 'folded-3d') {
    return (
      a.spread?.version === 1 &&
      b.spread?.version === 2 &&
      a.side === b.side &&
      JSON.stringify(a.camera) === JSON.stringify(b.camera) &&
      drawnAlike(was, is)
    );
  }
  if (a.mode !== 'folded-flat' || b.mode !== 'folded-flat') return false;
  const [old, updated] = [a.spread, b.spread];
  return (
    old?.kind === 'connected' &&
    old.version < 3 &&
    updated?.kind === 'connected' &&
    updated.version === 3 &&
    JSON.stringify(a.presentation) === JSON.stringify(b.presentation) &&
    a.side === b.side &&
    a.rotationDeg === b.rotationDeg &&
    sameLayerOrder(a, b, from, to) &&
    old.reveal[0] === updated.reveal[0] &&
    old.reveal[1] === updated.reveal[1] &&
    drawnAlike(was, is)
  );
}

/** Whether two scene pictures draw alike (`scenesDrawAlike`); not when either does not read. */
function drawnAlike(was: DiagramScenePicture, is: DiagramScenePicture): boolean {
  const [a, b] = [storedScene(was), storedScene(is)];
  return a !== null && b !== null && scenesDrawAlike(a, b);
}

/**
 * Whether `after`'s picture is `before`'s captured again as it was: posed
 * alike, and painted alike, though an earlier build stored it another way
 * (`paintedAlike`).
 */
function capturedAgain(before: DiagramStep, after: DiagramStep): boolean {
  const [from, to] = [before.source, after.source];
  const [was, is] = [before.picture, after.picture];
  return (
    isPosedSource(from) &&
    isPosedSource(to) &&
    JSON.stringify(from.render) === JSON.stringify(to.render) &&
    was?.kind === 'scene' &&
    is?.kind === 'scene' &&
    was.key !== is.key &&
    paintedAlike(was, is)
  );
}

/**
 * Whether `after`'s picture is `before`'s simulated view painted otherwise:
 * its layers stacked as its finished fold stacks them or no longer (the Step
 * pane's Folded layer order), in another light, or by another build.
 */
function repaintedOnly(before: DiagramStep, after: DiagramStep): boolean {
  const [from, to] = [before.source, after.source];
  const [was, is] = [before.picture, after.picture];
  if (!isPosedSource(from) || !isPosedSource(to) || was?.kind !== 'scene' || is?.kind !== 'scene')
    return false;
  const place = simulatedPlaceOf(from.render);
  return (
    place !== null &&
    place === simulatedPlaceOf(to.render) &&
    was.paperScale === is.paperScale &&
    samePosedLink(from, to)
  );
}

/**
 * Where a simulated view's paper is and where it is seen from, as one key:
 * null for any other picture, and for a folded one its step keeps no positions of.
 */
function simulatedPlaceOf(render: DiagramPosedSource['render']): string | null {
  if (render.mode !== 'simulated') return null;
  const { view, foldPercent, shape } = render;
  if (!shape) return foldPercent === 0 ? JSON.stringify([view]) : null;
  // What the hands did and whether it had settled draw nothing.
  const { settled: _settled, pins: _pins, posed: _posed, ...positions } = shape;
  return JSON.stringify([view, positions]);
}

/**
 * Whether a picture changed with nothing in it moved: recoloured, captured
 * again as it was, a simulated view painted otherwise, or updated to equal
 * opening where that keeps the picture.
 */
function nothingMoved(before: DiagramStep, after: DiagramStep): boolean {
  return (
    recolouredOnly(before, after) ||
    capturedAgain(before, after) ||
    repaintedOnly(before, after) ||
    equalOpeningKept(before, after)
  );
}

/**
 * The quarter turns a pose counts for a turn-over's axis: its turn, rounded.
 * A crease pattern turned over (Flip creases) rounds an eighth the other way,
 * as its turn runs the other way: so turning it over, a mirror side to side,
 * turns no axis even at an eighth — the crane's 315°, which is 45° over.
 */
function quarterTurnsOf(
  render: Extract<DiagramCpRender, { mode: 'crease-pattern' | 'folded-flat' }>
): number {
  const turns = render.rotationDeg / 90;
  return render.mode === 'crease-pattern' && creasesFlipped(render)
    ? -Math.round(-turns)
    : Math.round(turns);
}

/** How the step's picture moved between `before` and `after`, when the app moved it; else null. */
export function pictureMove(
  before: DiagramStep,
  after: DiagramStep,
  assets: Readonly<Record<string, DiagramAsset>>
): PictureMove | null {
  const [from, to] = [before.source, after.source];
  if (from?.kind === 'upload' && to?.kind === 'upload' && from.assetId === to.assetId) {
    const asset = assets[from.assetId];
    if (!isPictureAsset(asset)) return null;
    return poseMove(asset.widthPx, asset.heightPx, from, to);
  }
  if (
    from?.kind === 'references-step' &&
    to?.kind === 'references-step' &&
    before.picture?.kind === 'step-diagram' &&
    after.picture?.kind === 'step-diagram' &&
    before.picture.model === after.picture.model &&
    before.picture.mirrored !== after.picture.mirrored
  ) {
    // The card seen from the paper's other side: mirrored, and every fold named from there (RM7).
    const frame = stepPictureFrame(before, assets);
    return frame ? { ...mirrorMove(frame), otherSide: true } : null;
  }
  if (
    isPosedSource(from) &&
    isPosedSource(to) &&
    before.picture?.kind === 'scene' &&
    after.picture?.kind === 'scene' &&
    before.picture.paperScale === after.picture.paperScale &&
    samePosedLink(from, to)
  ) {
    const [was, is] = [from.render, to.render];
    // Turned, its layers spread otherwise, or both, and nothing else: the same
    // mode, and a flat model's same side and layer order. A camera moved (3D,
    // a simulation) is a new picture.
    if (was.mode !== is.mode) return null;
    if (was.mode !== 'crease-pattern' && was.mode !== 'folded-flat') return null;
    if (is.mode !== 'crease-pattern' && is.mode !== 'folded-flat') return null;
    if (
      was.mode === 'folded-flat' &&
      is.mode === 'folded-flat' &&
      (was.side !== is.side || !sameLayerOrder(was, is, from, to))
    ) {
      return null;
    }
    if (
      was.mode === 'folded-flat' &&
      is.mode === 'folded-flat' &&
      (was.presentation?.kind === 'perspective' || is.presentation?.kind === 'perspective')
    )
      return null;
    // The axis a turn-over turns about follows the poses' own quarter turns, so
    // six 15° presses and a reset bring it back as they bring the picture back.
    const quarters = quarterTurnsOf(is) - quarterTurnsOf(was);
    if (
      was.mode === 'crease-pattern' &&
      is.mode === 'crease-pattern' &&
      creasesFlipped(was) !== creasesFlipped(is)
    ) {
      // Turned over side to side (Flip creases): each picture is its paper,
      // turned over or not, then turned; so from one to the other is a mirror
      // and the two turns — none at all as the switch leaves it, which runs
      // the turn the other way.
      const [sceneBefore, sceneAfter] = [storedScene(before.picture), storedScene(after.picture)];
      if (!sceneBefore || !sceneAfter) return null;
      const turnDeg = (((is.rotationDeg + was.rotationDeg) % 360) + 360) % 360;
      return sceneTurnOverMove(sceneBefore.bounds, sceneAfter.bounds, turnDeg, quarters);
    }
    const delta = is.rotationDeg - was.rotationDeg;
    // A depth spread steps the layers on the screen after the turn, so a
    // turn with it left on moves no face but the nearest as the turn does.
    const spread =
      was.mode === 'folded-flat' &&
      is.mode === 'folded-flat' &&
      (!sameSpread(was.spread, is.spread) ||
        ((was.spread?.kind === 'depth' || was.spread?.kind === 'connected') && delta !== 0));
    if (delta === 0 && !spread) return null;
    const [sceneBefore, sceneAfter] = [storedScene(before.picture), storedScene(after.picture)];
    if (!sceneBefore || !sceneAfter) return null;
    const turn = sceneTurnMove(sceneBefore.bounds, sceneAfter.bounds, delta, quarters);
    if (!turn || was.mode !== 'folded-flat') return turn;
    const places = { from: placesOnFaces.get(before.picture), to: placesOn(after.picture) };
    const meshOf = (picture: DiagramScenePicture) => {
      const read = readPaperFaces(picture.paperFaces);
      return read && read !== NEWER_PAPER_FACES ? read.faces : undefined;
    };
    const beforeFaces = meshOf(before.picture),
      afterFaces = meshOf(after.picture);
    return spread
      ? spreadMove(sceneBefore, sceneAfter, turn, places, beforeFaces, afterFaces)
      : turnRemembering(turn, places);
  }
  return null;
}

/** A point's place on the face a flat fold's carry took it with: the face, and its mean value coordinates over its whole outline. */
interface PlaceOnFace {
  face: number;
  weights: readonly number[];
}

/** What a carry remembers of a picture it carried marks to, by each point as the step keeps it. */
interface PlacesOnFaces {
  points: Map<string, PlaceOnFace>;
  /** A right angle's corner, apart from any point there: its face is the one it opens into. */
  corners: Map<string, PlaceOnFace>;
}

/**
 * Where on its face each point a flat fold's carry took to a picture lies.
 * The two pictures alone cannot tell a mark on a face from one a nearer face
 * has come over since — a spread, or a turn under a depth spread, slides one
 * over the other — nor say where a mark is on a face a picture with no
 * spread leaves out; this can, so a mark carried there and back comes home.
 * Kept as long as the picture is, through undo and redo, for the session: a
 * step read from a file starts from the faces its marks lie on.
 */
const placesOnFaces = new WeakMap<DiagramScenePicture, PlacesOnFaces>();

function placesOn(picture: DiagramScenePicture): PlacesOnFaces {
  let places = placesOnFaces.get(picture);
  if (!places) placesOnFaces.set(picture, (places = { points: new Map(), corners: new Map() }));
  return places;
}

const pointKey = ([u, v]: PicturePoint) => `${u},${v}`;

/** The places on their faces a carry reads, the picture it carries from, and writes, the one it carries to. */
interface CarriedPlaces {
  from: PlacesOnFaces | undefined;
  to: PlacesOnFaces;
}

/** A flat fold turned and nothing else, every face alike: each point keeps its place on its face. */
function turnRemembering(turn: PictureMove, { from, to }: CarriedPlaces): PictureMove {
  if (!from) return turn;
  return {
    ...turn,
    point: (point) => {
      const carried = turn.point(point);
      for (const kind of ['points', 'corners'] as const) {
        const place = from[kind].get(pointKey(point));
        if (place) to[kind].set(pointKey(carried), place);
      }
      return carried;
    },
  };
}

/**
 * A flat fold's layers spread otherwise, and perhaps turned, or turned under a
 * depth spread, which stays on the screen as the picture turns: a point moves
 * with the face it was drawn on — the one whose corner it lies on, else the
 * nearest face under it or with an edge through it, whole or a woven patch of
 * it — to
 * where that face went, by mean value coordinates over its whole outline,
 * which take its corners exactly where the spread took them and everything
 * between as the spread's own field does (`foldedLayerSpread.ts`). The
 * nearest layer is not still where it meets
 * deeper ones at a crease, nor is a deeper layer, so the turn alone would
 * leave a mark there off its paper. A point on no face, or on one the other
 * picture does not draw (a layer a picture with no spread leaves out), moves
 * by `turn`. A point a carry took to `before` keeps its place on the face it
 * took it with ({@link placesOnFaces}), wherever it lies now.
 */
function spreadMove(
  before: PaperScene,
  after: PaperScene,
  turn: PictureMove,
  places: CarriedPlaces,
  beforeFaces?: DiagramPaperFaces,
  afterFaces?: DiagramPaperFaces
): PictureMove {
  const [source, target] = [wholeFaces(before), wholeFaces(after)];
  beforeFaces?.drawn?.forEach((ring, face) => source.set(face, ring));
  afterFaces?.drawn?.forEach((ring, face) => target.set(face, ring));
  const triangles = beforeFaces?.triangles ?? afterFaces?.triangles;
  // Whole faces and woven patches, each as it is drawn: a patch is pressed on
  // its own piece, and moves with its face.
  const drawn = before.items.filter(
    (item): item is PaperFaceItem =>
      item.kind === 'face' && item.rings.length === 1 && !item.hidden && source.has(item.face)
  );
  const [from, to] = [before.bounds, after.bounds];
  const longerFrom = Math.max(from.maxX - from.minX, from.maxY - from.minY);
  const longerTo = Math.max(to.maxX - to.minX, to.maxY - to.minY);
  // Two of the stored grid's steps: a turn by less than a quarter carries a
  // mark exactly, but the turned picture's corners are rounded to the grid,
  // so a mark snapped to one lies that far off it.
  const epsilon = Math.max(1e-9 * longerFrom, 2 * storedSceneStep(before.sheet));
  const scenePoint = ([u, v]: PicturePoint) => ({
    x: from.minX + u * longerFrom,
    y: from.minY + v * longerFrom,
  });
  // Front to back, the first drawn piece that holds.
  const topmost = (holds: (piece: readonly ScenePoint[]) => boolean) => {
    for (let i = drawn.length - 1; i >= 0; i -= 1)
      if (holds(drawn[i]!.rings[0]!)) return drawn[i]!.face;
    return null;
  };
  const cornerAt = (at: { x: number; y: number }) => (piece: readonly ScenePoint[]) =>
    piece.some(([x, y]) => Math.hypot(x - at.x, y - at.y) <= epsilon);
  /** `at`'s place on `face`. */
  const placeOn = (face: number, at: { x: number; y: number }): PlaceOnFace | null => {
    const ring = source.get(face)!;
    for (const ids of triangles?.[face] ?? []) {
      const sample = barycentric(ring[ids[0]]!, ring[ids[1]]!, ring[ids[2]]!, [at.x, at.y]);
      if (!sample || Math.min(...sample) < -1e-7) continue;
      const weights = ring.map(() => 0);
      ids.forEach((corner, k) => {
        weights[corner] = sample[k]!;
      });
      return { face, weights };
    }
    const weights = meanValueWeights(
      source.get(face)!.map(([x, y]) => ({ x, y })),
      at,
      epsilon
    );
    return weights ? { face, weights } : null;
  };
  /**
   * `point` carried to where its place on its face went, or by the turn where
   * the other picture does not draw that face; remembered either way.
   */
  const carry = (
    kind: keyof PlacesOnFaces,
    point: PicturePoint,
    place: PlaceOnFace | null
  ): PicturePoint => {
    const goal = place && target.get(place.face);
    let carried = turn.point(point);
    if (place && goal?.length === place.weights.length) {
      let [x, y] = [0, 0];
      place.weights.forEach((weight, corner) => {
        x += weight * goal[corner]![0];
        y += weight * goal[corner]![1];
      });
      carried = [(x - to.minX) / longerTo, (y - to.minY) / longerTo];
    }
    if (place) places.to[kind].set(pointKey(carried), place);
    return carried;
  };
  return {
    ...turn,
    // A direction goes as the turn takes it, whatever the spread does to the face round it.
    vector: ([dx, dy]) => {
      const [x0, y0] = turn.point([0, 0]);
      const [x1, y1] = turn.point([dx, dy]);
      return [x1 - x0, y1 - y0];
    },
    point: (point) => {
      // Where a carry took it, the face it took it with.
      const remembered = places.from?.points.get(pointKey(point));
      if (remembered) return carry('points', point, remembered);
      const at = scenePoint(point);
      // A mark on a face's corner was put on it, as a snap puts it, and is
      // that face's though one drawn over it since — a turn under a depth
      // spread slides the layers apart on the screen — covers it there, or
      // has an edge through it. Any other is the face's it lies on, its edge
      // counted as on it (the even-odd test counts a point on its far edges
      // outside it): never a deeper face's, whose edge runs under the face it
      // shows on.
      const under =
        topmost(cornerAt(at)) ??
        topmost((piece) => insideRing(piece, at) || onRing(piece, at, epsilon));
      return carry('points', point, under === null ? null : placeOn(under, at));
    },
    // The face it is a corner of and opens into, though one without a corner
    // there has come over the angle since.
    corner: (corner, inside) => {
      const remembered = places.from?.corners.get(pointKey(corner));
      if (remembered) return carry('corners', corner, remembered);
      const [at, nudged] = [scenePoint(corner), scenePoint(inside)];
      const isCorner = cornerAt(at);
      const owner = topmost((piece) => isCorner(piece) && insideRing(piece, nudged));
      const place = owner === null ? null : placeOn(owner, at);
      return place && carry('corners', corner, place);
    },
  };
}

/**
 * Each face's whole outline, by its number: the first item drawn for it,
 * when that is one ring. A flat fold draws every face whole once before any
 * woven patch of it — a piece of the face drawn again over what it lies on
 * there — and a stored scene keeps that order but not the patch's group.
 */
function wholeFaces(scene: PaperScene): Map<number, ScenePoint[]> {
  const rings = new Map<number, ScenePoint[]>();
  const seen = new Set<number>();
  for (const item of scene.items) {
    if (item.kind !== 'face' || seen.has(item.face)) continue;
    seen.add(item.face);
    if (item.rings.length === 1) rings.set(item.face, item.rings[0]!);
  }
  return rings;
}

/**
 * Whether `point` lies on the closed `ring`'s outline, within `epsilon`: the
 * even-odd test counts a point on a face's far edges as outside it.
 */
function onRing(
  ring: readonly ScenePoint[],
  point: { x: number; y: number },
  epsilon: number
): boolean {
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [ax, ay] = ring[j]!;
    const [bx, by] = ring[i]!;
    const [dx, dy] = [bx - ax, by - ay];
    const length = dx * dx + dy * dy;
    const t =
      length > 0
        ? Math.max(0, Math.min(1, ((point.x - ax) * dx + (point.y - ay) * dy) / length))
        : 0;
    if (Math.hypot(point.x - (ax + t * dx), point.y - (ay + t * dy)) <= epsilon) return true;
  }
  return false;
}

/** Even-odd: whether `point` is inside the closed `ring`. */
function insideRing(ring: readonly ScenePoint[], point: { x: number; y: number }): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > point.y !== yj > point.y && point.x < ((xj - xi) * (point.y - yi)) / (yj - yi) + xi)
      inside = !inside;
  }
  return inside;
}

/**
 * The step `after` became, its annotations carried along when the app moved
 * the picture they were drawn on: `after` itself when there is nothing to
 * carry or the change was not a move. Only annotations in step with the
 * picture are carried — ones drawn on another picture were never placed on
 * this one, and stay where they are, still out of step. A picture only
 * recoloured, captured again as it was, or updated to equal opening where that
 * keeps it, moves nothing: every annotation stays exactly where it is, in step
 * with it. An annotation this build cannot read cannot be moved, so a step
 * carrying one keeps all the author's where they were, and says the picture
 * changed. The marks made for the picture (`isPictureMark`) — the ones a
 * References card brought (17d), the fold lines the app drew — are never out
 * of step: they go with every move, whatever the author's do.
 *
 * Every edit of a step's own picture comes through here — a re-pose, a
 * Refresh, a relink, a References step's side or way, an upload's pose, and
 * Pose's preview of a spread — so this is also where an enlarged step's frame
 * follows its picture (Revision 2): it stays on its paper, and its marks,
 * which are in its window's units, go with it (`followOwnPicture`).
 */
export function withCarriedAnnotations(
  before: DiagramStep,
  after: DiagramStep,
  assets: Readonly<Record<string, DiagramAsset>>
): DiagramStep {
  if (after.zoom)
    return followOwnPicture(before, after, ownPictureChange(before, after, assets), assets);
  if (after.annotations.length === 0 || after.annotations !== before.annotations) return after;
  const inStep =
    before.annotatedPictureKey !== null &&
    before.annotatedPictureKey === (before.picture?.key ?? null);
  // Nothing moved, so nothing is carried — not even an annotation this build cannot read.
  if (inStep && nothingMoved(before, after))
    return { ...after, annotatedPictureKey: after.picture?.key ?? null };
  const authorsGo = inStep && before.annotations.every(isKnownAnnotation);
  const goes = (annotation: DiagramAnnotation): annotation is KnownDiagramAnnotation =>
    isKnownAnnotation(annotation) && (authorsGo || isPictureMark(before, annotation));
  if (!before.annotations.some(goes)) return after;
  const move = pictureMove(before, after, assets);
  if (!move) return after;
  return {
    ...after,
    annotations: before.annotations.map((annotation) =>
      goes(annotation) ? carryAnnotation(annotation, move) : annotation
    ),
    // The author's in step with it now, when they went; else as they were.
    ...(authorsGo ? { annotatedPictureKey: after.picture?.key ?? null } : {}),
  };
}

/** How a step's own picture changed, `before` to `after`: what an enlarged step's frame follows. */
function ownPictureChange(
  before: DiagramStep,
  after: DiagramStep,
  assets: Readonly<Record<string, DiagramAsset>>
): OwnPictureChange {
  if (!before.picture || !after.picture) return null;
  return nothingMoved(before, after) ? 'unmoved' : pictureMove(before, after, assets);
}
