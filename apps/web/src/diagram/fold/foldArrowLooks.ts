/**
 * How a Fold step's fold arrows are drawn, as published diagrams draw them,
 * once every action of the step has laid its marks on the one picture
 * (`foldStepPicture.ts`): which valley arrows are hooked, the side each loops
 * or bows to, which mountain arrows hook round the paper's free edge, and
 * where a rabbit ear's heads stop. One pass over the whole step, because a
 * side is chosen against every other mark the step draws.
 *
 * 1. **Hook or not** ({@link mayHook}). A valley arrow loops only from a tip
 *    folded straight across (owner, 2026-12-20): as the viewer sees it, its
 *    tail (`tail`) is at the corner of the paper that moves that travels
 *    farthest, and that corner is a tip — at most 100° on that paper's
 *    outline (`flap`), the picture drawing no paper just beyond it — the
 *    arrow runs within 10° of the middle of the tip's angle, so the fold
 *    takes the tip straight across rather than along one of its edges, and
 *    the paper that moves is less than 45% of the paper the picture draws
 *    (`paperArea`), so no fold in half loops. Nor is it hooked where its tail
 *    is behind a flap, it is shorter than 5 mm, a circle sits on its tail, or
 *    diagrams draw it as a plain arc (`plain`): a bare sheet's fold in half or
 *    along a diagonal, a squash, or one of several flaps whose arrows fan out
 *    from the tip they share.
 *    Every other valley arrow is a plain arc, whose ends are set in so both
 *    can be seen ({@link setInEnds}): its tail 3 mm into the paper, along the
 *    middle of its corner or square in from its edge (`inward`), and its
 *    head, where it lands on a corner or an edge of the paper the picture
 *    draws, stopped 3 mm short of it along the arrow — each at most a fifth
 *    of the arrow, and neither on a circled point, which the arrow joins, nor
 *    a tuck's head, which goes in its pocket. No end of a plain arc touches an
 *    edge (owner, round 6): once every other rule has placed the arc, its tail
 *    goes on in the same way, in steps of 0.1 mm, inside the paper that moves
 *    and to a quarter of the arrow at most, until it is 1.5 mm clear of every
 *    edge and corner of the paper as the viewer sees it — its outline, and the
 *    edges of layers lying over other paper — as far as a head keeps
 *    (rule 11); where the paper that moves is too narrow for that, as clear as
 *    it gets there. An edge that runs along its way in, within 10°, is not one
 *    it keeps clear of. Then, where it lies within 1.5 mm of a crease or a
 *    fold line, it is moved off it (owner, round 6b): to the nearest spot
 *    1.5 mm clear of every line and of the outline, in steps of 0.1 mm up to
 *    3 mm, on along its way in — to a quarter of the arrow at most — or
 *    sideways, square to it, toward the side the arc bows to first; on the
 *    paper that moves and across no line. Failing that, to the nearest spot
 *    0.75 mm clear; failing both, it stays. A tail inside a face, which has no
 *    way in, moves sideways only. Its head stays where the rules placed it. No
 *    set-in leaves an arrow out (owner, round 6b): one these ends leave too
 *    short to draw (`foldStepPicture.ts`) is laid again with each set in, and
 *    its tail taken on in and off the lines, only as deep as keeps it 4.22 mm
 *    long ({@link SHORTEST_ARROW_PATH}, `keptDrawn`), its tail as far in as
 *    that allows, and not at all where it is shorter as it stands — but not a
 *    fold's that is small where the engine grips it (rule 8). A loop keeps its
 *    tail on the tip. A fold-and-unfold arrow is laid by these rules as a
 *    valley arrow is: it loops only from a tip folded straight across — a
 *    small round cap
 *    over the tip, then on beside the flap to where it lands, so its return
 *    comes back up beside it — and is otherwise a plain arc, its ends set in.
 *    A mountain arc from the corner that travels farthest has its ends set in
 *    too, unless diagrams draw it plain.
 * 2. **Side** ({@link sideScore}): each side scored, its terms compared in
 *    order — a hook's loop off the paper, outside the paper that moves, and a
 *    corner's beyond the corner, never over that paper; a mountain tip loop
 *    behind no paper at all, where one way round goes behind none; clear
 *    of the step's other marks and of the step number's and the caption's
 *    room; for a precrease of a segment of its line, the side whose arrow
 *    crosses the line within that segment (owner, round 6); an arc's bow over
 *    the paper; for an arrow running sideways, the side that bows down; the
 *    side it was laid with.
 * 3. **Turns and mirrored pairs** ({@link turnGroups}): three or more arrows
 *    of one kind that are one arrow turned about a point by equal steps —
 *    four corners folded to the middle, three or six round a centre — take
 *    one side, each bowing or looping the same way about its own travel, so
 *    the picture keeps the turn: a pinwheel. Two arrows of one kind whose ends
 *    mirror each other across one line, and are not of one turn, take
 *    mirrored sides — opposite signs of bend; a pair of opposite corners, a
 *    half turn and a mirror at once, is such a pair. A turn, and the arrows
 *    pairs join to it or to each other, are scored together; the mirror is
 *    broken only where it would make the two cross and another choice does
 *    not, a turn never. A turn of folds whose arrows the engine's grips do not
 *    all turn is completed before the arrows come here (`foldStepPicture.ts`,
 *    `completedTurns`), where every copy is true to its own fold: one arrow
 *    short — three or more folds one fold turned, every arrow but one turned
 *    with them — that one is drawn as its neighbour's turned; split evenly —
 *    four folds one fold turned whose arrows are two mirrored pairs — the pair
 *    the step's first fold is not in is drawn as that fold's arrow turned, so
 *    the four read as one pinwheel.
 * 4. **Mountain edge hooks** ({@link edgeHookEnds}): a mountain arrow with a
 *    free edge (`edge`) is laid as a U round it, centred where the walk out
 *    from the fold line leaves the paper, 4 mm wide, its tail 1 mm and its tip
 *    0.7 mm inside the edge, running toward the edge's longer stretch, its tip
 *    behind the paper it goes under and hidden there on a front view — tucked
 *    only under the paper the flap goes behind, never paper beside its head
 *    that the flap is folded in front of (`under`). Not one between circled
 *    points: it is what joins them. Its middle — from its
 *    tail to its far turn — runs within 25° of the way the fold moves the
 *    paper, square to the fold line ({@link placedEdgeHook}): where it would
 *    not, it runs the other way along the edge if that is within it, and
 *    otherwise is turned toward the fold's way, its ends still inside the
 *    paper and its far turn past the edge. A mountain arrow of a tip the fold
 *    lands behind the paper that stays still, or on that paper's outline as
 *    folding in half lands it — within 1 mm of it (`across`,
 *    `foldStepPicture.ts`) — is laid as the same U standing on the tip
 *    ({@link tipHookEnds}), however far the tip goes (owner, round 3): its
 *    tail on one edge beside the tip and its tip just under the other, its
 *    chord square to the walk out to the tip, so its middle runs square to
 *    the fold line; at its print depth, where its arch rises above the tip as
 *    far as its ends lie apart (owner, 2026-12-20) — a right-angled tip's
 *    about 2.8 mm deep, its ends about 4.6 mm apart — its far turn at least
 *    3 mm past the tip; on the side it was laid with. It keeps the tip
 *    (`standsOn`), so every drawing slides its ends to that depth at the size
 *    it prints, as tall a U for as wide a stance on any page; where the tip's
 *    edges do not run straight as deep as the smallest print needs, it keeps
 *    none and is laid as before, as deep as sets its ends 4 mm apart and no
 *    deeper than the edges run. A tip too narrow for a U 2 mm wide — under
 *    about 35° — keeps its loop (rule 5).
 *    Where the walk out from the middle of the fold finds no tip — it leaves
 *    the paper across an edge, or at a corner wider or hidden — the U stands
 *    on the corner of the paper that moves that travels farthest instead,
 *    where the side sees it and it is the far end of that paper, its foot on
 *    the fold line within the fold's stretch and short of its ends
 *    (`farthest`, `across`, `foldStepMarkPlan.ts`): the longest way the paper
 *    travels, its middle square to the fold line (owner, 2026-12-20). Only as
 *    that U, or as a loop over it that goes behind no paper: where its foot
 *    is past an end of the fold or on one, or no U stands on it either way
 *    round ({@link standsOnTip}), the arrow loops over it only where the
 *    corner lands more than 1 mm clear of the paper that stays still and one
 *    way round keeps all of the loop off the paper ({@link tipLoopInSight},
 *    rule 5). A corner that lands on that paper or on its outline, as folding
 *    in half lands one, keeps the U round the edge (`foldStepPicture.ts`). A
 *    long straight edge folded behind, as far all along it, keeps its edge
 *    hook.
 * 5. **Mountain tip loops** ({@link tipLoopCubics}): a mountain arrow from a
 *    tip the walk out from the middle of the fold finds to where the fold
 *    lands it (`tip`), where it lands more than 1 mm clear of the paper that
 *    stays still, where a reader sees it land (rule 4), or on a tip no U
 *    fits, loops over the tip, off the paper,
 *    and runs back across it to the head: dotted where it runs behind the
 *    paper that stays still, solid past it (`tipLoopHiddenStretches`). So
 *    does one from the corner that travels farthest where no U stands on it
 *    and one way round keeps it off the paper (rule 4). Its side scored as a
 *    valley hook's is: its curl off the paper; then the way round that goes
 *    behind no paper at all, so that none of it is dotted, where one way does
 *    and the other does not (owner, 2026-12-20) — turned off the paper that
 *    stays still rather than across it; then its body over the paper.
 *    A tip that lands less than 15 mm from where it was is drawn as a plain
 *    mountain arc instead (owner, round 6), from the tip to where it lands:
 *    its tail set in along the middle of the tip (rule 1), bowed 0.134 on the
 *    side its loop is laid on among the step's other arrows, and kept there;
 *    dotted where it runs behind paper as any mountain arc. Not a tuck's: it
 *    keeps its loop however near its tip lands (rule 7).
 * 6. **Heads that meet**: two arrows whose heads land on one point — a rabbit
 *    ear's pair, a mirrored pair — each stop 0.6 mm short of it.
 * 7. **Tucks** ({@link laidMark}): a tuck's arrow (`pocket`, a valley or
 *    mountain fold that lands its flap against paper that stays still) is
 *    solid until it passes under the edge of the paper the flap is tucked
 *    under, and dotted from there to its head: dotted wherever it is drawn
 *    over its pocket, where once the fold lands paper that stays still lies
 *    over the flap — the flap's own layers never count — and, where its head
 *    lands in the pocket or within 1 mm of its rim, over the last 6 mm of its
 *    way, at most half of it, so its head goes in even where it lands on the
 *    pocket's edge (`tuckHiddenStretches`, measured as the drawing draws it;
 *    two dotted stretches nearer than 1.5 mm are drawn as one). A head that
 *    lands off its pocket has no such run, which would dot paper nothing lies
 *    over. Its tip is behind.
 *    A tuck's arrow ends in its pocket: a plain fold's whose head, from the
 *    corner that travels farthest or the engine's grip, would land more than
 *    1 mm outside it runs instead from the flap's paper that goes in — the
 *    corner of it that travels farthest, and failing one a point on its edge,
 *    so the tail rules above still hold — to where the fold lands it, the
 *    last 2 mm of its straight way inside the pocket, not along its rim
 *    (`foldStepPicture.ts`, `foldTuckTail.ts`). Where none of the flap as
 *    drawn goes in, the arrow stays. Only where that arrow keeps most of the
 *    length of the fold's own, more than half: where only a sliver of the flap
 *    goes in, the flap mostly swinging elsewhere, the arrow from it would be a
 *    stub, and the fold's own arrow stays instead, drawn as any fold's —
 *    solid, with no pocket to dot. A tuck whose flap lands on top, nothing
 *    over it, has no pocket and is drawn as any fold. A mountain tuck laid as
 *    an edge hook or a tip loop keeps that look, which already goes behind the
 *    paper (rules 4 and 5).
 * 8. **Reverse folds** ({@link sweepOn}): a reverse fold's arrow, inside or
 *    outside, runs from the tip that moves to where the fold lands it, bowed
 *    to the side where fewest of its points lie over the paper — round the
 *    outside — its ends set in as a plain arc's are (rule 1). Its bend is the
 *    least from an arc's own 0.134 up to 0.25, in steps of 0.01, that clears
 *    the model: none of its points over the paper or within 1 mm of its
 *    outline, but within 1.5 mm of an end and as much farther as that end was
 *    set in — its tail as set in 3 mm, before it goes on in clear of the
 *    edges, last, as every plain arc's does (rule 1), so going on in never
 *    lowers the bend that clears the model nor moves its head. Where none
 *    does it keeps an arc's own bend and crosses the model;
 *    and where every point of that arc lies over the paper, either way, the
 *    fold draws no arrow: its line says the fold alone. Never hooked, nor slid
 *    off a line its ends lie near (rule 9), which would take it onto the
 *    model. An inside reverse fold's arrow is the valley arrow
 *    (`foldStepPicture.ts`). A fold small where the engine grips it — its own
 *    arrow there, as round 5 drew and measured it, under 4.22 mm — is not
 *    laid again to keep its arc drawn (rule 1): the arc from its tip is drawn
 *    only where it keeps 4.22 mm with its whole set-in, so round 5's
 *    small-arrow test still leaves it out (owner, round 4). So too a
 *    precrease's arrow, which round 5 also drew at the engine's grip and
 *    which runs from the corner that travels farthest now.
 * 9. **Arcs off the lines** ({@link offTheLines}): a plain arc, not a reverse
 *    fold's (rule 8) nor a fold-and-unfold arrow's, whose tail and head both
 *    lie within 1.5 mm of a crease or an edge the picture draws, or one of the
 *    step's own lines, its chord within 10° of it, is moved whole, square to
 *    that line, until both its ends are 1.5 mm clear of it, then 2, 2.5 and
 *    3 mm: each first toward the side it bows to, then the other way, bowing
 *    then to the side it moved to, away from the line (owner, round 6b). It
 *    takes the first move that is clean: its tail as rule 1 draws it and its
 *    head both 1.5 mm clear of every other line the page shows, and no stretch
 *    of the arc as drawn along one. Not counted: for its tail, the lines it
 *    starts from, which rule 1 keeps it off; for either end, a line the move
 *    leaves it as near as it was, which it slides along. Where none is clean,
 *    it takes the move whose ends lie farthest from the other lines, neither
 *    nearer one than 0.5 mm, with no stretch along one — of two as far, the
 *    nearer move. No move takes an end off its paper; where none is taken,
 *    the arc stays. A head a move leaves near a line is moved off it by
 *    rule 11.
 * 10. **Bows off the edges** ({@link bowedOffEdges}): a plain arc that runs
 *    along an edge of the paper as it is drawn, from its tail as rule 1 keeps
 *    it clear — within 1 mm of the edge and 10° of its way, for more than
 *    3 mm — has its bow raised, on its side, to the least of 0.144, 0.154, …
 *    0.244 and 0.25 (sagitta over chord, a reverse fold's steps and cap,
 *    rule 8) that runs along no edge and crosses the paper's outline no more
 *    often than its own bow does: a little more bend to clear the model,
 *    never far round it (owner, round 6b). Failing that it bows the other
 *    way, as much, where that runs along no edge and the rules that set its
 *    side allow it — it is in no turn (rule 3), not kept on its loop's side
 *    (rule 5) nor moved off a line (rule 9), it crosses no arc of its pair it
 *    did not, and it stays as clear of the step's other marks and as much
 *    over the paper (rule 2). Failing both it keeps its bow, over the edge:
 *    overlap is fine. A mirrored pair is bowed together, by the larger raise
 *    of the two, or turned over both at once.
 * 11. **Heads off the lines** ({@link clearedHeads}): every head's tip and
 *    barbs keep 1.5 mm clear of every edge, crease and fold line the picture
 *    draws but the fold line its arrow crosses and the creases along it. One
 *    nearer is moved, in steps of 0.25 mm and at most 2.5 mm, straight in
 *    from the line it is nearest, back along its arrow — up to 4 mm, a quarter
 *    of the arrow at most, for one that comes in from off the paper — or
 *    turned from straight in by 15° to 75°: by the least move that clears
 *    every line, failing that the least that clears the edges and fold lines
 *    alone. Never across a line (back along its arrow, never across a fold
 *    line), nor onto or off the paper; one nothing clears stays. A mirrored
 *    pair moves as mirror images. Not a U, a tuck's head, nor a head on a
 *    circled point.
 *
 * Pushes and pleat arrows are left as they are, and a lone mountain arrow with
 * no edge keeps its arc: they are only what a side keeps clear of. Every point
 * is in picture units, y down, and a millimetre is the canvas's
 * (`mmInPictureUnits`).
 *
 * Pure: no React, no store, no engine.
 */

import {
  ARROW_BEND,
  arrowApex,
  type PictureFrame,
  type PicturePoint,
} from '../annotate/annotationModel';
import { arrowPolyline } from '../annotate/annotationHit';
import {
  ANNOTATION_INK_MM,
  INK_UNITS,
  mmInPictureUnits,
  SMALLEST_PRINTED_PICTURE,
} from '../annotate/canvasInk';
import type { KnownDiagramAnnotation } from '../document/diagramDocument';
import {
  DIAGRAM_ARROWHEAD_INK,
  DIAGRAM_FISHTAIL_PUSH_INK,
  DIAGRAM_PLEAT_INK,
} from '../../lib/stepDiagram/diagramInk';
import { ARROWHEAD_ASPECT, ARROWHEAD_NOTCH } from '../../lib/stepDiagram/stepDiagramGeometry';
import {
  EDGE_HOOK_REACH_MM,
  edgeHookCubics,
  HOOK_PAST_THE_PAPER_MM,
  hookSideOf,
  tipLoopCubics,
  valleyHookCubic,
  type HookCubic,
  type HookSide,
} from '../../lib/stepDiagram/hookedArrowGeometry';
import { arcExtent, arcThroughPoints } from '../../lib/stepDiagram/stepDiagramGeometry';

/** One of the step's fold arrows: where its mark is, and what its look is decided by beyond the mark. */
export interface StepFoldArrow {
  /** Where its mark is among the step's marks. */
  index: number;
  /**
   * A plain arc whatever else holds: a bare sheet's fold in half or along a
   * diagonal (`bareSheetFold`), a squash's (`squash`), or one of several
   * flaps' that fan out from the corner they share that travels farthest,
   * its tail buried in paper (`foldStepPicture.ts`).
   */
  plain?: true;
  /**
   * A reverse fold's arrow (rule 8): from the tip that moves to where the
   * fold lands it, bowed to the side where fewest of its points lie over the
   * paper, its ends set in, and bent a little more where that clears the
   * model ({@link sweepOn}); where all of them lie over the paper and no bend
   * clears it, the fold draws no arrow. Never hooked.
   */
  sweep?: true;
  /** A mountain arrow's free edge, as the picture shows it: the edge it hooks round. Without one it stays an arc. */
  edge?: PictureEdge;
  /** Where its tail lies on the paper that moves (rule 1); unsaid, inside a face, where no loop starts. */
  tail?: ArrowTail;
  /**
   * A mountain arrow from a tip of the paper that moves to where the fold
   * lands it (`FoldFreeEdge.tip`): drawn as a loop over the tip (rule 5).
   */
  tip?: true;
  /**
   * Beside `tip`, where the fold lands the tip behind the paper that stays
   * still or on its outline (`FoldFreeEdge.across`, `FoldFreeEdge.landsOff`),
   * the tip as the picture shows it: the U stands on it (rule 4) where it
   * fits, and otherwise the loop is drawn.
   */
  across?: PictureTip;
  /**
   * For a mountain arrow with a free edge, what a U round it may tuck its head
   * under (rule 4), as the picture shows it (`FoldFreeEdge.under`): the paper
   * that moves, and paper that stays still only where it really lies over the
   * flap. Kept on the U as its `pocket`, which the painter reads for a U in
   * place of whatever paper lies at its head.
   */
  under?: readonly (readonly PicturePoint[])[];
  /**
   * Its ends set in, and its tail taken on in clear of the edges, only as
   * deep as leaves it drawn {@link SHORTEST_ARROW_PATH} long (rule 1): an
   * arrow the whole set-in left too short to draw, laid again so that no
   * set-in leaves it out (`foldStepPicture.ts`).
   */
  keptDrawn?: true;
  /**
   * For a fold-and-unfold arrow of a precrease that creases a segment of its
   * line (`foldStepMarkPlan.ts`, `creasesSegment`): that segment, which it is
   * laid to cross within where one side does (rule 2).
   */
  creased?: readonly [PicturePoint, PicturePoint];
}

/** A line the picture draws, in picture units, and whether it is an edge of the paper rather than a crease. */
export interface PictureLine {
  a: PicturePoint;
  b: PicturePoint;
  edge: boolean;
}

