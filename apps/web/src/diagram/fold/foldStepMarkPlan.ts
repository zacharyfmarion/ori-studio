/**
 * Where a Fold step's marks go on the Diagram's picture of it, by the
 * conventions of published diagrams (Yoshizawa–Randlett, as Lang's
 * diagramming conventions set them out), from what the step names: the
 * engine's picture of the step (`FoldActionGeometry`) — its line, the spans
 * of it the moving paper is creased along, an arrow from a grip on the
 * moving paper to where it lands — with its arrow placed by the references
 * the step was made from, and the points it names circled.
 *
 * - **Through two points** (O1), a segment: the two points circled and the
 *   line between them say it all; no arrow. A segment's ends are otherwise
 *   left uncircled (owner, 2026-10-20).
 * - **Point onto point** (O2): both points circled, the arrow from the one
 *   that moves to the one it lands on. A symmetric fold — the paper it moves,
 *   and the paper that paper lands on, have a mirror at right angles to the
 *   line through the middle of the line's stretch, as many layers either side —
 *   brings the points' mirror images together too: that pair is circled and
 *   joined by its own arrow, the two laid as a mirrored pair
 *   (`foldMirrorPair.ts`). A point on the mirror, as a corner folded to the
 *   middle, has no second pair, nor has a fold in half; a precrease keeps its
 *   one pair and its one fold-and-unfold arrow.
 * - **Two points onto two lines** (O6): one arrow per alignment, with both
 *   its endpoints circled on the picture before the fold. A fully precreased
 *   line keeps the engine's single arrow.
 * - **Line onto line** (O3): the arrow from the line that moves to the one
 *   it lands on. Lines that meet — a bisector — take it halfway along the
 *   shorter of the two edges brought together, as far out from the corner
 *   as the edges allow; parallel lines take it from one to the other, as
 *   long as an arrow between them can be.
 * - **A rabbit ear** draws every crease it folds: the three valley folds
 *   along the bisectors and the short mountain fold to the edge, each in
 *   its own line, read off the states either side of it
 *   ({@link stepFoldedCreases}), and two arrows, one for each piece of paper
 *   that turns on its own valley fold: from a point of each leg of the ear's
 *   triangle to where the fold lands it ({@link FoldEarGrips}). Where the
 *   states cannot say them, the one arrow of the flap swung over, from the
 *   ear's tip to where the fold lays it.
 * - **A petal fold, a squash and a swivel** draw every crease they fold the
 *   same way, where the engine's picture names one line of several: a
 *   petal's hinge and the two kite creases its sides fold in along, a
 *   squash's crease on each layer and its spine, a swivel's creases meeting
 *   at its vertex — each in its own line. Their arrows, and a squash's
 *   push, are the engine's (owner, 2026-12-16: a squash keeps its push
 *   beside its arrow).
 * - **A crimp** draws both of its lines, the mountain and the valley, where
 *   the engine's picture names the first alone, under the engine's pleat
 *   arrow across the two. The spine between them, which a crimp turns the
 *   other way, is the paper's folded edge and takes no line
 *   ({@link stepFoldedCreases}, `turned`).
 * - **A pinch, or a precrease of a segment of its line,** draws its crease
 *   as the engine does, and the rest of its line across the paper it folds
 *   dotted ({@link uncreasedStretches}): the fold is made across the paper
 *   and pressed only at the mark. A segment — a fifth of its line or more
 *   ({@link PINCH_SHARE}) — is crossed by its arrow within it
 *   (`creasesSegment`): where the corner that travels farthest crosses
 *   outside, from the nearest corner whose way crosses it, the arrow small
 *   near the crease ({@link nearestCornerAcross}), and failing one, the
 *   engine's ends across the middle of the segment, high on the flap
 *   ({@link segmentGrips}). A pinch's arrow says the move, from the corner
 *   that travels farthest to where it lands.
 * - **A fold whose line was set by hand** circles the points it brings
 *   together where it lands a point along an edge of the paper that moves,
 *   not a corner, exactly on a crossing or a crease's end inside the paper
 *   that stays still, as one found by its points does, one arrow per pair
 *   ({@link handSetPairs}).
 * - **A fold the viewer sees as a mountain** keeps the circles of the points
 *   it brings together, but no arrow joins them: all of it goes behind, so an
 *   arrow loops over the edge or tip of each flap it folds, one for a flap
 *   however many pairs are on it, where the same line's does with no point
 *   named — or over the point that moves, where one pair's is along an edge
 *   ({@link loopEdges}; owner, 2026-12-23; `foldArrowLooks.ts`, rule 4). Where
 *   that side sees none of the paper that moves there is no edge to loop over,
 *   and its arrows join the points.
 * - **A collapse** — a crease pattern imported folded — has no picture of
 *   the engine's: it draws every crease it folds the same way, each mountain
 *   and valley in its own line, and no arrow ({@link collapseAction}). The
 *   pattern holds the folds the paper had already, too: those take no line.
 * - **An open or a closed sink** draws its push and tones the paper it
 *   pushes in, as Kato's and Kamiya's diagrams do (`sunkArea`), and nothing
 *   else (owner, 2026-12-16): the tone's edge is where it sinks, so no line,
 *   and the push says the move, so no fold arrow. An unsink, pulled rather
 *   than pushed, keeps the engine's picture.
 * - **A reverse fold,** inside or outside, draws its line and its fold
 *   arrow, and no push, as Kamiya's key and his diagrams draw one (owner,
 *   2026-12-16: "follow how kamiya does it"): the arrow says the move. One
 *   the engine gives no fold arrow keeps its push, so that no step is left
 *   without one.
 *
 * A sink's push is the Solid Arrow (`solidPush`), as Kamiya pushes a sink
 * with his solid "push paper in" (owner, 2026-12-17: the Solid Arrow tool's
 * own arrow, not a look of the push arrow's); any other push is Lang's
 * fishtail, as the Fold pane and Annotate's tool draw it.
 *
 * Anything else keeps the engine's picture. Every point is in the scene
 * frame of the state the step folds from — the picture's, before it is
 * posed — as the engine's are.
 *
 * Beside its marks, a step carries what its fold arrows' looks are decided by
 * where only the state it folds from can say (`foldArrowLooks.ts`): whether
 * a plain fold folds a bare sheet in half or along a diagonal
 * (`bareSheetFold`), the free edge each grip's arrow hooks round where the
 * viewer sees a mountain fold, or the tip it loops over or stands a U on
 * (`freeEdges`), whether it is a squash, whose arrow is a plain arc
 * (`squash`), and where each arrow starts (`tails`).
 *
 * **An arrow traces the paper that travels farthest** (owner, 2026-12-19):
 * a plain fold's — one whose arrow is the engine's, not one an axiom placed
 * between the points or lines it names — and a squash's. A fold turns paper
 * about its line, so the moving paper farthest from the line travels
 * farthest; a squash's, the point it moves farthest between the two states.
 * Read off the moving paper as each side sees it, on the side of the line
 * the engine's grip is on ({@link farthestCorner}). At a corner, the arrow
 * runs from the corner to where the fold lands it. Along a whole edge, or
 * where two corners apart travel as far, the engine's grip stays: diagrams
 * do not start an edge folded to an edge on the edge — but a squash's whole
 * edge turns, and its arrow runs from the end that travels farthest. It stays
 * too where the corner would land far off the paper, a page shrinking every
 * picture on it to hold that arrow ({@link FARTHEST_REACH}) — but not a
 * reverse fold's, inside or outside, whose arrow follows its tip to wherever
 * it lands (owner, 2026-12-22). Where the paper gives an arrow more room on
 * its line than where it is placed — the edge itself, along a whole edge; for
 * an arrow left at the engine's grip, where its paper travels farthest among
 * the paper whose landing is within reach — the step says that too
 * (`fromEdge`, `roomier`): an arrow too short to draw is drawn from there
 * before it is left out (room before removal, round 6). Every other arrow
 * starts where it did, and the step says whether that is on an edge of the
 * moving paper as drawn ({@link tailOnEdge}): a loop starts on an edge.
 *
 * A plain fold says too the paper it moves, as each side sees it
 * (`movingPaper`): where the folds of a step are one fold turned and the
 * grips break the turn, the picture moves the odd arrow onto its
 * neighbour's turned copy, checked against that paper
 * (`foldStepPicture.ts`, `completedTurns`).
 *
 * Pure: no React, no store, no engine.
 */

import {
  alongLine,
  applyIsometry,
  clipConvex,
  insideConvex,
  invertIsometry,
  lineThrough,
  polygonArea,
  sideOf,
} from '../../fold/canvas/foldCanvasGeometry';
import { compose } from '../../fold/repeat/repeatGeometry';
import type { FoldOp, FoldRef, SheetPoint } from '../../fold/document/foldSequenceDocument';
import type {
  FoldActionGeometry,
  FoldGrip,
  FoldIsometry,
  FoldLetter,
  FoldLineSpan,
  FoldScene,
  FoldSceneCrease,
} from '../../fold/engine/foldEngineWire';
import {
  foldStateFrame,
  ringContains,
  sheetToScene,
  type FoldStateFrame,
} from '../../fold/sequence/foldStateFrame';
import type { Point } from '../../lib/geometry';
import { tiledOutline } from '../../lib/tiledOutline';
import {
  between,
  entirelyPrecreased,
  HAIRLINE,
  stretchesBetween,
  uncoveredStretches,
  type Ends,
  type Stretch,
} from './foldCreaseCoverage';
import { foldMirrorPair } from './foldMirrorPair';
import { sunkArea, type FoldSunkArea } from './foldSunkArea';
import { tuckPocket, type FoldTuckPocket } from './foldTuckPocket';

/** A point a step's picture circles, and how many layers lie over it as the viewer sees them. */
export interface FoldStepRing {
  at: Point;
  behind: number;
}

/** The engine's picture of a step, as the Diagram draws its marks: its arrow placed, the points it names circled. */
export interface FoldStepAction extends FoldActionGeometry {
  /**
   * The second pair of points a fold brings together, as O6's two are: a
   * valley fold's has an arrow of its own, a mountain fold's a loop of its own
   * only on a flap of its own (`foldStepPicture.ts`).
   */
  secondGrip?: FoldGrip;
  /** In the scene frame, as the rest; none when it names no point. */
  rings?: readonly FoldStepRing[];
  /**
   * A partial precrease's fold where it is not creased: the stretches of its
   * whole line across the paper it folds that the viewer sees, outside the
   * crease ({@link uncreasedStretches}). In the scene frame; none for any
   * other step.
   */
  uncreased?: readonly { from: Point; to: Point }[];
  /**
   * A partial precrease that creases a segment of its line rather than
   * pinching it ({@link creasesASegment}): its arrow crosses the line within
   * the segment it creases (`line`) — where the corner that travels farthest
   * crosses outside it (`FoldArrowTail.farthest`), from the nearest corner
   * whose way to where it lands crosses it, failing one with the engine's
   * ends across the middle of the segment — laid on the side that crosses
   * within it (`foldArrowLooks.ts`, rule 2).
   */
  creasesSegment?: true;
  /**
   * An open or a closed sink's pushed-in paper, toned on its picture
   * ({@link sunkArea}). In the scene frame; none for any other step.
   */
  sunk?: FoldSunkArea;
  /** Its push drawn as the Solid Arrow, as a sink's is; unsaid, as Lang's fishtail push arrow. */
  solidPush?: true;
  /**
   * A rabbit ear's two arrows, which take the place of `grip` (null beside
   * them). In the scene frame; none for any other step.
   */
  earGrips?: FoldEarGrips;
  /**
   * A plain fold of a bare sheet — one layer everywhere in the state it
   * folds from — that moves at least {@link WHOLE_SHEET_SHARE} of it: a fold
   * in half or along a diagonal, whose arrow diagrams draw as a plain arc.
   */
  bareSheetFold?: true;
  /**
   * The free edge each grip's arrow hooks round where the viewer sees the
   * fold as a mountain fold ({@link freeEdgesOf}), by the grip it is
   * `grip`'s or `secondGrip`'s. Only a plain valley or mountain fold's: a
   * reverse fold's arrow, a swivel's or a squash's shows where its paper
   * goes, and a precrease's comes back.
   */
  freeEdges?: { grip?: FoldFreeEdges; secondGrip?: FoldFreeEdges };
  /** A squash, whose arrow diagrams draw as a plain arc: its ends say the move. */
  squash?: true;
  /**
   * A reverse fold, and which: its arrow runs from the tip that moves — the
   * corner of the flap farthest from the fold line — to where the fold lands
   * it, and sweeps round outside the model (`foldArrowLooks.ts`, rule 8). An
   * inside one's arrow is the valley arrow, though the viewer sees its near
   * layer turn as a mountain (`direction`), which its line still says
   * (owner, round 6); an outside one's follows its direction, as any fold's.
   */
  reverse?: 'inside' | 'outside';
  /**
   * Where each of its fold arrows starts, as each side sees the paper that
   * moves ({@link withArrowTails}). None for a precrease, whose
   * fold-and-unfold arrow is drawn as it always was.
   */
  tails?: FoldStepTails;
  /**
   * The paper a plain fold moves, as each side sees it ({@link FoldMovingPaper}):
   * only a fold whose arrow is the engine's and lands a point at its mirror
   * image in the line ({@link farthestBy}). What another fold's arrow, turned
   * onto this fold, is checked against before it is drawn here
   * (`foldStepPicture.ts`).
   */
  movingPaper?: FoldMovingPaper;
  /**
   * A tuck's pocket — a plain fold that lands its flap against layers that
   * stay still — where, in the state it lands, that paper lies over the flap
   * ({@link tuckPocket}): what its arrows are dotted over. Only where the
   * state it lands is known; none for any other fold, and none for a tuck
   * whose flap lands on top.
   */
  pocket?: FoldTuckPocket;
  /**
   * A tuck's flap as each side sees it drawn ({@link FoldTuckFlap}): what its
   * arrow runs from where the paper it would run from lands out of its pocket
   * (`foldTuckTail.ts`). Only a plain fold's whose arrow lands a point at its
   * mirror image in the line ({@link farthestBy}), and that has a pocket; a
   * side that sees none of it is left out.
   */
  tuckFlap?: { front?: FoldTuckFlap; back?: FoldTuckFlap };
}

/**
 * The paper a tuck moves as one side sees it drawn, on the side of its line
 * its grip is on ({@link tuckFlapOf}): its edges — of each stack whose face
 * on top moves, that face's own, its outline or a layer's edge over other
 * paper, never a crease — and its corners, where two of them meet at an
 * angle. In the scene frame.
 */
export interface FoldTuckFlap {
  corners: readonly Point[];
  edges: readonly (readonly [Point, Point])[];
}

/**
 * The paper a fold moves as each side sees it, on the side of its line its
 * grip is on ({@link seenFlap}): each stack whose face on top — the bottom
 * one, seen from the back — moves, its polygon cut at the line. In the scene
 * frame; a side that sees none of it is left out.
 */
export interface FoldMovingPaper {
  front?: readonly (readonly Point[])[];
  back?: readonly (readonly Point[])[];
}

/**
 * Where a fold arrow starts, as one side sees the paper that moves: whether
 * the grip it is drawn from lies on an edge of that paper as drawn
 * ({@link tailOnEdge}), and the way square in from that edge, into its
 * paper, a unit vector (`inward`, where a plain arc's tail is set in to); and
 * — for a plain fold or a squash — the corner of that paper that travels
 * farthest, where one is clear ({@link farthestCorner}), which the arrow then
 * runs from.
 */
export interface FoldArrowTail {
  onEdge?: true;
  inward?: Point;
  corner?: FoldFarthestCorner;
  /**
   * For a precrease of a segment of its line whose corner that travels
   * farthest crosses the line outside that segment (`creasesSegment`): that
   * corner, set aside for the nearest one whose way crosses the segment
   * (`corner`), or for the engine's ends across the middle of the segment
   * where none does (`corner`, `along`). Its arrow still runs from it where
   * another fold-and-unfold arrow of the step fans out from it too, each then
   * kept to its own half (`foldStepPicture.ts`, `sharedCorners`, `ownHalves`).
   */
  farthest?: FoldFarthestCorner;
  /**
   * Where the paper gives the arrow more room, which one too short to draw
   * where it is placed is drawn from instead (`foldStepPicture.ts`, room
   * before removal): for an arrow left at the engine's grip — a
   * fold-and-unfold's with no corner of its paper to run from
   * ({@link farthestCorner}), any other fold's whose paper's farthest point
   * lands out of reach — where that paper travels farthest among the paper
   * whose landing is within reach, a segment precrease's across its segment
   * ({@link roomierGrip}); for a segment precrease's arrow from the nearest
   * corner whose way crosses its segment, the farthest such corner, and for
   * one across the middle of its segment, across its quarter whose paper
   * reaches farther ({@link segmentGrips}).
   */
  roomier?: FoldFarthestCorner;
}

/** The corner of the paper that moves that travels farthest, as one side sees that paper. In the scene frame. */
export interface FoldFarthestCorner {
  /** From the corner, which the viewer sees, to where the fold lands it. */
  grip: FoldGrip;
  /**
   * The paper that moves as that side sees it, on the side of the fold line
   * the corner is on: each stack's polygon, what a loop round the corner
   * keeps off.
   */
  flap: readonly (readonly Point[])[];
  /**
   * The grip is the engine's ends, moved — inside the paper, no corner: the
   * paper that travels farthest is a whole edge, and they cross the middle of
   * its stretch ({@link farthestPaperGrip}), or a precrease of a segment of its
   * line no corner's way crosses, and they cross the segment
   * ({@link segmentGrips}).
   */
  along?: true;
  /**
   * For a grip `along` a whole edge, the arrow from that edge itself, at the
   * middle of its stretch, to where the fold lands it, and the way square in
   * from the edge into its paper, a unit vector, where its tail is set in to:
   * the most room the paper gives the arrow, which one too short at the
   * engine's reach is drawn from instead (`foldStepPicture.ts`, room before
   * removal).
   */
  fromEdge?: { grip: FoldGrip; inward: Point };
}

/** A grip's tail as each side sees the paper that moves; a side that says neither is left out. */
export interface FoldArrowTails {
  front?: FoldArrowTail;
  back?: FoldArrowTail;
}

/**
 * Each fold arrow's tails ({@link FoldArrowTails}), by the grip it is drawn
 * from: `grip`'s and `secondGrip`'s, or a rabbit ear's two pairs', in the
 * order of `earGrips`.
 */
export interface FoldStepTails {
  grip?: FoldArrowTails;
  secondGrip?: FoldArrowTails;
  tangent?: readonly [FoldArrowTails, FoldArrowTails];
  middle?: readonly [FoldArrowTails, FoldArrowTails];
}

/**
 * A rabbit ear's two arrows, one for each piece of paper that turns on its
 * own valley fold — the piece along each leg of the ear's triangle from its
 * tip, turning about the valley from that leg's far corner: each from a point
 * of its leg to where the fold lands that point. Which pair is drawn is the
 * step's to say, which knows how many ears it holds (`foldStepPicture.ts`).
 */
export interface FoldEarGrips {
  /**
   * From where the triangle's incircle touches each leg: both land on one
   * point, where it touches the third side. One ear's, when the step holds
   * only one.
   */
  tangent: readonly [FoldGrip, FoldGrip];
  /** From the middle of each leg: an ear's, when the step holds two or more, whose heads then meet in pairs. */
  middle: readonly [FoldGrip, FoldGrip];
}

/**
 * The edge of the paper a mountain fold's arrow hooks round, as one side
 * sees the paper that moves (`freeEdgeSeen`). In the scene frame.
 */
export interface FoldFreeEdge {
  /** Where the walk out starts: the grip's foot on the fold line. */
  from: Point;
  /** Where the walk leaves the paper that moves: on its edge, as far out from the fold line as it runs. */
  at: Point;
  /** The two ends of the stretch of that edge, through `at`, the paper that moves runs along. */
  ends: readonly [Point, Point];
  /**
   * Where the walk out from the middle of the fold's whole stretch over the
   * paper that moves, seen or hidden, leaves it at a corner of it no wider
   * than a right angle that the side sees — a tip — rather than across an
   * edge: the tip, where the fold lands it, and the layers over it at each
   * ({@link tipGrip}). Its arrow stands a U across the tip (`across`) where
   * the tip lands behind the paper that stays still, and loops over it to
   * where it lands where it lands clear of that paper (`landsOff`). Where the
   * walk finds no tip, the corner of the paper that moves that travels
   * farthest, where the side sees it and it is the far end of that paper
   * (`farthest`). Only where the state the step lands is known.
   */
  tip?: FoldGrip;
  /**
   * Beside `tip`: it is the corner of the paper that moves that travels
   * farthest, which the walk from the middle of the fold does not find
   * (`farthestTip`). Its arrow takes it only as the U standing on it
   * (`across`), or as a loop over it that goes behind no paper one way round,
   * and otherwise hooks round the edge (`foldStepPicture.ts`).
   */
  farthest?: true;
  /**
   * Beside `tip`, where its edges can be read: what the U standing across the
   * tip is placed by. Unsaid for a corner that travels farthest whose foot is
   * past an end of the fold or on one, which no U stands on.
   */
  across?: FoldTipAcross;
  /**
   * Beside `tip`, where the fold lands the tip off the paper that stays still:
   * the point of that paper nearest where it lands ({@link nearestStillPaper}).
   * Unsaid where it lands on that paper — behind it, or on its outline.
   */
  landsOff?: Point;
  /**
   * What a U round this edge, or standing on its tip, may tuck its head
   * under, as the side sees the state the fold folds from
   * ({@link headCover}): the paper that moves, and paper that stays still
   * only where it really lies over the flap — over it before the fold, or
   * over it where the fold lands it. Only where the state the step lands is
   * known.
   */
  under?: readonly (readonly Point[])[];
  /**
   * Where the walk out from the middle of the fold's stretch leaves the paper
   * the side sees at a corner wider than a tip (`at`): the
   * edge U stands across that corner, centred on the fold, as a U stands on a
   * tip — the walk's start and the corner's two edges, cut at the line.
   */
  wide?: FoldTipAcross & { at: Point };
}

/**
 * A tip of the paper that moves, as one side sees that paper: the U standing
 * across it is placed by these, its middle along the walk out to the tip,
 * square to the fold line. In the scene frame.
 */
export interface FoldTipAcross {
  /**
   * Where the walk out to the tip starts, so that it runs square to the fold
   * line: the middle of the fold's whole stretch over the paper that moves,
   * where the walk from there finds the tip; the tip's foot on the fold line,
   * where it is the corner that travels farthest (`FoldFreeEdge.farthest`).
   */
  from: Point;
  /** The two edges of the paper that moves that meet at the tip, each from the tip to where it stops running straight. */
  sides: readonly [Point, Point];
}

/**
 * A free edge as the walk finds it, and where it leaves at a corner, the
 * moving face there nearest the side's eye and whether the side sees it
 * ({@link freeEdgeSeen}).
 */
type SeenEdge = Omit<FoldFreeEdge, 'tip'> & { corner: MovingFace | null };

/**
 * A cell of the paper that moves, as a side sees it: the moving face nearest
 * that side's eye there, and whether the side sees it — no paper that stays
 * still lies over it from that side.
 */
interface MovingCell extends MovingFace {
  polygon: readonly Point[];
}

/** The moving face of a {@link MovingCell}, and whether the side sees it. */
interface MovingFace {
  face: number;
  seen: boolean;
}

/** A grip's free edge as each side sees the paper that moves; a side whose walk finds none is left out. */
export interface FoldFreeEdges {
  front?: FoldFreeEdge;
  back?: FoldFreeEdge;
}

/** What a step's marks are placed by: its stored operation, and the states either side of it. */
export interface FoldStepMarkContext {
  /** Null for a step a newer build made, whose references this build cannot read. */
  op: FoldOp | null;
  /** The state the step folds from: the frame its picture is drawn in. */
  parent: FoldScene;
  /** The state it lands, when known: what a rabbit ear's creases and an arrow's landed cover are read from. */
  child?: FoldScene | null;
}

/** Below this, in sheet units, two points are one and a length is none. */
const EPSILON = 1e-7;

/** The share of a bare sheet a fold moves, at least, to be a fold in half or along a diagonal (`bareSheetFold`). */
const WHOLE_SHEET_SHARE = 0.4;

/**
 * How far into the paper, in sheet units, a rabbit ear's point on its leg is
 * taken where the point on the paper's edge itself is on no face: a hair.
 */
const HAIR = 1e-4;

/** Two stretches along a line that meet within this, in sheet units, are one. */
const JOINED = 1e-9;

/** How far inside an edge, in sheet units, the stretch of it the moving paper runs along is read: a hair. */
const EDGE_READ_INSIDE = 1e-6;

/**
 * The share of the farthest distance the moving paper travels within which
 * other paper travels as far ({@link farthestCorner}): a few percent. Points
 * as far, joined by an edge longer than this share of that distance, are a
 * whole edge; nearer together, one corner, a blunt tip at most.
 */
const FARTHEST_SHARE = 0.03;

/**
 * How far past the paper, as a share of the longer side of its box in the
 * state a step folds from, the corner that travels farthest may land and
 * still start the arrow ({@link farthestCorner}). A page sizes every picture
 * on it to hold the farthest-reaching mark, so a flap larger than the paper
 * it folds over, its far corner landing half the paper's size away, would
 * shrink them all: such a fold keeps the engine's grip. Not a reverse fold's,
 * whose arrow follows its tip however far it lands.
 */
const FARTHEST_REACH = 0.25;

/**
 * The least share of its line across the paper it folds that a partial
 * precrease creases to crease a segment of it ({@link creasesASegment}): a
 * fifth. Less is a pinch, a mark where the line crosses a reference, whose
 * arrow says the move — from the corner that travels farthest to where it
 * lands, wherever that crosses the line — as published diagrams draw a corner
 * folded to a line and pinched only where the fold crosses another. Over the
 * external corpus, the pinches whose arrow from that corner misses the mark
 * crease 5–14% of their line, and the segments whose arrow misses the
 * segment 28% and more.
 */
const PINCH_SHARE = 0.2;

/**
 * How near, in sheet units, a tail is to an edge to lie on it
 * ({@link tailOnEdge}): well over the hair a rabbit ear's point is taken
 * inside the paper's edge, and still a hair on the page.
 */
const ON_AN_EDGE = 1e-3;

/** The sides the paper is seen from. */
const SEEN_FROM = ['front', 'back'] as const;

/** Two edges a walk leaves by meet at a corner when they turn by more than this, its sine: 1°. */
const AT_A_CORNER = Math.sin(Math.PI / 180);

/**
 * The widest a corner of the paper that moves is, to be a tip a mountain
 * fold's arrow loops over: a right angle, and a little. A wider one — where
 * two edges of a flap meet at 135° — is no point of the paper; its arrow
 * hooks round the edge.
 */
const WIDEST_TIP = (100 * Math.PI) / 180;

/** Within this, in sheet units, the point a walk leaves the paper by is a corner of a cell. */
const AT_A_VERTEX = 1e-6;

/** A polygon's edge, from one corner to the next. */
type Edge = readonly [Point, Point];

const toPoint = ([x, y]: readonly [number, number]): Point => ({ x, y });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const unit = (v: Point): Point | null => {
  const length = Math.hypot(v.x, v.y);
  return length > EPSILON ? { x: v.x / length, y: v.y / length } : null;
};
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
/** A stretch of a segment, as a segment. */
const cutOf = ({ from, to }: Ends, [start, end]: Stretch): Ends => ({
  from: between(from, to, start),
  to: between(from, to, end),
});
const along = (from: Point, direction: Point, by: number): Point => ({
  x: from.x + direction.x * by,
  y: from.y + direction.y * by,
});

/**
 * The steps drawn by every crease they fold, read off the states either side (see the module docs), every form
 * of each: and what each does with a crease folded before that it turns the other way ({@link stepFoldedCreases}).
 */
const DRAWN_BY_FOLDED_CREASES: ReadonlyMap<FoldOp['kind'], TurnedCreases> = new Map([
  ['rabbit-ear', 'drawn'],
  ['petal', 'drawn'],
  ['squash', 'drawn'],
  ['swivel', 'drawn'],
  ['crimp', 'left-out'],
]);

/** Whether a step is a collapse: a crease pattern folded all at once, imported or by the Collapse tool. */
export const isCollapse = (op: FoldOp | null | undefined): boolean =>
  op?.kind === 'cp-jump' || op?.kind === 'collapse';

/**
 * What a step's marks are drawn from: the engine's picture of it placed by
 * its references ({@link foldStepAction}), or for a collapse, which the engine
 * draws none of, the creases it folds ({@link collapseAction}); null for a
 * step that brings no marks — a turn, a rotation, a sheet.
 */
export function foldStepMarkAction(
  action: FoldActionGeometry | null,
  context: FoldStepMarkContext
): FoldStepAction | null {
  if (action) return foldStepAction(action, context);
  if (isCollapse(context.op) && context.child) return collapseAction(context.parent, context.child);
  return null;
}

/**
 * A collapse's picture: every crease it folds, as the state it folds from
 * shows it ({@link stepFoldedCreases}) — the mountain and valley folds the
 * reader collapses the paper along, existing precreases among them, and not
 * those of its pattern the paper is folded along already.
 * No line of its own and no arrow; null when it folds nothing new.
 */
export function collapseAction(parent: FoldScene, child: FoldScene): FoldStepAction | null {
  const spans = stepFoldedCreases(parent, child);
  if (spans.length === 0) return null;
  return {
    kind: 'fold',
    direction: spans[0]!.direction ?? 'valley',
    line: null,
    spans,
    moving: [],
    grip: null,
  };
}

/** `action` with its marks placed by the step's own references (see the module docs). */
export function foldStepAction(
  action: FoldActionGeometry,
  context: FoldStepMarkContext
): FoldStepAction {
  const { op, parent } = context;
  if (!op) return action;
  const frame = foldStateFrame(parent);
  let placed: FoldStepAction = action;
  const turned = DRAWN_BY_FOLDED_CREASES.get(op.kind);
  if (turned && context.child) {
    const creases = stepFoldedCreases(parent, context.child, turned);
    if (creases.length > 0) placed = { ...placed, spans: creases };
  }
  if (op.kind === 'rabbit-ear' && context.child) {
    // An arrow for each piece that turns; where the states cannot say them, the ear's tip swung over.
    const ear = earGrips(op.corners, frame, parent, context.child);
    const swung = ear ? null : earSwung(op.corners, frame, parent, context.child);
    if (ear) placed = { ...placed, grip: null, earGrips: ear };
    else if (swung) placed = { ...placed, grip: swung };
  }
  if (
    (op.kind === 'valley' || op.kind === 'mountain' || op.kind === 'precrease') &&
    op.line.via === 'axiom'
  ) {
    placed = axiomPlaced(placed, op, frame, context);
  }
  // A line set by hand: the points it brings together, where it lands a point along an edge exactly on a crossing or
  // a crease's end.
  if ((op.kind === 'valley' || op.kind === 'mountain') && op.line.via === 'free') {
    placed = handSetPairs(placed, frame, context);
  }
  // A pinch, or a segment: the rest of its line across the paper dotted.
  if (op.kind === 'precrease' && op.extent) {
    const uncreased = uncreasedStretches(action, parent);
    if (uncreased.length > 0) {
      const segment = creasesASegment(action, uncreased);
      placed = { ...placed, uncreased, ...(segment ? { creasesSegment: true as const } : {}) };
    }
  }
  // A sink: its push, solid, and its pushed-in paper toned. A sink the engine gives no push keeps its picture, so
  // that no step is left without marks.
  if ((op.kind === 'open-sink' || op.kind === 'closed-sink') && action.push) {
    const sunk = sunkArea(action, parent);
    placed = {
      ...placed,
      line: null,
      spans: [],
      grip: null,
      solidPush: true,
      ...(sunk ? { sunk } : {}),
    };
  }
  // A reverse fold: its line and its fold arrow, which says the move, and no push. One with no fold arrow keeps
  // its push.
  if (
    (op.kind === 'inside-reverse' || op.kind === 'outside-reverse') &&
    placed.grip &&
    placed.push
  ) {
    const { push: _saidByTheArrow, ...rest } = placed;
    placed = rest;
  }
  return withArrowTails(
    withArrowFacts(placed, op, frame, parent, context.child ?? null, action.grip),
    op,
    context
  );
}

/**
 * `placed` with what its fold arrows' looks are decided by that only the
 * states either side can say (`foldArrowLooks.ts`), for a plain valley or
 * mountain fold: whether it folds a bare sheet in half or along a diagonal,
 * and the free edge each grip's arrow hooks round where the viewer sees a
 * mountain fold — or the tip it stands a U on or loops over, where that
 * lands and how far off the paper that stays still, where the state it lands
 * (`child`) is known — and a tuck's pocket, where
 * that state is known too ({@link tuckPocket}). Nothing for any other fold —
 * a reverse fold, a swivel, a squash — whose arrow shows where its paper
 * goes, nor for a precrease, whose fold-and-unfold arrow is drawn as it
 * always was.
 */
function withArrowFacts(
  placed: FoldStepAction,
  op: FoldOp,
  frame: FoldStateFrame,
  parent: FoldScene,
  child: FoldScene | null,
  engine: FoldGrip | null
): FoldStepAction {
  // A fold-and-unfold's arrow is plain where it folds a bare sheet in half, as a valley's is.
  if (placed.kind === 'precrease') {
    return foldsMuchOfABareSheet(placed, parent) ? { ...placed, bareSheetFold: true } : placed;
  }
  if (op.kind !== 'valley' && op.kind !== 'mountain') return placed;
  let facts = placed;
  if (foldsMuchOfABareSheet(placed, parent)) {
    facts = { ...facts, bareSheetFold: true };
  }
  const states = child ? earStates(frame, parent, child) : null;
  const freeEdges = loopEdges(placed, engine, parent, states);
  if (freeEdges) facts = { ...facts, freeEdges };
  // A tuck: the pocket its flap goes into, under paper that stays still.
  if (op.landing?.kind === 'against' && states) {
    const pocket = tuckPocket(states.child, states.toParent, (face, at) =>
      stillAt(states, 'after', face, at)
    );
    if (pocket) facts = { ...facts, pocket };
  }
  return facts;
}

/**
 * The free edge each of a plain fold's arrows loops round where the viewer
 * sees a mountain fold: its grip's ({@link freeEdgesOf}). A fold between
 * points it circles loops where the same line does with no point named (owner,
 * 2026-12-23), so its edges are the engine's own grip's, `engine`, on the paper
 * that moves: the walk out through a named point may miss that paper, or meet
 * it only where other paper hides it. On a side that grip finds no edge on,
 * and for a point on another flap than it is on ({@link onTwoFlaps}), the
 * named point's own. One pair whose point that moves lies along an edge of its
 * paper ({@link alongMovingEdge}) loops over that point. Null where no grip
 * finds an edge.
 */
function loopEdges(
  placed: FoldStepAction,
  engine: FoldGrip | null,
  parent: FoldScene,
  states: EarStates | null
): FoldStepAction['freeEdges'] | null {
  const { grip, secondGrip } = placed;
  const edgesOf = (held: FoldGrip, there?: true) =>
    freeEdgesOf(placed, held, parent, states, there);
  const named = joinsCircledPoints(placed);
  const bare = named && engine ? edgesOf(engine) : null;
  const loopOf = (held: FoldGrip): FoldFreeEdges =>
    engine && bare && !onTwoFlaps(placed, parent, held, engine)
      ? { ...edgesOf(held), ...bare }
      : { ...bare, ...edgesOf(held) };
  const alongAnEdge =
    named &&
    grip &&
    !secondGrip &&
    alongMovingEdge(parent, paperThatMoves(parent, placed.moving, states), grip.at);
  const first = grip ? { ...loopOf(grip), ...(alongAnEdge ? edgesOf(grip, true) : null) } : {};
  const second = secondGrip ? loopOf(secondGrip) : {};
  const found = (edges: FoldFreeEdges) => !!edges.front || !!edges.back;
  return found(first) || found(second)
    ? {
        ...(found(first) ? { grip: first } : {}),
        ...(found(second) ? { secondGrip: second } : {}),
      }
    : null;
}

/**
 * Whether two grips of a fold are on two flaps: their feet on the fold line
 * on two stretches of it over the paper that moves. Not where either foot is
 * on no such stretch.
 */
function onTwoFlaps(
  { line, moving }: FoldStepAction,
  parent: FoldScene,
  one: FoldGrip,
  other: FoldGrip
): boolean {
  const fold = line ? lineThrough(line[0], line[1]) : null;
  const way = line ? unit(sub(line[1], line[0])) : null;
  if (!fold || !way) return false;
  const cells = movingCells(parent, new Set(moving), 'front');
  const flapOf = ({ at }: FoldGrip) =>
    stretchOfTheFold(cells, along(at, { x: fold.n[0], y: fold.n[1] }, -sideOf(fold, at)), way);
  const [a, b] = [flapOf(one), flapOf(other)];
  return !!a && !!b && distance(a.middle, b.middle) > JOINED;
}

/**
 * How far a fold carries a point of the paper that moves, and so where its
 * arrow runs ({@link farthestCorner}):
 *
 * - `'reflection'`: by reflection in its line, the arrow crossing the line
 *   where that paper travels farthest ({@link farthestPaperGrip});
 * - `'corner'`: by reflection too, the arrow from the corner of that paper
 *   farthest from the line to its mirror image, none along a whole edge;
 * - `'landing'`: by where it lands.
 */
type FarthestBy = 'reflection' | 'corner' | 'landing';

/** Which reverse fold a step makes, if it makes one. */
const reverseOf = ({ kind }: FoldOp): FoldStepAction['reverse'] =>
  kind === 'inside-reverse' ? 'inside' : kind === 'outside-reverse' ? 'outside' : undefined;

/** Whether a fold carries the paper that moves by reflection in its line ({@link FarthestBy}). */
const byReflection = (by: FarthestBy | null) => by === 'reflection' || by === 'corner';

/**
 * How a step's arrow is read off the paper that travels farthest (see the
 * module docs): a plain fold's whose arrow is the engine's by reflection in
 * its line — not one an axiom placed between the points or lines it names
 * (O2, O3, O6) — and an unfold's, crossing the line where that paper travels
 * farthest; a fold-and-unfold's, which follows the valley rules, and a
 * reverse fold's, which lays its flap over in the picture as a plain fold
 * does, from the corner that travels farthest; and a squash's by where it
 * lands. Null for any other step, whose arrow starts where the engine's
 * picture puts it.
 */