/** A tip of the paper that moves, as the picture shows it: what the U standing across it is placed by. */
export interface PictureTip {
  /** The tip. */
  at: PicturePoint;
  /** The way out from the fold line through the tip, a unit vector: square to the fold line, the way the fold moves the paper. */
  walk: PicturePoint;
  /** The two edges of the paper that meet at the tip, each from the tip to where it stops running straight. */
  sides: readonly [PicturePoint, PicturePoint];
}

/**
 * Where an arrow's tail lies on the paper that moves, as the picture shows
 * it: at the corner of that paper that travels farthest, `flap` that paper —
 * each stack's polygon — which a loop round the corner keeps off, and whose
 * angle there says whether the corner is a tip (rule 1); or on an edge of it
 * as drawn, `inward` the way square in from that edge into its paper, a unit
 * vector, where a plain arc's tail is set in to.
 */
export type ArrowTail =
  | { on: 'corner'; flap: readonly (readonly PicturePoint[])[] }
  | { on: 'edge'; inward?: PicturePoint };

/** A free edge of the paper that moves, as the picture shows it. */
export interface PictureEdge {
  /** Where the walk out from the fold line leaves the paper that moves: where the hook is centred. */
  at: PicturePoint;
  /** A unit vector along the edge. */
  along: PicturePoint;
  /** The unit normal across the edge, out of the paper that moves. */
  out: PicturePoint;
  /** How far the edge runs from `at`, back against `along` (≤ 0) and on along it (≥ 0). */
  reach: readonly [number, number];
  /**
   * The way the walk went out from the fold line, a unit vector: square to
   * the fold line, the way the fold moves the paper. Unsaid, a U is laid by
   * its edge alone.
   */
  walk?: PicturePoint;
}

/** The picture a step's arrows are drawn on. */
export interface StepArrowPicture {
  frame: PictureFrame;
  /** Whether a point lies on the paper the picture draws. */
  onPaper: (point: PicturePoint) => boolean;
  /** Whether it shows the paper's front: only there is an edge hook's tip marked behind the paper it goes under. */
  front: boolean;
  /**
   * How much paper the picture draws, in picture units squared: what the
   * share of the paper a fold moves is measured against (rule 1).
   */
  paperArea: number;
  /**
   * The pieces of line the page shows — what faces painted over them leave —
   * which heads keep clear of and plain arcs bow off (rules 10 and 11).
   */
  lines?: readonly PictureLine[];
  /**
   * The creases and edges the picture draws, each a straight piece whole,
   * which a plain arc is moved off where it would run along one (rule 9).
   */
  drawnLines?: readonly (readonly [PicturePoint, PicturePoint])[];
}

/** A curve as points along it, tail first. */
type Polyline = readonly PicturePoint[];

/** What a fold arrow's side keeps clear of: a curve, or a glyph's line, and how near another stroke may come to it. */
export interface StepObstacle {
  points: Polyline;
  reach: number;
  /** Its ends: where another arrow may meet it, as two heads landing on one point do. */
  ends: readonly PicturePoint[];
}

/** A side of an arrow's travel: +1 its left as the page shows it, the way a positive bend bows; −1 its right. */
type Side = HookSide;

const SIDES: readonly Side[] = [1, -1];

const mm = mmInPictureUnits;

/** The arrows the pass lays; a fold-and-unfold arrow as a valley arrow is (rule 1). */
const LAID_KINDS: ReadonlySet<KnownDiagramAnnotation['kind']> = new Set([
  'valley-arrow',
  'mountain-arrow',
  'fold-unfold-arrow',
]);

/** Shorter than this, a valley arrow is a plain arc: a hook's loop would be most of it (rule 1). */
const SHORTEST_HOOK = mm(5);
/** A circle this near an arrow's end sits on it (rule 1). */
const ON_THE_TAIL = mm(1);
/** The widest a corner of the paper that moves is, to be a tip a valley arrow loops from (rule 1): a right angle, and a little. */
const WIDEST_TIP = (100 * Math.PI) / 180;
/** The farthest a looped arrow runs from the middle of its tip's angle (rule 1): 10°, straight across the tip. */
const OFF_THE_MIDDLE = (10 * Math.PI) / 180;
/**
 * A fold that moves this share of the paper the picture draws, or more,
 * folds the model in half: its arrow is plain (rule 1), and a symmetric one
 * circles one pair (`foldMirrorPair.ts`).
 */
export const FOLDED_IN_HALF = 0.45;
/** How far out from a tip the picture draws no paper, for open page round it (rule 1). */
const OPEN_PAGE = mm(1);
/** How far round from either edge of a tip open page is read: a hair of a lower layer along an edge is no paper beyond it. */
const OPEN_PAGE_MARGIN = (15 * Math.PI) / 180;
/** How many points beyond a tip are read for open page, and the share of them off the paper, at least. */
const OPEN_PAGE_READS = { count: 12, off: 0.75 } as const;
/** A corner of a stack this near an arrow's tail is at it: the same point, placed by the same picture. */
const AT_THE_TAIL = 1e-6;
/**
 * How far a plain arc's ends are set in from a corner or an edge (rule 1): far enough that the corner reads at
 * print size, and within the range published diagrams set them in, which runs from about 2 mm to about 10.
 */
const SET_IN = mm(3);
/** The most of a plain arc either end is set in by: a fifth of it, so a short one keeps its length. */
const MOST_SET_IN = 0.2;
/**
 * How far a plain arc's tail keeps from every edge and corner of the paper as the viewer sees it, so it does not
 * read as touching one (rule 1): as far as a head keeps off the picture's lines (rule 11).
 */
const TAIL_CLEARANCE = mm(1.5);
/** The most a tail is set in to keep that clear: a quarter of its arrow, so a short one still reads as one. */
const MOST_TAIL_SET_IN = 0.25;
/** The steps a tail goes on in by, past its set-in, until it is clear; and the steps it is moved off a line by. */
const TAIL_STEP = mm(0.1);
/** How many rings round a tail, out to {@link TAIL_CLEARANCE}, are read for how far the paper goes on round it. */
const CLEARANCE_RINGS = 6;
/** The farthest a tail is moved off a crease or a fold line it lies near (rule 1), along its way in or sideways. */
const MOST_TAIL_MOVE = mm(3);
/** Where no spot that near is {@link TAIL_CLEARANCE} clear of every line, how clear the one it is moved to is at least. */
const LEAST_TAIL_CLEARANCE = mm(0.75);
/**
 * How long, in picture units, a fold arrow's whole path must be as drawn for
 * it to be drawn at all: 1.5 of its head, which prints 2.81 mm long at any
 * size (`DIAGRAM_ARROWHEAD_INK`, `constantHead`) — 4.22 mm — both at the
 * 50 mm frame the canvas and a step file draw the picture at. One shorter as
 * laid is left out (`foldStepPicture.ts`); one its whole set-in left shorter
 * is laid again, its ends set in no deeper than keeps it this long (rule 1,
 * `StepFoldArrow.keptDrawn`).
 */
export const SHORTEST_ARROW_PATH = mm(1.5 * DIAGRAM_ARROWHEAD_INK.length * ANNOTATION_INK_MM);
/** How many times the depth an arrow's ends may be set in to is halved in finding it ({@link deepestDrawn}). */
const DEPTH_HALVINGS = 20;
/**
 * A tip loop whose tip lands nearer than this is drawn as a plain arc instead (rule 5): a loop of its fixed curl
 * over so short a way reads as a knot, not as the tip going behind. Not a tuck's, whose loop is what takes the tip
 * into its pocket (rule 7).
 */
const SHORTEST_TIP_LOOP = mm(15);
/** How near the paper a head lands to land on it: a tenth of a millimetre, so a corner it lands on exactly counts. */
const ON_THE_PAPER = mm(0.1);
/** How near the paper's edge a head lands to land on its outline: half a millimetre, about where its point would touch the edge's line. */
const ON_THE_OUTLINE = mm(0.5);
/** How many points round a head are read for where the paper the picture draws ends. */
const OUTLINE_READS = 16;
/** How near another arrow's stroke a curve may come: more than half a head's width, so its head is kept clear too. */
const STROKE_CLEARANCE = mm(1);
/** How far a push's glyph reaches either side of its line: its head's half-width. */
const PUSH_HALF_WIDTH = DIAGRAM_FISHTAIL_PUSH_INK.headHalf * INK_UNITS;
/** How far a pleat arrow's Zs step either side of its line. */
const PLEAT_HALF_WIDTH = DIAGRAM_PLEAT_INK.step * INK_UNITS;
/** Two ends nearer than this are one: two heads landing on one point, say. */
const SAME_END = mm(1);
/** About an end two marks share they meet as they must: a head's length and a little, left out of the test. */
const AT_A_SHARED_END = mm(3);
/** How far past the frame a curve may reach before it is where the step number or the caption is set. */
const PAST_THE_FRAME = mm(1);
/** The step number's corner: this share of the frame's top edge from its left, and of its left edge from its top. */
const NUMBER_CORNER = 1 / 3;
/** Within 30° of horizontal, an arrow runs sideways (rule 2): the tangent of that. */
const SIDEWAYS = Math.tan(Math.PI / 6);
/** Two arrows whose ends mirror to within this, 1% of the picture, are a mirrored pair (rule 3). */
const MIRRORED = 0.01;
/** Two arrows whose ends one turn lays on each other's to within this, as near as a mirrored pair's, are one arrow turned (rule 3). */
export const TURNED = MIRRORED;
/** A turn by less than this, 20°, is none: arrows side by side, moved along rather than turned. */
const LEAST_TURN = Math.PI / 9;
/** How many arrows turned by equal steps make a turn (rule 3): two are a pair at most. */
export const FEWEST_TURNED = 3;
/** A mountain fold's edge hook: its width along the edge, and how far inside the edge its tail and its tip are. */
const EDGE_HOOK = { width: mm(4), tail: mm(1), tip: mm(0.7) } as const;
/** The most an edge hook's middle, tail to far turn, leans from the way the fold moves the paper (rule 4): 25°. */
const MOST_LEAN = (25 * Math.PI) / 180;
/**
 * How far past its edge a turned edge hook's far turn reaches, at least,
 * square to the edge, and a U standing on a tip's past the tip (rule 4).
 */
const TURNED_PAST_THE_EDGE = mm(HOOK_PAST_THE_PAPER_MM);
/**
 * A U standing on a tip (rule 4): how far inside its edge each end is,
 * square to the edge — its tail on its edge beside the tip, and its tip just
 * under the other edge, as an edge hook's tip is, for its head to go under.
 */
const TIP_HOOK = { tail: 0, tip: EDGE_HOOK.tip } as const;
/** The narrowest a U standing on a tip is, from its tail to its tip: half an edge hook's width (rule 4). */
const NARROWEST_TIP_HOOK = EDGE_HOOK.width / 2;
/** Two heads landing nearer than this each stop {@link STOP_SHORT} short (rule 6). */
const HEADS_MEET = mm(1);
const STOP_SHORT = mm(0.6);
/**
 * A group of arrows taking up to this many sides — a turn's arrows one side
 * between them — is tried every way; a larger one only its two mirrored ways.
 */
const TRIED_EVERY_WAY = 6;
/** Rounds of choosing each group's sides against the others' latest: enough for a step's few arrows to settle. */
const ROUNDS = 4;
/** An arc whose two ends lie this near a line it runs along lies on it (rule 9): 1.5 mm. */
const ON_A_LINE = mm(1.5);
/** How far off that line both its ends are moved (rule 9), tried in turn, each both ways: 1.5 mm, then 2, 2.5 and 3. */
const OFF_A_LINE = [1.5, 2, 2.5, 3].map((each) => mm(each));
/** How clear of every other line both its ends are, moved, for the move to be clean (rule 9): as a head is kept. */
const CLEAR_OF_A_LINE = mm(1.5);
/** Where no move is clean, how clear of every other line both its ends are at least, for one to be made (rule 9). */
const LEAST_CLEAR_OF_A_LINE = mm(0.5);
/** A move that leaves an end as near a line as it was, to within this, slides it along that line (rule 9). */
const AS_NEAR_AS_IT_WAS = mm(0.1);
/** The most an arc's chord turns from a line it runs along (rule 9): 10°. */
const ALONG_A_LINE = (10 * Math.PI) / 180;
/** Two pieces this near one straight line, and as near parallel, are pieces of one line: a crease the mesh cut. */
const ONE_LINE = mm(0.1);