function farthestBy(op: FoldOp, placed: FoldStepAction): FarthestBy | null {
  if (op.kind === 'squash') return 'landing';
  // An unfold turns its flap back over the crease it lies folded along: a plain fold's reflection.
  if (op.kind === 'unfold') return 'reflection';
  if (reverseOf(op)) return 'corner';
  if (op.kind !== 'valley' && op.kind !== 'mountain' && op.kind !== 'precrease') return null;
  if (op.line.via === 'axiom' && [2, 3, 6].includes(op.line.axiom)) return null;
  // A hand-set line between points it brings together keeps to them, as an axiom's does.
  if (joinsCircledPoints(placed)) return null;
  return op.kind === 'precrease' ? 'corner' : 'reflection';
}

/** Whether a step circles the two points its grip brings together ({@link handSetPairs}). */
function joinsCircledPoints({ grip, rings }: FoldStepAction): boolean {
  const circled = (at: Point) => (rings ?? []).some((ring) => distance(ring.at, at) < AT_A_VERTEX);
  return !!grip && circled(grip.at) && circled(grip.image);
}

/**
 * `placed` with where each of its fold arrows starts as each side sees the
 * paper that moves ({@link FoldStepTails}): on an edge of that paper as
 * drawn, and — for a fold read off the paper that travels farthest
 * ({@link farthestBy}) — at the corner of it that travels farthest, or where
 * its arrow crosses the line (for a precrease of a segment, the nearest
 * corner whose way crosses the segment, `farthest` the one set aside and
 * `roomier` the farthest that crosses it), and for one left at the engine's
 * grip, where its paper travels farthest within reach (`roomier`,
 * {@link roomierGrip}). A squash is said too: its arrow is a plain arc;
 * and a reverse fold, whose arrow is laid from its tip. A fold that carries
 * its paper by reflection says the paper it moves (`movingPaper`). A
 * precrease's paper is read by reflection alone: the state after it shows
 * nothing landed.
 */
function withArrowTails(
  placed: FoldStepAction,
  op: FoldOp,
  { parent, child }: FoldStepMarkContext
): FoldStepAction {
  const by = farthestBy(op, placed);
  // A precrease unfolds again: the state after shows nothing landed, so its paper is read by reflection alone.
  const states =
    child && placed.kind !== 'precrease' ? earStates(foldStateFrame(parent), parent, child) : null;
  const moves = paperThatMoves(parent, placed.moving, states);
  // A reverse fold's arrow follows the tip that swings however far off the paper it lands, as published diagrams draw
  // one (owner, 2026-12-22).
  const reverse = reverseOf(op);
  const reach = reverse ? Infinity : FARTHEST_REACH;
  const tailsOf = (grip: FoldGrip | null | undefined, far: boolean): FoldArrowTails => {
    const tails: FoldArrowTails = {};
    if (!grip) return tails;
    for (const side of SEEN_FROM) {
      const paper = { scene: parent, moves };
      const farthest =
        far && by ? farthestCorner(placed, grip, by, side, paper, states, null, reach) : null;
      // A segment's arrow crosses it: where the corner that travels farthest crosses outside, from the nearest whose
      // way crosses it, small near the crease, or the farthest that does should that be too short to draw; failing
      // either, the engine's ends across the segment ({@link segmentGrips}).
      const segment = placed.creasesSegment ? placed.line : null;
      const across =
        farthest && by && segment && !footWithin(segment, farthest.grip.at)
          ? {
              nearest: nearestCornerAcross(placed, grip, side, paper, states, segment),
              farthest: farthestCorner(placed, grip, by, side, paper, states, segment),
            }
          : null;
      const band =
        across && segment && !across.nearest && !across.farthest
          ? segmentGrips(placed, grip, side, paper, states, segment)
          : null;
      const corner = across
        ? (across.nearest ?? across.farthest ?? band?.middle ?? null)
        : farthest;
      // Where the arrow has more room, should it be too short to draw: from a segment's nearest corner, the farthest
      // that crosses it; across its middle, its quarter that reaches farther. Left at the engine's grip — a
      // fold-and-unfold's for any reason, any other fold's where its paper's farthest point lands out of reach: where
      // its paper travels farthest within reach, a segment's within it.
      const roomier =
        across?.nearest && across.farthest && !sameCorner(across.nearest, across.farthest)
          ? across.farthest
          : band
            ? band.quarter
            : far &&
                byReflection(by) &&
                !corner &&
                (placed.kind === 'precrease' || landsOutOfReach(placed, grip, side, paper))
              ? roomierGrip(placed, grip, side, paper, states, segment)
              : null;
      const inward = tailOnEdge(parent, moves, side, grip.at);
      if (farthest || roomier || inward) {
        tails[side] = {
          ...(inward ? { onEdge: true as const, inward } : {}),
          ...(corner ? { corner } : {}),
          ...(farthest && farthest !== corner ? { farthest } : {}),
          ...(roomier ? { roomier } : {}),
        };
      }
    }
    return tails;
  };
  const said = (tails: FoldArrowTails) => tails.front !== undefined || tails.back !== undefined;
  const ear = placed.earGrips;
  const tails: FoldStepTails = {};
  if (ear) {
    const pair = (grips: readonly [FoldGrip, FoldGrip]) =>
      [tailsOf(grips[0], false), tailsOf(grips[1], false)] as const;
    const [tangent, middle] = [pair(ear.tangent), pair(ear.middle)];
    if (tangent.some(said)) tails.tangent = tangent;
    if (middle.some(said)) tails.middle = middle;
  } else {
    const [grip, second] = [tailsOf(placed.grip, true), tailsOf(placed.secondGrip, false)];
    if (said(grip)) tails.grip = grip;
    if (said(second)) tails.secondGrip = second;
  }
  const paper =
    byReflection(by) && placed.grip ? movingPaperOf(placed, placed.grip, parent, moves) : null;
  // A tuck's flap as drawn: what its arrow runs from where the paper it would run from lands out of its pocket.
  const flap =
    byReflection(by) && placed.grip && placed.pocket
      ? tuckFlapOf(placed, placed.grip, parent, moves)
      : null;
  return {
    ...placed,
    ...(op.kind === 'squash' ? { squash: true as const } : {}),
    ...(reverse ? { reverse } : {}),
    ...(Object.keys(tails).length > 0 ? { tails } : {}),
    ...(paper ? { movingPaper: paper } : {}),
    ...(flap ? { tuckFlap: flap } : {}),
  };
}

/**
 * A tuck's flap as each side sees it drawn, on the side of its line `grip` is
 * on ({@link FoldTuckFlap}); null where neither side sees any of its edges.
 */
function tuckFlapOf(
  action: FoldStepAction,
  grip: FoldGrip,
  scene: FoldScene,
  moves: MovesAt
): FoldStepAction['tuckFlap'] | null {
  const fold = action.line ? lineThrough(action.line[0], action.line[1]) : null;
  const keep = fold ? Math.sign(sideOf(fold, grip.at)) : 0;
  if (!fold || keep === 0) return null;
  const seen = (side: 'front' | 'back') =>
    drawnFlap(scene, seenFlap(scene, moves, fold, keep > 0 ? 1 : -1, side));
  const [front, back] = [seen('front'), seen('back')];
  if (!front && !back) return null;
  return { ...(front ? { front } : {}), ...(back ? { back } : {}) };
}

/**
 * The edges and corners of the paper that moves as drawn ({@link FoldTuckFlap}):
 * each stack's face on top's own edges — the paper's or a fold's, where its
 * layer turns under — cut to the stack, and the points where two of those
 * meet turning by more than {@link AT_A_CORNER}. Null where there are none.
 */
function drawnFlap(scene: FoldScene, stacks: readonly SeenStack[]): FoldTuckFlap | null {
  const edges: [Point, Point][] = [];
  for (const { polygon, face } of stacks) {
    for (const edge of scene.faces[face]?.edges ?? []) {
      if (edge.kind === 'flat') continue;
      const piece = cutToConvex(polygon, edge.from, edge.to);
      if (piece) edges.push(piece);
    }
  }
  if (edges.length === 0) return null;
  // Each edge's ends, and the way it runs from each.
  const ends = edges.flatMap(([a, b]) => [
    { at: a, way: unit(sub(b, a)) },
    { at: b, way: unit(sub(a, b)) },
  ]);
  const corners: Point[] = [];
  for (const [k, end] of ends.entries()) {
    if (!end.way || corners.some((corner) => distance(corner, end.at) <= AT_A_VERTEX)) continue;
    const turns = ends.some(
      (other, j) =>
        j !== k &&
        other.way !== null &&
        distance(other.at, end.at) <= AT_A_VERTEX &&
        Math.abs(end.way!.x * other.way.y - end.way!.y * other.way.x) > AT_A_CORNER
    );
    if (turns) corners.push(end.at);
  }
  return { corners, edges };
}

/**
 * The stretch of a segment inside a convex polygon, wound either way: its
 * sides counted in, within {@link AT_A_VERTEX}, so an edge along one is kept.
 * Null where it misses, or only touches.
 */
function cutToConvex(polygon: readonly Point[], from: Point, to: Point): [Point, Point] | null {
  const way = sub(to, from);
  if (!(Math.hypot(way.x, way.y) > EPSILON) || polygon.length < 3) return null;
  const centroid = polygon.reduce(
    (sum, p) => ({ x: sum.x + p.x / polygon.length, y: sum.y + p.y / polygon.length }),
    { x: 0, y: 0 }
  );
  let [lo, hi] = [0, 1];
  for (const [index, p] of polygon.entries()) {
    const q = polygon[(index + 1) % polygon.length]!;
    const normal = unit({ x: -(q.y - p.y), y: q.x - p.x });
    if (!normal) continue;
    const inward = Math.sign(dot(normal, sub(centroid, p)));
    if (inward === 0) continue;
    // How far inside this side `from` is, with the slack a side's own edge needs, and how fast the segment goes in.
    const start = inward * dot(normal, sub(from, p)) + AT_A_VERTEX;
    const rate = inward * dot(normal, way);
    if (Math.abs(rate) < 1e-12) {
      if (start < 0) return null;
      continue;
    }
    const t = -start / rate;
    if (rate > 0) lo = Math.max(lo, t);
    else hi = Math.min(hi, t);
  }
  if (!(hi - lo > 1e-9) || !(distance(along(from, way, lo), along(from, way, hi)) > EPSILON))
    return null;
  return [along(from, way, lo), along(from, way, hi)];
}

/** The paper a fold moves as each side sees it, on the side of its line `grip` is on; null where neither sees any. */
function movingPaperOf(
  action: FoldStepAction,
  grip: FoldGrip,
  scene: FoldScene,
  moves: MovesAt
): FoldMovingPaper | null {
  const fold = action.line ? lineThrough(action.line[0], action.line[1]) : null;
  const keep = fold ? Math.sign(sideOf(fold, grip.at)) : 0;
  if (!fold || keep === 0) return null;
  const seen = (side: 'front' | 'back') =>
    seenFlap(scene, moves, fold, keep > 0 ? 1 : -1, side).map(({ polygon }) => polygon);
  const [front, back] = [seen('front'), seen('back')];
  if (front.length === 0 && back.length === 0) return null;
  return {
    ...(front.length > 0 ? { front } : {}),
    ...(back.length > 0 ? { back } : {}),
  };
}

/**
 * The paper that moves as `side` sees it on the side `keep` of the fold
 * line: the stacks whose face on top moves, each cut at the line — a stack
 * can straddle it — and kept where the paper of its face moves there.
 */
function seenFlap(
  scene: FoldScene,
  moves: MovesAt,
  fold: NonNullable<ReturnType<typeof lineThrough>>,
  keep: 1 | -1,
  side: 'front' | 'back'
): SeenStack[] {
  return seenStacks(scene, side).flatMap(({ polygon, face }): SeenStack[] => {
    const clipped = clipConvex(polygon, fold, keep);
    if (clipped.length < 3) return [];
    const middle = {
      x: clipped.reduce((sum, { x }) => sum + x, 0) / clipped.length,
      y: clipped.reduce((sum, { y }) => sum + y, 0) / clipped.length,
    };
    return moves(face, middle) ? [{ polygon: clipped, face }] : [];
  });
}

/** A stack of layers as one side sees it: its polygon, and the face on top — the bottom one, seen from the back. */
interface SeenStack {
  polygon: readonly Point[];
  face: number;
}

function seenStacks(scene: FoldScene, side: 'front' | 'back'): SeenStack[] {
  return scene.subfaces.flatMap(({ polygon, faces_top_to_bottom: stack }) => {
    const face = side === 'front' ? stack[0] : stack[stack.length - 1];
    return face === undefined ? [] : [{ polygon, face }];
  });
}

/** Whether the paper of a face, at a point of it, moves in the step ({@link paperThatMoves}). */
type MovesAt = (face: number, at: Point) => boolean;

/**
 * Whether the paper of a face of `scene`, the state a step folds from, moves
 * at a point of it: the engine names the face as moving, or the state after
 * shows that paper elsewhere ({@link landedAt}). The engine names the faces of
 * one side of a rabbit ear, but all of the ear's paper turns.
 */
function paperThatMoves(
  scene: FoldScene,
  moving: readonly number[],
  states: EarStates | null
): MovesAt {
  const named = new Set(moving);
  return (face, at) => {
    const id = scene.lineage[face]?.id;
    if (id !== undefined && named.has(id)) return true;
    const transform = scene.face_transforms[face];
    if (!states || !transform) return false;
    const sheet = applyIsometry(invertIsometry(transform), at);
    const to = landedAt(states, [sheet.x, sheet.y]);
    return to !== null && distance(at, to) > HAIR;
  };
}

/**
 * Whether a tail at `at` lies on an edge of the paper that moves as `side`
 * sees it, as the picture draws it: an edge of the face on top there that
 * moves — the paper's own edge, which may lie over other paper, or a fold's,
 * where the layer turns under — within {@link ON_AN_EDGE}. Never a crease
 * across the face. Where it does, the way square in from that edge into the
 * face, toward the middle of its stack there, a unit vector — at a corner of
 * the face, between its two edges — and null where it does not.
 */
function tailOnEdge(
  scene: FoldScene,
  moves: MovesAt,
  side: 'front' | 'back',
  at: Point
): Point | null {
  for (const { polygon, face } of seenStacks(scene, side)) {
    if (!insideConvex(polygon, at, ON_AN_EDGE) || !moves(face, at)) continue;
    const edges = (scene.faces[face]?.edges ?? []).filter(
      (edge) => edge.kind !== 'flat' && distanceToSegment(at, edge.from, edge.to) <= ON_AN_EDGE
    );
    if (edges.length === 0) continue;
    const middle = {
      x: polygon.reduce((sum, { x }) => sum + x, 0) / polygon.length,
      y: polygon.reduce((sum, { y }) => sum + y, 0) / polygon.length,
    };
    // Each edge's normal toward the stack's middle, added up.
    const inward = edges.reduce(
      (sum, edge) => {
        const way = unit(sub(edge.to, edge.from));
        if (!way) return sum;
        const normal = { x: -way.y, y: way.x };
        const toward = Math.sign(dot(normal, sub(middle, edge.from))) || 1;
        return { x: sum.x + normal.x * toward, y: sum.y + normal.y * toward };
      },
      { x: 0, y: 0 }
    );
    return unit(inward) ?? unit(sub(middle, at)) ?? { x: 0, y: 0 };
  }
  return null;
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const ab = sub(b, a);
  const length2 = dot(ab, ab);
  const t = length2 > 0 ? Math.min(1, Math.max(0, dot(sub(p, a), ab) / length2)) : 0;
  return distance(p, along(a, ab, t));
}

/**
 * The corner of the paper that moves that travels farthest, as `side` sees
 * that paper: the stacks whose face on top moves, clipped to the side of the
 * fold line `grip` is on — a stack can straddle it — in `scene`, the state
 * the step folds from, and the corner of them the fold carries farthest, `by`
 * reflection in its line (the farthest from it) or by where it lands in the
 * state after (`states`). Its grip: from the
 * corner, over which nothing lies as that side sees it, to where the fold
 * lands it, and how many layers that stay still lie over it there
 * ({@link landingGrip}). Null where no one corner is clear
 * ({@link farthestOf}), and for a squash whose landing the states cannot say.
 * A plain fold's grip is where its paper travels farthest
 * ({@link farthestPaperGrip}). A fold-and-unfold or a reverse fold of a whole
 * edge keeps the engine's grip, as diagrams do not start an edge folded to an
 * edge on it; a squash, whose paper turns rather than folds over its line,
 * runs from the end of that edge that travels farthest, its far edge's travel
 * the longest the paper makes (owner, 2026-12-19: "the longest path the paper
 * travels in the move"). Null too where the corner lands out of reach of the
 * paper (`reach`, {@link FARTHEST_REACH}). Given a segment of the line
 * (`within`), the corner is the farthest whose way to where it lands crosses
 * it, ends included: a precrease of a segment crosses its line within it
 * (owner, round 6), from the nearest such corner
 * ({@link nearestCornerAcross}), this one where that is too short to draw.
 */
function farthestCorner(
  action: FoldStepAction,
  grip: FoldGrip,
  by: FarthestBy,
  side: 'front' | 'back',
  paper: { scene: FoldScene; moves: MovesAt },
  states: EarStates | null,
  within: readonly [Point, Point] | null = null,
  reach = FARTHEST_REACH
): FoldFarthestCorner | null {
  const seen = by === 'landing' && !states ? null : seenFold(action, grip, side, paper);
  if (!seen) return null;
  const { fold, keep, flap, sheetOf } = seen;
  if (by === 'reflection') return farthestPaperGrip(action, seen, paper.scene, states);
  const far =
    by === 'corner'
      ? (at: Point) => (within && !footWithin(within, at) ? null : keep * sideOf(fold, at))
      : (at: Point, face: number) => {
          const sheet = sheetOf(at, face);
          const to = sheet && states ? landedAt(states, sheet) : null;
          return to ? distance(at, to) : null;
        };
  const corner = farthestOf(flap, far);
  if (!corner) return null;
  // A whole edge folded over: diagrams do not start an edge folded to an edge on the edge. A squash's turns.
  if (by === 'corner') {
    return corner.wholeEdge ? null : reflectedCorner(seen, corner, paper.scene, states, reach);
  }
  const sheet = sheetOf(corner.at, corner.face);
  const landing = sheet && states ? landingGrip(states, sheet) : null;
  if (!landing || !withinReach(paper.scene, landing.image)) return null;
  return {
    grip: { at: corner.at, image: landing.image, hidden_at: 0, hidden_image: landing.hidden_image },
    flap: flap.map(({ polygon }) => polygon),
  };
}

/**
 * The arrow from a corner of the paper a fold moves (`corner`, on the stack of
 * face `face`) to its mirror image in the fold's line, with how many layers
 * that stay still lie over where it lands ({@link landingGrip}), and that
 * paper as the side sees it. Null where the corner is on no face, or lands
 * out of reach of the paper (`reach`, {@link FARTHEST_REACH}).
 */
function reflectedCorner(
  { fold, flap, sheetOf }: SeenFold,
  corner: { at: Point; face: number },
  scene: FoldScene,
  states: EarStates | null,
  reach = FARTHEST_REACH
): FoldFarthestCorner | null {
  const sheet = sheetOf(corner.at, corner.face);
  const image = reflect(fold, corner.at);
  if (!sheet || !withinReach(scene, image, reach)) return null;
  const landing = states ? landingGrip(states, sheet) : null;
  return {
    grip: { at: corner.at, image, hidden_at: 0, hidden_image: landing?.hidden_image ?? null },
    flap: flap.map(({ polygon }) => polygon),
  };
}

/**
 * The corner of the paper that moves nearest the fold line whose way to where
 * it lands crosses `segment`, ends included, as `side` sees that paper: a
 * precrease of a segment whose corner that travels farthest crosses outside
 * it runs from there, so its arrow stays small near the crease, as published
 * (owner, round 7). Of corners as near, the one whose way crosses nearest the
 * segment's middle. Null where no corner's way crosses it.
 */
function nearestCornerAcross(
  action: FoldStepAction,
  grip: FoldGrip,
  side: 'front' | 'back',
  paper: { scene: FoldScene; moves: MovesAt },
  states: EarStates | null,
  segment: readonly [Point, Point]
): FoldFarthestCorner | null {
  const seen = seenFold(action, grip, side, paper);
  if (!seen) return null;
  const { fold, keep, flap } = seen;
  const middle = alongLine(fold, midpoint(segment));
  let nearest: { at: Point; face: number; travel: number; off: number } | null = null;
  for (const { polygon, face } of flap) {
    for (const at of polygon) {
      const travel = keep * sideOf(fold, at);
      if (!(travel > EPSILON) || !footWithin(segment, at)) continue;
      const off = Math.abs(alongLine(fold, at) - middle);
      const nearer =
        !nearest ||
        travel < nearest.travel - EPSILON ||
        (travel <= nearest.travel + EPSILON && off < nearest.off - EPSILON);
      if (nearer) nearest = { at, face, travel, off };
    }
  }
  return nearest ? reflectedCorner(seen, nearest, paper.scene, states) : null;
}

/** Whether two corners an arrow may run from are one point. */
function sameCorner(a: FoldFarthestCorner, b: FoldFarthestCorner): boolean {
  return distance(a.grip.at, b.grip.at) < EPSILON;
}

/** The middle of the stretch `a`–`b`. */
function midpoint([a, b]: readonly [Point, Point]): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/**
 * A fold as one side sees the paper it moves: its line (`fold`), the side of
 * it the paper that stays still is on, by the engine's grip (`keep`, ±1), the
 * stacks whose face on top moves on the other side, clipped to it (`flap`,
 * {@link seenFlap}), and where a point of one of them is on the sheet
 * (`sheetOf`).
 */
interface SeenFold {
  fold: NonNullable<ReturnType<typeof lineThrough>>;
  keep: number;
  flap: readonly SeenStack[];
  sheetOf: (at: Point, face: number) => SheetPoint | null;
}

/** `action`'s fold as `side` sees the paper it moves ({@link SeenFold}); null for one with no line, or a grip on it. */
function seenFold(
  action: FoldStepAction,
  grip: FoldGrip,
  side: 'front' | 'back',
  { scene, moves }: { scene: FoldScene; moves: MovesAt }
): SeenFold | null {
  const fold = action.line ? lineThrough(action.line[0], action.line[1]) : null;
  const keep = fold ? Math.sign(sideOf(fold, grip.at)) : 0;
  if (!fold || keep === 0) return null;
  const flap = seenFlap(scene, moves, fold, keep > 0 ? 1 : -1, side);
  const sheetOf = (at: Point, face: number): SheetPoint | null => {
    const transform = scene.face_transforms[face];
    if (!transform) return null;
    const sheet = applyIsometry(invertIsometry(transform), at);
    return [sheet.x, sheet.y];
  };
  return { fold, keep, flap, sheetOf };
}

/**
 * Where an arrow has the most room on its line, for one left at the engine's
 * grip — no corner of its paper the arrow may run from ({@link farthestCorner}):
 * a whole edge or two corners apart, a segment of its line no corner's way
 * crosses, or the paper's farthest point landing out of reach — where that
 * paper travels farthest, as a plain fold's arrow crosses its line
 * ({@link farthestPaperGrip}), among the paper whose landing is within reach
 * ({@link reachablePaper}). The engine's grip stays the arrow's, as diagrams
 * do not start an edge folded to an edge on the edge; this is drawn instead
 * only where that one is too short to draw, before it is left out
 * (`foldStepPicture.ts`, room before removal, round 6: "the arrow would be
 * long enough if it was just higher up on the model").
 *
 * A precrease of a segment of its line (`segment`) crosses it there too
 * (owner, round 7): where its paper travels farthest beyond the segment, the
 * arrow keeps the engine's ends across the segment instead, across its
 * quarter that reaches farther ({@link segmentGrips}).
 */
function roomierGrip(
  action: FoldStepAction,
  grip: FoldGrip,
  side: 'front' | 'back',
  paper: { scene: FoldScene; moves: MovesAt },
  states: EarStates | null,
  segment: readonly [Point, Point] | null
): FoldFarthestCorner | null {
  const seen = seenFold(action, grip, side, paper);
  if (!seen) return null;
  const flap = reachablePaper(seen.flap, seen.fold, paper.scene);
  if (flap.length === 0) return null;
  const reachable = { ...seen, flap };
  const room = farthestPaperGrip(action, reachable, paper.scene, states);
  if (!segment || (room && footWithin(segment, room.grip.at))) return room;
  const across = acrossSegment(reachable, segment, paper.scene, states);
  return across.quarter ?? across.middle;
}

/**
 * Where a precrease of a segment of its line whose arrow no corner's way
 * across the segment can start crosses it (owner, round 7: "high on the flap,
 * as published"), as `side` sees the paper it moves: with no corner over the
 * segment, that paper travels farthest at one of its ends, where the arrow
 * would read as crossing the dotted rest of the line, so it keeps the
 * engine's ends instead ({@link gripsOut}) — across the middle of the
 * segment (`middle`), and where the arrow there is too short to draw, across
 * the quarter of the segment either side of the middle whose paper reaches
 * farther (`quarter`), halfway to that end: the published diagrams' small
 * arrow, its tail inside the flap. Each null where the walk out finds no
 * paper; `quarter` null too where the paper reaches as far at both.
 */
function segmentGrips(
  action: FoldStepAction,
  grip: FoldGrip,
  side: 'front' | 'back',
  paper: { scene: FoldScene; moves: MovesAt },
  states: EarStates | null,
  segment: readonly [Point, Point]
): { middle: FoldFarthestCorner | null; quarter: FoldFarthestCorner | null } {
  const seen = seenFold(action, grip, side, paper);
  return seen ? acrossSegment(seen, segment, paper.scene, states) : { middle: null, quarter: null };
}

/** {@link segmentGrips} over the paper `seen`. */
function acrossSegment(
  seen: SeenFold,
  [a, b]: readonly [Point, Point],
  scene: FoldScene,
  states: EarStates | null
): { middle: FoldFarthestCorner | null; quarter: FoldFarthestCorner | null } {
  const at = (share: number): Point => ({
    x: a.x + (b.x - a.x) * share,
    y: a.y + (b.y - a.y) * share,
  });
  const across = (foot: Point): FoldFarthestCorner | null => {
    const ends = gripsOut(foot, seen, scene, states);
    return ends ? { grip: ends, flap: seen.flap.map(({ polygon }) => polygon), along: true } : null;
  };
  const [first, last] = [at(0.25), at(0.75)];
  const [nearA, nearB] = [reachOut(first, seen), reachOut(last, seen)];
  const wider = nearB > nearA + EPSILON ? last : nearA > nearB + EPSILON ? first : null;
  return { middle: across(at(0.5)), quarter: wider ? across(wider) : null };
}

/**
 * The paper of `stacks` whose landing — its mirror image in the fold line —
 * lies within reach of the paper of `scene` ({@link withinReach}): each stack
 * cut to the mirror image of the box an arrow may reach, a hair inside it; a
 * stack left with no paper is dropped.
 */
function reachablePaper(
  stacks: readonly SeenStack[],
  fold: NonNullable<ReturnType<typeof lineThrough>>,
  scene: FoldScene
): SeenStack[] {
  const box = reachBox(scene, -EPSILON);
  if (!box) return [];
  const corners = [
    { x: box.minX, y: box.minY },
    { x: box.maxX, y: box.minY },
    { x: box.maxX, y: box.maxY },
    { x: box.minX, y: box.maxY },
  ].map((corner) => reflect(fold, corner));
  const middle = {
    x: corners.reduce((sum, { x }) => sum + x, 0) / corners.length,
    y: corners.reduce((sum, { y }) => sum + y, 0) / corners.length,
  };
  const sides = corners.flatMap((corner, k) => {
    const line = lineThrough(corner, corners[(k + 1) % corners.length]!);
    return line ? [{ line, keep: sideOf(line, middle) >= 0 ? (1 as const) : (-1 as const) }] : [];
  });
  return stacks.flatMap(({ polygon, face }) => {
    const cut = sides.reduce<Point[]>(
      (ring, { line, keep }) => (ring.length > 0 ? clipConvex(ring, line, keep) : ring),
      [...polygon]
    );
    return cut.length >= 3 && polygonArea(cut) > EPSILON * EPSILON ? [{ polygon: cut, face }] : [];
  });
}

/**
 * Whether the point of the paper that moves farthest from the fold line — the
 * corner a reverse fold's arrow runs from, where a plain fold's crosses its
 * line — lands out of reach of the paper ({@link withinReach}).
 */
function landsOutOfReach(
  action: FoldStepAction,
  grip: FoldGrip,
  side: 'front' | 'back',
  paper: { scene: FoldScene; moves: MovesAt }
): boolean {
  const seen = seenFold(action, grip, side, paper);
  if (!seen) return false;
  let farthest: { at: Point; far: number } | null = null;
  for (const { polygon } of seen.flap) {
    for (const at of polygon) {
      const far = seen.keep * sideOf(seen.fold, at);
      if (far > EPSILON && (!farthest || far > farthest.far)) farthest = { at, far };
    }
  }
  return farthest !== null && !withinReach(paper.scene, reflect(seen.fold, farthest.at));
}

/**
 * Whether the foot of `at` on the line through a segment lies within it, ends
 * included, to within {@link EPSILON}: on the sheet, as `foldArrowLooks.ts`'s
 * `footWithin` asks it of the picture, to within a hair of print.
 */
function footWithin([a, b]: readonly [Point, Point], at: Point): boolean {
  const length = distance(a, b);
  if (!(length > EPSILON)) return false;
  const reach = dot(sub(at, a), sub(b, a)) / length;
  return reach >= -EPSILON && reach <= length + EPSILON;
}

/**
 * Whether a partial precrease creases a segment of its line rather than
 * pinching it: the stretch it creases (`line`) at least {@link PINCH_SHARE} of
 * its whole line across the paper it folds, the rest `uncreased`.
 */
function creasesASegment(
  action: FoldActionGeometry,
  uncreased: readonly { from: Point; to: Point }[]
): boolean {
  if (!action.line) return false;
  const creased = distance(action.line[0], action.line[1]);
  const rest = uncreased.reduce((sum, { from, to }) => sum + distance(from, to), 0);
  return creased >= PINCH_SHARE * (creased + rest);
}

/**
 * Where a plain fold's arrow — a valley's, a mountain's or a fold-and-unfold's,
 * by {@link farthestBy} — crosses its line: where the paper that moves travels
 * farthest, its point farthest from the line ({@link farthestPaper}). At a
 * corner, whatever its angle, the arrow runs from the corner to where the fold
 * lands it, its tail set in later as a plain arc's is. Along a whole edge as
 * far, the arrow keeps the engine's ends — its tail the first of
 * {@link GRIP_REACH} of the paper's reach out from the line that lies on the
 * paper, its head its mirror image — but crosses the line at the middle of
 * that stretch of edge (`along`), and says the arrow from the edge itself
 * there too (`fromEdge`), which one too short at the engine's reach is drawn
 * from instead. Null where nothing travels, or the head would land out of
 * reach ({@link FARTHEST_REACH}).
 */
function farthestPaperGrip(
  action: FoldStepAction,
  seen: SeenFold,
  scene: FoldScene,
  states: EarStates | null
): FoldFarthestCorner | null {
  const { fold, keep, flap } = seen;
  const way = action.line ? unit(sub(action.line[1], action.line[0])) : null;
  const paper = farthestPaper(flap, (at) => keep * sideOf(fold, at), foldMiddle(action, way), way);
  if (!paper) return null;
  if (!paper.edge) return reflectedCorner(seen, paper, scene, states);
  // Today's ends, across the middle of the edge's stretch: out from its foot on the line.
  const foot = along(paper.at, { x: fold.n[0], y: fold.n[1] }, -sideOf(fold, paper.at));
  const grip = gripsOut(foot, seen, scene, states);
  if (!grip) return null;
  // The edge itself, where the paper travels farthest: the most room the arrow has, its tail set in toward the line.
  const edge = withinReach(scene, reflect(fold, paper.at))
    ? paperGrip(paper.at, seen, states)
    : null;
  const inward = { x: -keep * fold.n[0], y: -keep * fold.n[1] };
  return {
    grip,
    flap: flap.map(({ polygon }) => polygon),
    along: true,
    ...(edge ? { fromEdge: { grip: edge, inward } } : {}),
  };
}

/**
 * The engine's ends out from `foot` on the fold line, square to it over the
 * paper that moves (`seen`): its tail the first of {@link GRIP_REACH} of that
 * paper's reach out along the walk ({@link reachOut}) that lies on the paper,
 * its head its mirror image — inside the paper, no corner. Null where the
 * walk finds no paper, or the head would land out of reach
 * ({@link FARTHEST_REACH}).
 */
function gripsOut(
  foot: Point,
  seen: SeenFold,
  scene: FoldScene,
  states: EarStates | null
): FoldGrip | null {
  const { fold, keep } = seen;
  const out = { x: keep * fold.n[0], y: keep * fold.n[1] };
  const reach = reachOut(foot, seen);
  if (!(reach > EPSILON)) return null;
  for (const fraction of GRIP_REACH) {
    const at = along(foot, out, fraction * reach);
    const grip = paperGrip(at, seen, states);
    if (!grip) continue;
    return withinReach(scene, grip.image) ? grip : null;
  }
  return null;
}

/**
 * How far the paper that moves (`seen`) reaches out from `foot` on the fold
 * line, square to it: the walk's stretch over its stacks from the line,
 * stepping over gaps of {@link JOINED_REACH}. In sheet units; 0 where the
 * walk finds no paper.
 */
function reachOut(foot: Point, { fold, keep, flap }: SeenFold): number {
  const out = { x: keep * fold.n[0], y: keep * fold.n[1] };
  const spans = flap
    .flatMap(({ polygon }) => {
      const span = clippedAlong(polygon, foot, out);
      return span ? [span] : [];
    })
    .sort((a, b) => a[0] - b[0]);
  let reach = 0;
  for (const [lo, hi] of spans) {
    if (lo > reach + JOINED_REACH) break;
    reach = Math.max(reach, hi);
  }
  return reach;
}

/**
 * A point of the paper that moves (`seen`) and where the fold lands it, its
 * mirror image in the line, with how many layers that stay still lie over it
 * there: on the stack it is in, a crease between two of them included — the
 * middle of an edge is often on one. Null off that paper.
 */
function paperGrip(
  at: Point,
  { fold, flap, sheetOf }: SeenFold,
  states: EarStates | null
): FoldGrip | null {
  const stack = flap.find(({ polygon }) => insideConvex(polygon, at, EPSILON));
  const sheet = stack ? sheetOf(at, stack.face) : null;
  if (!sheet) return null;
  const landing = states ? landingGrip(states, sheet) : null;
  return {
    at,
    image: reflect(fold, at),
    hidden_at: 0,
    hidden_image: landing?.hidden_image ?? null,
  };
}

/** The engine's fractions of the moving paper's reach from the fold line tried for a grip, in turn (`action.rs`). */
const GRIP_REACH = [0.7, 0.6, 0.8, 0.45, 0.9] as const;

/** A gap along a walk out from the fold line, in sheet units, the paper's reach steps over: the engine's tolerance. */
const JOINED_REACH = 1e-6;

/**
 * The middle of the stretch of the fold line the paper that moves meets — its
 * spans', seen or hidden, first to last along `way` — or of its line where it
 * has none. Null without a line.
 */
function foldMiddle(action: FoldStepAction, way: Point | null): Point | null {
  const ends = action.spans.flatMap(({ from, to }) => [from, to]);
  const points = ends.length > 0 ? ends : action.line ? [...action.line] : [];
  if (!way || points.length === 0) return null;
  const at = points.map((point) => dot(point, way));
  const [lo, hi] = [Math.min(...at), Math.max(...at)];
  const first = points[at.indexOf(lo)]!;
  const last = points[at.indexOf(hi)]!;
  return { x: (first.x + last.x) / 2, y: (first.y + last.y) / 2 };
}

/**
 * The point of the paper that moves — its stacks `stacks` — that travels
 * farthest by `far`, which the arrow crosses its line from. The points within
 * {@link FARTHEST_SHARE} of the farthest are joined as {@link farthestOf}
 * joins them, into one corner or a whole edge each; where they make several,
 * apart, the one whose foot on the line is nearest the
 * middle of the fold's stretch (`middle`, along `way`). A corner, whatever its
 * angle, is that corner; a whole edge, the middle of its stretch along the
 * line (`edge`). Null where nothing travels.
 */
function farthestPaper(
  stacks: readonly SeenStack[],
  far: (at: Point, face: number) => number | null,
  middle: Point | null,
  way: Point | null
): { at: Point; face: number; edge: boolean } | null {
  const rings = stacks.map(({ polygon, face }) =>
    polygon.map((at) => ({ at, face, far: far(at, face) }))
  );
  let farthest = -Infinity;
  for (const ring of rings)
    for (const corner of ring) farthest = Math.max(farthest, corner.far ?? -Infinity);
  if (!(farthest > EPSILON)) return null;
  const [near, apart] = [farthest * (1 - FARTHEST_SHARE), farthest * FARTHEST_SHARE];
  const asFar = rings.flatMap((ring, stack) =>
    ring.flatMap((corner, index) =>
      corner.far !== null && corner.far >= near
        ? [{ at: corner.at, face: corner.face, far: corner.far, stack, index }]
        : []
    )
  );
  const root = asFar.map((_, k) => k);
  const find = (k: number): number => (root[k] === k ? k : (root[k] = find(root[k]!)));
  for (const [k, a] of asFar.entries()) {
    for (let j = k + 1; j < asFar.length; j += 1) {
      const b = asFar[j]!;
      const corners = rings[a.stack]!.length;
      const edge =
        a.stack === b.stack &&
        ((a.index + 1) % corners === b.index || (b.index + 1) % corners === a.index);
      if (edge || distance(a.at, b.at) <= apart) root[find(j)] = find(k);
    }
  }
  const groups = new Map<number, typeof asFar>();
  for (const [k, point] of asFar.entries()) {
    const group = groups.get(find(k)) ?? [];
    group.push(point);
    groups.set(find(k), group);
  }
  const alongLine = (point: Point) => (way ? dot(point, way) : 0);
  const placed = [...groups.values()].map((group) => {
    const top = group.reduce((a, b) => (b.far > a.far ? b : a));
    const wide = group.some((a) => group.some((b) => distance(a.at, b.at) > apart));
    if (!wide) return { at: top.at, face: top.face, edge: false };
    const first = group.reduce((a, b) => (alongLine(b.at) < alongLine(a.at) ? b : a));
    const last = group.reduce((a, b) => (alongLine(b.at) > alongLine(a.at) ? b : a));
    return {
      at: { x: (first.at.x + last.at.x) / 2, y: (first.at.y + last.at.y) / 2 },
      face: top.face,
      edge: true,
    };
  });
  if (placed.length === 1 || !middle) return placed[0] ?? null;
  const offMiddle = (point: Point) => Math.abs(alongLine(point) - alongLine(middle));
  return placed.reduce((a, b) => (offMiddle(b.at) < offMiddle(a.at) ? b : a));
}