const distance = (a: PicturePoint, b: PicturePoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const dot = (a: PicturePoint, b: PicturePoint) => a[0] * b[0] + a[1] * b[1];

/** The unit normal to the left of `v` as the page shows it (y down); null for no direction. */
function leftOf(v: PicturePoint): PicturePoint | null {
  const length = Math.hypot(v[0], v[1]);
  return length > 0 ? [v[1] / length, -v[0] / length] : null;
}

const clamped = (cosine: number) => Math.min(1, Math.max(-1, cosine));

/**
 * Rule 1: whether a valley arrow is hooked. Only when its tail is at the
 * corner of the paper that moves that travels farthest (`tail`), and that
 * corner is a tip the fold takes straight across ({@link fromATip}). Not when
 * it must stay a plain arc (`plain`), its tail is behind a flap, it is shorter
 * than 5 mm, or a circle sits on its tail — a loop round a circled point
 * would hide the point it names.
 */
export function mayHook(
  mark: KnownDiagramAnnotation,
  arrow: Pick<StepFoldArrow, 'plain' | 'tail'>,
  circles: readonly PicturePoint[],
  picture: Pick<StepArrowPicture, 'onPaper' | 'paperArea'>
): boolean {
  const { tail } = arrow;
  if (arrow.plain || tail?.on !== 'corner') return false;
  if ((mark.behind?.from ?? 0) > 0) return false;
  if (distance(mark.from, mark.to) < SHORTEST_HOOK) return false;
  if (circles.some((circle) => distance(circle, mark.from) <= ON_THE_TAIL)) return false;
  return fromATip(mark, tail.flap, picture);
}

/** A corner of the paper that moves, as the picture shows it (rule 1). */
export interface PaperCorner {
  /** The angle that paper makes there, in radians. */
  angle: number;
  /** The way into that paper along the middle of its angle, a unit vector. */
  middle: PicturePoint;
  /** The ways along its outermost two edges from the corner, unit vectors. */
  sides: readonly [PicturePoint, PicturePoint];
}

/**
 * The corner the paper that moves — its stacks `flap`, each a convex
 * polygon — makes at `at`: the angles there of the stacks that have a corner
 * there, added up, or the angle between the outermost two of their edges from
 * it where that is wider, as where two flaps only touch there; and the middle
 * of those two edges, into the paper — the other way from them where the
 * stacks add up to more than a straight angle. Null where no stack has a
 * corner there, or the paper runs straight through it, which has no middle.
 */
export function cornerOf(
  flap: readonly (readonly PicturePoint[])[],
  at: PicturePoint
): PaperCorner | null {
  const ways: PicturePoint[] = [];
  let summed = 0;
  for (const ring of flap) {
    const k = ring.findIndex((corner) => distance(corner, at) <= AT_THE_TAIL);
    if (k < 0) continue;
    // Along its sides from that corner, to its next corner apart from it each way.
    const away = (step: 1 | -1): PicturePoint | null => {
      for (let i = 1; i < ring.length; i += 1) {
        const next = ring[(k + step * i + ring.length) % ring.length]!;
        const length = distance(next, at);
        if (length > AT_THE_TAIL) return [(next[0] - at[0]) / length, (next[1] - at[1]) / length];
      }
      return null;
    };
    const [before, after] = [away(-1), away(1)];
    if (!before || !after) continue;
    summed += Math.acos(clamped(dot(before, after)));
    ways.push(before, after);
  }
  let sides: readonly [PicturePoint, PicturePoint] | null = null;
  let widest = -1;
  for (const [k, a] of ways.entries()) {
    for (const b of ways.slice(k + 1)) {
      const apart = Math.acos(clamped(dot(a, b)));
      if (apart > widest) [sides, widest] = [[a, b], apart];
    }
  }
  if (!sides) return null;
  const sum: PicturePoint = [sides[0][0] + sides[1][0], sides[0][1] + sides[1][1]];
  const length = Math.hypot(sum[0], sum[1]);
  if (!(length > 1e-9)) return null;
  // Round a corner wider than a straight angle, its middle is the other way from the two edges'.
  const way = summed > Math.PI ? -1 : 1;
  return {
    angle: Math.max(summed, widest),
    middle: [(way * sum[0]) / length, (way * sum[1]) / length],
    sides,
  };
}

/** How much paper a set of stacks covers: their polygons' areas added up, the stacks being apart. */
function areaOf(stacks: readonly (readonly PicturePoint[])[]): number {
  let area = 0;
  for (const ring of stacks) {
    let twice = 0;
    for (const [k, [x0, y0]] of ring.entries()) {
      const [x1, y1] = ring[(k + 1) % ring.length]!;
      twice += x0 * y1 - x1 * y0;
    }
    area += Math.abs(twice) / 2;
  }
  return area;
}

/**
 * Rule 1: whether an arrow from a corner of the paper that moves, its stacks
 * `flap`, is from a tip the fold takes straight across: a corner of at most
 * {@link WIDEST_TIP} with open page round it ({@link openPageRound}), the
 * arrow within {@link OFF_THE_MIDDLE} of the middle of its angle, and that
 * paper less than {@link FOLDED_IN_HALF} of the paper the picture draws.
 */
function fromATip(
  mark: KnownDiagramAnnotation,
  flap: readonly (readonly PicturePoint[])[],
  { onPaper, paperArea }: Pick<StepArrowPicture, 'onPaper' | 'paperArea'>
): boolean {
  const corner = cornerOf(flap, mark.from);
  if (!corner || corner.angle > WIDEST_TIP) return false;
  const chord = distance(mark.from, mark.to);
  const way: PicturePoint = [
    (mark.to[0] - mark.from[0]) / chord,
    (mark.to[1] - mark.from[1]) / chord,
  ];
  if (Math.acos(clamped(dot(way, corner.middle))) > OFF_THE_MIDDLE) return false;
  if (!(paperArea > 0) || areaOf(flap) >= FOLDED_IN_HALF * paperArea) return false;
  return openPageRound(mark.from, corner, onPaper);
}

/**
 * Whether the picture draws no paper just beyond a corner at `at`: of the
 * points {@link OPEN_PAGE} out from it, round the other way from its paper
 * between the lines of its two edges and kept {@link OPEN_PAGE_MARGIN} clear
 * of either, the share {@link OPEN_PAGE_READS} says off the paper at least —
 * so a hair of a lower layer showing along an edge is no paper beyond it.
 */
function openPageRound(
  at: PicturePoint,
  { sides: [a, b] }: PaperCorner,
  onPaper: (point: PicturePoint) => boolean
): boolean {
  // The paper turns from `a` to `b` by `inside`; the page beyond goes on from `b` the same way round, back to `a`.
  const inside = Math.atan2(a[0] * b[1] - a[1] * b[0], dot(a, b));
  const turn = Math.sign(inside) || 1;
  const open = 2 * Math.PI - Math.abs(inside) - 2 * OPEN_PAGE_MARGIN;
  if (!(open > 0)) return true;
  const start = Math.atan2(b[1], b[0]) + turn * OPEN_PAGE_MARGIN;
  const { count, off } = OPEN_PAGE_READS;
  let offPaper = 0;
  for (let k = 0; k < count; k += 1) {
    const angle = start + (turn * open * (k + 0.5)) / count;
    if (!onPaper([at[0] + OPEN_PAGE * Math.cos(angle), at[1] + OPEN_PAGE * Math.sin(angle)])) {
      offPaper += 1;
    }
  }
  return offPaper >= off * count;
}

/**
 * Whether a head at `at` lands on a corner or an edge of the paper the
 * picture draws: on that paper, to within {@link ON_THE_PAPER}, and the paper
 * ending within {@link ON_THE_OUTLINE} of it. A head that lands inside the
 * paper, nearer an edge than a set-in or not, lands where it points.
 */
function landsOnTheOutline(at: PicturePoint, onPaper: (point: PicturePoint) => boolean): boolean {
  const on = onPaper(at) || roundAbout(at, ON_THE_PAPER).some(onPaper);
  return on && !roundAbout(at, ON_THE_OUTLINE).every(onPaper);
}

/** {@link OUTLINE_READS} points round `at`, `reach` from it. */
function roundAbout(at: PicturePoint, reach: number): PicturePoint[] {
  return Array.from({ length: OUTLINE_READS }, (_, k) => {
    const angle = (2 * Math.PI * k) / OUTLINE_READS;
    return [at[0] + reach * Math.cos(angle), at[1] + reach * Math.sin(angle)];
  });
}

/**
 * Rule 1, a plain arc's ends set in so both can be seen: its tail, at a
 * corner of the paper that moves, {@link SET_IN} into that paper along the
 * middle of the corner's angle ({@link cornerOf}), and on an edge, as far
 * square in from it (`inward`); its head, where it lands on a corner or an
 * edge of the paper the picture draws ({@link landsOnTheOutline}), stopped as
 * far short of it along the arrow. Each by at most {@link MOST_SET_IN} of the
 * arrow; neither where a circle sits on it — the arrow joins the points the
 * step names — nor a tuck's head (`pocket`), which goes in its pocket. The
 * tail then goes on in the same way, inside the paper that moves, until it is
 * clear of every edge and corner of the paper as the viewer sees it — where
 * the paper `onPaper` draws ends, and the edges among `lines` — and off any
 * crease or fold line among them it lies near ({@link keptClear}). Where it
 * `keepsDrawn` — an arrow its whole set-in left too short to draw
 * (`StepFoldArrow.keptDrawn`) — neither the set-in nor a move of its tail
 * takes it under {@link SHORTEST_ARROW_PATH}: each stops as deep as leaves it
 * that long, so no set-in leaves an arrow out.
 */
export function setInEnds(
  mark: KnownDiagramAnnotation,
  tail: ArrowTail | undefined,
  circles: readonly PicturePoint[],
  onPaper: (point: PicturePoint) => boolean,
  lines: readonly PictureLine[] = [],
  keepsDrawn = false
): KnownDiagramAnnotation {
  const { set, way } = setInOnItsWay(mark, tail, circles, onPaper, keepsDrawn);
  if (!way) return set;
  const from = keptClear(set, way, onPaper, lines);
  return from === set.from ? set : { ...set, from };
}

/**
 * Rule 1, a plain arc's ends set in ({@link setInEnds}), and the way its tail
 * was set in by, along which it goes on to keep clear of the edges
 * ({@link keptClear}) — which {@link laidFoldArrows} does last, once every
 * other rule has placed the arc from its tail as set in here. Where it
 * `keepsDrawn`, no deeper than leaves it drawn {@link SHORTEST_ARROW_PATH}
 * long ({@link deepestDrawn}).
 */
function setInOnItsWay(
  mark: KnownDiagramAnnotation,
  tail: ArrowTail | undefined,
  circles: readonly PicturePoint[],
  onPaper: (point: PicturePoint) => boolean,
  keepsDrawn: boolean
): { set: KnownDiagramAnnotation; way: TailWay | null } {
  const by = Math.min(SET_IN, distance(mark.from, mark.to) * MOST_SET_IN);
  if (!(by > 0)) return { set: mark, way: null };
  const way = tailWay(mark, tail, circles, onPaper, keepsDrawn);
  // A tail inside the paper has a way off a line it lies on (rule 1), but none it is set in along.
  const setInAlong = way && way.by > 0 ? way : null;
  const stops =
    !circles.some((circle) => distance(circle, mark.to) <= ON_THE_TAIL) &&
    !mark.pocket &&
    landsOnTheOutline(mark.to, onPaper);
  if (!setInAlong && !stops) return { set: mark, way };
  // Both ends set in `depth`: the tail along its way in, the head stopped as far short of where it lands, along the
  // arrow from the tail — where the arrow is longer than that.
  const setInBy = (depth: number): KnownDiagramAnnotation => {
    const from = setInAlong ? wayIn(setInAlong, depth) : mark.from;
    const length = distance(from, mark.to);
    const to: PicturePoint =
      stops && length > depth
        ? [
            mark.to[0] - ((mark.to[0] - from[0]) / length) * depth,
            mark.to[1] - ((mark.to[1] - from[1]) / length) * depth,
          ]
        : mark.to;
    return { ...mark, from, to };
  };
  return { set: setInBy(keepsDrawn ? deepestDrawn(by, setInBy) : by), way };
}

/**
 * How long a fold arrow's path is as drawn at the 50 mm frame, in picture
 * units: its whole curve, tail to head ({@link arrowPolyline}) — an arc's
 * length, a valley loop's, a tip loop's or a U's with its curl — and a
 * fold-and-unfold arrow's one way, its return not added.
 */
export function drawnPathLength(mark: KnownDiagramAnnotation): number {
  const points = arrowPolyline(mark);
  let length = 0;
  for (let k = 1; k < points.length; k += 1) length += distance(points[k - 1]!, points[k]!);
  return length;
}

/**
 * Rule 1: how deep, up to `most`, the ends of an arrow its whole set-in left
 * too short to draw are set in — set in to `depth`, it is `setIn(depth)`,
 * shorter the deeper — leaving it drawn {@link SHORTEST_ARROW_PATH} long or
 * longer: `most` where that does, and otherwise as deep as does, found by
 * halving; none where the arrow is drawn shorter than that as it stands, so
 * it keeps all the length it has for the rules after to lengthen.
 */
function deepestDrawn(most: number, setIn: (depth: number) => KnownDiagramAnnotation): number {
  const drawn = (depth: number) => drawnPathLength(setIn(depth)) >= SHORTEST_ARROW_PATH;
  if (drawn(most)) return most;
  if (!drawn(0)) return 0;
  let [deepest, tooDeep] = [0, most];
  for (let k = 0; k < DEPTH_HALVINGS; k += 1) {
    const depth = (deepest + tooDeep) / 2;
    if (drawn(depth)) deepest = depth;
    else tooDeep = depth;
  }
  return deepest;
}

/** The way a plain arc's tail is set in (rule 1). */
interface TailWay {
  /** Where its tail was: a corner of the paper that moves, a point on an edge, or a point inside it. */
  at: PicturePoint;
  /**
   * The way in, a unit vector: along the middle of the corner's angle, or
   * square in from the edge; inside the paper, which it is not set in from,
   * the way its arrow runs.
   */
  inward: PicturePoint;
  /** How far it is set in: {@link SET_IN}, at most {@link MOST_SET_IN} of the arrow; inside the paper, not at all. */
  by: number;
  /**
   * How far in it may go on to keep clear of the edges: {@link MOST_TAIL_SET_IN}
   * of the arrow, and `by` at least; inside the paper, no farther.
   */
  most: number;
  /** Whether a point is on the paper that moves, which it stays on. */
  moves: (point: PicturePoint) => boolean;
  /** Whether it goes in no deeper than leaves its arrow drawn {@link SHORTEST_ARROW_PATH} long (`StepFoldArrow.keptDrawn`). */
  keepsDrawn: boolean;
}

/**
 * Rule 1: the way a plain arc's tail is set in — at a corner of the paper
 * that moves (`tail.flap`), along the middle of its angle ({@link cornerOf})
 * and inside that paper; on an edge, square in from it (`inward`) and on the
 * paper the picture draws. Inside the paper (no `tail`) it is set in from
 * nothing, but is moved off a line it lies on as any tail is
 * ({@link keptClear}), on the paper the picture draws. Null where a circle sits
 * on the tail, which the arrow joins, and on an edge with no way in. Where it
 * `keepsDrawn`, it goes on in, and off a line, no deeper than leaves the arrow
 * drawn {@link SHORTEST_ARROW_PATH} long ({@link keptClear}).
 */
function tailWay(
  mark: KnownDiagramAnnotation,
  tail: ArrowTail | undefined,
  circles: readonly PicturePoint[],
  onPaper: (point: PicturePoint) => boolean,
  keepsDrawn: boolean
): TailWay | null {
  const chord = distance(mark.from, mark.to);
  const by = Math.min(SET_IN, chord * MOST_SET_IN);
  if (!(by > 0) || circles.some((circle) => distance(circle, mark.from) <= ON_THE_TAIL))
    return null;
  const most = Math.max(by, chord * MOST_TAIL_SET_IN);
  if (tail?.on === 'corner') {
    const { flap } = tail;
    const inward = cornerOf(flap, mark.from)?.middle;
    return inward
      ? { at: mark.from, inward, by, most, moves: (point) => inStacks(flap, point), keepsDrawn }
      : null;
  }
  if (tail)
    return tail.inward
      ? { at: mark.from, inward: tail.inward, by, most, moves: onPaper, keepsDrawn }
      : null;
  const runs: PicturePoint = [
    (mark.to[0] - mark.from[0]) / chord,
    (mark.to[1] - mark.from[1]) / chord,
  ];
  return { at: mark.from, inward: runs, by: 0, most: 0, moves: onPaper, keepsDrawn };
}

/** The point `depth` along a tail's way in. */
function wayIn({ at, inward }: TailWay, depth: number): PicturePoint {
  return [at[0] + inward[0] * depth, at[1] + inward[1] * depth];
}

/**
 * Whether a point is on the paper that moves, its stacks `flap`: inside one
 * of them, or on an edge of one to within {@link ON_THE_PAPER} — the line two
 * stacks share, a crease along the middle of a corner, say.
 */
function inStacks(flap: readonly (readonly PicturePoint[])[], point: PicturePoint): boolean {
  return flap.some(
    (ring) =>
      insidePolygon(ring, point) ||
      ring.some(
        (corner, k) =>
          distanceToSegment(point, corner, ring[(k + 1) % ring.length]!) <= ON_THE_PAPER
      )
  );
}

/**
 * Rule 1: where the tail of `arc`, as set in, is drawn, `way` its way in.
 * First it goes on in along that way ({@link goneOnIn}) till it is clear of
 * every edge and corner of the paper; an edge among `lines` that runs along
 * the way in is not one it keeps clear of: going on along it brings the tail
 * no clearer — the raw edges that meet down the middle of a kite's tip, say.
 * Then, where it lies nearer a crease or a fold line among `lines` than
 * {@link TAIL_CLEARANCE}, it is moved off it ({@link offTheCreases}), and
 * stays where nothing near is clear enough. The point it is set in at itself
 * where it does not move. Where the way `keepsDrawn`, neither takes the tail
 * where the arc from there to its head is drawn shorter than
 * {@link SHORTEST_ARROW_PATH} ({@link keepsItDrawn}).
 */
function keptClear(
  arc: KnownDiagramAnnotation,
  way: TailWay,
  onPaper: (point: PicturePoint) => boolean,
  lines: readonly PictureLine[]
): PicturePoint {
  const edges = lines.filter(
    ({ a, b, edge }) =>
      edge &&
      !(
        Math.abs((b[0] - a[0]) * way.inward[1] - (b[1] - a[1]) * way.inward[0]) <=
        distance(a, b) * Math.sin(ALONG_A_LINE)
      )
  );
  const gone = goneOnIn(arc, way, onPaper, edges);
  const creases = lines.filter(({ edge }) => !edge);
  if (nearestLine(gone, creases) >= TAIL_CLEARANCE - 1e-12) return gone;
  return offTheCreases(gone, arc, way, onPaper, [...edges, ...creases], lines) ?? gone;
}

/**
 * Rule 1: whether `arc`'s tail may be taken to `point` on its `way`: always,
 * but where the way `keepsDrawn` — an arrow its whole set-in left too short to
 * draw — only where the arc from there to its head is drawn
 * {@link SHORTEST_ARROW_PATH} long or longer, so no move of its tail leaves it
 * out (owner, round 6b).
 */
function keepsItDrawn(arc: KnownDiagramAnnotation, way: TailWay, point: PicturePoint): boolean {
  return !way.keepsDrawn || drawnPathLength({ ...arc, from: point }) >= SHORTEST_ARROW_PATH;
}

/**
 * Rule 1: where the tail of `arc`, at its `from`, goes on to along its way in
 * (`way`), by {@link TAIL_STEP} at a time while it is on the paper that moves,
 * no deeper than `way.most` and while it keeps the arc drawn
 * ({@link keepsItDrawn}): the first point {@link TAIL_CLEARANCE} clear of
 * every edge and corner ({@link clearance}) among `edges`; where none is, the
 * clearest, and its `from` where none is clearer. Square in from an edge or
 * along a corner's middle, so the arc leaves the edge rather than running on
 * beside it.
 */
function goneOnIn(
  arc: KnownDiagramAnnotation,
  way: TailWay,
  onPaper: (point: PicturePoint) => boolean,
  edges: readonly PictureLine[]
): PicturePoint {
  const start = arc.from;
  const depth = dot([start[0] - way.at[0], start[1] - way.at[1]], way.inward);
  let best = start;
  let clearest = clearance(start, onPaper, edges);
  for (
    let d = TAIL_STEP;
    clearest < TAIL_CLEARANCE && depth + d <= way.most + 1e-12;
    d += TAIL_STEP
  ) {
    const point: PicturePoint = [start[0] + way.inward[0] * d, start[1] + way.inward[1] * d];
    if (!way.moves(point) || !keepsItDrawn(arc, way, point)) break;
    const clear = clearance(point, onPaper, edges);
    if (clear > clearest) [best, clearest] = [point, clear];
  }
  return best;
}

/**
 * Rule 1: where a tail at `at` that lies near a crease or a fold line is moved
 * to (owner, round 6b) — the nearest spot, in steps of {@link TAIL_STEP} up to
 * {@link MOST_TAIL_MOVE}, along its way in (no deeper than `way.most`) or
 * sideways, square to it, toward the side `arc` bows to first: on the paper
 * that moves, across none of `barriers` but one it lies on, keeping the arc
 * drawn ({@link keepsItDrawn}), and {@link TAIL_CLEARANCE} clear of every one
 * of `lines` and of the paper's outline ({@link clearance}). Failing that, the
 * nearest at least {@link LEAST_TAIL_CLEARANCE} clear — `at` itself where it
 * is. Null where none is.
 */
function offTheCreases(
  at: PicturePoint,
  arc: KnownDiagramAnnotation,
  way: TailWay,
  onPaper: (point: PicturePoint) => boolean,
  lines: readonly PictureLine[],
  barriers: readonly PictureLine[]
): PicturePoint | null {
  // Only what a spot within reach can come near.
  const reach = MOST_TAIL_MOVE + TAIL_CLEARANCE + TAIL_STEP;
  const within = (among: readonly PictureLine[]) =>
    among.filter(({ a, b }) => distanceToSegment(at, a, b) <= reach);
  const [near, across] = [within(lines), within(barriers)];
  const sideways = leftOf(way.inward);
  const bow = bowOf(arc);
  if (!sideways) return null;
  const first: PicturePoint =
    bow && dot(sideways, bow) < 0 ? [-sideways[0], -sideways[1]] : sideways;
  const deeper = way.most - dot([at[0] - way.at[0], at[1] - way.at[1]], way.inward);
  const ways: [PicturePoint, number][] = [
    [way.inward, deeper],
    [first, MOST_TAIL_MOVE],
    [[-first[0], -first[1]], MOST_TAIL_MOVE],
  ];
  let fallback = clearance(at, onPaper, near) >= LEAST_TAIL_CLEARANCE ? at : null;
  for (let by = TAIL_STEP; by <= MOST_TAIL_MOVE + 1e-12; by += TAIL_STEP) {
    for (const [toward, most] of ways) {
      if (by > most + 1e-12) continue;
      const point: PicturePoint = [at[0] + toward[0] * by, at[1] + toward[1] * by];
      if (!way.moves(point) || crossesALine(at, point, across)) continue;
      if (!keepsItDrawn(arc, way, point)) continue;
      const clear = clearance(point, onPaper, near);
      if (clear >= TAIL_CLEARANCE - 1e-12) return point;
      if (!fallback && clear >= LEAST_TAIL_CLEARANCE) fallback = point;
    }
  }
  return fallback;
}

/** How near a point comes to any of `lines`: infinitely far from none. */
function nearestLine(point: PicturePoint, lines: readonly PictureLine[]): number {
  return lines.reduce(
    (least, { a, b }) => Math.min(least, distanceToSegment(point, a, b)),
    Infinity
  );
}

/**
 * How near an end moved to `point` from `was` lies to the nearest of `lines`
 * but those it lies as near as it did, to within {@link AS_NEAR_AS_IT_WAS}:
 * the lines it slid along, which the move left it no nearer (rule 9).
 */
function nearestMovedTo(
  point: PicturePoint,
  was: PicturePoint,
  lines: readonly PictureLine[]
): number {
  return nearestLine(
    point,
    lines.filter(
      ({ a, b }) =>
        Math.abs(distanceToSegment(point, a, b) - distanceToSegment(was, a, b)) > AS_NEAR_AS_IT_WAS
    )
  );
}

/** Whether going straight from `from` to `to` crosses one of `lines`, but at `from`: a line it starts on it leaves. */
function crossesALine(
  from: PicturePoint,
  to: PicturePoint,
  lines: readonly PictureLine[]
): boolean {
  const length = distance(from, to);
  return lines.some(({ a, b }) => {
    const t = crossing(from, to, a, b);
    return t !== null && t * length > ONE_LINE;
  });
}

/** The way an arc bows from its chord, a unit vector: its left as the page shows it for a positive bend. */
function bowOf({ from, to, bend }: KnownDiagramAnnotation): PicturePoint | null {
  const left = leftOf([to[0] - from[0], to[1] - from[1]]);
  const sign = Math.sign(bend ?? ARROW_BEND);
  return left && sign !== 0 ? [left[0] * sign, left[1] * sign] : null;
}

/**
 * How clear a point is, up to {@link TAIL_CLEARANCE}, of the edges and
 * corners of the paper: of each of `edges`, and of where the paper `onPaper`
 * draws ends, read on {@link CLEARANCE_RINGS} rings round it.
 */
function clearance(
  point: PicturePoint,
  onPaper: (point: PicturePoint) => boolean,
  edges: readonly PictureLine[]
): number {
  let clear = TAIL_CLEARANCE;
  for (const { a, b } of edges) clear = Math.min(clear, distanceToSegment(point, a, b));
  for (let k = 1; k <= CLEARANCE_RINGS; k += 1) {
    // The last ring's reach the clearance itself, exactly: no rounding skips it.
    const reach = TAIL_CLEARANCE * (k / CLEARANCE_RINGS);
    if (reach > clear) break;
    if (!roundAbout(point, reach).every(onPaper))
      return TAIL_CLEARANCE * ((k - 1) / CLEARANCE_RINGS);
  }
  return clear;
}

/** The points of a cubic, tail first. */
function cubicPoints([p0, p1, p2, p3]: HookCubic, count = 32): PicturePoint[] {
  const points: PicturePoint[] = [];
  for (let k = 0; k <= count; k += 1) {
    const t = k / count;
    const [a, b, c, d] = [(1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t ** 2, t ** 3];
    points.push([
      a * p0.x + b * p1.x + c * p2.x + d * p3.x,
      a * p0.y + b * p1.y + c * p2.y + d * p3.y,
    ]);
  }
  return points;
}

/** The points of a fold arrow's arc of `bend`, tail first; its chord where it does not bow. */
function arcPoints(from: PicturePoint, to: PicturePoint, bend: number, count = 24): PicturePoint[] {
  const arc = arcThroughPoints(from, arrowApex(from, to, bend), to);
  if (!arc) return [from, to];
  const sweep = arc.ccw ? arcExtent(arc) : -arcExtent(arc);
  const points: PicturePoint[] = [];
  for (let k = 0; k <= count; k += 1) {
    const angle = arc.from + (sweep * k) / count;
    points.push([
      arc.center[0] + arc.radius * Math.cos(angle),
      arc.center[1] + arc.radius * Math.sin(angle),
    ]);
  }
  return points;
}

/** How near its ends a sweep's points are not counted: its tail is on the tip, its head where the tip lands. */
const SWEEP_ENDS = mm(1.5);
/** How many steps along a sweep its points are counted at. */
const SWEEP_STEPS = 48;
/**
 * The most a reverse fold's arc is bent to clear the model (rule 8), sagitta
 * over chord: a little more than an arc's own 0.134, never so much that it
 * swings wide round the model (owner, round 6: capped, "not extreme").
 */
const MOST_SWEEP_BEND = 0.25;
/** The steps a reverse fold's bend is raised by, from an arc's own to {@link MOST_SWEEP_BEND}. */
const SWEEP_BEND_STEP = 0.01;
/** How far off the paper's outline a reverse fold's arc keeps, to clear the model (rule 8): 1 mm. */
const CLEAR_OF_THE_MODEL = mm(1);

/** The ends of an arc: its tail and its head. */
interface ArcEnds {
  from: PicturePoint;
  to: PicturePoint;
}

/**
 * A reverse fold's sweep on one side (rule 8): the bend it is drawn with; how
 * many of the fold's own arc's points, and of an arc's four test points
 * ({@link arcOverPaper}), lie over the paper, which its side is chosen by;
 * and whether the fold draws no arrow, its arc wholly over the model.
 */
interface Sweep {
  bend: number;
  over: number;
  paper: number;
  buried: boolean;
}

/** The bends a reverse fold's arc is tried at, smallest first: an arc's own, raised step by step to the cap. */
const SWEEP_BENDS: readonly number[] = Array.from(
  { length: Math.floor((MOST_SWEEP_BEND - ARROW_BEND) / SWEEP_BEND_STEP + 1e-9) + 1 },
  (_, k) => ARROW_BEND + k * SWEEP_BEND_STEP
).concat(MOST_SWEEP_BEND);

/**
 * A reverse fold's sweep on `side` (rule 8). Its side and whether it is
 * drawn are judged on the fold's own arc, from the tip to where it lands
 * (`fold`), at an arc's own bend, as always: its points counted at
 * {@link SWEEP_STEPS} steps along it, those within {@link SWEEP_ENDS} of an
 * end left out. Its bend is the least of {@link SWEEP_BENDS} at which the arc
 * as drawn, between its ends set in (`drawn`), clears the model
 * ({@link clearsTheModel}); where none does, an arc's own, crossing the model
 * where it must. The fold draws no arrow only where every point counted lies
 * over the paper and no bend clears it.
 */
function sweepOn(
  fold: ArcEnds,
  drawn: ArcEnds,
  side: Side,
  onPaper: (point: PicturePoint) => boolean
): Sweep {
  const counted = arcPoints(fold.from, fold.to, side * ARROW_BEND, SWEEP_STEPS).filter(
    (point) => distance(point, fold.from) > SWEEP_ENDS && distance(point, fold.to) > SWEEP_ENDS
  );
  const over = counted.filter((point) => onPaper(point)).length;
  const clearing = SWEEP_BENDS.find((bend) => clearsTheModel(fold, drawn, side * bend, onPaper));
  return {
    bend: clearing ?? ARROW_BEND,
    over,
    paper: arcOverPaper(fold.from, fold.to, side * ARROW_BEND, onPaper),
    buried: clearing === undefined && counted.length > 0 && over === counted.length,
  };
}

/**
 * Rule 8: whether a reverse fold's arc of `bend`, between its ends as drawn,
 * clears the model: none of its points lies over the paper or within
 * {@link CLEAR_OF_THE_MODEL} of its outline. Near each end, where it meets
 * the paper as it must, it is not judged: within {@link SWEEP_ENDS} of the
 * end as drawn and as much farther as that end was set in (rule 1) — the way
 * a tail set into its tip takes to leave the paper.
 */
function clearsTheModel(
  fold: ArcEnds,
  drawn: ArcEnds,
  bend: number,
  onPaper: (point: PicturePoint) => boolean
): boolean {
  const [tail, head] = [
    SWEEP_ENDS + distance(fold.from, drawn.from),
    SWEEP_ENDS + distance(fold.to, drawn.to),
  ];
  return arcPoints(drawn.from, drawn.to, bend, SWEEP_STEPS).every(
    (point) =>
      distance(point, drawn.from) <= tail ||
      distance(point, drawn.to) <= head ||
      (!onPaper(point) && !roundAbout(point, CLEAR_OF_THE_MODEL).some(onPaper))
  );
}

/**
 * A sweep's side's terms but `clear`, on the fold's own arc at an arc's own
 * bend: `loop` how few of its points lie over the paper (their count,
 * negated), so it crosses as little of the model as it can; `paper` how few
 * of an arc's four test points do, the open-page side; `kept` the side it was
 * laid with.
 */
function sweepTerms(sweep: Sweep, side: Side, today: Side): Omit<SideScore, 'clear'> {
  return {
    loop: -sweep.over,
    inSight: 0,
    creased: 0,
    paper: -sweep.paper,
    down: 0,
    kept: side === today ? 1 : 0,
  };
}

const svg = ([x, y]: PicturePoint) => ({ x, y });

/** A valley hook's cubic from `from` to `to`, looping to `side`, as the canvas draws it. */
function hookCubic(from: PicturePoint, to: PicturePoint, side: Side): HookCubic | null {
  return valleyHookCubic(svg(from), svg(to), side, INK_UNITS);
}

/** A mountain fold's tip loop from `from` to `to`, curling to `side`, as the canvas draws it. */
function tipLoop(
  from: PicturePoint,
  to: PicturePoint,
  side: Side
): readonly [HookCubic, HookCubic] | null {
  return tipLoopCubics(svg(from), svg(to), side, INK_UNITS);
}

/** A tip loop's points, tail first: its curl over the tip, then its body; its chord where its ends meet. */
function tipLoopPoints(from: PicturePoint, to: PicturePoint, side: Side): Polyline {
  const cubics = tipLoop(from, to, side);
  return cubics
    ? [...cubicPoints(cubics[0], 16), ...cubicPoints(cubics[1], 24).slice(1)]
    : [from, to];
}

/** Whether most of a tip loop's curl, past its tail, lies off the paper, as a valley hook's loop is scored. */
function curlsOffThePaper(
  cubics: readonly [HookCubic, HookCubic],
  onPaper: (point: PicturePoint) => boolean
): boolean {
  const curl = cubicPoints(cubics[0], 16).slice(1);
  return curl.filter((point) => !onPaper(point)).length * 2 >= curl.length;
}

/**
 * Rule 5: whether a tip loop on `side` goes behind no paper, so none of it is
 * dotted: its curl lies mostly off the paper, and past the fold — the
 * perpendicular bisector of its ends, past which the paper stays still and the
 * tip goes behind it (`tipLoopHiddenStretches`) — none of its way runs over
 * the paper but its head, where the fold lands the tip.
 */
function tipLoopInSightOn(
  from: PicturePoint,
  to: PicturePoint,
  side: Side,
  onPaper: (point: PicturePoint) => boolean
): boolean {
  const cubics = tipLoop(from, to, side);
  if (!cubics || !curlsOffThePaper(cubics, onPaper)) return false;
  const way: PicturePoint = [to[0] - from[0], to[1] - from[1]];
  const middle: PicturePoint = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
  const pastTheFold = (point: PicturePoint) =>
    dot([point[0] - middle[0], point[1] - middle[1]], way) > 0;
  return [...cubicPoints(cubics[0], 16), ...cubicPoints(cubics[1], 96)].every(
    (point) => !pastTheFold(point) || distance(point, to) <= ON_THE_PAPER || !onPaper(point)
  );
}

/**
 * Rule 5: whether a mountain fold's tip loop from `from`, the tip, to `to`,
 * where the fold lands it, goes behind no paper one way round or the other
 * ({@link tipLoopInSightOn}) — as from a corner a fold takes along the
 * outline of the paper that stays still. What the corner that travels
 * farthest is looped over by, where no U stands on it (`foldStepPicture.ts`).
 */
export function tipLoopInSight(
  from: PicturePoint,
  to: PicturePoint,
  onPaper: (point: PicturePoint) => boolean
): boolean {
  return SIDES.some((side) => tipLoopInSightOn(from, to, side, onPaper));
}

/**
 * A tip loop's side's terms but `clear` (rule 5): `loop` 1 where its curl
 * lies mostly off the paper, as a valley hook's loop is scored; `inSight` 1
 * where it goes behind no paper at all ({@link tipLoopInSightOn}) and its
 * tail, under no flap (`tailBehind`), is not dotted either; `paper` how many
 * of four points along its body, which runs back across the paper, lie over
 * it, 0 to 4 as an arc's are; `kept` 1 on the side it was laid with.
 */
function tipTerms(
  from: PicturePoint,
  to: PicturePoint,
  side: Side,
  today: Side,
  onPaper: (point: PicturePoint) => boolean,
  tailBehind: boolean
): Omit<SideScore, 'clear'> {
  const kept = side === today ? 1 : 0;
  const cubics = tipLoop(from, to, side);
  if (!cubics) return { loop: 0, inSight: 0, creased: 0, paper: 0, down: 0, kept };
  const body = cubicPoints(cubics[1], 5).slice(1, -1);
  return {
    loop: curlsOffThePaper(cubics, onPaper) ? 1 : 0,
    inSight: !tailBehind && tipLoopInSightOn(from, to, side, onPaper) ? 1 : 0,
    creased: 0,
    paper: body.filter(onPaper).length,
    down: 0,
    kept,
  };
}

/** A valley hook's or an arc's curve on `side`. */
function arrowCurve(
  from: PicturePoint,
  to: PicturePoint,
  bend: number,
  hook: boolean,
  side: Side
): Polyline {
  if (hook) {
    const cubic = hookCubic(from, to, side);
    return cubic ? cubicPoints(cubic) : [from, to];
  }
  return arcPoints(from, to, side * Math.abs(bend));
}

/**
 * A mountain fold's edge hook on `side` round `edge`: its tail and its tip.
 * It runs along the edge the way whose left — or right, for side −1 — is out
 * of the paper, so its U reaches out past the edge. Centred where the walk
 * left the paper, unless that would take it past the end of the edge: then
 * slid along the edge only as far as keeps it on it, and centred on an edge
 * too short for it.
 */
export function edgeHookEnds(
  edge: PictureEdge,
  side: Side
): { tail: PicturePoint; tip: PicturePoint } {
  const left = leftOf(edge.along) ?? [0, 0];
  const runs = dot(left, edge.out) * side > 0 ? 1 : -1;
  const [lo, hi] = edge.reach;
  const half = EDGE_HOOK.width / 2;
  const slide =
    hi - lo <= EDGE_HOOK.width ? (lo + hi) / 2 : Math.min(Math.max(0, lo + half), hi - half);
  const at = (by: number, inside: number): PicturePoint => [
    edge.at[0] + edge.along[0] * (slide + by * runs) - edge.out[0] * inside,
    edge.at[1] + edge.along[1] * (slide + by * runs) - edge.out[1] * inside,
  ];
  return { tail: at(-half, EDGE_HOOK.tail), tip: at(half, EDGE_HOOK.tip) };
}

/**
 * The side on which an edge hook runs toward the longer stretch of its edge —
 * the way the hook stays on the edge — or `otherwise` where the two are equal.
 */
function longerReachSide(edge: PictureEdge, otherwise: Side): Side {
  const [lo, hi] = edge.reach;
  if (Math.abs(hi + lo) < 1e-9) return otherwise;
  const toward = hi > -lo ? 1 : -1;
  const left = leftOf(edge.along) ?? [0, 0];
  return dot(left, edge.out) * toward > 0 ? 1 : -1;
}

/** A U's tail and tip, and for one standing on a tip of the paper at its print depth, that tip (rule 4). */
interface HookEnds {
  tail: PicturePoint;
  tip: PicturePoint;
  standsOn?: PicturePoint;
}

/**
 * How far an edge hook laid along its edge on `side` ({@link edgeHookEnds})
 * leans from the way the fold moves the paper: the angle between its middle,
 * from its tail to its far turn, and the walk. Null where the walk is not
 * known.
 */
function edgeHookLean(edge: PictureEdge, side: Side): number | null {
  const { walk } = edge;
  if (!walk) return null;
  const { tail, tip } = edgeHookEnds(edge, side);
  const cubics = edgeHookCubics(svg(tail), svg(tip), side, INK_UNITS);
  if (!cubics) return null;
  const top = cubics[0][3];
  const middle: PicturePoint = [top.x - tail[0], top.y - tail[1]];
  const length = Math.hypot(middle[0], middle[1]);
  if (!(length > 0)) return null;
  return Math.acos(Math.min(1, Math.max(-1, dot(middle, walk) / length)));
}

/** Whether an edge hook leans more than {@link MOST_LEAN} from the fold's way whichever way it runs along its edge. */
function leansEitherWay(edge: PictureEdge): boolean {
  return SIDES.every((side) => (edgeHookLean(edge, side) ?? 0) > MOST_LEAN);
}

/**
 * Rule 4: an edge hook's tail and tip on `side` — laid along its edge
 * ({@link edgeHookEnds}), or, where it leans more than {@link MOST_LEAN} from
 * the way the fold moves the paper whichever way it runs, turned toward that
 * way ({@link turnedHookEnds}).
 */
export function placedEdgeHook(edge: PictureEdge, side: Side): HookEnds {
  return (leansEitherWay(edge) ? turnedHookEnds(edge, side) : null) ?? edgeHookEnds(edge, side);
}

/**
 * An edge hook turned toward the way the fold moves the paper (rule 4), on
 * `side`: its middle, square to its chord, turned from the edge's normal
 * toward the walk — all the way where it can, and otherwise as far as keeps
 * its far turn {@link TURNED_PAST_THE_EDGE} past the edge. Its ends as deep
 * inside the edge as at least an edge hook's, its tail 1 mm and its tip
 * 0.7 mm, the one nearer the edge at that; its middle on the line through
 * where the walk left the paper, slid along the edge only as far as keeps its
 * ends beside the edge's stretch. Null without a walk.
 */
function turnedHookEnds(edge: PictureEdge, side: Side): HookEnds | null {
  const { walk, out, at } = edge;
  if (!walk) return null;
  // The turn from the edge's normal to the walk, signed.
  const full = Math.atan2(out[0] * walk[1] - out[1] * walk[0], dot(out, walk));
  const reach = mm(EDGE_HOOK_REACH_MM);
  const half = EDGE_HOOK.width / 2;
  const steps = Math.ceil(Math.abs(full) / (Math.PI / 180));
  for (let step = steps; step >= 0; step -= 1) {
    const by = steps > 0 ? (full * step) / steps : 0;
    const axis: PicturePoint = [
      out[0] * Math.cos(by) - out[1] * Math.sin(by),
      out[0] * Math.sin(by) + out[1] * Math.cos(by),
    ];
    // Tail to tip, so the U reaches out along `axis` on `side`.
    const along: PicturePoint = [-axis[1] * side, axis[0] * side];
    const across = dot(along, out);
    // How deep the chord's middle is: each end at least as deep as an edge hook's.
    const depth = Math.max(EDGE_HOOK.tail - half * across, EDGE_HOOK.tip + half * across);
    const square = dot(axis, out);
    if (!(square > 0) || reach * square - depth < TURNED_PAST_THE_EDGE) continue;
    const inward = depth / square;
    const middle: PicturePoint = [at[0] - axis[0] * inward, at[1] - axis[1] * inward];
    // Along the edge, its ends beside its stretch where it is long enough.
    const [lo, hi] = edge.reach;
    const offsets = [-half, half].map(
      (by) =>
        (middle[0] + along[0] * by - at[0]) * edge.along[0] +
        (middle[1] + along[1] * by - at[1]) * edge.along[1]
    );
    const [first, last] = [Math.min(...offsets), Math.max(...offsets)];
    const slide =
      last - first >= hi - lo
        ? (lo + hi) / 2 - (first + last) / 2
        : Math.max(lo - first, Math.min(0, hi - last));
    const placed = (by: number): PicturePoint => [
      middle[0] + along[0] * by + edge.along[0] * slide,
      middle[1] + along[1] * by + edge.along[1] * slide,
    ];
    return { tail: placed(-half), tip: placed(half) };
  }
  return null;
}

/**
 * The side an edge hook is laid on where no other mark decides (rule 4):
 * toward the longer stretch of its edge ({@link longerReachSide}) where its
 * middle leans within {@link MOST_LEAN} of the fold's way that way, the other
 * way where only that does; turned, the side whose tail is nearer the edge.
 */
function preferredEdgeSide(edge: PictureEdge, otherwise: Side): Side {
  const longer = longerReachSide(edge, otherwise);
  const other: Side = longer === 1 ? -1 : 1;
  const lean = (side: Side) => edgeHookLean(edge, side) ?? 0;
  if (lean(longer) <= MOST_LEAN) return longer;
  if (lean(other) <= MOST_LEAN) return other;
  const [one, two] = [turnedHookEnds(edge, longer), turnedHookEnds(edge, other)];
  if (!one || !two) return longer;
  const depth = ([x, y]: PicturePoint) =>
    (edge.at[0] - x) * edge.out[0] + (edge.at[1] - y) * edge.out[1];
  return depth(two.tail) < depth(one.tail) - 1e-12 ? other : longer;
}

/**
 * Rule 4, a tip the fold lands behind the paper that stays still: the U
 * standing on the tip on `side`, its tail on one edge beside the tip and its
 * tip just under the other, so its head comes down onto that edge
 * ({@link TIP_HOOK}). Its chord runs square to the walk, so its middle runs
 * along the walk, square to the fold line, and its far turn stands out past
 * the tip. The chord lies at its
 * print depth under the tip, where the arch rises above the tip as far as the
 * ends lie apart — the depth every drawing slides its ends to
 * (`standingHookEnds`), so the canvas draws them where they are — but no
 * deeper than keeps its far turn {@link TURNED_PAST_THE_EDGE} past the tip.
 * It stands on the tip (`standsOn`) where both edges run straight as deep as
 * the smallest print slides its ends ({@link SMALLEST_PRINTED_PICTURE});
 * where they do not, it is laid as before, as deep as sets its ends an edge
 * hook's width apart and no deeper than the edges run, a plain U drawn
 * between its ends as they are. Null where either leaves it narrower than
 * {@link NARROWEST_TIP_HOOK}, or the tip's edges do not run back from it
 * either side of the walk.
 */
export function tipHookEnds(tip: PictureTip, side: Side): HookEnds | null {
  const { at, walk } = tip;
  // Tail to tip, so the U's side of its travel is out along the walk.
  const along: PicturePoint = [-walk[1] * side, walk[0] * side];
  // Each edge from the tip: how far it runs back under the tip and along the chord, a unit along it.
  const edges = tip.sides.map((end) => {
    const length = distance(end, at);
    const way: PicturePoint =
      length > 0 ? [(end[0] - at[0]) / length, (end[1] - at[1]) / length] : [0, 0];
    return { length, way, back: -dot(way, walk), across: dot(way, along) };
  });
  const [tailEdge, tipEdge] =
    edges[0]!.across <= edges[1]!.across ? [edges[0]!, edges[1]!] : [edges[1]!, edges[0]!];
  if (!(tailEdge.back > 0 && tipEdge.back > 0) || tailEdge.across > 0 || tipEdge.across < 0) {
    return null;
  }
  // How much farther apart the two edges are for each unit under the tip.
  const spread = tipEdge.across / tipEdge.back - tailEdge.across / tailEdge.back;
  if (!(spread > 0)) return null;
  // Each end is set in from its edge along the chord: as far as lies its depth inside the edge, square to it.
  const [tailSet, tipSet] = [TIP_HOOK.tail / tailEdge.back, TIP_HOOK.tip / tipEdge.back];
  const reach = mm(EDGE_HOOK_REACH_MM);
  // How deep under the tip both edges run straight.
  const runs = Math.min(tailEdge.length * tailEdge.back, tipEdge.length * tipEdge.back);
  // At its print depth the arch rises above the tip, its reach less the depth, as far as its ends lie apart: the
  // depth times the spread, less their set-ins.
  const printDepth = Math.min(
    (reach + tailSet + tipSet) / (1 + spread),
    reach - TURNED_PAST_THE_EDGE
  );
  const stands = runs >= printDepth / SMALLEST_PRINTED_PICTURE;
  const depth = stands
    ? printDepth
    : Math.min((EDGE_HOOK.width + tailSet + tipSet) / spread, reach - TURNED_PAST_THE_EDGE, runs);
  // Where the chord meets an edge, set in along the chord, `inward`, by `set`.
  const end = (edge: (typeof edges)[number], set: number, inward: 1 | -1): PicturePoint => {
    const by = depth / edge.back;
    return [
      at[0] + edge.way[0] * by + along[0] * set * inward,
      at[1] + edge.way[1] * by + along[1] * set * inward,
    ];
  };
  const ends = { tail: end(tailEdge, tailSet, 1), tip: end(tipEdge, tipSet, -1) };
  const width = dot([ends.tip[0] - ends.tail[0], ends.tip[1] - ends.tail[1]], along);
  if (width < NARROWEST_TIP_HOOK) return null;
  return stands ? { ...ends, standsOn: [at[0], at[1]] } : ends;
}

/**
 * Whether the U stands on a tip either way round (rule 4, {@link tipHookEnds}):
 * on whichever side it is laid, the tip's edges run straight as deep as the
 * smallest print slides its ends, and leave it no narrower than
 * {@link NARROWEST_TIP_HOOK}. What the corner that travels farthest is the
 * arrow's tip by (`foldStepPicture.ts`): a corner whose edge runs nearly
 * square to the walk — a long edge folded along a line a little off it — has
 * no U standing on it, and keeps its edge hook unless a loop over it goes
 * behind no paper ({@link tipLoopInSight}).
 */
export function standsOnTip(tip: PictureTip): boolean {
  return SIDES.every((side) => tipHookEnds(tip, side)?.standsOn !== undefined);
}

/**
 * What a side is scored by (rule 2), each term larger for the better side,
 * compared in this order:
 * - `loop`: for a hook, 1 when its loop — the stretch behind its tail, until
 *   it crosses back beside it — lies mostly off the paper, outside the paper
 *   that moves, as diagrams loop it; −1 when a loop round a corner runs over
 *   the paper that moves (`flap`), which it must lie beyond. First: the page
 *   makes room for a loop wherever it reaches, so it is laid outside even
 *   past the frame.
 * - `inSight`: for a mountain fold's tip loop, 1 where it goes behind no
 *   paper at all, so none of it is dotted (owner, 2026-12-20) — turned the
 *   way that keeps it off the paper that stays still, where one way does.
 *   Before keeping out of the step number's and the caption's room, which the
 *   page makes room for as it does for a loop.
 * - `clear`: 1 unless its curve runs into another mark of the step — another
 *   arrow's stroke or head, a push, a pleat arrow — or past the frame where
 *   the step number is set (above the top edge near its left, left of the left
 *   edge near its top) or the caption (below the bottom edge).
 * - `creased`: for the arrow of a precrease that creases a segment of its
 *   line (`creased`), 1 where it crosses the line within that segment as it
 *   is drawn — its arc, or the tip loop its hook is drawn as — ends included
 *   ({@link crossesWithin}), as diagrams draw the arrow across the crease it
 *   makes (owner, round 6).
 * - `paper`: for an arc, how much of its bow is over the paper, 0 to 4
 *   ({@link arcOverPaper}), as arcs were always bowed.
 * - `down`: for an arrow running sideways, within 30° of horizontal, 1 on the
 *   side that bows down the page, as a sideways arrow sags.
 * - `kept`: 1 on the side it was laid with — away from the picture's middle,
 *   or a pair bowed apart (`foldStepPicture.ts`) — which settles the rest.
 */
export interface SideScore {
  loop: number;
  inSight: number;
  clear: number;
  creased: number;
  paper: number;
  down: number;
  kept: number;
}

/** A valley arrow, or a mountain arrow with no edge, as a side is scored for it: `bend` the one it was laid with. */
export interface ScoredArrow {
  from: PicturePoint;
  to: PicturePoint;
  bend: number;
  hook: boolean;
  /** For a tail at a corner, the paper that moves, which a loop round the corner keeps off (`ArrowTail`). */
  flap?: readonly (readonly PicturePoint[])[];
  /** For a precrease that creases a segment of its line, that segment (`StepFoldArrow.creased`). */
  creased?: readonly [PicturePoint, PicturePoint];
}

/** An arrow's side scored (rule 2), against the step's other marks. */
export function sideScore(
  arrow: ScoredArrow,
  side: Side,
  picture: StepArrowPicture,
  others: readonly StepObstacle[]
): SideScore {
  const curve = arrowCurve(arrow.from, arrow.to, arrow.bend, arrow.hook, side);
  const { loop, inSight, ...rest } = ownTerms(arrow, side, picture);
  return {
    loop,
    inSight,
    clear: clearOf(curve, [arrow.from, arrow.to], picture.frame, others) ? 1 : 0,
    ...rest,
  };
}

/** A side's terms no other mark changes: rule 2 but `clear`. */
function ownTerms(
  arrow: ScoredArrow,
  side: Side,
  picture: StepArrowPicture
): Omit<SideScore, 'clear'> {
  const { from, to, hook, creased } = arrow;
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const sideways = dx !== 0 && Math.abs(dy) <= SIDEWAYS * Math.abs(dx);
  const bend = side * Math.abs(arrow.bend);
  return {
    loop: hook ? loopTerm(hookLoop(from, to, side), picture.onPaper, arrow.flap) : 0,
    inSight: 0,
    creased:
      creased && crossesWithin(segmentArrowCurve(from, to, bend, hook, side), creased) ? 1 : 0,
    paper: hook ? 0 : arcOverPaper(from, to, bend, picture.onPaper),
    // Down the page (y down) is the left of an arrow running left, the right of one running right.
    down: sideways && side === (dx < 0 ? 1 : -1) ? 1 : 0,
    kept: side === hookSideOf(arrow.bend) ? 1 : 0,
  };
}

/**
 * A segment's arrow as drawn on `side`, for rule 2's `creased`: a
 * fold-and-unfold arrow, so a hook is its tip loop — a cap over its tip, then
 * on to where it lands ({@link laidMark}) — and anything else its arc of
 * `bend`.
 */
function segmentArrowCurve(
  from: PicturePoint,
  to: PicturePoint,
  bend: number,
  hook: boolean,
  side: Side
): Polyline {
  return hook ? tipLoopPoints(from, to, side) : arcPoints(from, to, bend, CROSSING_STEPS);
}

/**
 * Whether `curve` crosses the line through `segment` within it, ends
 * included (rule 2's `creased`): where it crosses that line, between two of
 * its points either side of it.
 */
export function crossesWithin(
  curve: Polyline,
  segment: readonly [PicturePoint, PicturePoint]
): boolean {
  const [a, b] = segment;
  const across = ([x, y]: PicturePoint) => (x - a[0]) * (b[1] - a[1]) - (y - a[1]) * (b[0] - a[0]);
  return curve.slice(1).some((point, k) => {
    const before = curve[k]!;
    const [s, t] = [across(before), across(point)];
    if (s * t > 0 || s === t) return false;
    const share = s / (s - t);
    return footWithin(segment, [
      before[0] + (point[0] - before[0]) * share,
      before[1] + (point[1] - before[1]) * share,
    ]);
  });
}

/** How many steps along an arc {@link segmentArrowCurve} reads it in. */
const CROSSING_STEPS = 48;

/**
 * Whether the foot of `point` on the line through a segment lies within it,
 * ends included, to within {@link ON_THE_SEGMENT}: where an arrow square
 * across the line from it crosses.
 */
export function footWithin(
  [a, b]: readonly [PicturePoint, PicturePoint],
  point: PicturePoint
): boolean {
  const length = distance(a, b);
  if (!(length > 0)) return false;
  const reach = ((point[0] - a[0]) * (b[0] - a[0]) + (point[1] - a[1]) * (b[1] - a[1])) / length;
  return reach >= -ON_THE_SEGMENT && reach <= length + ON_THE_SEGMENT;
}

/** How far past the end of a segment a foot still lies within it ({@link footWithin}): a hair. */
const ON_THE_SEGMENT = mm(0.01);

/**
 * How much of a fold arrow's arc lies over the paper, 0 to 4: its apex, the
 * stretch past it, and beside each end on the side it bows to — where a
 * fold-and-unfold arrow's return runs.
 */
export function arcOverPaper(
  from: PicturePoint,
  to: PicturePoint,
  bend: number,
  onPaper: (point: PicturePoint) => boolean
): number {
  const chord = distance(from, to);
  const middle: PicturePoint = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
  const apex = arrowApex(from, to, bend);
  const out: PicturePoint = [apex[0] - middle[0], apex[1] - middle[1]];
  const length = Math.hypot(out[0], out[1]);
  if (!(length > 0) || !(chord > 0)) return 0;
  const beside = (end: PicturePoint): PicturePoint => [
    end[0] + (out[0] / length) * chord * 0.12,
    end[1] + (out[1] / length) * chord * 0.12,
  ];
  return [
    apex,
    [middle[0] + out[0] * 1.6, middle[1] + out[1] * 1.6] as PicturePoint,
    beside(from),
    beside(to),
  ].filter(onPaper).length;
}

/** A valley hook's loop on `side`: its stretch behind the tail, before it crosses back beside it. */
function hookLoop(from: PicturePoint, to: PicturePoint, side: Side): PicturePoint[] {
  const cubic = hookCubic(from, to, side);
  if (!cubic) return [];
  const length = distance(from, to);
  const along: PicturePoint = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
  const loop: PicturePoint[] = [];
  for (const point of cubicPoints(cubic, 64).slice(1)) {
    if (dot([point[0] - from[0], point[1] - from[1]], along) < 0) loop.push(point);
    else if (loop.length > 0) break;
  }
  return loop;
}

/**
 * A hook's `loop` term ({@link SideScore}): −1 when its loop runs over
 * `flap`, the paper that moves round whose corner it loops; 1 when it lies
 * mostly off the paper; 0 otherwise.
 */
function loopTerm(
  loop: readonly PicturePoint[],
  onPaper: (point: PicturePoint) => boolean,
  flap: readonly (readonly PicturePoint[])[] | undefined
): number {
  if (loop.length === 0) return 0;
  if (flap && loop.some((point) => flap.some((ring) => strictlyInside(ring, point)))) return -1;
  const off = loop.filter((point) => !onPaper(point)).length;
  return off * 2 >= loop.length ? 1 : 0;
}

/** Whether a point lies inside a convex ring, wound either way, and not on its edge. */
function strictlyInside(ring: readonly PicturePoint[], [u, v]: PicturePoint): boolean {
  let sign = 0;
  for (const [k, [ax, ay]] of ring.entries()) {
    const [bx, by] = ring[(k + 1) % ring.length]!;
    const length = Math.hypot(bx - ax, by - ay);
    if (!(length > 0)) continue;
    const cross = ((bx - ax) * (v - ay) - (by - ay) * (u - ax)) / length;
    if (Math.abs(cross) <= 1e-9) return false;
    if (sign === 0) sign = Math.sign(cross);
    else if (Math.sign(cross) !== sign) return false;
  }
  return sign !== 0;
}

/**
 * Whether a curve with ends `ends` keeps clear of every one of `others`, and
 * of the step number's and the caption's room past the frame. Near an end it
 * shares with another mark — two heads landing on one point — it meets that
 * mark as it must, so that stretch is left out of the test.
 */
export function clearOf(
  curve: Polyline,
  ends: readonly PicturePoint[],
  frame: PictureFrame,
  others: readonly StepObstacle[]
): boolean {
  if (curve.some((point) => pastTheFrame(point, frame))) return false;
  for (const other of others) {
    const shared = ends.filter((end) => other.ends.some((each) => distance(each, end) < SAME_END));
    for (const run of runsAwayFrom(curve, shared)) {
      if (polylinesWithin(run, other.points, other.reach)) return false;
    }
  }
  return true;
}

/** Whether a point is where the step number (the frame's top left) or the caption (under the frame) is set. */
function pastTheFrame([u, v]: PicturePoint, frame: PictureFrame): boolean {
  const number =
    (v < -PAST_THE_FRAME && u < frame.width * NUMBER_CORNER) ||
    (u < -PAST_THE_FRAME && v < frame.height * NUMBER_CORNER);
  return number || v > frame.height + PAST_THE_FRAME;
}

/** The runs of a curve's points that stay {@link AT_A_SHARED_END} from every one of `ends`. */
function runsAwayFrom(curve: Polyline, ends: readonly PicturePoint[]): PicturePoint[][] {
  if (ends.length === 0) return [[...curve]];
  const runs: PicturePoint[][] = [];
  let run: PicturePoint[] = [];
  for (const point of curve) {
    if (ends.some((end) => distance(point, end) < AT_A_SHARED_END)) {
      if (run.length > 0) runs.push(run);
      run = [];
    } else run.push(point);
  }
  if (run.length > 0) runs.push(run);
  return runs;
}

function distanceToSegment(p: PicturePoint, a: PicturePoint, b: PicturePoint): number {
  const ab: PicturePoint = [b[0] - a[0], b[1] - a[1]];
  const length2 = dot(ab, ab);
  const t =
    length2 > 0 ? Math.min(1, Math.max(0, dot([p[0] - a[0], p[1] - a[1]], ab) / length2)) : 0;
  return Math.hypot(p[0] - (a[0] + ab[0] * t), p[1] - (a[1] + ab[1] * t));
}

/** Where segments a–b and c–d cross, as the share along a–b; null where they do not. */
function crossing(
  a: PicturePoint,
  b: PicturePoint,
  c: PicturePoint,
  d: PicturePoint
): number | null {
  const r: PicturePoint = [b[0] - a[0], b[1] - a[1]];
  const s: PicturePoint = [d[0] - c[0], d[1] - c[1]];
  const denominator = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(denominator) < 1e-15) return null;
  const ac: PicturePoint = [c[0] - a[0], c[1] - a[1]];
  const t = (ac[0] * s[1] - ac[1] * s[0]) / denominator;
  const u = (ac[0] * r[1] - ac[1] * r[0]) / denominator;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

/** A polyline's segments; a lone point as a segment of no length. */
function segmentsOf(line: Polyline): (readonly [PicturePoint, PicturePoint])[] {
  if (line.length === 1) return [[line[0]!, line[0]!]];
  return line.slice(1).map((end, k) => [line[k]!, end] as const);
}

/** Whether two polylines come within `reach` of each other anywhere. */
function polylinesWithin(p: Polyline, q: Polyline, reach: number): boolean {
  const others = segmentsOf(q);
  for (const [a, b] of segmentsOf(p)) {
    for (const [c, d] of others) {
      if (crossing(a, b, c, d) !== null) return true;
      const near = Math.min(
        distanceToSegment(a, c, d),
        distanceToSegment(b, c, d),
        distanceToSegment(c, a, b),
        distanceToSegment(d, a, b)
      );
      if (near < reach) return true;
    }
  }
  return false;
}

/** Whether two arrows' curves cross each other away from an end they share. */
function curvesCross(
  p: Polyline,
  pEnds: readonly PicturePoint[],
  q: Polyline,
  qEnds: readonly PicturePoint[]
): boolean {
  const shared = pEnds.filter((end) => qEnds.some((each) => distance(each, end) < SAME_END));
  for (const [a, b] of segmentsOf(p)) {
    for (const [c, d] of segmentsOf(q)) {
      const t = crossing(a, b, c, d);
      if (t === null) continue;
      const at: PicturePoint = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (!shared.some((end) => distance(at, end) < AT_A_SHARED_END)) return true;
    }
  }
  return false;
}

/**
 * What a mark that is not one of the arrows being laid is to them: a fold
 * arrow's curve as drawn, a push's or a pleat arrow's line with the room its
 * glyph takes either side; nothing for any other mark — a fold's line is what
 * an arrow crosses, and a circle is rule 1's.
 */
export function markObstacle(mark: KnownDiagramAnnotation): StepObstacle | null {
  const ends = [mark.from, mark.to];
  switch (mark.kind) {
    case 'valley-arrow':
    case 'mountain-arrow':
    case 'fold-unfold-arrow': {
      const points = mark.path
        ? mark.path.map((node) => node.at)
        : mark.hook === 'tip' && mark.kind !== 'fold-unfold-arrow'
          ? tipLoopPoints(mark.from, mark.to, hookSideOf(mark.bend))
          : arrowCurve(
              mark.from,
              mark.to,
              mark.bend ?? 0,
              mark.hook === true,
              hookSideOf(mark.bend)
            );
      return { points, reach: STROKE_CLEARANCE, ends };
    }
    case 'push-arrow':
    case 'white-arrow':
      return { points: ends, reach: PUSH_HALF_WIDTH, ends };
    case 'pleat-arrow':
      return { points: ends, reach: PLEAT_HALF_WIDTH, ends };
    default:
      return null;
  }
}

/**
 * Whether `a` and `b` are a mirrored pair: `a`'s tail and tip, reflected
 * across the perpendicular bisector of the two tails, on `b`'s.
 */
function mirroredEnds(a: KnownDiagramAnnotation, b: KnownDiagramAnnotation): boolean {
  const apart = distance(a.from, b.from);
  if (apart < MIRRORED) return false;
  const w: PicturePoint = [(b.from[0] - a.from[0]) / apart, (b.from[1] - a.from[1]) / apart];
  const middle: PicturePoint = [(a.from[0] + b.from[0]) / 2, (a.from[1] + b.from[1]) / 2];
  const reflected = (p: PicturePoint): PicturePoint => {
    const by = 2 * dot([p[0] - middle[0], p[1] - middle[1]], w);
    return [p[0] - w[0] * by, p[1] - w[1] * by];
  };
  return (
    distance(reflected(a.from), b.from) <= MIRRORED && distance(reflected(a.to), b.to) <= MIRRORED
  );
}

/** A turn of the picture: by `angle` radians, the way from its x axis to its y axis, about `centre`. */
export interface Turn {
  angle: number;
  centre: PicturePoint;
}

/** Where `turn` takes a point. */
export function turnedBy(point: PicturePoint, { angle, centre }: Turn): PicturePoint {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [x, y] = [point[0] - centre[0], point[1] - centre[1]];
  return [centre[0] + cos * x - sin * y, centre[1] + sin * x + cos * y];
}

const middleOf = ({ from, to }: KnownDiagramAnnotation): PicturePoint => [
  (from[0] + to[0]) / 2,
  (from[1] + to[1]) / 2,
];

/**
 * The turn that lays `a` on `b`: its middle on theirs, its way from tail to
 * tip along theirs, so its ends lie within half the two's difference in
 * length of theirs. Null where that is more than {@link TURNED}, or where it
 * turns less than {@link LEAST_TURN}: arrows moved along, not turned.
 */
export function turnBetween(a: KnownDiagramAnnotation, b: KnownDiagramAnnotation): Turn | null {
  const u: PicturePoint = [a.to[0] - a.from[0], a.to[1] - a.from[1]];
  const v: PicturePoint = [b.to[0] - b.from[0], b.to[1] - b.from[1]];
  const length = Math.hypot(u[0], u[1]);
  if (!(length > 0) || Math.abs(Math.hypot(v[0], v[1]) - length) > 2 * TURNED) return null;
  const angle = Math.atan2(u[0] * v[1] - u[1] * v[0], dot(u, v));
  if (Math.abs(angle) < LEAST_TURN) return null;
  // The point it keeps where it is: (I − R)·centre = b's middle − R·(a's middle).
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [p, q] = [middleOf(a), middleOf(b)];
  const r: PicturePoint = [q[0] - (cos * p[0] - sin * p[1]), q[1] - (sin * p[0] + cos * p[1])];
  const det = 2 * (1 - cos);
  return {
    angle,
    centre: [((1 - cos) * r[0] - sin * r[1]) / det, (sin * r[0] + (1 - cos) * r[1]) / det],
  };
}

/** Whether `turn` lays `a` on `b`, tail on tail and tip on tip, to within {@link TURNED}. */
export function turnsOnto(
  a: KnownDiagramAnnotation,
  b: KnownDiagramAnnotation,
  turn: Turn
): boolean {
  return (
    distance(turnedBy(a.from, turn), b.from) <= TURNED &&
    distance(turnedBy(a.to, turn), b.to) <= TURNED
  );
}

/** One of the step's valley or mountain arrows, as the pass lays it. */
interface Laid {
  index: number;
  mark: KnownDiagramAnnotation;
  look: 'hook' | 'arc' | 'edge' | 'tip';
  /** The side it was laid with: the sign of its bend. */
  today: Side;
  edge: PictureEdge | null;
  /** For a U standing on a tip (rule 4), that tip. */
  onTip: PictureTip | null;
  /** For a tail at a corner, the paper that moves, which its loop keeps off. */
  flap: readonly (readonly PicturePoint[])[] | null;
  /** What a U's head may tuck under (`StepFoldArrow.under`, rule 4). */
  under: readonly (readonly PicturePoint[])[] | null;
  /** For a reverse fold's sweep, its bend and its points over the paper on side +1 and on side −1 ({@link sweepOn}). */
  sweeps: readonly [Sweep, Sweep] | null;
  /** For a tip loop drawn as a plain arc (rule 5), that arc, its ends set in. */
  plainTip: KnownDiagramAnnotation | null;
  /** For a plain arc whose tail is set in — such a tip's, and a reverse fold's sweep's too — the way it is set in (rule 1). */
  way: TailWay | null;
  /** Whether it keeps the side it was laid with, chosen by no other rule: such a plain arc, on its loop's side. */
  kept: boolean;
  /** For a precrease that creases a segment of its line, that segment, which it crosses within (rule 2). */
  creased: readonly [PicturePoint, PicturePoint] | null;
}

/** A sweep's bend on `side`, or null for an arrow that does not sweep. */
function sweepBend(arrow: Laid, side: Side): number | null {
  return arrow.sweeps ? arrow.sweeps[side === 1 ? 0 : 1].bend : null;
}

/**
 * Whether two laid arrows are laid alike, as rule 3 pairs and turns them: of
 * one kind, an edge hook only with an edge hook — a U on a tip only with a U
 * on a tip — and a tip loop only with a tip loop.
 */
function alike(a: Laid, b: Laid): boolean {
  return (
    a.mark.kind === b.mark.kind &&
    (a.look === 'edge') === (b.look === 'edge') &&
    (a.onTip === null) === (b.onTip === null) &&
    (a.look === 'tip') === (b.look === 'tip')
  );
}

/** A laid U's tail and tip on `side` (rule 4): standing on its tip, or round its edge. Null for any other look. */
function uEnds(arrow: Laid, side: Side): HookEnds | null {
  if (arrow.look !== 'edge') return null;
  if (arrow.onTip) return tipHookEnds(arrow.onTip, side);
  return arrow.edge ? placedEdgeHook(arrow.edge, side) : null;
}

/**
 * Rule 3's turns: the laid arrows that are one arrow turned about one point
 * by equal steps, {@link FEWEST_TURNED} or more of them laid alike — four
 * corners folded to the middle, three or six round a centre — each in the
 * order the turn takes them, an arrow in one at most, the largest first.
 * Two opposite corners, a half turn, are two at most: a mirrored pair.
 */
function turnGroups(laid: readonly Laid[]): number[][] {
  const found: number[][] = [];
  for (const [i, a] of laid.entries()) {
    for (const [j, b] of laid.entries()) {
      if (i === j || !alike(a, b)) continue;
      const turn = turnBetween(a.mark, b.mark);
      if (!turn) continue;
      const chain = [i, j];
      // The arrow, alike and not yet in the chain, that the turn lays `k` on — or, going back, lays on `k`.
      const next = (k: number, back: boolean) =>
        laid.findIndex(
          (each, m) =>
            !chain.includes(m) &&
            alike(each, laid[k]!) &&
            (back
              ? turnsOnto(each.mark, laid[k]!.mark, turn)
              : turnsOnto(laid[k]!.mark, each.mark, turn))
        );
      for (let m = next(j, false); m >= 0; m = next(chain[chain.length - 1]!, false)) chain.push(m);
      for (let m = next(i, true); m >= 0; m = next(chain[0]!, true)) chain.unshift(m);
      if (chain.length >= FEWEST_TURNED) found.push(chain);
    }
  }
  const taken = new Set<number>();
  return found
    .sort((p, q) => q.length - p.length)
    .filter((chain) => {
      if (chain.some((k) => taken.has(k))) return false;
      for (const k of chain) taken.add(k);
      return true;
    });
}

/** What a laid arrow is to another's side, on `side`: its curve as it will be drawn, and its ends. */
function laidObstacle(arrow: Laid, side: Side): StepObstacle {
  if (arrow.look === 'tip') {
    const { from, to } = arrow.mark;
    return { points: tipLoopPoints(from, to, side), reach: STROKE_CLEARANCE, ends: [from, to] };
  }
  const u = uEnds(arrow, side);
  if (u) {
    const { tail, tip } = u;
    const cubics = edgeHookCubics(svg(tail), svg(tip), side, INK_UNITS);
    const points = cubics
      ? [...cubicPoints(cubics[0], 16), ...cubicPoints(cubics[1], 16).slice(1)]
      : [tail, tip];
    return { points, reach: STROKE_CLEARANCE, ends: [tail, tip] };
  }
  const { from, to, bend } = arrow.mark;
  return {
    points: arrowCurve(
      from,
      to,
      sweepBend(arrow, side) ?? bend ?? ARROW_BEND,
      arrow.look === 'hook',
      side
    ),
    reach: STROKE_CLEARANCE,
    ends: [from, to],
  };
}

/**
 * A tuck's arrow with its tip behind (rule 7), as deep as the layers over
 * where it lands say and one at least: its pocket says where it is dotted.
 */
function tucked(mark: KnownDiagramAnnotation): KnownDiagramAnnotation {
  return { ...mark, behind: { ...mark.behind, to: Math.max(1, mark.behind?.to ?? 0) } };
}

/** A laid arrow's mark on `side`. */
function laidMark(arrow: Laid, side: Side, front: boolean): KnownDiagramAnnotation {
  // A tuck's pocket goes with the look that draws it (rule 7): not a tip loop's, nor an edge hook's.
  const { pocket, ...unpocketed } = arrow.mark;
  const mark = pocket ? tucked(arrow.mark) : arrow.mark;
  // A tip loop's ends are the tip and where it lands; its way behind the paper that stays still, dotted.
  if (arrow.look === 'tip') return { ...unpocketed, bend: side * ARROW_BEND, hook: 'tip' };
  const u = uEnds(arrow, side);
  if (u) {
    const { tail, tip, standsOn } = u;
    const { behind: _grip, behindLook: _look, ...rest } = unpocketed;
    return {
      ...rest,
      from: tail,
      to: tip,
      bend: side * ARROW_BEND,
      hook: true,
      // Standing on a tip, drawn at its print size wherever it is drawn.
      ...(standsOn ? { standsOn } : {}),
      // Its tip tucked under the paper that goes behind, which hides it; seen from the back no end is marked behind.
      ...(front ? { behind: { to: 1 }, behindLook: 'hidden' as const } : {}),
      // And only under the paper the flap really goes behind, not paper beside its head.
      ...(front && arrow.under && arrow.under.length > 0
        ? { pocket: arrow.under.map((ring) => ring.map(([x, y]): [number, number] => [x, y])) }
        : {}),
    };
  }
  const bowed = {
    ...mark,
    bend: side * (sweepBend(arrow, side) ?? (Math.abs(mark.bend ?? ARROW_BEND) || ARROW_BEND)),
  };
  // A fold-and-unfold arrow's loop is a small round cap over its tip, then on beside the flap to where it lands —
  // the tip loop's curl and body — so its return can come back up beside it (rule 1).
  if (arrow.look === 'hook' && mark.kind === 'fold-unfold-arrow') return { ...bowed, hook: 'tip' };
  return arrow.look === 'hook' ? { ...bowed, hook: true } : bowed;
}

/**
 * The step's fold arrows laid (rules 1–6 of the module docs): `marks` with
 * each of `arrows` hooked or not, on its side, a mountain arrow with a free
 * edge hooked round it, from a tip landed behind the paper that stays still
 * standing on it, or from a tip landed clear of it looped over it, and two
 * heads that land on one point stopped short of it. Every other mark as it
 * was. `mirrored`: the arrows, by their marks' ids, of folds that mirror each
 * other (`foldStepPicture.ts`), each pair laid as a mirrored pair as rule 3
 * lays two arrows whose ends mirror.
 */
export function laidFoldArrows(
  marks: readonly KnownDiagramAnnotation[],
  arrows: readonly StepFoldArrow[],
  picture: StepArrowPicture,
  mirrored: readonly (readonly [string, string])[] = []
): KnownDiagramAnnotation[] {
  const circles = marks.filter((mark) => mark.kind === 'circle').map((mark) => mark.from);
  const circled = (point: PicturePoint) =>
    circles.some((circle) => distance(circle, point) <= ON_THE_TAIL);
  const lines = picture.lines ?? [];
  const asLoops: Laid[] = arrows.flatMap((arrow): Laid[] => {
    const mark = marks[arrow.index];
    if (!mark || !LAID_KINDS.has(mark.kind)) return [];
    const keepsDrawn = arrow.keptDrawn === true;
    // A reverse fold's sweep: an arc from the tip, never hooked, its ends set in from the corners as a plain arc's
    // are, and bent a little more where that clears the model; its tail goes on in last, as a plain arc's does.
    if (arrow.sweep) {
      const { set: drawn, way } = setInOnItsWay(
        mark,
        arrow.tail,
        circles,
        picture.onPaper,
        keepsDrawn
      );
      const sweeps = [
        sweepOn(mark, drawn, 1, picture.onPaper),
        sweepOn(mark, drawn, -1, picture.onPaper),
      ] as const;
      return [
        {
          index: arrow.index,
          mark: drawn,
          look: 'arc',
          today: hookSideOf(mark.bend),
          edge: null,
          onTip: null,
          flap: null,
          under: null,
          sweeps,
          plainTip: null,
          way,
          kept: false,
          creased: null,
        },
      ];
    }
    // A fold-and-unfold arrow follows the valley rules — a loop from a tip folded straight across, every other a
    // plain arc with its ends set in (rule 1).
    const valley = mark.kind === 'valley-arrow' || mark.kind === 'fold-unfold-arrow';
    // A mountain arrow between circled points joins them: hooked round the edge, it would leave them.
    const joins = circled(mark.from) || circled(mark.to);
    const mountain = mark.kind === 'mountain-arrow' && !joins;
    // A tip landed behind the paper that stays still: the U stands on it, where it can either way round.
    const across = mountain ? (arrow.across ?? null) : null;
    const onTip =
      across && SIDES.every((side) => tipHookEnds(across, side) !== null) ? across : null;
    const edge = mountain && !onTip ? (arrow.edge ?? null) : null;
    const look: Laid['look'] = onTip
      ? 'edge'
      : mountain && arrow.tip
        ? 'tip'
        : edge
          ? 'edge'
          : valley && mayHook(mark, arrow, circles, picture)
            ? 'hook'
            : 'arc';
    // A valley arrow that does not loop has its ends set in, before its side is chosen; so does a mountain arc from
    // the corner that travels farthest, unless diagrams draw it plain — a squash's, say.
    const fromCorner =
      mark.kind === 'mountain-arrow' && arrow.tail?.on === 'corner' && !arrow.plain;
    const { set: drawn, way } =
      look === 'arc' && (valley || fromCorner)
        ? setInOnItsWay(mark, arrow.tail, circles, picture.onPaper, keepsDrawn)
        : { set: mark, way: null };
    // A tip that lands near: the plain arc its loop gives way to (rule 5), its tail set in along the middle of the tip.
    // Not a tuck's (`pocket`), which keeps its loop (rule 7).
    const { hook: _loop, ...unlooped } = mark;
    const plain =
      look === 'tip' && !mark.pocket && distance(mark.from, mark.to) < SHORTEST_TIP_LOOP
        ? setInOnItsWay(
            { ...unlooped, bend: ARROW_BEND },
            arrow.tail,
            circles,
            picture.onPaper,
            keepsDrawn
          )
        : null;
    return [
      {
        index: arrow.index,
        mark: drawn,
        look,
        today: hookSideOf(mark.bend),
        edge,
        onTip,
        flap: arrow.tail?.on === 'corner' ? arrow.tail.flap : null,
        under: arrow.under ?? null,
        sweeps: null,
        plainTip: plain?.set ?? null,
        way: way ?? plain?.way ?? null,
        kept: false,
        creased: arrow.creased ?? null,
      },
    ];
  });
  if (asLoops.length === 0) return [...marks];
  const { laid, sides } = laidSides(marks, asLoops, picture, mirrored);
  const out = [...marks];
  // The lines the picture draws — its creases and edges, and the step's own lines — a plain arc keeps off (rule 9).
  const stepLines = marks
    .filter((mark) => mark.kind.endsWith('-line'))
    .map((mark) => [mark.from, mark.to] as const);
  const drawnLines = [...(picture.drawnLines ?? []), ...stepLines];
  // And as the page shows them, which an arc moved off one is kept off (rule 9), and a tail is moved off (rule 1).
  const shownLines: PictureLine[] = [
    ...lines,
    ...stepLines.map(([a, b]) => ({ a, b, edge: false })),
  ];
  // The laid arrows rule 9 moves off a line, which bow away from it.
  const slid = new Set<number>();
  for (const [k, arrow] of laid.entries()) {
    const mark = laidMark(arrow, sides[k]!, picture.front);
    // A plain arc, not one between circled points, which it joins: a loop's tail is its tip's, a U's its edge's. Nor
    // a reverse fold's, which its bend keeps off the model: slid off a line its ends lie near, it would cross it.
    const plainArc =
      arrow.look === 'arc' &&
      !arrow.sweeps &&
      mark.kind !== 'fold-unfold-arrow' &&
      !circled(mark.from) &&
      !circled(mark.to);
    const placed = plainArc
      ? offTheLines(mark, drawnLines, shownLines, picture.onPaper, arrow.flap, arrow.way)
      : mark;
    if (placed !== mark) slid.add(k);
    out[arrow.index] = placed;
  }
  // A reverse fold's arc wholly over the model on its side draws no arrow (rule 8); its lines stay.
  const buried = new Set(
    laid.flatMap((arrow, k) => (arrow.sweeps?.[sides[k] === 1 ? 0 : 1].buried ? [arrow.index] : []))
  );
  const shown = laid.flatMap((_, k) => (buried.has(laid[k]!.index) ? [] : [k]));
  const folds = shown.filter((k) => laid[k]!.mark.kind !== 'fold-unfold-arrow');
  const picked = (ks: readonly number[]) =>
    [ks.map((k) => laid[k]!), ks.map((k) => sides[k]!)] as const;
  const { arcs, joined } = edgeArcs(laid, sides, folds, sideLinks(laid, mirrored), slid);
  const obstacles = stepObstacles(out, laid, sides);
  const bowed = bowedOffEdges(out, arcs, joined, obstacles, picture, shownLines);
  const short = stoppedShort(bowed, ...picked(shown));
  const cleared = clearedHeads(short, ...picked(folds), marks, lines, circled, picture.onPaper);
  // Last, a set-in tail goes on in to keep clear of the edges, and off a crease or a fold line (rule 1): its head keeps
  // the place the rules above gave it, on the arc from the tail as set in.
  for (const arrow of laid) {
    const mark = cleared[arrow.index];
    if (!arrow.way || arrow.look !== 'arc' || !mark) continue;
    cleared[arrow.index] = {
      ...mark,
      from: keptClear(mark, arrow.way, picture.onPaper, shownLines),
    };
  }
  return cleared.filter((_, index) => !buried.has(index));
}

/**
 * Rule 9: an arrow does not run along a line the picture already draws. A
 * plain arc whose tail and head both lie within {@link ON_A_LINE} of a crease
 * or an edge — the pieces of one straight line as one — that its chord runs
 * within {@link ALONG_A_LINE} of is moved whole, square to that line, until
 * both its ends are 1.5 mm clear of it, then 2, 2.5 and 3 mm
 * ({@link OFF_A_LINE}): each first toward the side it bows to, then the other
 * way, bowing then to the side it moved to, away from the line (owner,
 * round 6b). It takes the first move that is clean: its tail as drawn (`way`,
 * rule 1) and its head both {@link CLEAR_OF_A_LINE} clear of every other line
 * the page shows (`shown`), and no stretch of the arc as drawn laid along one
 * ({@link runsAlongAnEdge}). Not counted against a move: for its tail, the
 * lines it starts from, its corner's or its edge's, which rule 1 keeps it off
 * as far as it can; for either end, a line the move leaves it as near as it
 * was ({@link nearestMovedTo}) — one it slides along, as a head landing on an
 * edge or a crease square to the arc does, which staying leaves it no clearer
 * of. Where none is clean, it takes the move whose ends lie farthest from the
 * other lines, neither nearer one than {@link LEAST_CLEAR_OF_A_LINE}, with no
 * stretch along one: of two as far, the nearer, the one tried first. No move
 * takes an end off the paper it was on — its tail
 * off the paper that moves (`flap`, where its tail is at a corner of it), its
 * head off the paper the picture draws. Where no move is taken, the arc stays
 * where it was.
 */
function offTheLines(
  mark: KnownDiagramAnnotation,
  lines: readonly (readonly [PicturePoint, PicturePoint])[],
  shown: readonly PictureLine[],
  onPaper: (point: PicturePoint) => boolean,
  flap: readonly (readonly PicturePoint[])[] | null,
  way: TailWay | null
): KnownDiagramAnnotation {
  const tailPaper = flap
    ? (point: PicturePoint) => flap.some((ring) => strictlyInside(ring, point))
    : onPaper;
  const { from, to } = mark;
  const chord = distance(from, to);
  if (!(chord > 0)) return mark;
  const travel: PicturePoint = [(to[0] - from[0]) / chord, (to[1] - from[1]) / chord];
  const apex = arrowApex(from, to, mark.bend ?? 0);
  const bow: PicturePoint = [apex[0] - (from[0] + to[0]) / 2, apex[1] - (from[1] + to[1]) / 2];
  for (const [a, b] of lines) {
    const length = distance(a, b);
    if (!(length > 0)) continue;
    const along: PicturePoint = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    if (Math.abs(travel[0] * along[1] - travel[1] * along[0]) > Math.sin(ALONG_A_LINE)) continue;
    // Square to the line, toward the side the arc bows to.
    const square: PicturePoint = [-along[1], along[0]];
    const toward = dot(bow, square) < 0 ? -1 : 1;
    const normal: PicturePoint = [toward * square[0], toward * square[1]];
    const off = (point: PicturePoint) => dot([point[0] - a[0], point[1] - a[1]], normal);
    // The line's every piece: the mesh draws a crease cut where others cross it.
    const pieces = lines.filter(
      ([p, q]) => Math.abs(off(p)) <= ONE_LINE && Math.abs(off(q)) <= ONE_LINE && distance(p, q) > 0
    );
    const onTheLine = (point: PicturePoint) =>
      pieces.some(([p, q]) => distanceToSegment(point, p, q) <= ON_A_LINE);
    if (!onTheLine(from) || !onTheLine(to)) continue;
    const [tail, head] = [off(from), off(to)];
    // The lines it may not land on: every line the page shows but this one's pieces; its tail, nor those it starts from.
    const others = shown.filter(
      ({ a: p, b: q }) => !(Math.abs(off(p)) <= ONE_LINE && Math.abs(off(q)) <= ONE_LINE)
    );
    const starts = linesThrough(way?.at ?? from, shown);
    const near = others.filter((line) => !starts.some((start) => sameLine(line, start)));
    const drawnTail = (arc: KnownDiagramAnnotation) =>
      way ? keptClear(arc, way, onPaper, shown) : arc.from;
    const stays = drawnTail(mark);
    // How clear of the other lines a moved arc's ends are, as drawn: null where a stretch of it lies along one.
    const clearOfOthers = (arc: KnownDiagramAnnotation): number | null => {
      const tailAt = drawnTail(arc);
      if (runsAlongAnEdge(arcPoints(tailAt, arc.to, arc.bend ?? ARROW_BEND, 48), others))
        return null;
      return Math.min(nearestMovedTo(tailAt, stays, near), nearestMovedTo(arc.to, to, others));
    };
    // Moved by `by` toward the side it bows to; moved the other way, it bows to that side. Null off its paper.
    const moved = (by: number): KnownDiagramAnnotation | null => {
      const shift = (point: PicturePoint): PicturePoint => [
        point[0] + normal[0] * by,
        point[1] + normal[1] * by,
      ];
      const [movedFrom, movedTo] = [shift(from), shift(to)];
      // On its paper, to within a tenth of a millimetre, as an end on its corner or its edge is; and then off it.
      const leaves = (
        paper: (point: PicturePoint) => boolean,
        was: PicturePoint,
        at: PicturePoint
      ) => (paper(was) || roundAbout(was, ON_THE_PAPER).some(paper)) && !paper(at);
      if (leaves(tailPaper, from, movedFrom) || leaves(onPaper, to, movedTo)) return null;
      return {
        ...mark,
        from: movedFrom,
        to: movedTo,
        ...(by < 0 ? { bend: -(mark.bend ?? ARROW_BEND) } : {}),
      };
    };
    // Both ends that far off the line, toward the side it bows to and then the other way, nearest first.
    const moves = OFF_A_LINE.flatMap((each) => [
      each - Math.min(tail, head),
      -(each + Math.max(tail, head)),
    ]);
    let farthest: { arc: KnownDiagramAnnotation; clear: number } | null = null;
    for (const by of moves) {
      const arc = moved(by);
      const clear = arc ? clearOfOthers(arc) : null;
      if (!arc || clear === null) continue;
      if (clear >= CLEAR_OF_A_LINE - 1e-12) return arc;
      // The nearer move where two leave their ends as far from the lines: rounding decides no tie.
      if (clear >= LEAST_CLEAR_OF_A_LINE - 1e-12 && clear > (farthest?.clear ?? -Infinity) + 1e-12)
        farthest = { arc, clear };
    }
    return farthest?.arc ?? mark;
  }
  return mark;
}

/** The lines among `lines` that pass through `point`, to within {@link ONE_LINE}. */
function linesThrough(point: PicturePoint, lines: readonly PictureLine[]): PictureLine[] {
  return lines.filter(({ a, b }) => distanceToSegment(point, a, b) <= ONE_LINE);
}

/** Whether two pieces of the picture lie on one straight line, to within {@link ONE_LINE}: a line the mesh cut. */
function sameLine(piece: PictureLine, line: PictureLine): boolean {
  const length = distance(line.a, line.b);
  if (!(length > 0)) return false;
  const off = ([u, v]: PicturePoint) =>
    Math.abs(
      (line.b[0] - line.a[0]) * (v - line.a[1]) - (line.b[1] - line.a[1]) * (u - line.a[0])
    ) / length;
  return off(piece.a) <= ONE_LINE && off(piece.b) <= ONE_LINE;
}

/** A side's terms but `clear`, for an arrow: an edge hook's only the way its edge is longer. */
type OwnTerms = Omit<SideScore, 'clear'>;

/**
 * The side an arrow is laid on before the step's other marks are weighed: an
 * edge hook's by its edge ({@link preferredEdgeSide}); any other's, a U
 * standing on a tip among them — it stands either way round — the side it was
 * laid with.
 */
function startingSide(arrow: Laid): Side {
  return arrow.edge ? preferredEdgeSide(arrow.edge, arrow.today) : arrow.today;
}

/**
 * The laid arrows and their sides (rule 5 and {@link chosenSides}): a tip
 * loop too short to read (`plainTip`) drawn as its plain arc, on the side the
 * loop is laid on with the step's other arrows — laid first as loops — and
 * kept there; then every other arrow's side chosen again round it. `mirrored`
 * as {@link chosenSides} takes it.
 */
function laidSides(
  marks: readonly KnownDiagramAnnotation[],
  asLoops: readonly Laid[],
  picture: StepArrowPicture,
  mirrored: readonly (readonly [string, string])[]
): { laid: readonly Laid[]; sides: Side[] } {
  const loopSides = chosenSides(marks, asLoops, picture, mirrored);
  if (asLoops.every((arrow) => !arrow.plainTip)) return { laid: asLoops, sides: loopSides };
  const laid = asLoops.map((arrow, k): Laid => {
    if (!arrow.plainTip) return arrow;
    const side = loopSides[k]!;
    return {
      ...arrow,
      mark: { ...arrow.plainTip, bend: side * ARROW_BEND },
      look: 'arc',
      today: side,
      plainTip: null,
      kept: true,
    };
  });
  return { laid, sides: chosenSides(marks, laid, picture, mirrored) };
}

/**
 * Every laid arrow's side: rule 2 for each, rule 3 for turns and mirrored
 * pairs — two arrows whose ends mirror, or of folds that mirror (`mirrored`,
 * by their marks' ids) — and a lone mountain arc on the side it was laid
 * with. A turn starts on the side most of its arrows were laid with. Each
 * group that turns and mirrored pairs join is chosen against the others'
 * latest sides, round after round, until none changes. An arrow `kept` on its
 * side joins no turn nor pair, and stays on it.
 */
function chosenSides(
  marks: readonly KnownDiagramAnnotation[],
  laid: readonly Laid[],
  picture: StepArrowPicture,
  mirrored: readonly (readonly [string, string])[]
): Side[] {
  const sides: Side[] = laid.map(startingSide);
  const { turns, turnOf, mirrors } = sideLinks(laid, mirrored);
  // Rule 3: turns, each on one side — the side most of it has, its first arrow's where they tie.
  for (const turn of turns) {
    const lead = turn.filter((k) => sides[k] === 1).length * 2 - turn.length;
    const side: Side = lead === 0 ? sides[turn[0]!]! : lead > 0 ? 1 : -1;
    for (const k of turn) sides[k] = side;
  }
  // A lone mountain arc keeps its side; every other arrow, and a mountain arc in a pair or a turn, is chosen.
  const chosen = laid.map(
    (arrow, k) =>
      !arrow.kept &&
      (arrow.mark.kind === 'valley-arrow' ||
        arrow.sweeps !== null ||
        arrow.mark.kind === 'fold-unfold-arrow' ||
        arrow.look === 'edge' ||
        arrow.look === 'tip' ||
        turnOf[k]! >= 0 ||
        mirrors.some(([i, j]) => i === k || j === k))
  );
  // A turn's arrows are chosen together, each tied to its first.
  const tied = turns.flatMap((turn) => turn.slice(1).map((k): [number, number] => [turn[0]!, k]));
  const groups = groupsOf(laid.length, [...mirrors, ...tied]).filter((group) => chosen[group[0]!]);
  const indices = new Set(laid.map((arrow) => arrow.index));
  const fixed = marks.flatMap((mark, index) => {
    const obstacle = indices.has(index) ? null : markObstacle(mark);
    return obstacle ? [obstacle] : [];
  });
  const own: OwnTerms[][] = laid.map((arrow) =>
    SIDES.map((side) =>
      arrow.sweeps
        ? sweepTerms(arrow.sweeps[side === 1 ? 0 : 1], side, arrow.today)
        : arrow.look === 'tip'
          ? tipTerms(
              arrow.mark.from,
              arrow.mark.to,
              side,
              arrow.today,
              picture.onPaper,
              (arrow.mark.behind?.from ?? 0) > 0
            )
          : arrow.look === 'edge'
            ? {
                loop: 0,
                inSight: 0,
                creased: 0,
                paper: 0,
                down: 0,
                kept: side === startingSide(arrow) ? 1 : 0,
              }
            : ownTerms(
                {
                  from: arrow.mark.from,
                  to: arrow.mark.to,
                  bend: arrow.mark.bend ?? ARROW_BEND,
                  hook: arrow.look === 'hook',
                  ...(arrow.flap ? { flap: arrow.flap } : {}),
                  ...(arrow.creased ? { creased: arrow.creased } : {}),
                },
                side,
                picture
              )
    )
  );
  for (let round = 0; round < ROUNDS; round += 1) {
    let changed = false;
    for (const group of groups) {
      const outside = [
        ...fixed,
        ...laid.flatMap((arrow, k) => (group.includes(k) ? [] : [laidObstacle(arrow, sides[k]!)])),
      ];
      const best = bestSides(group, laid, sides, mirrors, turnOf, own, outside, picture.frame);
      for (const [n, k] of group.entries()) {
        if (sides[k] !== best[n]) changed = true;
        sides[k] = best[n]!;
      }
    }
    if (!changed) break;
  }
  return sides;
}

/** Rule 3's turns and mirrored pairs among the laid arrows ({@link sideLinks}), by their places among them. */
interface SideLinks {
  /** The turns, none of whose arrows is kept on its side, each in the order the turn takes them ({@link turnGroups}). */
  turns: number[][];
  /** Each arrow's turn among `turns`; −1 for none. */
  turnOf: number[];
  /** The mirrored pairs. */
  mirrors: [number, number][];
}

/**
 * Rule 3's turns ({@link turnGroups}) and mirrored pairs: two arrows laid
 * alike whose ends mirror each other, or of folds that mirror (`mirrored`, by
 * their marks' ids) — never two of one turn, which keeps its turn. An arrow
 * `kept` on its side is in neither.
 */
function sideLinks(
  laid: readonly Laid[],
  mirrored: readonly (readonly [string, string])[]
): SideLinks {
  const turns = turnGroups(laid).filter((turn) => turn.every((k) => !laid[k]!.kept));
  const turnOf = laid.map((_, k) => turns.findIndex((turn) => turn.includes(k)));
  const folds = new Set(mirrored.map(([a, b]) => `${a} ${b}`));
  const foldsMirror = (a: Laid, b: Laid) =>
    folds.has(`${a.mark.id} ${b.mark.id}`) || folds.has(`${b.mark.id} ${a.mark.id}`);
  const mirrors: [number, number][] = [];
  for (let i = 0; i < laid.length; i += 1) {
    for (let j = i + 1; j < laid.length; j += 1) {
      const [a, b] = [laid[i]!, laid[j]!];
      if (!alike(a, b) || a.kept || b.kept || (turnOf[i]! >= 0 && turnOf[i] === turnOf[j]))
        continue;
      if (foldsMirror(a, b) || mirroredEnds(a.mark, b.mark)) mirrors.push([i, j]);
    }
  }
  return { turns, turnOf, mirrors };
}

/**
 * The groups `links` join — mirrored pairs, a turn's arrows tied together —
 * each in the order of its arrows; a lone arrow its own.
 */
function groupsOf(count: number, links: readonly [number, number][]): number[][] {
  const root = Array.from({ length: count }, (_, k) => k);
  const find = (k: number): number => (root[k] === k ? k : (root[k] = find(root[k]!)));
  for (const [i, j] of links) root[find(j)] = find(i);
  const groups = new Map<number, number[]>();
  for (let k = 0; k < count; k += 1) {
    const group = groups.get(find(k)) ?? [];
    group.push(k);
    groups.set(find(k), group);
  }
  return [...groups.values()];
}

/** Compares two lists of terms in order: positive when `a` is better. */
function compareTerms(a: readonly number[], b: readonly number[]): number {
  for (let k = 0; k < a.length; k += 1) {
    const difference = (a[k] ?? 0) - (b[k] ?? 0);
    if (Math.abs(difference) > 1e-12) return difference;
  }
  return 0;
}

/**
 * A group's best sides against everything outside it, a turn's arrows always
 * on one side (`turnOf`, each arrow's turn among the step's, −1 for none):
 * fewest crossings between its own arrows, then the most mirrored pairs kept
 * mirrored, then rule 2's terms summed over it. The sides it has are kept
 * where nothing is better.
 */
function bestSides(
  group: readonly number[],
  laid: readonly Laid[],
  sides: readonly Side[],
  mirrors: readonly [number, number][],
  turnOf: readonly number[],
  own: readonly (readonly OwnTerms[])[],
  outside: readonly StepObstacle[],
  frame: PictureFrame
): Side[] {
  const pairs = mirrors
    .filter(([i]) => group.includes(i))
    .map(([i, j]) => [group.indexOf(i), group.indexOf(j)] as const);
  const current = group.map((k) => sides[k]!);
  let best = current;
  let bestTerms: number[] | null = null;
  for (const option of sideOptions(unitsOf(group, turnOf), pairs, current)) {
    const drawn = group.map((k, n) => laidObstacle(laid[k]!, option[n]!));
    let crossings = 0;
    for (let n = 0; n < drawn.length; n += 1) {
      for (let m = n + 1; m < drawn.length; m += 1) {
        const [p, q] = [drawn[n]!, drawn[m]!];
        if (curvesCross(p.points, p.ends, q.points, q.ends)) crossings += 1;
      }
    }
    const mirrored = pairs.filter(([n, m]) => option[n] === -option[m]!).length;
    // Rule 2's terms in their order (`SideScore`), summed over the group.
    const sums = [0, 0, 0, 0, 0, 0, 0];
    for (const [n, k] of group.entries()) {
      const arrow = laid[k]!;
      const terms = own[k]![option[n] === 1 ? 0 : 1]!;
      const others = [...outside, ...drawn.filter((_, m) => m !== n)];
      // An edge hook's place is its edge's, whatever is near: only the way it runs is chosen.
      const clear =
        arrow.look === 'edge' || clearOf(drawn[n]!.points, drawn[n]!.ends, frame, others);
      sums[0] += terms.loop;
      sums[1] += terms.inSight;
      sums[2] += clear ? 1 : 0;
      sums[3] += terms.creased;
      sums[4] += terms.paper;
      sums[5] += terms.down;
      sums[6] += terms.kept;
    }
    const terms = [-crossings, mirrored, ...sums];
    const compared = bestTerms === null ? 1 : compareTerms(terms, bestTerms);
    if (compared > 0 || (compared === 0 && sameSides(option, current))) {
      best = option;
      bestTerms = terms;
    }
  }
  return best;
}

const sameSides = (a: readonly Side[], b: readonly Side[]) => a.every((side, k) => side === b[k]);

const flipped = (side: Side): Side => (side === 1 ? -1 : 1);

/**
 * What each of a group's arrows takes its side with, numbered from 0 in the
 * order the group comes to them: a turn's arrows (`turnOf`) one between them,
 * any other arrow its own.
 */
function unitsOf(group: readonly number[], turnOf: readonly number[]): number[] {
  const numbered = new Map<number, number>();
  return group.map((k) => {
    // A turn's key below 0, clear of every arrow's own.
    const key = turnOf[k]! >= 0 ? -1 - turnOf[k]! : k;
    if (!numbered.has(key)) numbered.set(key, numbered.size);
    return numbered.get(key)!;
  });
}

/**
 * The sides a group is tried with, its n-th arrow taking the side of
 * `units[n]` ({@link unitsOf}): every way for a group of few units; for more,
 * its sides as they are and the two ways that mirror every pair, read across
 * its pairs from its first arrow's unit.
 */
function sideOptions(
  units: readonly number[],
  pairs: readonly (readonly [number, number])[],
  current: readonly Side[]
): Side[][] {
  const count = units.reduce((most, unit) => Math.max(most, unit + 1), 0);
  if (count <= TRIED_EVERY_WAY) {
    return Array.from({ length: 2 ** count }, (_, bits) =>
      units.map((unit): Side => ((bits >> unit) & 1 ? -1 : 1))
    );
  }
  const mirrored: Side[] = Array.from({ length: count }, () => 1);
  const first = units[0] ?? 0;
  const seen = new Set([first]);
  const queue = [first];
  while (queue.length > 0) {
    const unit = queue.shift()!;
    for (const [a, b] of pairs) {
      const [p, q] = [units[a]!, units[b]!];
      const other = p === unit ? q : q === unit ? p : null;
      if (other === null || seen.has(other)) continue;
      mirrored[other] = flipped(mirrored[unit]!);
      seen.add(other);
      queue.push(other);
    }
  }
  const way = units.map((unit) => mirrored[unit]!);
  return [[...current], way, way.map(flipped)];
}

/** The way a laid arrow arrives at its tip, as a unit vector. */
function endDirection(
  mark: KnownDiagramAnnotation,
  look: Laid['look'],
  side: Side
): PicturePoint | null {
  const { from, to } = mark;
  if (look === 'hook' || look === 'tip') {
    const cubic = look === 'tip' ? tipLoop(from, to, side)?.[1] : hookCubic(from, to, side);
    if (!cubic) return null;
    const [, , handle, tip] = cubic;
    const length = Math.hypot(tip.x - handle.x, tip.y - handle.y);
    return length > 0 ? [(tip.x - handle.x) / length, (tip.y - handle.y) / length] : null;
  }
  // An arc arrives turned from its chord, away from its bow, by the angle it leaves at: 2·atan(2·bend).
  const chord = distance(from, to);
  const left = leftOf([to[0] - from[0], to[1] - from[1]]);
  if (!(chord > 0) || !left) return null;
  const bend = mark.bend ?? 0;
  const turn = 2 * Math.atan(2 * Math.abs(bend));
  const bow = Math.sign(bend) || 1;
  const along: PicturePoint = [(to[0] - from[0]) / chord, (to[1] - from[1]) / chord];
  return [
    Math.cos(turn) * along[0] - Math.sin(turn) * bow * left[0],
    Math.cos(turn) * along[1] - Math.sin(turn) * bow * left[1],
  ];
}

/**
 * Rule 6: arrows whose heads land within {@link HEADS_MEET} of one another —
 * a rabbit ear's pair, a mirrored pair — each stop {@link STOP_SHORT} short,
 * pulled back along the way they arrive, so the two heads do not run into
 * each other. An edge hook's tip is its edge's, and is left where it is.
 */
function stoppedShort(
  marks: KnownDiagramAnnotation[],
  laid: readonly Laid[],
  sides: readonly Side[]
): KnownDiagramAnnotation[] {
  const ears = laid.flatMap((arrow, k) =>
    arrow.look === 'edge' ? [] : [{ arrow, side: sides[k]! }]
  );
  const meeting = new Set<number>();
  for (let n = 0; n < ears.length; n += 1) {
    for (let m = n + 1; m < ears.length; m += 1) {
      const [a, b] = [marks[ears[n]!.arrow.index]!, marks[ears[m]!.arrow.index]!];
      if (distance(a.to, b.to) < HEADS_MEET) {
        meeting.add(n);
        meeting.add(m);
      }
    }
  }
  const out = [...marks];
  for (const n of meeting) {
    const { arrow, side } = ears[n]!;
    const mark = marks[arrow.index]!;
    const way = endDirection(mark, arrow.look, side);
    if (!way) continue;
    out[arrow.index] = {
      ...mark,
      to: [mark.to[0] - way[0] * STOP_SHORT, mark.to[1] - way[1] * STOP_SHORT],
    };
  }
  return out;
}

// Rules 10 and 11: arcs bowed off the paper's edges, and heads kept off the picture's lines.

/** How far an arrowhead's tip and barbs keep from every line the picture draws but the fold line its arrow crosses. */
const HEAD_CLEARANCE = mm(1.5);
/**
 * The farthest a head is moved to keep clear, and the step its moves are
 * tried at. Farther, it no longer shows where the paper lands: a head that
 * cannot clear within this stays where it was.
 */
const MOST_HEAD_MOVE = mm(2.5);
/**
 * The farthest a head is pulled back along an arrow that comes in from off
 * the paper, which only shortens it: at most a quarter of its length.
 */
const MOST_PULL_BACK = mm(4);
const HEAD_MOVE_STEP = mm(0.25);
/** The ways a head is moved besides straight in from the line it is nearest and back along its arrow: turned from straight in. */
const HEAD_MOVE_TURNS = [15, -15, 30, -30, 45, -45, 60, -60, 75, -75].map(
  (degrees) => (degrees * Math.PI) / 180
);
/** An arrowhead as the canvas draws it (every page prints it at one size): tip to barbs, and half its width. */
const HEAD_LENGTH = DIAGRAM_ARROWHEAD_INK.length * INK_UNITS;
const HEAD_HALF = HEAD_LENGTH / ARROWHEAD_ASPECT;
/** How far in front of its notch a head's tip stands. */
const HEAD_REACH = HEAD_LENGTH * (1 - ARROWHEAD_NOTCH);
/** How much farther a mountain fold's one barb stands out than a filled head's (`halfArrowheadCorners`). */
const MOUNTAIN_BARB_SPREAD = 1.8;
/** An arrow's line keeps this far off an edge of the paper it runs along, for longer than this, within this angle of it. */
const ALONG_AN_EDGE = mm(1);
const LONGEST_ALONG = mm(3);
const ALONG_ANGLE = (10 * Math.PI) / 180;
/**
 * The bows, sagitta over chord, an arc that runs along an edge is raised
 * through (rule 10), least first: a reverse fold's (rule 8), from an arc's own
 * 0.134 by 0.01 up to the same cap, 0.25 — a little more bend to clear the
 * model, never so much that it swings wide of it (owner, round 6b).
 */
const RAISED_BOWS = SWEEP_BENDS;
/** How far apart an arc is read, along it, for where it crosses the paper's outline (rule 10). */
const OUTLINE_STEP = mm(0.25);
/** A line this near parallel to a fold line, and this near it, lies along it: a crease the fold folds on. */
const ALONG_THE_FOLD = { angle: (2 * Math.PI) / 180, distance: mm(0.2) } as const;

/** A laid arrow's curve as drawn, tail first. */
function drawnCurve(mark: KnownDiagramAnnotation, look: Laid['look'], side: Side): Polyline {
  const { from, to } = mark;
  if (look === 'tip') return tipLoopPoints(from, to, side);
  if (look === 'hook') {
    const cubic = hookCubic(from, to, side);
    return cubic ? cubicPoints(cubic, 48) : [from, to];
  }
  return arcPoints(from, to, mark.bend ?? side * ARROW_BEND, 48);
}

/** The point `length` back along a curve from its end. */
function pointBack(curve: Polyline, length: number): PicturePoint {
  let left = length;
  for (let k = curve.length - 1; k > 0; k -= 1) {
    const [p, q] = [curve[k]!, curve[k - 1]!];
    const step = distance(p, q);
    if (step >= left && step > 0) {
      const t = left / step;
      return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    }
    left -= step;
  }
  return curve[0]!;
}

/**
 * A head's outline at the end of `curve`, its tip on the end: a filled head's
 * tip and two barbs, or a mountain fold's tip, its one barb on the outside of
 * the curve, and its notch. Null for a curve of no length.
 */
function headCorners(curve: Polyline, mountain: boolean): PicturePoint[] | null {
  const tip = curve[curve.length - 1];
  if (!tip) return null;
  const notch = pointBack(curve, HEAD_REACH);
  const reach = distance(notch, tip);
  if (!(reach > 0)) return null;
  const way: PicturePoint = [(tip[0] - notch[0]) / reach, (tip[1] - notch[1]) / reach];
  const left: PicturePoint = [way[1], -way[0]];
  const base: PicturePoint = [tip[0] - way[0] * HEAD_LENGTH, tip[1] - way[1] * HEAD_LENGTH];
  const barb = (by: number): PicturePoint => [base[0] + left[0] * by, base[1] + left[1] * by];
  if (!mountain) return [tip, barb(HEAD_HALF), barb(-HEAD_HALF)];
  // The curve turns toward its centre; the one barb stands on the other side.
  const before = pointBack(curve, 2 * HEAD_REACH);
  const turn = dot(way, [notch[1] - before[1], -(notch[0] - before[0])]);
  const spread = HEAD_HALF * MOUNTAIN_BARB_SPREAD;
  if (Math.abs(turn) < 1e-12) return [tip, barb(spread), notch, barb(-spread)];
  return [tip, barb(turn > 0 ? -spread : spread), notch];
}

/** Whether a point lies inside a polygon, by the even-odd rule. */
function insidePolygon(polygon: readonly PicturePoint[], [x, y]: PicturePoint): boolean {
  let inside = false;
  for (let k = 0, j = polygon.length - 1; k < polygon.length; j = k, k += 1) {
    const [ax, ay] = polygon[k]!;
    const [bx, by] = polygon[j]!;
    if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside;
  }
  return inside;
}

/** How near a segment comes to a head's outline: 0 where it crosses it or lies inside. */
function headToSegment(head: readonly PicturePoint[], a: PicturePoint, b: PicturePoint): number {
  if (insidePolygon(head, a) || insidePolygon(head, b)) return 0;
  let least = Infinity;
  for (let k = 0; k < head.length; k += 1) {
    const [p, q] = [head[k]!, head[(k + 1) % head.length]!];
    if (crossing(p, q, a, b) !== null) return 0;
    least = Math.min(
      least,
      distanceToSegment(p, a, b),
      distanceToSegment(a, p, q),
      distanceToSegment(b, p, q)
    );
  }
  return least;
}

/** Whether a line of the picture lies along the line through `a` and `b`, as a crease a fold folds on does. */
function alongLine(line: PictureLine, a: PicturePoint, b: PicturePoint): boolean {
  const length = distance(a, b);
  const own = distance(line.a, line.b);
  if (!(length > 0) || !(own > 0)) return false;
  const way: PicturePoint = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const cross = Math.abs(
    ((line.b[0] - line.a[0]) * way[1] - (line.b[1] - line.a[1]) * way[0]) / own
  );
  if (cross > Math.sin(ALONG_THE_FOLD.angle)) return false;
  const off = (p: PicturePoint) => Math.abs((p[0] - a[0]) * way[1] - (p[1] - a[1]) * way[0]);
  return off(line.a) <= ALONG_THE_FOLD.distance && off(line.b) <= ALONG_THE_FOLD.distance;
}

/**
 * Rule 11: where a head that comes nearer a line than
 * {@link HEAD_CLEARANCE} moves to — straight in from the line it is nearest,
 * toward its own shaft, or back along its arrow, by the least that clears
 * every line; failing that, turned from straight in by up to 75°; failing
 * both, the least that clears the edges and fold lines alone, where it is
 * not clear of those already. Never across one of `barriers`, nor onto or off
 * the paper. Null where it is clear, or nothing within {@link MOST_HEAD_MOVE}
 * clears it.
 */
function clearedHead(
  mark: KnownDiagramAnnotation,
  look: Laid['look'],
  side: Side,
  lines: readonly PictureLine[],
  onPaper: (point: PicturePoint) => boolean,
  barriers: readonly PictureLine[],
  folds: readonly PictureLine[]
): PicturePoint | null {
  const mountain = mark.kind === 'mountain-arrow';
  const reach = Math.max(MOST_HEAD_MOVE, MOST_PULL_BACK) + HEAD_LENGTH + HEAD_CLEARANCE * 2;
  const near = lines.filter((line) => distanceToSegment(mark.to, line.a, line.b) <= reach);
  if (near.length === 0) return null;
  const headAt = (to: PicturePoint) =>
    headCorners(drawnCurve({ ...mark, to }, look, side), mountain);
  const clearance = (head: readonly PicturePoint[], among: readonly PictureLine[]) =>
    among.reduce((least, line) => Math.min(least, headToSegment(head, line.a, line.b)), Infinity);
  const head = headAt(mark.to);
  if (!head || clearance(head, near) >= HEAD_CLEARANCE) return null;
  let nearest = near[0]!;
  for (const line of near) {
    if (headToSegment(head, line.a, line.b) < headToSegment(head, nearest.a, nearest.b))
      nearest = line;
  }
  const curve = drawnCurve(mark, look, side);
  const shaft = pointBack(curve, HEAD_LENGTH * 1.5);
  const normal = leftOf([nearest.b[0] - nearest.a[0], nearest.b[1] - nearest.a[1]]);
  if (!normal) return null;
  const shaftSide = dot([shaft[0] - nearest.a[0], shaft[1] - nearest.a[1]], normal);
  // A tip on the paper's outline lands on that paper.
  const startsOnPaper = [
    [0, 0],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ].some(([du, dv]) => onPaper([mark.to[0] + du! * mm(0.1), mark.to[1] + dv! * mm(0.1)]));
  // A head that lands off the paper moves out, to the side of the line its point is on, so it still shows where the
  // paper lands; any other toward its own shaft.
  const pointSide = dot([mark.to[0] - nearest.a[0], mark.to[1] - nearest.a[1]], normal);
  const out = startsOnPaper || Math.abs(pointSide) < mm(0.05) ? null : pointSide > 0 ? 1 : -1;
  const inward: PicturePoint =
    (out ?? (shaftSide >= 0 ? 1 : -1)) === 1 ? normal : [-normal[0], -normal[1]];
  const turned = (angle: number): PicturePoint => [
    inward[0] * Math.cos(angle) - inward[1] * Math.sin(angle),
    inward[0] * Math.sin(angle) + inward[1] * Math.cos(angle),
  ];
  // Back along the arrow: toward its shaft.
  const toShaft = distance(shaft, mark.to);
  const back: PicturePoint[] =
    toShaft > 0 ? [[(shaft[0] - mark.to[0]) / toShaft, (shaft[1] - mark.to[1]) / toShaft]] : [];
  const ways: PicturePoint[] = [inward, ...back, ...HEAD_MOVE_TURNS.map(turned)];
  const edges = near.filter((line) => line.edge);
  const tiers = [near, ...(clearance(head, edges) < HEAD_CLEARANCE ? [edges] : [])];
  // It stays on the paper where it lands there, or off it, and crosses no line the picture draws, its fold line's
  // included: it still points at the piece of the picture it did. Pulled back along its arrow it only falls short:
  // it may cross what the arrow crosses, but a fold line, and leave the paper its shaft comes from off.
  const crosses = (to: PicturePoint, by: number, among: readonly PictureLine[]) =>
    among.some((line) => {
      const t = crossing(mark.to, to, line.a, line.b);
      return t !== null && t * by > mm(0.05);
    });
  const shaftOnPaper = onPaper(shaft);
  const fair = (to: PicturePoint, by: number, way: PicturePoint) =>
    way === back[0]
      ? (onPaper(to) === startsOnPaper || !shaftOnPaper) && !crosses(to, by, folds)
      : onPaper(to) === startsOnPaper && !crosses(to, by, barriers);
  // Back along an arrow that comes in from off the paper it may go farther, to a quarter of the arrow's length.
  const mostBack = shaftOnPaper
    ? MOST_HEAD_MOVE
    : Math.max(MOST_HEAD_MOVE, Math.min(MOST_PULL_BACK, distance(mark.from, mark.to) / 4));
  const most = Math.max(MOST_HEAD_MOVE, mostBack);
  for (const among of tiers) {
    for (let by = HEAD_MOVE_STEP; by <= most + 1e-12; by += HEAD_MOVE_STEP) {
      for (const way of ways) {
        if (by > (way === back[0] ? mostBack : MOST_HEAD_MOVE) + 1e-12) continue;
        const to: PicturePoint = [mark.to[0] + way[0] * by, mark.to[1] + way[1] * by];
        const moved = headAt(to);
        if (moved && fair(to, by, way) && clearance(moved, among) >= HEAD_CLEARANCE) return to;
      }
    }
  }
  return null;
}

/**
 * Rule 11: every head kept clear of the picture's lines — its tip
 * and barbs {@link HEAD_CLEARANCE} from every edge of the paper, crease and
 * fold line the picture draws, but the fold line its arrow crosses and the
 * creases along it ({@link clearedHead}). Mirrored pairs move as mirror
 * images: the one that moved farther, mirrored onto the other. Not a U, whose
 * head goes under its edge; not a tuck's head, which goes in its pocket; not
 * a head on a circled point, which the arrow joins.
 */
function clearedHeads(
  marks: KnownDiagramAnnotation[],
  laid: readonly Laid[],
  sides: readonly Side[],
  step: readonly KnownDiagramAnnotation[],
  lines: readonly PictureLine[],
  circled: (point: PicturePoint) => boolean,
  onPaper: (point: PicturePoint) => boolean
): KnownDiagramAnnotation[] {
  const folds = step.filter(
    (mark) =>
      mark.kind === 'valley-line' || mark.kind === 'mountain-line' || mark.kind === 'uncreased-line'
  );
  const moved = new Map<number, PicturePoint>();
  const foldLines = folds.map((fold) => ({ a: fold.from, b: fold.to, edge: false }));
  const barriers: PictureLine[] = [...lines, ...foldLines];
  for (const [k, arrow] of laid.entries()) {
    if (arrow.look === 'edge') continue;
    const mark = marks[arrow.index]!;
    if (mark.pocket || circled(mark.to)) continue;
    const crossed = folds.filter(
      (fold) => crossing(mark.from, mark.to, fold.from, fold.to) !== null
    );
    const kept: PictureLine[] = [
      ...lines.filter((line) => !crossed.some((fold) => alongLine(line, fold.from, fold.to))),
      ...folds
        .filter((fold) => !crossed.includes(fold))
        .map((fold) => ({ a: fold.from, b: fold.to, edge: true })),
    ];
    const to = clearedHead(mark, arrow.look, sides[k]!, kept, onPaper, barriers, foldLines);
    if (to) moved.set(k, [to[0] - mark.to[0], to[1] - mark.to[1]]);
  }
  for (const [i, a] of laid.entries()) {
    for (const [j, b] of laid.entries()) {
      if (j <= i || !alike(a, b)) continue;
      const [p, q] = [marks[a.index]!, marks[b.index]!];
      if (!mirroredEnds(p, q)) continue;
      const [u, v] = [moved.get(i), moved.get(j)];
      const [lu, lv] = [u ? Math.hypot(u[0], u[1]) : 0, v ? Math.hypot(v[0], v[1]) : 0];
      if (!(lu > 0) && !(lv > 0)) continue;
      // Across the perpendicular bisector of the two tails.
      const apart = distance(p.from, q.from);
      const w: PicturePoint = [(q.from[0] - p.from[0]) / apart, (q.from[1] - p.from[1]) / apart];
      const mirror = (d: PicturePoint): PicturePoint => {
        const by = 2 * dot(d, w);
        return [d[0] - w[0] * by, d[1] - w[1] * by];
      };
      if (lu >= lv) moved.set(j, mirror(u!));
      else moved.set(i, mirror(v!));
    }
  }
  const out = [...marks];
  for (const [k, d] of moved) {
    const index = laid[k]!.index;
    const mark = out[index]!;
    out[index] = { ...mark, to: [mark.to[0] + d[0], mark.to[1] + d[1]] };
  }
  return out;
}

/**
 * Rule 10: whether a curve runs along an edge of the paper —
 * within {@link ALONG_AN_EDGE} of it and {@link ALONG_ANGLE} of its way —
 * for more than {@link LONGEST_ALONG}, an edge's pieces read as one.
 */
function runsAlongAnEdge(curve: Polyline, edges: readonly PictureLine[]): boolean {
  let run = 0;
  for (let k = 1; k < curve.length; k += 1) {
    const [p, q] = [curve[k - 1]!, curve[k]!];
    const step = distance(p, q);
    if (!(step > 0)) continue;
    const middle: PicturePoint = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const way: PicturePoint = [(q[0] - p[0]) / step, (q[1] - p[1]) / step];
    const along = edges.some(({ a, b }) => {
      const length = distance(a, b);
      if (!(length > 0) || distanceToSegment(middle, a, b) > ALONG_AN_EDGE) return false;
      return (
        Math.abs(dot(way, [(b[0] - a[0]) / length, (b[1] - a[1]) / length])) >=
        Math.cos(ALONG_ANGLE)
      );
    });
    run = along ? run + step : 0;
    if (run > LONGEST_ALONG) return true;
  }
  return false;
}

/** A plain arc as rule 10 bows it off the edges ({@link edgeArcs}). */
interface EdgeArc {
  /** Where its mark is among the step's marks. */
  index: number;
  /** Its tail's way in (rule 1), along which its tail is drawn kept clear; null for a tail that keeps its place. */
  way: TailWay | null;
  /** The side it was laid on, for an arc whose bend says none. */
  side: Side;
  /**
   * Whether the rules that set its side let it bow to the other: it is in no
   * turn (rule 3), not kept on its loop's side (rule 5), and not moved off a
   * line, which it bows away from (rule 9).
   */
  free: boolean;
}

/**
 * The plain arcs rule 10 bows off the edges — of the laid arrows at `ks`, those
 * neither looped nor a reverse fold's — and the links between them, by their
 * places in that list, of rule 3's mirrored pairs (`links`), which it bows
 * together. `slid`: the laid arrows rule 9 moved off a line.
 */
function edgeArcs(
  laid: readonly Laid[],
  sides: readonly Side[],
  ks: readonly number[],
  links: SideLinks,
  slid: ReadonlySet<number>
): { arcs: EdgeArc[]; joined: [number, number][] } {
  const plain = ks.filter((k) => laid[k]!.look === 'arc' && !laid[k]!.sweeps);
  const place = new Map(plain.map((k, n) => [k, n]));
  const joined = links.mirrors.flatMap(([i, j]): [number, number][] => {
    const [p, q] = [place.get(i), place.get(j)];
    return p === undefined || q === undefined ? [] : [[p, q]];
  });
  const arcs = plain.map((k): EdgeArc => ({
    index: laid[k]!.index,
    way: laid[k]!.way,
    side: sides[k]!,
    free: links.turnOf[k]! < 0 && !laid[k]!.kept && !slid.has(k),
  }));
  return { arcs, joined };
}

/**
 * What each of the step's marks is to an arc beside it (rule 2): a laid U as
 * it is drawn ({@link laidObstacle}), any other mark as it now lies
 * ({@link markObstacle}).
 */
function stepObstacles(
  marks: readonly KnownDiagramAnnotation[],
  laid: readonly Laid[],
  sides: readonly Side[]
): (StepObstacle | null)[] {
  const us = new Map(
    laid.flatMap((arrow, k) =>
      arrow.look === 'edge' ? [[arrow.index, laidObstacle(arrow, sides[k]!)] as const] : []
    )
  );
  return marks.map((mark, index) => us.get(index) ?? markObstacle(mark));
}

/** A plain arc rule 10 weighs: as the rules before it left it, and as it is drawn so. */
interface WeighedArc {
  arc: EdgeArc;
  /** Its mark, its tail as set in. */
  mark: KnownDiagramAnnotation;
  /** Its mark as drawn, its tail kept clear (rule 1). */
  drawn: KnownDiagramAnnotation;
}

/** `mark` bowed by `bend`, from its tail as drawn: kept clear as rule 1 keeps it ({@link keptClear}). */
function drawnArc(
  mark: KnownDiagramAnnotation,
  way: TailWay | null,
  bend: number,
  onPaper: (point: PicturePoint) => boolean,
  lines: readonly PictureLine[]
): KnownDiagramAnnotation {
  const bowed = { ...mark, bend };
  return way ? { ...bowed, from: keptClear(bowed, way, onPaper, lines) } : bowed;
}

/** A drawn arc's points, tail first. */
const arcOf = ({ from, to, bend }: KnownDiagramAnnotation) =>
  arcPoints(from, to, bend ?? ARROW_BEND, 48);

/**
 * Rule 10: a plain arc that runs along an edge of the paper as it is drawn —
 * from its tail as rule 1 keeps it clear ({@link keptClear}) — within
 * {@link ALONG_AN_EDGE} of it and {@link ALONG_ANGLE} of its way for more
 * than {@link LONGEST_ALONG} ({@link runsAlongAnEdge}) has its bow raised, on
 * the side it bows to, to the least of {@link RAISED_BOWS} that runs along no
 * edge and crosses the paper's outline no more often than its own bow does
 * ({@link outlineCrossings}): a little more bend to clear the model, never
 * far round it (owner, round 6b). Failing that it bows the other way, as much,
 * where that runs along no edge and the rules that set its side allow it
 * ({@link mayTurnOver}); failing both it keeps its bow, over the edge. A
 * mirrored pair's two (`joined`, rule 3) are bowed together: raised by the
 * larger raise of the two, or turned over both at once. `obstacles`: what
 * each of the step's marks is to an arc beside it ({@link stepObstacles}).
 */
function bowedOffEdges(
  marks: KnownDiagramAnnotation[],
  arcs: readonly EdgeArc[],
  joined: readonly [number, number][],
  obstacles: readonly (StepObstacle | null)[],
  picture: StepArrowPicture,
  lines: readonly PictureLine[]
): KnownDiagramAnnotation[] {
  const edges = lines.filter((line) => line.edge);
  if (edges.length === 0) return marks;
  const { onPaper } = picture;
  const along = (mark: KnownDiagramAnnotation) => runsAlongAnEdge(arcOf(mark), edges);
  const out = [...marks];
  for (const group of groupsOf(arcs.length, joined)) {
    const weighed = group.map((n): WeighedArc => {
      const arc = arcs[n]!;
      const mark = marks[arc.index]!;
      const bend = mark.bend || arc.side * ARROW_BEND;
      return { arc, mark, drawn: drawnArc(mark, arc.way, bend, onPaper, lines) };
    });
    const alongAnEdge = weighed.filter(({ drawn }) => along(drawn));
    if (alongAnEdge.length === 0) continue;
    const raises = alongAnEdge.flatMap(({ drawn }) => raisedBow(drawn, edges, onPaper) ?? []);
    const turned = raises.length === 0 && mayTurnOver(weighed, obstacles, picture, edges, lines);
    if (raises.length === 0 && !turned) continue;
    for (const { arc, drawn } of weighed) {
      const bend = drawn.bend!;
      out[arc.index] = {
        ...marks[arc.index]!,
        bend: turned ? -bend : Math.sign(bend) * Math.max(Math.abs(bend), ...raises),
      };
    }
  }
  return out;
}

/**
 * Rule 10: the least of {@link RAISED_BOWS} past its own bow, on its side, at
 * which an arc as drawn (`drawn`) runs along none of `edges` and crosses the
 * paper's outline no more often than it does; null where none does.
 */
function raisedBow(
  drawn: KnownDiagramAnnotation,
  edges: readonly PictureLine[],
  onPaper: (point: PicturePoint) => boolean
): number | null {
  const bend = drawn.bend ?? ARROW_BEND;
  const crossings = outlineCrossings(drawn, onPaper);
  return (
    RAISED_BOWS.find((bow) => {
      if (!(bow > Math.abs(bend) + 1e-12)) return false;
      const raised = { ...drawn, bend: Math.sign(bend) * bow };
      return (
        !runsAlongAnEdge(arcOf(raised), edges) && outlineCrossings(raised, onPaper) <= crossings
      );
    }) ?? null
  );
}

/** How many times an arc as drawn crosses the outline of the paper `onPaper` draws, read every {@link OUTLINE_STEP}. */
function outlineCrossings(
  { from, to, bend }: KnownDiagramAnnotation,
  onPaper: (point: PicturePoint) => boolean
): number {
  const b = bend ?? ARROW_BEND;
  // An arc of a bend this small is at most this much longer than its chord.
  const steps = Math.max(1, Math.ceil((distance(from, to) * (1 + Math.abs(b))) / OUTLINE_STEP));
  let crossings = 0;
  let was: boolean | null = null;
  for (const point of arcPoints(from, to, b, steps)) {
    const on = onPaper(point);
    if (was !== null && on !== was) crossings += 1;
    was = on;
  }
  return crossings;
}

/**
 * Rule 10: whether the rules that set a group of arcs' sides allow it to bow
 * the other way, each as much — a mirrored pair's two at once: each is free
 * to ({@link EdgeArc.free}); none then runs along an edge; no two of them
 * cross that did not (rule 3); and each is as clear of the step's
 * other marks and of the step number's and the caption's room, and bows as
 * much over the paper, as it does now (rule 2). The rest of rule 2 — a
 * sideways arrow bowing down, the side it was laid with — gives way to the
 * edge.
 */
function mayTurnOver(
  group: readonly WeighedArc[],
  obstacles: readonly (StepObstacle | null)[],
  picture: StepArrowPicture,
  edges: readonly PictureLine[],
  lines: readonly PictureLine[]
): boolean {
  if (!group.every(({ arc }) => arc.free)) return false;
  const now = group.map(({ drawn }) => drawn);
  const over = group.map(({ arc, mark, drawn }) =>
    drawnArc(mark, arc.way, -drawn.bend!, picture.onPaper, lines)
  );
  if (over.some((mark) => runsAlongAnEdge(arcOf(mark), edges))) return false;
  if (crossingsAmong(over) > crossingsAmong(now)) return false;
  const own = new Set(group.map(({ arc }) => arc.index));
  const others = obstacles.filter(
    (obstacle, index): obstacle is StepObstacle => obstacle !== null && !own.has(index)
  );
  // Rule 2's terms ahead of the sag, each against the step's other marks and the rest of the group as it would be.
  const terms = (drawn: readonly KnownDiagramAnnotation[], n: number) => {
    const { from, to, bend } = drawn[n]!;
    const beside = drawn.flatMap((mark, m) => (m === n ? [] : (markObstacle(mark) ?? [])));
    return [
      clearOf(arcOf(drawn[n]!), [from, to], picture.frame, [...others, ...beside]) ? 1 : 0,
      arcOverPaper(from, to, bend ?? ARROW_BEND, picture.onPaper),
    ];
  };
  return group.every((_, n) => {
    const before = terms(now, n);
    return terms(over, n).every((term, t) => term >= before[t]!);
  });
}

/** How many pairs of the arcs cross each other away from an end they share. */
function crossingsAmong(arcs: readonly KnownDiagramAnnotation[]): number {
  let crossings = 0;
  for (let n = 0; n < arcs.length; n += 1) {
    for (let m = n + 1; m < arcs.length; m += 1) {
      const [p, q] = [arcs[n]!, arcs[m]!];
      if (curvesCross(arcOf(p), [p.from, p.to], arcOf(q), [q.from, q.to])) crossings += 1;
    }
  }
  return crossings;
}