/**
 * Whether a point lies within reach of the paper of `scene`: inside the box
 * of the paper, grown each way by `reach` ({@link FARTHEST_REACH}) of its
 * longer side ({@link reachBox}).
 */
function withinReach(scene: FoldScene, at: Point, reach = FARTHEST_REACH): boolean {
  const box = reachBox(scene, 0, reach);
  return (
    box !== null && at.x >= box.minX && at.x <= box.maxX && at.y >= box.minY && at.y <= box.maxY
  );
}

/**
 * The box an arrow may reach on the picture of `scene`: the box of its paper,
 * grown each way by `reach` ({@link FARTHEST_REACH}) of its longer side, and
 * `by` more. Null for a scene with no paper.
 */
function reachBox(
  scene: FoldScene,
  by = 0,
  reach = FARTHEST_REACH
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { polygon } of scene.subfaces) {
    for (const { x, y } of polygon) {
      [minX, minY, maxX, maxY] = [
        Math.min(minX, x),
        Math.min(minY, y),
        Math.max(maxX, x),
        Math.max(maxY, y),
      ];
    }
  }
  if (!(maxX >= minX && maxY >= minY)) return null;
  const grown = reach * Math.max(maxX - minX, maxY - minY) + by;
  return { minX: minX - grown, minY: minY - grown, maxX: maxX + grown, maxY: maxY + grown };
}

/** Where the state a step lands puts a sheet point, in the frame of the state it folds from; null where it shows none. */
function landedAt(states: EarStates, sheet: SheetPoint): Point | null {
  const landed = scenePoint(states.landed, sheet);
  return landed ? applyIsometry(states.toParent, landed) : null;
}

/**
 * The paper of `stacks` that travels farthest by `far`: the corner of it that
 * does, and the face it is on, and whether that corner is the end of a whole
 * edge that travels as far. The points that travel as far — within
 * {@link FARTHEST_SHARE} of it — are one corner where they lie within that
 * share of the distance of one another, a blunt tip at most; a whole edge
 * where an edge of a stack joins them, longer than that. Null where they are
 * two corners apart, which no edge joins — no one corner is clear — or
 * nothing travels at all.
 */
function farthestOf(
  stacks: readonly SeenStack[],
  far: (at: Point, face: number) => number | null
): { at: Point; face: number; wholeEdge: boolean } | null {
  const rings = stacks.map(({ polygon, face }) =>
    polygon.map((at) => ({ at, face, far: far(at, face) }))
  );
  let farthest: { at: Point; face: number; far: number } | null = null;
  for (const ring of rings) {
    for (const corner of ring) {
      if (corner.far !== null && (!farthest || corner.far > farthest.far)) {
        farthest = { ...corner, far: corner.far };
      }
    }
  }
  if (!farthest || !(farthest.far > EPSILON)) return null;
  const [near, apart] = [farthest.far * (1 - FARTHEST_SHARE), farthest.far * FARTHEST_SHARE];
  // The points as far, joined where they are one corner or an edge of their stack runs between them.
  const asFar = rings.flatMap((ring, stack) =>
    ring.flatMap((corner, index) =>
      corner.far !== null && corner.far >= near ? [{ at: corner.at, stack, index }] : []
    )
  );
  const root = asFar.map((_, k) => k);
  const find = (k: number): number => (root[k] === k ? k : (root[k] = find(root[k]!)));
  let wholeEdge = false;
  for (const [k, a] of asFar.entries()) {
    for (let j = k + 1; j < asFar.length; j += 1) {
      const b = asFar[j]!;
      const corners = rings[a.stack]!.length;
      const edge =
        a.stack === b.stack &&
        ((a.index + 1) % corners === b.index || (b.index + 1) % corners === a.index);
      const one = distance(a.at, b.at) <= apart;
      if (edge && !one) wholeEdge = true;
      if (edge || one) root[find(j)] = find(k);
    }
  }
  if (asFar.some((_, k) => find(k) !== find(0))) return null;
  return { at: farthest.at, face: farthest.face, wholeEdge };
}

/**
 * Whether a fold folds a bare sheet — one layer everywhere — and moves at
 * least {@link WHOLE_SHEET_SHARE} of it: the moving faces' paper on the side
 * of the fold line its grip is on, against the whole sheet.
 */
function foldsMuchOfABareSheet(action: FoldStepAction, parent: FoldScene): boolean {
  const fold = action.line ? lineThrough(action.line[0], action.line[1]) : null;
  const grip = action.grip ?? action.secondGrip;
  if (!fold || !grip) return false;
  if (parent.subfaces.some((cell) => cell.faces_top_to_bottom.length !== 1)) return false;
  const keep = Math.sign(sideOf(fold, grip.at));
  if (keep === 0) return false;
  const moving = new Set(action.moving);
  let [sheet, moved] = [0, 0];
  for (const { polygon, faces_top_to_bottom: stack } of parent.subfaces) {
    sheet += polygonArea(polygon);
    const id = parent.lineage[stack[0]!]?.id;
    if (id !== undefined && moving.has(id)) {
      moved += polygonArea(clipConvex(polygon, fold, keep > 0 ? 1 : -1));
    }
  }
  return sheet > 0 && moved >= WHOLE_SHEET_SHARE * sheet;
}

/**
 * The free edge a grip's arrow hooks round, as each side sees the paper that
 * moves: walking from the grip's foot on the fold line out through the grip
 * ({@link freeEdgeSeen}). Where the walk from the middle of the fold's whole
 * stretch over the paper that moves, seen or hidden, out over that paper
 * leaves it at a corner the side sees no wider than {@link WIDEST_TIP} — a
 * tip, which a grip off to one side of it misses, or a flap in front hides
 * from a walk over only the paper the side sees (owner, 2026-12-20) — and the
 * states either side are known, the tip and where it lands
 * ({@link tipGrip}), what the U standing across it is placed by — where the
 * walk to it starts, and its two edges ({@link cornerEdges}) — and where the
 * fold lands it off the paper that stays still, the nearest point of that
 * paper ({@link nearestStillPaper}). A corner under paper that stays still
 * is no tip. Where that walk finds none — it leaves the paper across an
 * edge, or at a corner wider or hidden — the corner of the paper that moves
 * that travels farthest is the tip, said so (`farthest`), where the side
 * sees it and it is the far end of that paper ({@link farthestTip}), the walk
 * to it starting from its foot on the fold line where that is within the
 * fold's stretch: its arrow takes it only as the U standing on it, or as a
 * loop over it that goes behind no paper (`foldStepPicture.ts`). Otherwise
 * the arrow keeps to the edge its grip's walk finds. Asked for the edge at
 * the grip itself (`there`), a point along an edge, only that edge, on a side
 * whose walk leaves the paper there. Null when the grip is on the line, or
 * neither side's walk finds an edge.
 */
function freeEdgesOf(
  action: FoldStepAction,
  grip: FoldGrip,
  parent: FoldScene,
  states: EarStates | null,
  there = false
): FoldFreeEdges | null {
  const { line } = action;
  const fold = line ? lineThrough(line[0], line[1]) : null;
  if (!fold || !line) return null;
  const offset = sideOf(fold, grip.at);
  if (!(Math.abs(offset) > EPSILON)) return null;
  const out = { x: Math.sign(offset) * fold.n[0], y: Math.sign(offset) * fold.n[1] };
  const walk = { from: along(grip.at, out, -Math.abs(offset)), out, grip: Math.abs(offset) };
  const lineWay = unit(sub(line[1], line[0]));
  const moving = new Set(action.moving);
  const keep = Math.sign(offset);
  const seen = (side: 'front' | 'back'): FoldFreeEdge | null => {
    const cells = movingCells(parent, moving, side);
    const seenCells = cells.filter((cell) => cell.seen);
    const found = freeEdgeSeen(seenCells, walk);
    if (!found) return null;
    // What the U's head may go under, read off both states.
    const under = states ? headCover(states, { moving, side }, fold, keep > 0 ? 1 : -1) : [];
    if (there) {
      if (distance(found.at, grip.at) > AT_A_VERTEX) return null;
      const { corner: _none, ...edge } = onTheMovingSide(found, fold, keep);
      return under.length > 0 ? { ...edge, under } : edge;
    }
    const stretch = lineWay ? stretchOfTheFold(cells, walk.from, lineWay) : null;
    // The U stands over the middle of the paper it hooks, centred on the fold — out from the middle of the fold's
    // stretch over the paper that moves, where that walk crosses paper the side sees. Its edge only as far as it
    // runs on the side of the line that moves.
    const centred = stretch
      ? freeEdgeSeen(seenCells, { from: stretch.middle, out, grip: 0 })
      : null;
    const { corner: hooked, ...seenEdge } = onTheMovingSide(centred ?? found, fold, keep);
    const edge = under.length > 0 ? { ...seenEdge, under } : seenEdge;
    // Leaving at a corner wider than a tip, the U stands across that corner, its middle along the walk.
    const wideSides =
      centred && hooked && cornerAngle(seenCells, edge.at) > WIDEST_TIP
        ? cornerEdges(seenCells, edge.at)
        : null;
    const wide =
      wideSides && stretch
        ? {
            at: edge.at,
            from: stretch.middle,
            sides: [
              cutAtTheLine(edge.at, wideSides[0], fold, keep),
              cutAtTheLine(edge.at, wideSides[1], fold, keep),
            ] as const,
          }
        : null;
    const atTheTip = stretch ? freeEdgeSeen(cells, { from: stretch.middle, out, grip: 0 }) : null;
    if (!states || !lineWay || !stretch || !atTheTip) return { ...edge, ...(wide ? { wide } : {}) };
    const corner = atTheTip.corner?.seen ? atTheTip.corner.face : null;
    // Out from the middle of the fold to a tip; where it finds none, the corner that travels farthest.
    const walked =
      corner !== null && cornerAngle(seenCells, atTheTip.at) <= WIDEST_TIP
        ? { face: corner, at: atTheTip.at, from: stretch.middle }
        : null;
    const farthest = walked ? null : farthestTip(cells, { fold, keep, way: lineWay, stretch });
    const { face, at, from } = walked ?? farthest ?? {};
    const tip = face !== undefined && at ? tipGrip(states, { moving, side }, face, at) : null;
    if (!tip || !at) return { ...edge, ...(wide ? { wide } : {}) };
    // A corner whose foot is past an end of the fold, or on one, has no U standing on it: only a loop over it.
    const sides = from ? cornerEdges(seenCells, at) : null;
    const landsOff = nearestStillPaper(states, fold, tip.image);
    return {
      ...edge,
      ...(wide ? { wide } : {}),
      tip,
      ...(farthest ? { farthest: true as const } : {}),
      ...(sides && from ? { across: { from, sides } } : {}),
      ...(landsOff ? { landsOff } : {}),
    };
  };
  const front = seen('front');
  const back = seen('back');
  if (!front && !back) return null;
  return { ...(front ? { front } : {}), ...(back ? { back } : {}) };
}

/**
 * A free edge with its stretch cut where it crosses the fold line, so that it
 * runs only on the side `keep` of the line, where the paper moves: the cells
 * it is read off straddle the line.
 */
function onTheMovingSide(
  edge: SeenEdge,
  fold: NonNullable<ReturnType<typeof lineThrough>>,
  keep: number
): SeenEdge {
  const [a, b] = edge.ends;
  return { ...edge, ends: [cutAtTheLine(b, a, fold, keep), cutAtTheLine(a, b, fold, keep)] };
}

/**
 * The end `to` of a segment from `from`, on the side `keep` of the fold line,
 * brought back to where the segment crosses the line where it runs past it.
 */
function cutAtTheLine(
  from: Point,
  to: Point,
  fold: NonNullable<ReturnType<typeof lineThrough>>,
  keep: number
): Point {
  const [start, end] = [keep * sideOf(fold, from), keep * sideOf(fold, to)];
  if (end >= 0 || !(start > 0)) return to;
  const t = start / (start - end);
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
}

/**
 * The tip of the paper that moves where the walk out from the middle of the
 * fold's stretch finds none: the corner of that paper — its cells `cells`,
 * seen or hidden — that travels farthest from the fold line, on the side
 * `keep` says, one clear corner as a valley arrow's is ({@link farthestOf}),
 * where the side sees it and no wider than {@link WIDEST_TIP}. The far end of
 * the paper the fold moves: a U standing on it runs the longest way that
 * paper travels, its middle square to the fold line across the line itself
 * (owner, 2026-12-20). The corner, the face the side sees there, and its
 * foot, where the walk out to it starts, where that foot is on the fold line
 * within the fold's stretch over that paper — `stretch`, along `way` — short
 * of its ends; null for a foot past an end of the fold or on one — a corner
 * the fold swings round the end of its line, or whose edge runs square to it
 * from there — which no U stands on, and which only a loop over it that goes
 * behind no paper takes (`foldStepPicture.ts`). Null where the paper that
 * travels farthest is a whole edge — a long straight edge folded behind, whose
 * arrow hooks round it — or two corners apart; where paper that stays still
 * hides that corner, and the farthest point of the paper the side sees is
 * only where the edge of the paper over it crosses; or where the corner is
 * wider.
 */
function farthestTip(
  cells: readonly MovingCell[],
  {
    fold,
    keep,
    way,
    stretch,
  }: {
    fold: NonNullable<ReturnType<typeof lineThrough>>;
    keep: number;
    way: Point;
    stretch: FoldStretch;
  }
): { face: number; at: Point; from: Point | null } | null {
  const far = (at: Point) => keep * sideOf(fold, at);
  const seenCells = cells.filter((cell) => cell.seen);
  const corner = farthestOf(cells, far);
  const seen = farthestOf(seenCells, far);
  if (!corner || !seen || corner.wholeEdge || seen.wholeEdge) return null;
  if (distance(corner.at, seen.at) > EPSILON) return null;
  if (cornerAngle(seenCells, seen.at) > WIDEST_TIP) return null;
  const foot = along(seen.at, { x: fold.n[0], y: fold.n[1] }, -sideOf(fold, seen.at));
  const within = Math.abs(dot(sub(foot, stretch.middle), way)) < stretch.half - EPSILON;
  return { face: seen.face, at: seen.at, from: within ? foot : null };
}

/**
 * The cells of the paper that moves, seen or hidden — any of whose layers
 * moves — each with its moving layer nearest `side`'s eye, and whether that
 * side sees it: whether it is the cell's top layer, or its bottom one from
 * the back.
 */
function movingCells(
  scene: FoldScene,
  moving: ReadonlySet<number>,
  side: 'front' | 'back'
): MovingCell[] {
  return scene.subfaces.flatMap(({ polygon, faces_top_to_bottom: stack }) => {
    const nearestFirst = side === 'front' ? stack : [...stack].reverse();
    const nearest = nearestFirst.findIndex((face) => {
      const id = scene.lineage[face]?.id;
      return id !== undefined && moving.has(id);
    });
    return nearest < 0 ? [] : [{ polygon, face: nearestFirst[nearest]!, seen: nearest === 0 }];
  });
}

/**
 * What the head of a mountain fold's U may tuck under — only what the flap is
 * folded behind, never what it is folded in front of — as `seen.side` sees
 * the state the fold folds from: the U is drawn at the moving paper's edge or
 * tip, not where the fold lands it, so the paper beside it there is not, by
 * being there, paper the flap goes behind. Each stack of that state (in the
 * scene frame):
 *
 * - whose face nearest the side's eye moves: the paper that moves, which the
 *   U goes round, cut at the fold line on its side (`keep`);
 * - whose face nearest the eye stays still, only where that face really lies
 *   over the flap: over paper that moves in that stack, before the fold; or,
 *   in the state the fold lands, over the folded flap in some stack there.
 *
 * Paper the flap ends up in front of — a flap beside the tip that the fold
 * tucks the flap over, or lays it on — is none of it, so the U is drawn over
 * that paper and its head is not tucked under it.
 */
function headCover(
  states: FoldStepStates,
  seen: { moving: ReadonlySet<number>; side: 'front' | 'back' },
  fold: NonNullable<ReturnType<typeof lineThrough>>,
  keep: 1 | -1
): Point[][] {
  const { parent, child } = states;
  const fromEye = (stack: readonly number[]) =>
    seen.side === 'front' ? stack : [...stack].reverse();
  // The fold names the faces it moves as the state before has them; it cuts some, whose parts name them as parent.
  const movesBefore = (face: number) => seen.moving.has(parent.lineage[face]?.id ?? -1);
  const cutFrom = (face: number) => {
    const lineage = child.lineage[face];
    return (
      lineage !== undefined &&
      (seen.moving.has(lineage.id) || (lineage.parent !== null && seen.moving.has(lineage.parent)))
    );
  };
  // Paper the fold cuts and carries over: all of a face, or none of it.
  const carried = new Map<number, boolean>();
  const isCarried = (face: number, at: Point) => {
    const known = carried.get(face) ?? (cutFrom(face) && !stillAt(states, 'after', face, at));
    carried.set(face, known);
    return known;
  };
  // In the state it lands: the faces nearer the eye than the folded flap, wherever the flap lies.
  const overTheFlap = new Set<number>();
  for (const { polygon, faces_top_to_bottom: stack } of child.subfaces) {
    if (polygon.length < 3) continue;
    const middle = {
      x: polygon.reduce((sum, { x }) => sum + x, 0) / polygon.length,
      y: polygon.reduce((sum, { y }) => sum + y, 0) / polygon.length,
    };
    const ordered = fromEye(stack);
    const flap = ordered.findIndex((face) => isCarried(face, middle));
    for (const face of ordered.slice(0, Math.max(flap, 0))) {
      const lineage = child.lineage[face];
      if (lineage) overTheFlap.add(lineage.id);
    }
  }
  const [over, near]: [Point[][], Point[][]] = [[], []];
  for (const { polygon, faces_top_to_bottom: stack } of parent.subfaces) {
    const ordered = fromEye(stack);
    const top = ordered[0];
    if (top === undefined) continue;
    const topId = parent.lineage[top]?.id;
    if (topId === undefined) continue;
    if (overTheFlap.has(topId) && !seen.moving.has(topId)) {
      over.push([...polygon]);
      continue;
    }
    // The paper that moves, or paper that stays over it: on the side of the line that moves.
    if (!movesBefore(top) && !ordered.slice(1).some(movesBefore)) continue;
    const part = clipConvex(polygon, fold, keep);
    if (part.length >= 3 && polygonArea(part) > EPSILON * EPSILON) near.push(part);
  }
  // Joined into outlines, few enough for a mark to keep.
  const tolerance = 1e-7 * (parent.sheet > 0 ? parent.sheet : 1);
  return [...tiledOutline(near, tolerance), ...tiledOutline(over, tolerance)];
}

/**
 * The angle the paper that moves makes at a corner of it, `at`, read off its
 * cells `movingPaper` ({@link movingCells}): the angles there of its cells
 * that meet at it, added up.
 */
function cornerAngle(cells: readonly MovingCell[], at: Point): number {
  let angle = 0;
  for (const { polygon } of cells) {
    const k = polygon.findIndex((corner) => distance(corner, at) <= AT_A_VERTEX);
    if (k < 0) continue;
    // Along its sides from that corner, to the next corner apart from it each way.
    const away = (step: 1 | -1) => {
      for (let i = 1; i < polygon.length; i += 1) {
        const next = polygon[(k + step * i + polygon.length) % polygon.length]!;
        const way = distance(next, at) > AT_A_VERTEX ? unit(sub(next, at)) : null;
        if (way) return way;
      }
      return null;
    };
    const [before, after] = [away(-1), away(1)];
    if (before && after) angle += Math.acos(Math.max(-1, Math.min(1, dot(before, after))));
  }
  return angle;
}

/**
 * Where a point, `at`, lies off the paper a fold along `fold` leaves still,
 * in the state it folds from — still where the state it lands shows that
 * paper where it was ({@link stillAt}): the point of that paper nearest it.
 * Null where it lies on that paper, its rim included, or no paper stays
 * still. A cell straddling the line is read either side of it: the fold
 * moves its paper on one side and may leave it still on the other.
 */
function nearestStillPaper(
  states: FoldStepStates,
  fold: NonNullable<ReturnType<typeof lineThrough>>,
  at: Point
): Point | null {
  let nearest: Point | null = null;
  for (const { polygon, faces_top_to_bottom: stack } of states.parent.subfaces) {
    for (const side of [1, -1] as const) {
      const part = clipConvex(polygon, fold, side);
      if (part.length < 3 || !(polygonArea(part) > EPSILON * EPSILON)) continue;
      const middle = {
        x: part.reduce((sum, { x }) => sum + x, 0) / part.length,
        y: part.reduce((sum, { y }) => sum + y, 0) / part.length,
      };
      if (!stack.some((face) => stillAt(states, 'before', face, middle))) continue;
      if (insideConvex(part, at, 1e-9)) return null;
      for (const [k, corner] of part.entries()) {
        const next = part[(k + 1) % part.length]!;
        const ab = sub(next, corner);
        const length2 = dot(ab, ab);
        const t = length2 > 0 ? Math.min(1, Math.max(0, dot(sub(at, corner), ab) / length2)) : 0;
        const point = along(corner, ab, t);
        if (!nearest || distance(point, at) < distance(nearest, at)) nearest = point;
      }
    }
  }
  return nearest;
}

/**
 * The two edges of the paper that moves, read off its cells `movingPaper`,
 * that meet at a corner of it, `at`: the outermost two of its cells' sides
 * from that corner, each from the corner to where that paper stops running
 * along it, read a hair inside. Null where its cells there do not open from
 * it, or either edge runs nowhere.
 */
function cornerEdges(
  movingPaper: readonly MovingCell[],
  at: Point
): readonly [Point, Point] | null {
  const cells = movingPaper.map(({ polygon }) => polygon);
  const ways = sidesFrom(cells, at).map(({ way }) => way);
  // The outermost two, the widest apart, turning by more than a corner's least: the cells between them fan out
  // from the corner.
  let pair: readonly [Point, Point] | null = null;
  let widest = Math.asin(AT_A_CORNER);
  for (const [k, a] of ways.entries()) {
    for (const b of ways.slice(k + 1)) {
      const apart = Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
      if (apart > widest) [pair, widest] = [[a, b], apart];
    }
  }
  if (!pair) return null;
  const [first, second] = pair;
  const reach = (way: Point, other: Point): number => {
    // A hair inside the paper: toward the other edge, square to this one.
    const inward = unit(sub(other, { x: way.x * dot(other, way), y: way.y * dot(other, way) }));
    if (!inward) return 0;
    const start = along(at, inward, EDGE_READ_INSIDE);
    const spans = cells
      .flatMap((polygon) => {
        const span = clippedAlong(polygon, start, way);
        return span ? [span] : [];
      })
      .sort((a, b) => a[0] - b[0]);
    const runs: [number, number][] = [];
    for (const [lo, hi] of spans) {
      const last = runs.at(-1);
      if (last && lo <= last[1] + JOINED) last[1] = Math.max(last[1], hi);
      else runs.push([lo, hi]);
    }
    // The run from the corner: the reading starts a hair from it.
    return runs.find(([lo, hi]) => lo <= HAIR && hi > HAIR)?.[1] ?? 0;
  };
  const [one, two] = [reach(first, second), reach(second, first)];
  return one > EPSILON && two > EPSILON ? [along(at, first, one), along(at, second, two)] : null;
}

/**
 * The sides of `cells` from a corner of theirs, `at`, two for each cell that
 * has it: the way each runs from there to its cell's next corner apart from
 * it, and that stretch as the cell winds.
 */
function sidesFrom(cells: readonly (readonly Point[])[], at: Point): { way: Point; edge: Edge }[] {
  const sides: { way: Point; edge: Edge }[] = [];
  for (const polygon of cells) {
    const k = polygon.findIndex((corner) => distance(corner, at) <= AT_A_VERTEX);
    if (k < 0) continue;
    for (const step of [1, -1]) {
      for (let i = 1; i < polygon.length; i += 1) {
        const next = polygon[(k + step * i + polygon.length) % polygon.length]!;
        const way = distance(next, at) > AT_A_VERTEX ? unit(sub(next, at)) : null;
        if (way) {
          sides.push({ way, edge: step > 0 ? [at, next] : [next, at] });
          break;
        }
      }
    }
  }
  return sides;
}

/**
 * The sides of `cells` from a corner of theirs, `at`, that the outline of
 * their paper runs along: a crease that ends there is a side of a cell either
 * side of it, so an even number of them run that way, and the outline's an
 * odd one.
 */
function outlineFrom(cells: readonly (readonly Point[])[], at: Point): Edge[] {
  const sides = sidesFrom(cells, at);
  return sides
    .filter(
      ({ way }) => sides.filter((other) => distance(other.way, way) < AT_A_CORNER).length % 2 === 1
    )
    .map(({ edge }) => edge);
}

/** A stretch of a fold line: its middle, and how far it runs either side of it, in sheet units. */
interface FoldStretch {
  middle: Point;
  half: number;
}

/**
 * The stretch of the fold line, through `foot` the way `way` runs, that runs
 * over the paper that moves — its cells `movingPaper` — and holds `foot`.
 * Null where none does.
 */
function stretchOfTheFold(
  movingPaper: readonly MovingCell[],
  foot: Point,
  way: Point
): FoldStretch | null {
  const spans = movingPaper
    .flatMap(({ polygon }) => {
      const span = clippedAlong(polygon, foot, way);
      return span ? [span] : [];
    })
    .sort((a, b) => a[0] - b[0]);
  const runs: [number, number][] = [];
  for (const [lo, hi] of spans) {
    const last = runs.at(-1);
    if (last && lo <= last[1] + JOINED) last[1] = Math.max(last[1], hi);
    else runs.push([lo, hi]);
  }
  const run = runs.find(([lo, hi]) => lo <= JOINED && hi >= -JOINED);
  return run
    ? { middle: along(foot, way, (run[0] + run[1]) / 2), half: (run[1] - run[0]) / 2 }
    : null;
}

/** A scene point on a face, as the sheet point it is: through the face's own placing. */
function sheetPointOn(frame: FoldStateFrame, face: number, at: Point): SheetPoint | null {
  const toScene = frame.faces[face]?.toScene;
  if (!toScene) return null;
  const point = applyIsometry(invertIsometry(toScene), at);
  return [point.x, point.y];
}

/**
 * A tip's grip (`FoldFreeEdge.tip`), `face` the paper that moves there as
 * the side sees it: the tip, which the side sees and so has no layer over
 * it, where the fold lands it, and the layers there, as {@link landingGrip}
 * says them — only the layers that stay still. A tip that lands past the
 * paper has none over it there: its count is where its way there last passes
 * behind the paper, the layers over the point of the moving paper the fold
 * lands there. Null when the states do not show it.
 */
function tipGrip(
  states: EarStates,
  seen: { moving: ReadonlySet<number>; side: 'front' | 'back' },
  face: number,
  at: Point
): FoldGrip | null {
  const sheet = sheetPointOn(states.frame, face, at);
  const landing = sheet ? landingGrip(states, sheet) : null;
  const grip = landing ? { ...landing, hidden_at: 0 } : null;
  if (!grip || onTheSilhouette(states.parent, grip.image)) return grip;
  // Its way there runs from the fold line, halfway, on to where it lands.
  const middle = { x: (grip.at.x + grip.image.x) / 2, y: (grip.at.y + grip.image.y) / 2 };
  const toward = unit(sub(grip.image, middle));
  const leaves = toward
    ? lastOnTheSilhouette(states.parent, middle, toward, distance(middle, grip.image))
    : null;
  if (leaves === null) return { ...grip, hidden_image: 0 };
  // The point of the moving paper that lands there: as far back from the fold line, toward the tip — its layer
  // there nearest the side's eye, which a flap that stays still may lie over.
  const mirrored = along(middle, toward!, -leaves);
  const mover = movingCells(states.parent, seen.moving, seen.side).find(({ polygon }) =>
    insideConvex(polygon, mirrored, 1e-9)
  )?.face;
  if (mover === undefined) return grip;
  const there = sheetPointOn(states.frame, mover, mirrored);
  const landed = there ? scenePoint(states.landed, there) : null;
  return there && landed
    ? { ...grip, hidden_image: landedUnderStill(states, there, landed) }
    : grip;
}

/** Whether a scene point lies on the paper a state shows, its rim included. */
function onTheSilhouette(scene: FoldScene, at: Point): boolean {
  return scene.subfaces.some(({ polygon }) => insideConvex(polygon, at, 1e-9));
}

/**
 * How far along from `from` the way `toward` runs, up to `length`, the paper
 * a state shows last reaches: a hair short of where it leaves it. Null when
 * it never reaches the paper.
 */
function lastOnTheSilhouette(
  scene: FoldScene,
  from: Point,
  toward: Point,
  length: number
): number | null {
  let last = -Infinity;
  for (const { polygon } of scene.subfaces) {
    const crossed = crossedAlong(polygon, from, toward);
    if (!crossed || crossed.span[0] > length || crossed.span[1] < 0) continue;
    last = Math.max(last, Math.min(crossed.span[1], length));
  }
  const inside = last - HAIR;
  return inside > 0 ? inside : null;
}

/**
 * The free edge of the paper that moves, read off its cells `movingPaper`
 * ({@link movingCells}): all of them, seen or hidden, or only those a side
 * sees — whose top layer, the bottom one from the back, moves. The walk out
 * from `walk.from` crosses runs of them; the run that holds the grip
 * (`walk.grip` along it) ends on that paper's edge, as far from the fold line
 * as it reaches. Where it leaves at a corner, the edge most square to the
 * walk, never a crease that ends there ({@link outlineFrom}), and the moving
 * face there nearest the side's eye, one the side sees where there is one
 * (`corner`): a tip of the paper that moves. With it, the stretch of that
 * edge the moving paper runs along, read a hair inside the edge. Null when no
 * run holds the grip.
 */
function freeEdgeSeen(
  movingPaper: readonly MovingCell[],
  walk: { from: Point; out: Point; grip: number }
): SeenEdge | null {
  const cells = movingPaper.map(({ polygon }) => polygon);
  const crossings = movingPaper
    .flatMap(({ polygon, face, seen }) => {
      const crossed = crossedAlong(polygon, walk.from, walk.out);
      return crossed ? [{ ...crossed, cell: { face, seen } }] : [];
    })
    .sort((a, b) => a.span[0] - b.span[0]);
  const runs: { lo: number; hi: number; exits: Edge[]; ends: MovingFace[] }[] = [];
  for (const { span, exits, cell } of crossings) {
    const last = runs.at(-1);
    if (!last || span[0] > last.hi + JOINED)
      runs.push({ lo: span[0], hi: span[1], exits, ends: [cell] });
    else if (span[1] > last.hi + JOINED)
      [last.hi, last.exits, last.ends] = [span[1], exits, [cell]];
    else if (span[1] >= last.hi - JOINED) {
      last.exits = [...last.exits, ...exits];
      last.ends = [...last.ends, cell];
    }
  }
  const held = runs.find(({ lo, hi }) => lo <= walk.grip + JOINED && walk.grip <= hi + JOINED);
  if (!held || !(held.hi > JOINED)) return null;
  const at = along(walk.from, walk.out, held.hi);
  const corner = atACorner(held.exits)
    ? (held.ends.find(({ seen }) => seen) ?? held.ends[0] ?? null)
    : null;
  const square = (edge: Edge) => {
    const direction = unit({ x: edge[1].x - edge[0].x, y: edge[1].y - edge[0].y });
    return direction ? 1 - Math.abs(dot(direction, walk.out)) : -1;
  };
  // Where creases end on the paper's edge, it leaves by that edge and by none of them.
  const outline = atACorner(held.exits) ? outlineFrom(cells, at) : [];
  const edge = (outline.length > 0 ? outline : held.exits).reduce<Edge | null>(
    (best, each) => (!best || square(each) > square(best) + 1e-9 ? each : best),
    null
  );
  if (!edge) return null;
  const direction = unit({ x: edge[1].x - edge[0].x, y: edge[1].y - edge[0].y });
  if (!direction) return null;
  // Out of the paper across the edge: the way the walk left it.
  const normal = { x: -direction.y, y: direction.x };
  const outward = dot(normal, walk.out) > 0 ? normal : { x: -normal.x, y: -normal.y };
  const inside = along(at, outward, -EDGE_READ_INSIDE);
  const stretches = cells
    .flatMap((polygon) => {
      const crossed = crossedAlong(polygon, inside, direction);
      return crossed ? [crossed.span] : [];
    })
    .sort((a, b) => a[0] - b[0]);
  const runsAlong: [number, number][] = [];
  for (const [lo, hi] of stretches) {
    const last = runsAlong.at(-1);
    if (last && lo <= last[1] + JOINED) last[1] = Math.max(last[1], hi);
    else runsAlong.push([lo, hi]);
  }
  // Where the reading misses `at` itself, the edge it left by.
  const [lo, hi] = runsAlong.find(([lo, hi]) => lo <= JOINED && hi >= -JOINED) ?? [
    Math.min(dot(sub(edge[0], at), direction), dot(sub(edge[1], at), direction)),
    Math.max(dot(sub(edge[0], at), direction), dot(sub(edge[1], at), direction)),
  ];
  return {
    from: walk.from,
    at,
    ends: [along(at, direction, lo), along(at, direction, hi)],
    corner,
  };
}

/**
 * Whether the edges a walk leaves the paper by meet at a corner: two of them
 * turn from each other by more than {@link AT_A_CORNER}, rather than lying
 * along one line, as two cells side by side along an edge do.
 */
function atACorner(exits: readonly Edge[]): boolean {
  const directions = exits.flatMap((edge) => {
    const direction = unit(sub(edge[1], edge[0]));
    return direction ? [direction] : [];
  });
  return directions.some((a, k) =>
    directions.slice(k + 1).some((b) => Math.abs(a.x * b.y - a.y * b.x) > AT_A_CORNER)
  );
}

/**
 * A partial precrease's fold line where it is not creased, as diagrams draw
 * a pinch — the fold made across the paper, pressed only at the mark: its
 * whole line, read off the state it folds from, along each stack of layers
 * whose top one the fold moves — the paper it folds, as the viewer sees it,
 * as the engine's spans are — less the stretch it creases (the engine's
 * line, the extent's).
 */
export function uncreasedStretches(
  action: FoldActionGeometry,
  parent: FoldScene
): { from: Point; to: Point }[] {
  if (!action.line) return [];
  const [a, b] = action.line;
  const length = distance(a, b);
  const direction = unit({ x: b.x - a.x, y: b.y - a.y });
  if (!direction) return [];
  const moving = new Set(action.moving);
  const seen: [number, number][] = [];
  for (const { polygon, faces_top_to_bottom: stack } of parent.subfaces) {
    const top = stack[0];
    const id = top === undefined ? undefined : parent.lineage[top]?.id;
    if (id === undefined || !moving.has(id)) continue;
    const through = clippedAlong(polygon, a, direction);
    if (through) seen.push(through);
  }
  seen.sort((x, y) => x[0] - y[0]);
  const stretches: { from: Point; to: Point }[] = [];
  const keep = (lo: number, hi: number) => {
    if (hi - lo > 1e-6)
      stretches.push({ from: along(a, direction, lo), to: along(a, direction, hi) });
  };
  let run: [number, number] | null = null;
  const flush = () => {
    if (!run) return;
    // Less the crease, from 0 to its length along the line.
    keep(run[0], Math.min(run[1], 0));
    keep(Math.max(run[0], length), run[1]);
  };
  for (const [lo, hi] of seen) {
    if (run && lo <= run[1] + 1e-9) run[1] = Math.max(run[1], hi);
    else {
      flush();
      run = [lo, hi];
    }
  }
  flush();
  return stretches;
}

/** Where the line through `origin` the way `direction` runs crosses a convex polygon, along it; null when it misses. */
function clippedAlong(
  polygon: readonly Point[],
  origin: Point,
  direction: Point
): [number, number] | null {
  return crossedAlong(polygon, origin, direction)?.span ?? null;
}

/**
 * Where the line through `origin` the way `direction` runs crosses a convex
 * polygon, along it, and the edges it leaves by — two where it leaves at a
 * corner; null when it misses.
 */
function crossedAlong(
  polygon: readonly Point[],
  origin: Point,
  direction: Point
): { span: [number, number]; exits: Edge[] } | null {
  let [lo, hi] = [-Infinity, Infinity];
  const leaving: { t: number; edge: Edge }[] = [];
  // Each edge's inside, as the polygon winds: the side its centroid is on.
  const centroid = polygon.reduce(
    (sum, p) => ({ x: sum.x + p.x / polygon.length, y: sum.y + p.y / polygon.length }),
    { x: 0, y: 0 }
  );
  for (const [index, p] of polygon.entries()) {
    const q = polygon[(index + 1) % polygon.length]!;
    const normal = { x: -(q.y - p.y), y: q.x - p.x };
    const inward = Math.sign(dot(normal, { x: centroid.x - p.x, y: centroid.y - p.y }));
    if (inward === 0) continue;
    // inward · (origin + t·direction − p) ≥ 0
    const start = inward * dot(normal, { x: origin.x - p.x, y: origin.y - p.y });
    const rate = inward * dot(normal, direction);
    if (Math.abs(rate) < 1e-12) {
      if (start < -1e-12) return null;
      continue;
    }
    const t = -start / rate;
    if (rate > 0) lo = Math.max(lo, t);
    else {
      hi = Math.min(hi, t);
      leaving.push({ t, edge: [p, q] });
    }
  }
  if (!(hi - lo > 1e-9)) return null;
  const exits = leaving.filter(({ t }) => Math.abs(t - hi) <= JOINED).map(({ edge }) => edge);
  return { span: [lo, hi], exits };
}

/**
 * The two states either side of a fold that its arrows' ends are read off:
 * the one it folds from (`frame`, its scene `parent`) and the one it lands
 * (`landed`, its scene `child`), with the map from the landed state's frame
 * into the first's — the views differ by the model's turn at most. Between
 * them they tell the paper the fold moves from the paper it leaves still,
 * the only paper an arrow is drawn behind ({@link stillLayersOver},
 * {@link landedUnderStill}).
 */
export interface FoldStepStates {
  parent: FoldScene;
  frame: FoldStateFrame;
  child: FoldScene;
  landed: FoldStateFrame;
  toParent: FoldIsometry;
}

/** The states either side of a fold: `parent` it folds from, read as `frame`, and `child` it lands. */
export function foldStepStates(
  parent: FoldScene,
  child: FoldScene,
  frame: FoldStateFrame = foldStateFrame(parent)
): FoldStepStates {
  return {
    parent,
    frame,
    child,
    landed: foldStateFrame(child),
    toParent: compose(parent.view_transform, invertIsometry(child.view_transform)),
  };
}

/** The two states a rabbit ear's arrows are read off. */
type EarStates = FoldStepStates;

function earStates(frame: FoldStateFrame, parent: FoldScene, child: FoldScene): EarStates {
  return foldStepStates(parent, child, frame);
}

/**
 * A sheet point's grip: where the state before shows it, where the fold
 * lands it, and the layers that stay still over it at each, as the engine's
 * grip counts them ({@link stillLayersOver}, {@link landedUnderStill}). Null
 * when either state does not show it.
 */
function landingGrip(states: EarStates, sheet: SheetPoint): FoldGrip | null {
  const [at, landed] = [scenePoint(states.frame, sheet), scenePoint(states.landed, sheet)];
  if (!at || !landed) return null;
  const image = applyIsometry(states.toParent, landed);
  return {
    at,
    image,
    hidden_at: stillLayersOver(states, sheet, at),
    hidden_image: landedUnderStill(states, sheet, image),
  };
}

/**
 * How many layers that stay still lie over a sheet point at `at`, in the
 * state a fold folds from, as the viewer sees them: what an arrow's tail is
 * drawn behind. The flap's own layers over a point of a lower one of them
 * move with it and are not counted; a layer the fold leaves still is.
 */
export function stillLayersOver(states: FoldStepStates, sheet: SheetPoint, at: Point): number {
  const { parent, frame } = states;
  return countOver(parent, frame, sheet, at, (face) => stillAt(states, 'before', face, at)) ?? 0;
}

/**
 * How many layers that stay still lie over a sheet point where a fold lands
 * it, at `image` (in the frame of the state it folds from), in the state it
 * lands, as the viewer sees them: what an arrow's head is drawn behind. The
 * flap's own other layers, folded over the point they arrive with, hide
 * nothing of its way there and are not counted — a valley fold of a flap of
 * several layers lays the point under them, a rabbit ear lays the ear over
 * where one leg's point lands; a layer that stays still — paper the point is
 * tucked under, or folded behind — is. Null unless the fold lands the point
 * at `image`.
 */
export function landedUnderStill(
  states: FoldStepStates,
  sheet: SheetPoint,
  image: Point
): number | null {
  const { child, landed: frame, toParent } = states;
  const landed = scenePoint(frame, sheet);
  if (!landed || distance(applyIsometry(toParent, landed), image) > STILL) return null;
  return (
    countOver(child, frame, sheet, landed, (face) => stillAt(states, 'after', face, landed)) ?? 0
  );
}

/** How far, in sheet units, paper may be from where it was and be still: a point's rounding. */
const STILL = 1e-6;

/**
 * Whether the fold leaves still the paper of one of its states' faces at that
 * state's scene point `at` — `before`, the state it folds from; `after`, the
 * state it lands: the other state shows that point of the paper in the same
 * place. A fold turns the paper it moves about its line, so moved paper is
 * somewhere else.
 */
function stillAt(
  states: FoldStepStates,
  moment: 'before' | 'after',
  face: number,
  at: Point
): boolean {
  const [here, other] =
    moment === 'before' ? [states.frame, states.landed] : [states.landed, states.frame];
  const toScene = here.faces[face]?.toScene;
  if (!toScene) return false;
  const paper = applyIsometry(invertIsometry(toScene), at);
  const there = scenePoint(other, [paper.x, paper.y]);
  if (!there) return false;
  // Both in the frame of the state it folds from.
  const [was, is] =
    moment === 'before'
      ? [at, applyIsometry(states.toParent, there)]
      : [there, applyIsometry(states.toParent, at)];
  return distance(was, is) <= STILL;
}

/**
 * A rabbit ear's tip: the corner of the triangle the ear is made from that
 * the fold carries farthest — its ridge, a valley fold, runs to it — and its
 * grip. Null when the states do not say.
 */
function earTip(
  corners: readonly [SheetPoint, SheetPoint, SheetPoint],
  states: EarStates
): { corner: SheetPoint; grip: FoldGrip } | null {
  let tip: { corner: SheetPoint; grip: FoldGrip; moved: number } | null = null;
  for (const corner of corners) {
    const grip = landingGrip(states, corner);
    const moved = grip ? distance(grip.at, grip.image) : 0;
    if (grip && moved > EPSILON && (!tip || moved > tip.moved)) tip = { corner, grip, moved };
  }
  return tip;
}

/**
 * A rabbit ear's one arrow: the ear's tip swung over to where the fold lays
 * it, the flap's motion as a whole. Drawn only where its two arrows
 * ({@link earGrips}) cannot be read. Null when the states do not say.
 */
function earSwung(
  corners: readonly [SheetPoint, SheetPoint, SheetPoint],
  frame: FoldStateFrame,
  parent: FoldScene,
  child: FoldScene
): FoldGrip | null {
  return earTip(corners, earStates(frame, parent, child))?.grip ?? null;
}

/**
 * A rabbit ear's two arrows ({@link FoldEarGrips}), read off the state it
 * lands as its tip is: the legs run from the tip ({@link earTip}) to the
 * triangle's other two corners, and each leg's point lands where the piece
 * along it, turning about the valley from the leg's far corner, lays it. The
 * incircle touches each leg as far from the tip as half of the two legs less
 * the third side. A point on the paper's edge that is on no face is taken a
 * hair inside the triangle, toward its incircle's centre. Null when any of
 * the four cannot be read.
 */
function earGrips(
  corners: readonly [SheetPoint, SheetPoint, SheetPoint],
  frame: FoldStateFrame,
  parent: FoldScene,
  child: FoldScene
): FoldEarGrips | null {
  const states = earStates(frame, parent, child);
  const tip = earTip(corners, states);
  if (!tip) return null;
  const [p, q] = corners.filter((corner) => corner !== tip.corner);
  if (!p || !q) return null;
  const t = tip.corner;
  const length = (a: SheetPoint, b: SheetPoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const [tp, tq, pq] = [length(t, p), length(t, q), length(p, q)];
  if (!(tp > EPSILON && tq > EPSILON && pq > EPSILON)) return null;
  const touches = (tp + tq - pq) / 2;
  // The incircle's centre: each corner weighted by the side across from it.
  const perimeter = tp + tq + pq;
  const centre: SheetPoint = [
    (pq * t[0] + tq * p[0] + tp * q[0]) / perimeter,
    (pq * t[1] + tq * p[1] + tp * q[1]) / perimeter,
  ];
  const onLeg = (end: SheetPoint, leg: number, by: number): SheetPoint => [
    t[0] + ((end[0] - t[0]) * by) / leg,
    t[1] + ((end[1] - t[1]) * by) / leg,
  ];
  const grip = (sheet: SheetPoint): FoldGrip | null => {
    const inward = unit({ x: centre[0] - sheet[0], y: centre[1] - sheet[1] });
    const hair: SheetPoint | null = inward
      ? [sheet[0] + inward.x * HAIR, sheet[1] + inward.y * HAIR]
      : null;
    return landingGrip(states, sheet) ?? (hair ? landingGrip(states, hair) : null);
  };
  const [tangentP, tangentQ, middleP, middleQ] = [
    grip(onLeg(p, tp, touches)),
    grip(onLeg(q, tq, touches)),
    grip(onLeg(p, tp, tp / 2)),
    grip(onLeg(q, tq, tq / 2)),
  ];
  if (!tangentP || !tangentQ || !middleP || !middleQ) return null;
  return { tangent: [tangentP, tangentQ], middle: [middleP, middleQ] };
}

/** `action` with `rings` added, none twice. */
function withRings(action: FoldStepAction, rings: readonly FoldStepRing[]): FoldStepAction {
  const all = [...(action.rings ?? [])];
  for (const ring of rings)
    if (!all.some((had) => distance(had.at, ring.at) < 1e-6)) all.push(ring);
  return all.length > 0 ? { ...action, rings: all } : action;
}

/** The arrow and the circles of a plain fold or a precrease whose line an axiom located. */
function axiomPlaced(
  action: FoldStepAction,
  op: Extract<FoldOp, { kind: 'valley' | 'mountain' | 'precrease' }>,
  frame: FoldStateFrame,
  { parent, child }: FoldStepMarkContext
): FoldStepAction {
  if (op.line.via !== 'axiom') return action;
  const fold = action.line ? lineThrough(action.line[0], action.line[1]) : null;
  if (!fold) return action;
  const { axiom, inputs } = op.line;
  // Through two points, a segment: the two points circled and the line between them; an arrow would add nothing.
  if (axiom === 1 && op.kind === 'precrease' && op.extent?.kind === 'segment') {
    const points = inputs.flatMap((input) => {
      if (input.kind === 'edge') return [];
      const at = scenePoint(frame, input.at);
      return at ? [{ at, behind: layersOver(parent, frame, input.at, at) }] : [];
    });
    return withRings({ ...action, grip: null }, points);
  }
  // Which side of the line moves: the engine's grip is on the moving paper; the op's own moving point otherwise.
  const movingPoint = action.grip?.at ?? (op.moving ? scenePoint(frame, op.moving) : null);
  const moving = movingPoint ? Math.sign(sideOf(fold, movingPoint)) : 0;
  const precrease = op.kind === 'precrease';
  // What the fold moves and what it leaves still, where the state it lands is known.
  const states = child ? foldStepStates(parent, child, frame) : null;
  const grip = (at: Point, sheet: SheetPoint | null, image: Point): FoldGrip => ({
    at,
    image,
    hidden_at: !sheet
      ? 0
      : states
        ? stillLayersOver(states, sheet, at)
        : layersOver(parent, frame, sheet, at),
    // A precrease unfolds again: nothing lands.
    hidden_image: precrease || !states || !sheet ? null : landedUnderStill(states, sheet, image),
  });
  if (axiom === 2) {
    const placed = pointOntoPoint(inputs, frame, fold, moving);
    if (!placed) return action;
    const { mover, target } = placed;
    // A symmetric fold brings the points' mirror images together too: that pair circled as well, a second grip. A
    // precrease keeps its one fold-and-unfold arrow.
    const movingIds = new Set(action.moving);
    const mirrored =
      states && action.line && !precrease
        ? foldMirrorPair(action.line, placed, {
            scene: parent,
            frame,
            movesFace: (face) => movingIds.has(parent.lineage[face]?.id ?? -1),
            landedAt: (sheet) => landedAt(states, sheet),
            layersOver: (sheet, at) => layersOver(parent, frame, sheet, at),
          })
        : null;
    return withRings(
      {
        ...action,
        grip: grip(mover.scene, mover.sheet, target.scene),
        ...(mirrored
          ? {
              secondGrip: grip(mirrored.mover.scene, mirrored.mover.sheet, mirrored.target.scene),
            }
          : {}),
      },
      [placed, ...(mirrored ? [mirrored] : [])]
        .flatMap((pair) => [pair.mover, pair.target])
        .map(({ scene, sheet }) => ({
          at: scene,
          behind: layersOver(parent, frame, sheet, scene),
        }))
    );
  }
  if (axiom === 3) {
    // A segment's arrow crosses the line where it is creased.
    const extent = op.kind === 'precrease' && op.extent ? action.line : null;
    const placed = lineOntoLine(inputs, frame, fold, moving, extent);
    return placed ? { ...action, grip: grip(placed.at, placed.sheet, placed.image) } : action;
  }
  if (axiom === 6) {
    if (child && entirelyPrecreased(parent, child)) return action;
    const grips: FoldGrip[] = [];
    const rings: FoldStepRing[] = [];
    // Axiom order is point, line, point, line. Reflect in the chosen root:
    // the landing need not be the nearest point of the target line.
    for (const slot of [0, 2]) {
      const point = inputs[slot];
      const edge = placedSegment(frame, inputs[slot + 1]);
      if (!point || point.kind === 'edge' || !edge) return action;
      const at = scenePoint(frame, point.at);
      if (!at) return action;
      const image = reflect(fold, at);
      const alongEdge = dot({ x: image.x - edge.a.x, y: image.y - edge.a.y }, edge.direction);
      const target = sheetAlong(edge, alongEdge);
      rings.push(
        { at, behind: layersOver(parent, frame, point.at, at) },
        { at: image, behind: layersOver(parent, frame, target, image) }
      );
      // Swap can move the line onto the point, independently for each pair.
      grips.push(
        moving && Math.sign(sideOf(fold, at)) !== moving
          ? grip(image, target, at)
          : grip(at, point.at, image)
      );
    }
    return withRings({ ...action, grip: grips[0]!, secondGrip: grips[1]! }, rings);
  }
  return action;
}

/**
 * The points a fold whose line was set by hand brings together, circled and
 * a grip for each pair as in a fold found by its points (owner, round 7): a
 * point along an edge of the paper that moves, not a corner of it
 * ({@link alongMovingEdge}), that the fold lands on a crossing or a crease's
 * end inside the paper that stays still ({@link creaseEnds}), within
 * {@link AT_A_VERTEX}: the line was set where they meet. Not a corner: the
 * corner-to-corner and corner-to-middle folds designers leave bare. Nor an
 * edge the fold lays along any line through the point it lands on
 * ({@link waysThrough}) — a crease, a crease mark, or the edge of a layer —
 * which designers leave bare too: an edge brought to a line, as a kite's to
 * its middle or an edge to an edge, is placed by that line, and meets the
 * point wherever along it the fold is set, as an edge square to the line
 * meets its own line on the other side.
 * One or two pairs; a fold that brings more together runs along a grid whose
 * crossings it meets all along, and keeps the engine's arrow, as does a fold
 * along a crease the paper has ({@link entirelyPrecreased}). Only where the
 * state it lands is known: what moves is read from it.
 */
function handSetPairs(
  action: FoldStepAction,
  frame: FoldStateFrame,
  { parent, child }: FoldStepMarkContext
): FoldStepAction {
  const fold = action.line ? lineThrough(action.line[0], action.line[1]) : null;
  const moving = fold && action.grip ? Math.sign(sideOf(fold, action.grip.at)) : 0;
  if (!fold || moving === 0 || !child || entirelyPrecreased(parent, child)) return action;
  const states = foldStepStates(parent, child, frame);
  const moves = paperThatMoves(parent, action.moving, states);
  const pairs: { mover: PlacedPoint; target: PlacedPoint }[] = [];
  // The paper on the far side of the line stays still.
  for (const target of creaseEnds(parent)) {
    if (!(-moving * sideOf(fold, target.scene) > EPSILON)) continue;
    const mover = alongMovingEdge(parent, moves, reflect(fold, target.scene));
    if (!mover || pairs.some((pair) => distance(pair.mover.scene, mover.scene) < AT_A_VERTEX))
      continue;
    const laid = reflectDirection(fold, mover.way);
    const alongALine = waysThrough(parent, target.scene).some(
      (way) => Math.abs(way.x * laid.y - way.y * laid.x) <= AT_A_CORNER
    );
    if (!alongALine) pairs.push({ mover, target });
  }
  if (pairs.length === 0 || pairs.length > 2) return action;
  const [first, second] = pairs.map(({ mover, target }): FoldGrip => ({
    at: mover.scene,
    image: target.scene,
    hidden_at: stillLayersOver(states, mover.sheet, mover.scene),
    hidden_image: landedUnderStill(states, mover.sheet, target.scene),
  }));
  return withRings(
    { ...action, grip: first!, ...(second ? { secondGrip: second } : {}) },
    pairs
      .flatMap(({ mover, target }) => [mover, target])
      .map(({ scene, sheet }) => ({ at: scene, behind: layersOver(parent, frame, sheet, scene) }))
  );
}

/**
 * The crossings and crease ends inside the paper of `scene`, the state a fold
 * folds from, and the sheet point each is: every vertex of the sheet a crease
 * across the paper touches and no edge of the paper does — neither its own
 * edge nor a fold it lies folded along, as the picture draws them — and
 * every end of a crease mark ({@link FoldSceneCreaseMark}) off its face's
 * edges.
 */
function creaseEnds(scene: FoldScene): PlacedPoint[] {
  const vertices = new Map<number, { at: Point; creased: boolean; edge: boolean }>();
  for (const face of scene.faces) {
    const count = face.outline.length;
    for (const [corner, at] of face.outline.entries()) {
      const id = face.points[corner];
      if (id === undefined) continue;
      const vertex = vertices.get(id) ?? { at, creased: false, edge: false };
      for (const edge of [face.edges[(corner + count - 1) % count], face.edges[corner]]) {
        if (!edge) continue;
        if (edge.kind !== 'flat') vertex.edge = true;
        else if (unit(sub(edge.to, edge.from))) vertex.creased = true;
      }
      vertices.set(id, vertex);
    }
  }
  const ends = [...vertices].flatMap(([id, { at, creased, edge }]) => {
    const sheet = scene.sheet_points[id];
    return creased && !edge && sheet
      ? [{ scene: at, sheet: [sheet.x, sheet.y] as SheetPoint }]
      : [];
  });
  for (const mark of scene.crease_marks ?? []) {
    for (const piece of mark.pieces) {
      const toScene = scene.face_transforms[piece.face];
      const edges = (scene.faces[piece.face]?.edges ?? []).filter((edge) => edge.kind !== 'flat');
      if (!toScene || !unit(sub(piece.to, piece.from))) continue;
      for (const end of [mark.from, mark.to]) {
        const at = applyIsometry(toScene, end);
        const onPiece =
          distance(at, piece.from) < AT_A_VERTEX || distance(at, piece.to) < AT_A_VERTEX;
        const inside = edges.every(
          (edge) => distanceToSegment(at, edge.from, edge.to) > AT_A_VERTEX
        );
        if (onPiece && inside) ends.push({ scene: at, sheet: [end.x, end.y] });
      }
    }
  }
  return ends;
}

/**
 * The ways every line of `scene` through `at` runs, within
 * {@link AT_A_VERTEX}, whether it ends there or runs on: each edge of each
 * layer — the paper's own edge, a fold it lies folded along, a crease across
 * it — and each crease mark ({@link FoldSceneCreaseMark}).
 */
function waysThrough(scene: FoldScene, at: Point): Point[] {
  const lines = [
    ...scene.faces.flatMap((face) => face.edges),
    ...(scene.crease_marks ?? []).flatMap((mark) => mark.pieces),
  ];
  return lines.flatMap(({ from, to }) => {
    const way = distanceToSegment(at, from, to) <= AT_A_VERTEX ? unit(sub(to, from)) : null;
    return way ? [way] : [];
  });
}

/**
 * `at` as a point along an edge of the paper that moves in `scene`, within
 * {@link AT_A_VERTEX} — the paper's own edge, or a fold it lies folded along,
 * as the picture draws them, never a crease across it — the sheet point it is
 * there, and the way that edge runs (`way`). Null where it is on none, and at
 * a corner of that paper, where two of its edges meet turning by more than
 * {@link AT_A_CORNER}.
 */
function alongMovingEdge(
  scene: FoldScene,
  moves: MovesAt,
  at: Point
): (PlacedPoint & { way: Point }) | null {
  let found: (PlacedPoint & { way: Point }) | null = null;
  for (const [index, face] of scene.faces.entries()) {
    const toScene = scene.face_transforms[index];
    const edges = face.edges.filter(
      (edge) => edge.kind !== 'flat' && distanceToSegment(at, edge.from, edge.to) <= AT_A_VERTEX
    );
    if (!toScene || edges.length === 0 || !moves(index, at)) continue;
    for (const edge of edges) {
      const way = unit(sub(edge.to, edge.from));
      if (!way) continue;
      if (found && Math.abs(found.way.x * way.y - found.way.y * way.x) > AT_A_CORNER) return null;
      const sheet = applyIsometry(invertIsometry(toScene), at);
      found = found ?? { scene: at, sheet: [sheet.x, sheet.y], way };
    }
  }
  return found;
}

/**
 * The point `by` of the stretch `lo`–`hi` an arrow can start from: its
 * middle, or — for a crease of part of the line, `extent` its ends — the
 * middle of the part whose arrow crosses the fold line within it, where
 * there is one. `foot(by)` is where the arrow from `by` crosses the line,
 * along it (`alongLine`), linear in `by`.
 */
function startAlong(
  lo: number,
  hi: number,
  foot: (by: number) => number,
  fold: NonNullable<ReturnType<typeof lineThrough>>,
  extent: readonly [Point, Point] | null
): number {
  const middle = (lo + hi) / 2;
  if (!extent) return middle;
  const [f0, f1] = [foot(lo), foot(hi)];
  if (!(Math.abs(f1 - f0) > EPSILON)) return middle;
  const [e0, e1] = extent.map((end) => alongLine(fold, end)).sort((a, b) => a - b) as [
    number,
    number,
  ];
  const [x0, x1] = [Math.max(Math.min(f0, f1), e0), Math.min(Math.max(f0, f1), e1)];
  if (!(x1 - x0 > EPSILON)) return middle;
  return lo + ((hi - lo) * ((x0 + x1) / 2 - f0)) / (f1 - f0);
}

/** A reference point where the state shows it, and the sheet point it is. */
interface PlacedPoint {
  scene: Point;
  sheet: SheetPoint;
}

function scenePoint(frame: FoldStateFrame, sheet: SheetPoint): Point | null {
  const at = sheetToScene(frame, sheet);
  return at ? toPoint(at) : null;
}

/** O2's two points where the state shows them, the one on the moving side first. */
function pointOntoPoint(
  inputs: readonly FoldRef[],
  frame: FoldStateFrame,
  fold: NonNullable<ReturnType<typeof lineThrough>>,
  moving: number
): { mover: PlacedPoint; target: PlacedPoint } | null {
  const [p, q] = inputs;
  if (!p || !q || p.kind === 'edge' || q.kind === 'edge') return null;
  const [P, Q] = [scenePoint(frame, p.at), scenePoint(frame, q.at)];
  if (!P || !Q || distance(P, Q) < EPSILON) return null;
  const first = { scene: P, sheet: p.at };
  const second = { scene: Q, sheet: q.at };
  const qMoves =
    moving !== 0 && Math.sign(sideOf(fold, Q)) === moving && Math.sign(sideOf(fold, P)) !== moving;
  return qMoves ? { mover: second, target: first } : { mover: first, target: second };
}

/** One of O3's lines where the state shows it: an edge or a crease, by its ends. */
interface PlacedSegment {
  a: Point;
  b: Point;
  sheet: readonly [SheetPoint, SheetPoint];
  direction: Point;
  length: number;
}

function placedSegment(frame: FoldStateFrame, ref: FoldRef | undefined): PlacedSegment | null {
  if (!ref || ref.kind !== 'edge') return null;
  const [a, b] = [scenePoint(frame, ref.a), scenePoint(frame, ref.b)];
  if (!a || !b) return null;
  const direction = unit({ x: b.x - a.x, y: b.y - a.y });
  return direction ? { a, b, sheet: [ref.a, ref.b], direction, length: distance(a, b) } : null;
}

/** The sheet point `by` along a placed segment from its first end, its two ends' map being affine along it. */
function sheetAlong(segment: PlacedSegment, by: number): SheetPoint {
  const t = by / segment.length;
  const [a, b] = segment.sheet;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function reflect(fold: NonNullable<ReturnType<typeof lineThrough>>, p: Point): Point {
  const s = sideOf(fold, p);
  return { x: p.x - 2 * s * fold.n[0], y: p.y - 2 * s * fold.n[1] };
}

function reflectDirection(fold: NonNullable<ReturnType<typeof lineThrough>>, v: Point): Point {
  const s = v.x * fold.n[0] + v.y * fold.n[1];
  return { x: v.x - 2 * s * fold.n[0], y: v.y - 2 * s * fold.n[1] };
}

/**
 * O3's arrow: from a point of the line that moves to where the fold puts it
 * on the other. Lines that meet: halfway along the stretch both edges cover
 * out from where they meet — for two edges from one corner, halfway along
 * the shorter. Parallel lines: from one to the other, halfway along the
 * stretch they face each other. A crease of part of the line, `extent` its
 * ends, takes its arrow across that part where it can.
 */
function lineOntoLine(
  inputs: readonly FoldRef[],
  frame: FoldStateFrame,
  fold: NonNullable<ReturnType<typeof lineThrough>>,
  moving: number,
  extent: readonly [Point, Point] | null
): { at: Point; image: Point; sheet: SheetPoint } | null {
  const lines = [placedSegment(frame, inputs[0]), placedSegment(frame, inputs[1])];
  const [first, second] = lines;
  if (!first || !second) return null;
  const onMovingSide = (p: Point) => moving === 0 || Math.sign(sideOf(fold, p)) === moving;
  const cross = first.direction.x * second.direction.y - first.direction.y * second.direction.x;
  if (Math.abs(cross) < 1e-6) {
    // Parallel: the stretch of the moving line facing the other one's image.
    for (const [mover, target] of [
      [first, second],
      [second, first],
    ] as const) {
      const middle = along(mover.a, mover.direction, mover.length / 2);
      if (!onMovingSide(middle)) continue;
      const images = [reflect(fold, target.a), reflect(fold, target.b)].map((p) =>
        dot({ x: p.x - mover.a.x, y: p.y - mover.a.y }, mover.direction)
      );
      const lo = Math.max(0, Math.min(...images));
      const hi = Math.min(mover.length, Math.max(...images));
      if (!(hi - lo > EPSILON)) continue;
      const by = startAlong(
        lo,
        hi,
        (t) => alongLine(fold, along(mover.a, mover.direction, t)),
        fold,
        extent
      );
      const at = along(mover.a, mover.direction, by);
      return { at, image: reflect(fold, at), sheet: sheetAlong(mover, by) };
    }
    return null;
  }
  // Meeting at a corner: each ray of each line out from it, paired with its image along the other.
  const t =
    ((second.a.x - first.a.x) * second.direction.y -
      (second.a.y - first.a.y) * second.direction.x) /
    cross;
  const corner = along(first.a, first.direction, t);
  const reach = (segment: PlacedSegment, direction: Point): [number, number] | null => {
    const ends = [segment.a, segment.b].map((p) =>
      dot({ x: p.x - corner.x, y: p.y - corner.y }, direction)
    );
    const lo = Math.max(0, Math.min(...ends));
    const hi = Math.max(...ends);
    return hi - lo > EPSILON ? [lo, hi] : null;
  };
  let best: { by: number; out: Point; back: Point; mover: PlacedSegment; covered: number } | null =
    null;
  for (const [mover, target] of [
    [first, second],
    [second, first],
  ] as const) {
    for (const sign of [1, -1]) {
      const out = { x: mover.direction.x * sign, y: mover.direction.y * sign };
      const own = reach(mover, out);
      if (!own || !onMovingSide(along(corner, out, (own[0] + own[1]) / 2))) continue;
      const back = reflectDirection(fold, out);
      // The image of the ray must run along the other line.
      if (Math.abs(dot(back, target.direction)) < 1 - 1e-6) continue;
      const other = reach(target, back);
      if (!other) continue;
      const [lo, hi] = [Math.max(own[0], other[0]), Math.min(own[1], other[1])];
      if (!(hi - lo > EPSILON) || (best && best.covered >= hi - lo)) continue;
      const by = startAlong(lo, hi, (t) => alongLine(fold, along(corner, out, t)), fold, extent);
      best = { by, out, back, mover, covered: hi - lo };
    }
  }
  if (!best) return null;
  const at = along(corner, best.out, best.by);
  const fromStart = dot(
    { x: at.x - best.mover.a.x, y: at.y - best.mover.a.y },
    best.mover.direction
  );
  return { at, image: along(corner, best.back, best.by), sheet: sheetAlong(best.mover, fromStart) };
}

/**
 * How many layers lie over a sheet point at the scene point `at`, as the
 * viewer sees them, whether the fold moves them or not: what hides a point a
 * step circles, and an arrow's tail where the state the fold lands is not
 * known. 0 when none can say.
 */
function layersOver(scene: FoldScene, frame: FoldStateFrame, sheet: SheetPoint, at: Point): number {
  return countOver(scene, frame, sheet, at, () => true) ?? 0;
}

/**
 * How many of the layers over a sheet point at a state's scene point `at`,
 * as the viewer sees them, `counts`: over the highest of the faces holding it
 * — a corner or the middle of the sheet is a vertex of many, all folded to one
 * place — in the stack there that has fewest. Null when no stack there holds
 * it.
 */
function countOver(
  scene: FoldScene,
  frame: FoldStateFrame,
  sheet: SheetPoint,
  at: Point,
  counts: (face: number) => boolean
): number | null {
  const holding = frame.faces.flatMap((face, index) =>
    ringContains(face.sheet, sheet) ? [index] : []
  );
  let over = Infinity;
  for (const cell of scene.subfaces) {
    if (!insideConvex(cell.polygon, at, 1e-9)) continue;
    const stack = cell.faces_top_to_bottom;
    const depths = holding.map((index) => stack.indexOf(index)).filter((depth) => depth >= 0);
    if (depths.length === 0) continue;
    over = Math.min(over, stack.slice(0, Math.min(...depths)).filter(counts).length);
  }
  return Number.isFinite(over) ? over : null;
}

/**
 * What becomes of a crease folded before that a step folds the other way: drawn, as a
 * swivel's ridge is, in its new letter; or left out, as the spine between a crimp's two
 * lines is, which lies along the paper's folded edge.
 */
export type TurnedCreases = 'drawn' | 'left-out';

/** A crease's letter on the paper's other side. */
const OTHER_LETTER: Record<FoldLetter, FoldLetter> = { valley: 'mountain', mountain: 'valley' };

/** A crease folded in its state, by its letter. */
const isFolded = (crease: FoldSceneCrease): crease is FoldSceneCrease & { letter: FoldLetter } =>
  crease.kind === 'fold' && crease.letter !== null;

/**
 * Every crease a step folds, as the state it folds from shows it: each crease
 * folded in the state it lands that was not folded — flat, or not there — in
 * the state before, where that state puts it, in the letter the viewer sees
 * (a face showing its back shows a crease's other letter), and only where
 * the viewer sees it: a stretch a layer covers is not drawn. Read off the
 * two states' scenes, so a fold along creases precreased before — a rabbit
 * ear's bisectors, often — is drawn whole, not only along the crease it
 * made. Read by the stretch, not the crease: the two states can cut one
 * fold into different pieces, as where a precrease that met it is dropped; a
 * crease can be new for part of its length; and one that crosses folds of
 * the state before lies there in as many places. One folded before the other
 * way is `turned`'s.
 */
export function stepFoldedCreases(
  parent: FoldScene,
  child: FoldScene,
  turned: TurnedCreases = 'drawn'
): FoldLineSpan[] {
  const state = boxedState(parent);
  const folded = parent.creases.filter(isFolded);
  const spans: FoldLineSpan[] = [];
  for (const crease of child.creases) {
    if (!isFolded(crease)) continue;
    // Folded before, the same way: not this step's.
    const before = folded.filter(({ letter }) => letter === crease.letter || turned === 'left-out');
    for (const stretch of uncoveredStretches(crease, before, HAIRLINE)) {
      const fresh = cutOf(crease, stretch);
      for (const piece of stretchesBetween(fresh, folded, HAIRLINE)) {
        for (const { frontUp, ...seen } of seenStretches(state, cutOf(fresh, piece))) {
          const direction = frontUp ? crease.letter : OTHER_LETTER[crease.letter];
          spans.push({ ...seen, direction, hidden: false });
        }
      }
    }
  }
  // A speck is no line: what is left of a crease that ends just past a fold of the state before.
  return joinedSpans(spans).filter(({ from, to }) => distance(from, to) > HAIRLINE);
}

/** A box: its least x and y, its greatest. */
type Box = readonly [number, number, number, number];

/**
 * How far a box reaches past what it bounds: more than a point's tolerance
 * on a face's ring (`ringContains`), so a point a face holds is always in
 * its box, and a stretch that meets a stack always meets its box.
 */
const BOX_PAD = 1e-4;

function boxOf(points: readonly (readonly [number, number])[]): Box {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return [minX - BOX_PAD, minY - BOX_PAD, maxX + BOX_PAD, maxY + BOX_PAD];
}

const inBox = ([minX, minY, maxX, maxY]: Box, x: number, y: number) =>
  x >= minX && x <= maxX && y >= minY && y <= maxY;

/**
 * A state with its faces boxed on the sheet and its stacks in the scene, so
 * a point or a stretch is tested only against those it can touch: a
 * collapse reads every crease of a pattern against a sheet precreased into
 * as many faces. Finds what the unboxed tests find, in the same order.
 */
interface BoxedState {
  scene: FoldScene;
  frame: FoldStateFrame;
  faces: Box[];
  stacks: { box: Box; edges: Ends[] }[];
}

function boxedState(scene: FoldScene): BoxedState {
  const frame = foldStateFrame(scene);
  return {
    scene,
    frame,
    faces: frame.faces.map((face) => boxOf(face.sheet)),
    stacks: scene.subfaces.map(({ polygon }) => ({
      box: boxOf(polygon.map(({ x, y }) => [x, y] as const)),
      edges: polygon.map((from, index) => ({ from, to: polygon[(index + 1) % polygon.length]! })),
    })),
  };
}

/** The face holding a sheet point in a state's frame, or −1 off the paper, found through the boxes. */
function boxedFaceOf(state: BoxedState, sheet: SheetPoint): number {
  return state.frame.faces.findIndex(
    (face, index) =>
      inBox(state.faces[index]!, sheet[0], sheet[1]) && ringContains(face.sheet, sheet)
  );
}

/** Whether the segment a–b of the sheet covers c–d: c and d both on it. */
function covers(a: Point, b: Point, c: Point, d: Point): boolean {
  const length = distance(a, b);
  if (!(length > EPSILON)) return false;
  const on = (p: Point) => {
    const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (length * length);
    const off = Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / length;
    return off < 1e-6 && t > -1e-6 && t < 1 + 1e-6;
  };
  return on(c) && on(d);
}

/** A stretch of a crease the viewer sees, where the state puts it, and which side of its paper they see it on. */
interface SeenStretch extends Ends {
  frontUp: boolean;
}

/**
 * What the viewer sees of `segment`, a segment of the sheet no fold of the
 * state crosses, in order along it: split where it crosses the edge of a
 * stack of layers, each stretch seen where its paper is on top beside the
 * stretch's middle, on either side of it — a crease lies where two faces
 * meet, or across a flat crease's two. So a crease a layer covers only part
 * of — a swivel's on the layer behind, past where the layer in front ends —
 * is behind only there, and one along the paper's folded edge is seen on the
 * layer in front.
 */
function seenStretches(state: BoxedState, segment: Ends): SeenStretch[] {
  const { scene } = state;
  const length = distance(segment.from, segment.to);
  if (!(length > EPSILON)) return [];
  const middle = between(segment.from, segment.to, 0.5);
  const holding = boxedFaceOf(state, [middle.x, middle.y]);
  const transform = holding < 0 ? undefined : scene.face_transforms[holding];
  if (!transform) return [];
  const placed: Ends = {
    from: applyIsometry(transform, segment.from),
    to: applyIsometry(transform, segment.to),
  };
  const span = boxOf([
    [placed.from.x, placed.from.y],
    [placed.to.x, placed.to.y],
  ]);
  const edges = state.stacks
    .filter(
      ({ box }) => box[0] <= span[2] && span[0] <= box[2] && box[1] <= span[3] && span[1] <= box[3]
    )
    .flatMap((stack) => stack.edges);
  const normal = {
    x: -(segment.to.y - segment.from.y) / length,
    y: (segment.to.x - segment.from.x) / length,
  };
  const step = Math.min(1e-4, length / 8);
  /** Whether the paper on top beside the point `t` along it has its front up; null where that is another layer. */
  const seenAt = (t: number): boolean | null => {
    const on = between(segment.from, segment.to, t);
    for (const side of [step, -step]) {
      const sheet: SheetPoint = [on.x + normal.x * side, on.y + normal.y * side];
      const face = boxedFaceOf(state, sheet);
      const own = face < 0 ? undefined : scene.face_transforms[face];
      if (!own) continue;
      const at = applyIsometry(own, { x: sheet[0], y: sheet[1] });
      const cell = scene.subfaces.find(
        (each, index) =>
          inBox(state.stacks[index]!.box, at.x, at.y) && insideConvex(each.polygon, at, 1e-12)
      );
      if (cell?.faces_top_to_bottom[0] === face) return scene.faces[face]!.front_up;
    }
    return null;
  };
  const stretches: { start: number; end: number; frontUp: boolean | null }[] = [];
  for (const [start, end] of stretchesBetween(placed, edges)) {
    // A stretch shorter than a feature is where two cuts are one.
    if ((end - start) * length < 1e-6) continue;
    const frontUp = seenAt((start + end) / 2);
    const last = stretches.at(-1);
    if (last && last.frontUp === frontUp) last.end = end;
    else stretches.push({ start: last ? last.end : start, end, frontUp });
  }
  return stretches.flatMap(({ start, end, frontUp }) =>
    frontUp === null ? [] : [{ ...cutOf(placed, [start, end]), frontUp }]
  );
}

/**
 * The seen stretches as lines to draw: those that lie end to end on one line
 * in one letter joined into one, and one along another drawn once.
 */
function joinedSpans(spans: readonly FoldLineSpan[]): FoldLineSpan[] {
  const lines: FoldLineSpan[] = [];
  for (const span of spans) {
    if (lines.some((had) => covers(had.from, had.to, span.from, span.to))) continue;
    const joined = lines.findIndex(
      (had) => had.direction === span.direction && endToEnd(had, span)
    );
    if (joined < 0) {
      lines.push({ ...span });
      continue;
    }
    lines[joined] = joinedLine(lines[joined]!, span);
  }
  return lines;
}

/** Whether two spans lie on one line and share an end. */
function endToEnd(a: FoldLineSpan, b: FoldLineSpan): boolean {
  const line = lineThrough(a.from, a.to);
  if (!line || Math.abs(sideOf(line, b.from)) > 1e-6 || Math.abs(sideOf(line, b.to)) > 1e-6)
    return false;
  return [a.from, a.to].some((p) => [b.from, b.to].some((q) => distance(p, q) < 1e-6));
}

/** Two spans end to end on one line, as one: from the end of one the other does not share, to the other's. */
function joinedLine(a: FoldLineSpan, b: FoldLineSpan): FoldLineSpan {
  const ends = [a.from, a.to, b.from, b.to];
  let [from, to] = [a.from, a.to];
  let longest = -1;
  for (const p of ends) {
    for (const q of ends) {
      const d = distance(p, q);
      if (d > longest) [longest, from, to] = [d, p, q];
    }
  }
  return { ...a, from, to };
}
