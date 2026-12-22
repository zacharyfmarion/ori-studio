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
 *    edge (owner, round 6): once every other rule has placed the arc — but
 *    rule 11, which keeps its head clear last, on the arc from its tail as
 *    kept clear here — its tail goes on in the same way, in steps of 0.1 mm,
 *    inside the paper that moves and to a quarter of the arrow at most, until
 *    it is 1.5 mm clear of every edge and corner of the paper as the viewer
 *    sees it — its outline, and the edges of layers lying over other paper —
 *    as far as a head keeps (rule 11); where the paper that moves is too
 *    narrow for that, as clear as it gets there. An edge that runs along its
 *    way in, within 10°, is not one it keeps clear of. Then, where it lies
 *    within 1.5 mm of a crease or a fold line, it is moved off it (owner,
 *    round 6b): to the nearest spot 1.5 mm clear of every line and of the
 *    outline, in steps of 0.1 mm up to 3 mm, on along its way in — to a
 *    quarter of the arrow at most — or sideways, square to it, toward the side
 *    the arc bows to first; on the paper that moves and across no line.
 *    Failing that, to the nearest spot 0.75 mm clear; failing both, it stays.
 *    A tail inside a face, which has no way in, moves sideways only. Its head
 *    stays where the rules placed it, rule 11 then keeping it off the lines;
 *    rule 12 moves no tail back within 1.5 mm of a crease or a fold line,
 *    nearer than it was. No arrow is laid again to keep it drawn (owner,
 *    round 7): one these ends, with every other move, leave drawn shorter than
 *    {@link SHORTEST_ARROW_PATH} is left out (`foldStepPicture.ts`), as an
 *    arrow too small to draw is. A loop keeps its tail on the tip, and so
 *    does an inside reverse fold's arc (rule 8). A fold-and-unfold arrow is
 *    laid by these rules as a valley arrow is: it loops only from a tip folded
 *    straight across — with its own loop, narrower than a valley hook's,
 *    round just behind the tip and on to where it lands, its return coming
 *    back up beside it (`unfoldLoopCubic`, round 7) — and is otherwise a
 *    plain arc, its ends set in.
 *    A mountain arc from the corner that travels farthest has its ends set in
 *    too, unless diagrams draw it plain.
 * 2. **Side** ({@link sideScore}): each side scored, its terms compared in
 *    order — a hook's loop off the paper, outside the paper that moves, and a
 *    corner's beyond the corner, never over that paper; a mountain tip loop
 *    behind no paper at all, where one way round goes behind none; clear
 *    of the step's other marks and of the step number's and the caption's
 *    room; for a precrease of a segment of its line, the side whose arrow
 *    crosses the line within that segment (owner, round 6); for a plain
 *    fold-and-unfold arc, the side where its return's head, beside its tail,
 *    keeps clear of the lines (rule 12) on a small page as well as the frame,
 *    then on the frame alone — no side, though, where on either it comes
 *    within 1 mm of another arrow of its pair or turn (rule 3), as it did not
 *    on the sides they were laid with; an arc's bow over the paper; for an
 *    arrow running sideways, the side that bows down; the side it was laid
 *    with.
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
 * 5. **Mountain tip loops** ({@link tipLoopCubic}): a mountain arrow from a tip
 *    the walk out from the middle of the fold finds to where the fold lands it
 *    (`tip`), where it lands more than 1 mm clear of the paper that stays
 *    still, where a reader sees it land (rule 4), or on a tip no U fits, loops
 *    over the tip, off the paper, and runs back across it to the head: dotted
 *    where it runs behind the paper that stays still, solid past it
 *    (`tipLoopHiddenStretches`). So does one from the corner that travels
 *    farthest where no U stands on it and one way round keeps it off the paper
 *    (rule 4). Its shape is a valley hook's (owner, 2026-12-22), and its side
 *    is scored as one's: its loop off the paper; then the way round that goes
 *    behind no paper at all, so that none of it is dotted, where one way does
 *    and the other does not (owner, 2026-12-20) — turned off the paper that
 *    stays still rather than across it; then its body over the paper. A tip
 *    that lands less than 15 mm from where it was is drawn as a plain mountain
 *    arc instead (owner, round 6), from the tip to where it lands: its tail set
 *    in along the middle of the tip (rule 1), bowed 0.134 round the outside —
 *    to the side where less of it lies over the paper, as a reverse fold's is
 *    (rule 8) — which no rule after turns; dotted where it runs behind paper as
 *    any mountain arc. Not a tuck's: it keeps its loop however near its tip
 *    lands (rule 7).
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
 *    outside, runs from the tip that moves to where the fold lands it, bowed to
 *    the side where fewest of its points lie over the paper — round the
 *    outside. Its tail is the tip itself, on the edge of the flap that swings
 *    (owner, round 7; outside reverse folds too, 2026-12-22): set into the
 *    paper, it reads as a valley fold's. It is not set in, does not go on in,
 *    and no rule after moves it — neither off a crease (rule 1) nor off a line
 *    it lies along (rule 9); only its head is set in, 3 mm short of the corner
 *    it lands on (rule 1), and kept off the lines (rule 11). Its bend is the
 *    least from an arc's own 0.134 up to 0.25, in steps of 0.01, that clears
 *    the model: none of its points over the paper or within 1 mm of its
 *    outline, but within 1.5 mm of an end and as much farther as rule 1 sets a
 *    plain arc's end in there — 3 mm, at most a fifth of the arrow, at its tail
 *    too, though it is not set in: the way an arc from a tip takes to leave it,
 *    between the tip's edges. Where none does it keeps an arc's own bend and
 *    crosses the model; and where every point of that arc lies over the paper,
 *    either way, the fold draws no arrow: its line says the fold alone. Never
 *    hooked, nor slid off a line its ends lie near (rule 9) nor raised off an
 *    edge (rule 10), which would take it onto the model or round it: a reverse
 *    fold keeps its own bend. So does one whose arrow keeps the engine's grip
 *    on the flap's face, from no tip (`foldStepPicture.ts`) — two flaps folded
 *    from one corner whose arrows would land together, say a model's two legs:
 *    bent the least up to 0.25 that clears the model, judged from where it
 *    first gets 1 mm clear of the paper it starts or lands inside; where it
 *    never does, it keeps an arc's own bend (owner, round 7: a leg's arrow bows
 *    round the outside of the leg). A reverse fold's arrow is the valley arrow
 *    (`foldStepPicture.ts`).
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
 * 10. **Bows off the edges** ({@link bowedOffEdges}): a plain arc, not a
 *    reverse fold's, which keeps its own bend (rule 8), that runs
 *    along an edge of the paper as it is drawn, from its tail as rule 1 keeps
 *    it clear — within 1 mm of the edge and 10° of its way, for more than
 *    3 mm — has its bow raised, on its side, to the least of 0.144, 0.154, …
 *    0.244 and 0.25 (sagitta over chord, a reverse fold's steps and cap,
 *    rule 8) that runs along no edge and crosses neither the paper's outline
 *    nor the model's edges as drawn — its outline and every layer's edge,
 *    read every 0.25 mm along the arc, not within 0.25 mm of its ends — more
 *    often than its own bow does: a little more bend to clear the model,
 *    never far round it nor out over a flap's corner (owner, rounds 6b and
 *    7). Failing that it bows the other way, as much, where that runs along
 *    no edge and the rules that set its side allow it — it is in no turn
 *    (rule 3), not a short tip's round the outside (rule 5) nor moved off a
 *    line (rule 9), it crosses no arc of its pair it did not, and it stays as
 *    clear of the step's other marks and as much over the paper (rule 2).
 *    Failing both it keeps its bow, over the edge: overlap is fine. A
 *    mirrored pair is bowed together, by the larger raise of the two, or
 *    turned over both at once.
 * 11. **Heads off the lines** ({@link clearedHeads}), last of these rules,
 *    on each arrow as every rule above has moved it — slid off a line
 *    (rule 9), its bow raised or turned (rule 10), its tail kept clear
 *    (rule 1): every head's tip and barbs keep 1.5 mm clear of every edge,
 *    crease and fold line the picture draws but the fold line its arrow
 *    crosses and the creases along it; a fold line its arrow meets only
 *    within 1.5 mm of its tip it lands on, and keeps clear of too. And of the
 *    stretch past a short fold line's ends that it runs on along
 *    (`foldLineSides.ts`), its own arrow's head too: a run-on is part of the
 *    line, and a head in its way would stop it short — on each page a head
 *    is kept clear on, the stretch that page's print needs. A head prints one
 *    size on every page, so on a picture printed small it covers more of it:
 *    one the 50 mm frame finds nearer is moved, in steps of 0.25 mm, straight
 *    in from the line it is nearest, back along its arrow, or turned from
 *    straight in by 15° to 75°, by the least move that clears every line at
 *    the frame and keeps it 0.5 mm clear of them as a 30 mm page prints it;
 *    failing that, the same with the 30 mm page's run-on let go, as a head on
 *    a crease is wrong on every page and a run-on stopped short on a small
 *    page only shorter; failing that, the least that clears every line at the
 *    frame; failing that, the edges and fold lines alone. At most 2.5 mm as
 *    the smallest page the move keeps it clear on prints it — back along an
 *    arrow that comes in from off the paper, up to 4 mm and a quarter of the
 *    arrow. A head the frame finds clear stays.
 *    Never off the paper it lands on — onto the blank page, or across an edge
 *    onto other paper — and one that lands on the blank page stays on it
 *    (owner, round 7: off its paper it no longer shows where the paper
 *    lands). Never across a line — back along its arrow it may cross a crease
 *    its arrow crosses, never a fold line, nor an edge but one its tip lands
 *    by, within 1.5 mm as a fold line it lands on, which it stops short of; a
 *    tip that near the paper's outline whose arrow comes in from off the
 *    paper — a reverse fold's, round the model — may stop short of that edge
 *    outside, where its arrow comes from. Never onto its own fold line, where
 *    it would read as stopping at the fold, but where that leaves the arrow
 *    too short to draw: a head with no room but there leaves its arrow out,
 *    the fold's line saying it alone. No move for the small page
 *    changes whether its arrow is long enough to draw. One nothing clears
 *    stays. A mirrored pair moves as mirror images. A turn's heads move
 *    together, as turned copies of one move, by the first of the tiers above
 *    that clears one of them: each back along its own arrow by one distance,
 *    the least that clears the most of them, so each still points at where
 *    its corner lands and the set keeps its turn; where no distance back
 *    clears one, the least move one of them makes alone — the one that
 *    clears the most, then the least — made alike by every head, as it lies
 *    from its own way back. A head that does not clear stops short with the
 *    rest (owner, round 7). The lines round a turn's copies need not be
 *    turned copies too, so one head's move, turned onto another, can slide
 *    that one along its line, off where its corner lands; back along each
 *    arrow cannot. Not a U, a tuck's head, nor a head on a circled point.
 * 12. **Returns off the lines** ({@link clearedReturns}): a plain
 *    fold-and-unfold arc's return keeps its head — drawn at its end, beside
 *    the tail — clear of every edge and crease the picture draws and every
 *    line the step draws, its own fold line too, as rule 11 keeps a head: on
 *    the frame and a 30 mm page, else on the frame alone; one the frame finds
 *    clear stays. One nearer is moved with its whole arrow, its bow kept, by
 *    the least move, in steps of 0.25 mm, that clears it: slid along its fold
 *    line either way by up to 4 mm, its turn as far from the line it lands on
 *    and still beside it, or shortened from its tail by up to a quarter of the
 *    arrow, the tail taken toward the head — along a crease or fold line it
 *    lies within 1.5 mm of that runs within 10° of the arrow, so a tail rule 1
 *    moved off that line goes on in no nearer it (round 6b). Never an end off
 *    a circled point, which the arrow joins (round 9): one with an end there
 *    is not slid, and one that starts there goes in only inside the ring, its
 *    stroke still starting on it, by the least, in steps of 0.05 mm, that
 *    clears its head by 0.5 mm as each page prints it; its head lies beside
 *    the point, at a corner just off the paper. Never its tail off the paper
 *    or nearer an edge, nor nearer a crease or a fold line where it is within
 *    1.5 mm of one (rule 1 kept it off), its turn onto the paper or off it,
 *    its return along an edge, nor the arrow too short to draw; nor a segment
 *    precrease's arrow off the segment it crosses (rule 2, round 6b); nor, as
 *    rule 9 moves no arc, a stretch of its arc or its return along a line no
 *    stretch of them lay along before; nor more return heads within 1 mm of
 *    another arrow, on the frame or a small page, than there were. Kept clear
 *    on the frame alone, never its head on the small page nearer the lines
 *    unless clear there. A return that runs along an edge — within 2 mm of it
 *    and 10° of its way, for more than 3 mm — goes on the arrow's other side
 *    where none of its set runs along one there, nor lays a stroke along a
 *    line, and their heads are clear there, and a segment precrease's arrow
 *    still crosses its segment. A mirrored pair and a turn of three or more
 *    move as one, each its own way about its bow, so they stay mirror images
 *    or turned copies. One nothing clears stays.
 *    A return that, so placed, still runs within 1 mm and 10° of an edge for
 *    more than 3 mm, as a page printing its picture at 60% to 1.2 of the
 *    frame prints it, is drawn beside its arrow (`tightReturn`, round 7):
 *    turning as its arc does — 30° rather than 45° each side of its chord,
 *    for the usual bow — from the same turn to the same place beside the
 *    tail, so it reads as the arrow's way back, not a line along the paper's
 *    edge. Its print size is fixed while the paper's grows, so a return
 *    nearer its arrow can run along an edge on another page instead: it is
 *    taken only where it runs along the edges less on one of those pages and
 *    farther on none, every head stays as clear — on an arrow that starts on
 *    a circle, clear by those 0.5 mm, where its return then runs along no
 *    edge at all (round 9) — it lays no stroke along a crease or a fold line
 *    and brings no more heads onto other marks; a set as one. A looped arrow
 *    is not moved: it keeps its loop on its tip, and only its return is
 *    drawn beside its loop the same way, bowed 0.073 of its chord, as the
 *    tightest tenth of published looped returns are, rather than 0.11, its
 *    head where it was.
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
  arrowShape,
  hookLookOf,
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
  DIAGRAM_FOLD_RETURN_INK,
  DIAGRAM_PLEAT_INK,
} from '../../lib/stepDiagram/diagramInk';
import { ARROWHEAD_ASPECT, ARROWHEAD_NOTCH } from '../../lib/stepDiagram/stepDiagramGeometry';
import {
  EDGE_HOOK_REACH_MM,
  edgeHookCubics,
  HOOK_PAST_THE_PAPER_MM,
  hookSideOf,
  tipLoopCubic,
  unfoldLoopCubic,
  unfoldReturnCubic,
  valleyHookCubic,
  type HookCubic,
  type HookSide,
} from '../../lib/stepDiagram/hookedArrowGeometry';
import {
  arcExtent,
  arcPolyline,
  arcThroughPoints,
  returnStroke,
} from '../../lib/stepDiagram/stepDiagramGeometry';
import { runOnStretches } from './foldLineSides';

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
   * A reverse fold's arrow, and which (rule 8): a plain arc bent the least
   * that clears the model, up to 0.25 ({@link reverseBend}), never slid off a
   * line by rule 9 nor raised off an edge by rule 10 — a reverse fold keeps
   * its own bend — whether it sweeps from the tip or keeps the engine's grip.
   */
  reverse?: 'inside' | 'outside';
  /**
   * A reverse fold's arrow from the tip that moves to where the fold lands it
   * (rule 8): bowed to the side where fewest of its points lie over the paper
   * ({@link sweepOn}), its tail on the tip itself and only its head set in.
   * Where all of its points lie over the paper and no bend clears the model,
   * the fold draws no arrow. Never hooked.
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
  /**
   * The one page a head is kept clear on that draws it, by its place in
   * {@link HEAD_PRINTS}: a short fold line's run-on as long as that page's
   * print needs it. Every page draws a line without one.
   */
  page?: number;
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
/**
 * A circle this near an arrow's end sits on it (rule 1): the end is inside
 * the ring drawn round the point, 1 mm in radius, and the arrow's stroke
 * starts or stops on that ring wherever inside it the end is.
 */
const ON_A_CIRCLE = mm(1);

/** The points a step's marks circle: the ones its folds name, which an arrow that ends on one joins. */
export function circledPoints(marks: readonly KnownDiagramAnnotation[]): PicturePoint[] {
  return marks.filter((mark) => mark.kind === 'circle').map((mark) => mark.from);
}

/** Whether one of `circles` sits on `point`: an arrow's end there stays there. */
export function isCircled(circles: readonly PicturePoint[], point: PicturePoint): boolean {
  return circles.some((circle) => distance(circle, point) <= ON_A_CIRCLE + 1e-9);
}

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
 * How long, in picture units, a fold arrow's whole path must be as drawn —
 * its ends set in and every move made — for it to be drawn at all: 1.5 of
 * its head, which prints 2.81 mm long at any size (`DIAGRAM_ARROWHEAD_INK`,
 * `constantHead`) — 4.22 mm — both at the 50 mm frame the canvas and a step
 * file draw the picture at. One shorter as laid is left out
 * (`foldStepPicture.ts`), its line saying the fold alone: shorter, it is
 * nearly all head. The cut stays 1.5, not higher (owner, round 7): with no
 * arrow laid again to keep it drawn (rule 1), that alone leaves out the
 * arrows that are nearly all head, and 1.75 left out arrows that read well.
 */
export const SHORTEST_ARROW_PATH = mm(1.5 * DIAGRAM_ARROWHEAD_INK.length * ANNOTATION_INK_MM);
/**
 * A tip loop whose tip lands nearer than this is drawn as a plain arc instead (rule 5): a loop over so short a way
 * reads as a knot, not as the tip going behind. Not a tuck's, whose loop is what takes the tip into its pocket
 * (rule 7).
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
  if (isCircled(circles, mark.from)) return false;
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
 * ending within `reach` of it — {@link ON_THE_OUTLINE}, unless a rule reads
 * the edge a head lands by from farther. A head that lands inside the paper,
 * nearer an edge than a set-in or not, lands where it points.
 */
function landsOnTheOutline(
  at: PicturePoint,
  onPaper: (point: PicturePoint) => boolean,
  reach = ON_THE_OUTLINE
): boolean {
  const on = onPaper(at) || roundAbout(at, ON_THE_PAPER).some(onPaper);
  return on && !roundAbout(at, reach).every(onPaper);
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
 * crease or fold line among them it lies near ({@link keptClear}). As deep as
 * the arrow is long enough for: one these ends leave too short to draw is
 * left out, not set in less (`foldStepPicture.ts`).
 */
export function setInEnds(
  mark: KnownDiagramAnnotation,
  tail: ArrowTail | undefined,
  circles: readonly PicturePoint[],
  onPaper: (point: PicturePoint) => boolean,
  lines: readonly PictureLine[] = []
): KnownDiagramAnnotation {
  const { set, way } = setInOnItsWay(mark, tail, circles, onPaper);
  if (!way) return set;
  const from = keptClear(set, way, onPaper, lines);
  return from === set.from ? set : { ...set, from };
}

/**
 * Rule 1, a plain arc's ends set in ({@link setInEnds}), and the way its tail
 * was set in by, along which it goes on to keep clear of the edges
 * ({@link keptClear}) — which {@link laidFoldArrows} does last, once every
 * other rule has placed the arc from its tail as set in here.
 */
function setInOnItsWay(
  mark: KnownDiagramAnnotation,
  tail: ArrowTail | undefined,
  circles: readonly PicturePoint[],
  onPaper: (point: PicturePoint) => boolean
): { set: KnownDiagramAnnotation; way: TailWay | null } {
  const way = tailWay(mark, tail, circles, onPaper);
  // A tail inside the paper has a way off a line it lies on (rule 1), but none it is set in along.
  return { set: endsSetIn(mark, way && way.by > 0 ? way : null, circles, onPaper), way };
}

/**
 * How far rule 1 sets a plain arc's ends in from the corner or the edge they
 * are on: {@link SET_IN}, at most {@link MOST_SET_IN} of the arrow.
 */
function setInDepth({ from, to }: ArcEnds): number {
  return Math.min(SET_IN, distance(from, to) * MOST_SET_IN);
}

/**
 * Rule 1: `mark` with its tail set in along `along`, where it has a way in,
 * and its head, where it lands on the outline ({@link landsOnTheOutline}) —
 * not on a circled point, nor a tuck's in its pocket — stopped as far short of
 * where it lands, along the arrow from the tail as set in. As deep as the
 * arrow is long enough for: one these ends leave too short to draw is left
 * out, not set in less (`foldStepPicture.ts`).
 */
function endsSetIn(
  mark: KnownDiagramAnnotation,
  along: TailWay | null,
  circles: readonly PicturePoint[],
  onPaper: (point: PicturePoint) => boolean
): KnownDiagramAnnotation {
  const by = setInDepth(mark);
  const stops = !isCircled(circles, mark.to) && !mark.pocket && landsOnTheOutline(mark.to, onPaper);
  if (!(by > 0) || (!along && !stops)) return mark;
  // The tail set in along its way in, and the head stopped as far short of where it lands, along the arrow from the
  // tail — where the arrow is longer than that.
  const from = along ? wayIn(along, by) : mark.from;
  const length = distance(from, mark.to);
  const to: PicturePoint =
    stops && length > by
      ? [
          mark.to[0] - ((mark.to[0] - from[0]) / length) * by,
          mark.to[1] - ((mark.to[1] - from[1]) / length) * by,
        ]
      : mark.to;
  return { ...mark, from, to };
}

/**
 * How long a fold arrow's path is as drawn at the 50 mm frame, in picture
 * units: its whole curve, tail to head ({@link arrowPolyline}) — an arc's
 * length, a loop's whole, a U's round its far turn — and a
 * fold-and-unfold arrow's one way, its return not added.
 */
export function drawnPathLength(mark: KnownDiagramAnnotation): number {
  const points = arrowPolyline(mark);
  let length = 0;
  for (let k = 1; k < points.length; k += 1) length += distance(points[k - 1]!, points[k]!);
  return length;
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
}

/**
 * Rule 1: the way a plain arc's tail is set in — at a corner of the paper
 * that moves (`tail.flap`), along the middle of its angle ({@link cornerOf})
 * and inside that paper; on an edge, square in from it (`inward`) and on the
 * paper the picture draws. Inside the paper (no `tail`) it is set in from
 * nothing, but is moved off a line it lies on as any tail is
 * ({@link keptClear}), on the paper the picture draws. Null where a circle sits
 * on the tail, which the arrow joins, and on an edge with no way in.
 */
function tailWay(
  mark: KnownDiagramAnnotation,
  tail: ArrowTail | undefined,
  circles: readonly PicturePoint[],
  onPaper: (point: PicturePoint) => boolean
): TailWay | null {
  const chord = distance(mark.from, mark.to);
  const by = setInDepth(mark);
  if (!(by > 0) || isCircled(circles, mark.from)) return null;
  const most = Math.max(by, chord * MOST_TAIL_SET_IN);
  if (tail?.on === 'corner') {
    const { flap } = tail;
    const inward = cornerOf(flap, mark.from)?.middle;
    return inward
      ? { at: mark.from, inward, by, most, moves: (point) => inStacks(flap, point) }
      : null;
  }
  if (tail)
    return tail.inward ? { at: mark.from, inward: tail.inward, by, most, moves: onPaper } : null;
  const runs: PicturePoint = [
    (mark.to[0] - mark.from[0]) / chord,
    (mark.to[1] - mark.from[1]) / chord,
  ];
  return { at: mark.from, inward: runs, by: 0, most: 0, moves: onPaper };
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
 * where it does not move.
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
 * Rule 1: where the tail of `arc`, at its `from`, goes on to along its way in
 * (`way`), by {@link TAIL_STEP} at a time while it is on the paper that moves
 * and no deeper than `way.most`: the first point {@link TAIL_CLEARANCE} clear
 * of every edge and corner ({@link clearance}) among `edges`; where none is,
 * the clearest, and its `from` where none is clearer. Square in from an edge
 * or along a corner's middle, so the arc leaves the edge rather than running
 * on beside it.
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
    if (!way.moves(point)) break;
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
 * that moves, across none of `barriers` but one it lies on, and
 * {@link TAIL_CLEARANCE} clear of every one of `lines` and of the paper's
 * outline ({@link clearance}). Failing that, the nearest at least
 * {@link LEAST_TAIL_CLEARANCE} clear — `at` itself where it is. Null where
 * none is.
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
 * An arc that goes round the outside, on one side — a reverse fold's sweep
 * (rule 8), or a short tip's (rule 5): how many of the fold's own arc's
 * points, and of an arc's four test points ({@link arcOverPaper}), lie over
 * the paper, which its side is chosen by; and whether the fold draws no
 * arrow, its arc wholly over the model.
 */
interface Sweep {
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
 * Where a reverse fold's arc starts (rule 8): on the tip that moves, or at the
 * engine's grip on the flap's face, where it sweeps from no tip.
 */
type ArcStart = 'tip' | 'grip';

/**
 * A reverse fold's arc's bend on `side` (rule 8): the least of
 * {@link SWEEP_BENDS} at which the arc as drawn (`drawn`) clears the model
 * ({@link clearsTheModel}), the fold's own arc running from `fold.from` — the
 * tip that moves, or the engine's grip — to where it lands; null where none
 * does, and it keeps an arc's own bend, crossing the model where it must.
 */
function reverseBend(
  fold: ArcEnds,
  drawn: ArcEnds,
  side: Side,
  onPaper: (point: PicturePoint) => boolean,
  start: ArcStart
): number | null {
  return (
    SWEEP_BENDS.find((bend) => clearsTheModel(fold, drawn, side * bend, onPaper, start)) ?? null
  );
}

/** A reverse fold's arc's least bend that clears the model on side +1 and on side −1 ({@link reverseBend}). */
function clearingBends(
  fold: ArcEnds,
  drawn: ArcEnds,
  onPaper: (point: PicturePoint) => boolean,
  start: ArcStart
): readonly [number | null, number | null] {
  return [
    reverseBend(fold, drawn, 1, onPaper, start),
    reverseBend(fold, drawn, -1, onPaper, start),
  ];
}

/** The bends a reverse fold's arc is drawn with on side +1 and on side −1: the least that clears the model, else an arc's own. */
function bendsOf(clearing: readonly [number | null, number | null]): readonly [number, number] {
  return [clearing[0] ?? ARROW_BEND, clearing[1] ?? ARROW_BEND];
}

/**
 * A reverse fold's sweep on `side` (rule 8). Its side and whether it is
 * drawn are judged on the fold's own arc, from the tip to where it lands
 * (`fold`), at an arc's own bend, as always: its points counted at
 * {@link SWEEP_STEPS} steps along it, those within `ends` of an end left out.
 * The fold draws no arrow only where every point counted lies over the paper
 * and no bend `clears` the model ({@link reverseBend}). A short tip's arc
 * (rule 5) is counted as it is drawn, from its tail inside the tip, and to its
 * ends: the way round the outside leaves the paper sooner.
 */
function sweepOn(
  fold: ArcEnds,
  side: Side,
  clears: boolean,
  onPaper: (point: PicturePoint) => boolean,
  ends = SWEEP_ENDS
): Sweep {
  const counted = arcPoints(fold.from, fold.to, side * ARROW_BEND, SWEEP_STEPS).filter(
    (point) => distance(point, fold.from) > ends && distance(point, fold.to) > ends
  );
  const over = counted.filter((point) => onPaper(point)).length;
  return {
    over,
    paper: arcOverPaper(fold.from, fold.to, side * ARROW_BEND, onPaper),
    buried: !clears && counted.length > 0 && over === counted.length,
  };
}

/**
 * Rule 8: whether a reverse fold's arc of `bend`, between its ends as drawn,
 * clears the model: none of its points lies over the paper or within
 * {@link CLEAR_OF_THE_MODEL} of its outline ({@link clearOfTheModel}), but
 * near its ends, where it meets the paper as it must. There it is not judged
 * within {@link SWEEP_ENDS} of an end as drawn and as much farther as that
 * end was set in (rule 1) — the way a tail set into its tip takes to leave
 * the paper; a tail on the tip itself (`start`), as far as rule 1 would have
 * set it in, the way the arc takes to leave the tip between its edges. An arc
 * from the engine's grip must cross the paper to leave the flap's face, or to
 * reach a landing on the paper's face: from such an end it is not judged
 * until it first gets clear of the model ({@link fromInsideThePaper}), and it
 * clears nothing where it never does.
 */
function clearsTheModel(
  fold: ArcEnds,
  drawn: ArcEnds,
  bend: number,
  onPaper: (point: PicturePoint) => boolean,
  start: ArcStart
): boolean {
  const points = arcPoints(drawn.from, drawn.to, bend, SWEEP_STEPS);
  const tailSetIn = start === 'tip' ? setInDepth(fold) : distance(fold.from, drawn.from);
  const near = (end: PicturePoint, from: readonly PicturePoint[], setIn: number) =>
    start === 'grip' && insideThePaper(end, onPaper)
      ? fromInsideThePaper(from, SWEEP_ENDS + setIn, onPaper)
      : SWEEP_ENDS + setIn;
  const tail = near(fold.from, points, tailSetIn);
  const head = near(fold.to, [...points].reverse(), distance(fold.to, drawn.to));
  if (tail === null || head === null) return false;
  return points.every(
    (point) =>
      distance(point, drawn.from) <= tail ||
      distance(point, drawn.to) <= head ||
      clearOfTheModel(point, onPaper)
  );
}

/** Whether a point is clear of the model (rule 8): off the paper, and none within {@link CLEAR_OF_THE_MODEL} of it. */
function clearOfTheModel(point: PicturePoint, onPaper: (point: PicturePoint) => boolean): boolean {
  return !onPaper(point) && !roundAbout(point, CLEAR_OF_THE_MODEL).some(onPaper);
}

/**
 * Rule 8: how near an end inside the paper an arc's points `from` that end
 * on are not judged for clearing the model: to the first that is clear of
 * it, and at least `least`; null where none is.
 */
function fromInsideThePaper(
  from: readonly PicturePoint[],
  least: number,
  onPaper: (point: PicturePoint) => boolean
): number | null {
  const clear = from.find((point) => clearOfTheModel(point, onPaper));
  return clear ? Math.max(least, distance(clear, from[0]!)) : null;
}

/** Whether a point lies inside the paper the picture draws: on it, the paper going on all round it to {@link ON_THE_OUTLINE}. */
function insideThePaper(at: PicturePoint, onPaper: (point: PicturePoint) => boolean): boolean {
  return onPaper(at) && roundAbout(at, ON_THE_OUTLINE).every(onPaper);
}

/**
 * A sweep's side's terms but `clear`, on the fold's own arc at an arc's own
 * bend: `loop` how few of its points lie over the paper (their count,
 * negated), so it crosses as little of the model as it can; `paper` how few
 * of an arc's four test points do, the open-page side; `kept` the side it was
 * laid with.
 */
function sweepTerms(sweep: Sweep, side: Side, today: Side): ShapeTerms {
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

/**
 * A hooked arrow's one cubic from `from` to `to`, looping to `side`, as the
 * canvas draws it: `loop`'s — a fold-and-unfold arrow's own loop, a mountain
 * fold's over the tip it folds behind, or a valley hook.
 */
function hookCubic(
  from: PicturePoint,
  to: PicturePoint,
  side: Side,
  loop: HookLoop
): HookCubic | null {
  const cubic =
    loop === 'unfold' ? unfoldLoopCubic : loop === 'tip' ? tipLoopCubic : valleyHookCubic;
  return cubic(svg(from), svg(to), side, INK_UNITS);
}

/**
 * The loop a hooked arrow is drawn with, as its side is scored: `unfold`, a
 * fold-and-unfold arrow's own (`unfoldLoopCubic`); `tip`, a mountain fold's
 * over the tip it folds behind (`tipLoopCubic`); `true`, a valley hook.
 */
type HookLoop = true | 'unfold' | 'tip';

/** The loop an arrow of `kind` is drawn with hooked, as its side is scored ({@link HookLoop}). */
function hookLoopOf(kind: KnownDiagramAnnotation['kind']): HookLoop {
  return hookLookOf(kind) === 'unfold' ? 'unfold' : true;
}

/** A tip loop's points, tail first; its chord where its ends meet. */
function tipLoopPoints(from: PicturePoint, to: PicturePoint, side: Side): Polyline {
  const cubic = hookCubic(from, to, side, 'tip');
  return cubic ? cubicPoints(cubic, 40) : [from, to];
}

/** Whether most of a tip loop's loop, behind its tail, lies off the paper, as a valley hook's is scored ({@link loopTerm}). */
function loopsOffThePaper(
  from: PicturePoint,
  to: PicturePoint,
  side: Side,
  onPaper: (point: PicturePoint) => boolean
): boolean {
  return loopTerm(hookLoop(from, to, side, 'tip'), onPaper, undefined) === 1;
}

/**
 * Four points along a tip loop's stroke back across the paper, past its loop:
 * as many as an arc's `paper` term counts.
 */
function strokePoints(from: PicturePoint, to: PicturePoint, side: Side): PicturePoint[] {
  const cubic = hookCubic(from, to, side, 'tip');
  if (!cubic) return [];
  const way: PicturePoint = [to[0] - from[0], to[1] - from[1]];
  const points = cubicPoints(cubic, 64);
  // The last point at or behind the tail is where the loop crosses back beside it.
  let past = 0;
  points.forEach((point, k) => {
    if (dot([point[0] - from[0], point[1] - from[1]], way) <= 0) past = k;
  });
  const stroke = points.slice(past + 1, -1);
  return [1, 3, 5, 7]
    .map((eighth) => stroke[Math.floor((stroke.length * eighth) / 8)])
    .filter((point) => point !== undefined);
}

/**
 * Rule 5: whether a tip loop on `side` goes behind no paper, so none of it is
 * dotted: its loop lies mostly off the paper, and past the fold — the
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
  const cubic = hookCubic(from, to, side, 'tip');
  if (!cubic || !loopsOffThePaper(from, to, side, onPaper)) return false;
  const way: PicturePoint = [to[0] - from[0], to[1] - from[1]];
  const middle: PicturePoint = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
  const pastTheFold = (point: PicturePoint) =>
    dot([point[0] - middle[0], point[1] - middle[1]], way) > 0;
  return cubicPoints(cubic, 112).every(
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
 * A tip loop's side's terms but `clear` (rule 5): `loop` 1 where its loop
 * lies mostly off the paper, as a valley hook's is scored; `inSight` 1
 * where it goes behind no paper at all ({@link tipLoopInSightOn}) and its
 * tail, under no flap (`tailBehind`), is not dotted either; `paper` how many
 * of four points along its stroke, which runs back across the paper, lie over
 * it, 0 to 4 as an arc's are; `kept` 1 on the side it was laid with.
 */
function tipTerms(
  from: PicturePoint,
  to: PicturePoint,
  side: Side,
  today: Side,
  onPaper: (point: PicturePoint) => boolean,
  tailBehind: boolean
): ShapeTerms {
  const kept = side === today ? 1 : 0;
  return {
    loop: loopsOffThePaper(from, to, side, onPaper) ? 1 : 0,
    inSight: !tailBehind && tipLoopInSightOn(from, to, side, onPaper) ? 1 : 0,
    creased: 0,
    paper: strokePoints(from, to, side).filter(onPaper).length,
    down: 0,
    kept,
  };
}

/** A hooked arrow's curve on `side`, drawn with its loop ({@link HookLoop}), or an arc's. */
function arrowCurve(
  from: PicturePoint,
  to: PicturePoint,
  bend: number,
  hook: HookLoop | false,
  side: Side
): Polyline {
  if (hook) {
    const cubic = hookCubic(from, to, side, hook);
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
 *   is drawn — its arc, or the loop its hook is drawn with — ends included
 *   ({@link crossesWithin}), as diagrams draw the arrow across the crease it
 *   makes (owner, round 6). Before `head`: an arrow that names the wrong
 *   stretch of its line reads worse than a head near a line.
 * - `head`: for a plain fold-and-unfold arc, 2 on a side where its return's
 *   head, beside its tail, keeps clear of the picture's lines on every page
 *   (rule 12), 1 on the frame alone: the side a return comes back on is where
 *   its head lands.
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
  head: number;
  paper: number;
  down: number;
  kept: number;
}

/**
 * A valley or fold-and-unfold arrow, or a mountain arrow with no edge, as a
 * side is scored for it: `bend` the one it was laid with.
 */
export interface ScoredArrow {
  from: PicturePoint;
  to: PicturePoint;
  bend: number;
  /** Hooked, the loop it is drawn with ({@link HookLoop}); false, an arc. */
  hook: HookLoop | false;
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
    // No return: a valley or mountain arrow's head is rule 11's.
    head: 0,
    ...rest,
  };
}

/** A side's terms its arrow's own shape decides: rule 2 but `clear` and `head`. */
type ShapeTerms = Omit<SideScore, 'clear' | 'head'>;

/** A side's terms no other mark changes: rule 2 but `clear` and `head`. */
function ownTerms(arrow: ScoredArrow, side: Side, picture: StepArrowPicture): ShapeTerms {
  const { from, to, hook, creased } = arrow;
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const sideways = dx !== 0 && Math.abs(dy) <= SIDEWAYS * Math.abs(dx);
  const bend = side * Math.abs(arrow.bend);
  return {
    loop: hook ? loopTerm(hookLoop(from, to, side, hook), picture.onPaper, arrow.flap) : 0,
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
 * A segment's arrow as drawn on `side`, for rule 2's `creased`: hooked, its
 * loop's curve — a fold-and-unfold arrow's own loop over its tip, then on to
 * where it lands — and anything else its arc of `bend`.
 */
function segmentArrowCurve(
  from: PicturePoint,
  to: PicturePoint,
  bend: number,
  hook: HookLoop | false,
  side: Side
): Polyline {
  return hook ? arrowCurve(from, to, bend, hook, side) : arcPoints(from, to, bend, CROSSING_STEPS);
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

/** A hook's loop on `side`, drawn as `drawnAs`: its stretch behind the tail, before it crosses back beside it. */
function hookLoop(
  from: PicturePoint,
  to: PicturePoint,
  side: Side,
  drawnAs: HookLoop
): PicturePoint[] {
  const cubic = hookCubic(from, to, side, drawnAs);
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
 * Whether a curve with ends `ends` keeps clear of every one of `others`
 * ({@link clearOfMarks}), and of the step number's and the caption's room past
 * the frame.
 */
export function clearOf(
  curve: Polyline,
  ends: readonly PicturePoint[],
  frame: PictureFrame,
  others: readonly StepObstacle[]
): boolean {
  if (curve.some((point) => pastTheFrame(point, frame))) return false;
  return clearOfMarks(curve, ends, others);
}

/**
 * Whether a curve with ends `ends` keeps clear of every one of `others`:
 * {@link clearOf} but for the step number's and the caption's room. Near an
 * end it shares with another mark — two heads landing on one point — it
 * meets that mark as it must, so that stretch is left out of the test.
 */
export function clearOfMarks(
  curve: Polyline,
  ends: readonly PicturePoint[],
  others: readonly StepObstacle[]
): boolean {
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
        : mark.hook === 'tip'
          ? tipLoopPoints(mark.from, mark.to, hookSideOf(mark.bend))
          : arrowCurve(
              mark.from,
              mark.to,
              mark.bend ?? 0,
              mark.hook === true && hookLoopOf(mark.kind),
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
  /** For a reverse fold's arc, its bend on side +1 and on side −1 (rule 8, {@link reverseBend}). */
  bends: readonly [number, number] | null;
  /**
   * For an arc that goes round the outside — a reverse fold's sweep (rule 8), a short tip's (rule 5) — its points
   * over the paper on side +1 and on side −1 ({@link sweepOn}).
   */
  sweeps: readonly [Sweep, Sweep] | null;
  /** For a plain arc whose tail is set in, a short tip's among them, the way it is set in (rule 1). */
  way: TailWay | null;
  /** For a precrease that creases a segment of its line, that segment, which it crosses within (rule 2). */
  creased: readonly [PicturePoint, PicturePoint] | null;
}

/** A reverse fold's arc's bend on `side` (rule 8), or null for any other arrow. */
function reverseBendOn(arrow: Laid, side: Side): number | null {
  return arrow.bends ? arrow.bends[side === 1 ? 0 : 1] : null;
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
  return turnChains(
    laid.map(({ mark }) => mark),
    (i, j) => alike(laid[i]!, laid[j]!)
  );
}

/**
 * The arrows of `marks` that are one arrow turned about one point by equal
 * steps, {@link FEWEST_TURNED} or more of them that `match` (by index), each
 * in the order the turn takes them, an arrow in one at most, the largest
 * first: rule 3's turns ({@link turnGroups}), and rule 12's.
 */
function turnChains(
  marks: readonly KnownDiagramAnnotation[],
  match: (i: number, j: number) => boolean
): number[][] {
  const found: number[][] = [];
  for (const [i, a] of marks.entries()) {
    for (const [j, b] of marks.entries()) {
      if (i === j || !match(i, j)) continue;
      const turn = turnBetween(a, b);
      if (!turn) continue;
      const chain = [i, j];
      // The arrow, alike and not yet in the chain, that the turn lays `k` on — or, going back, lays on `k`.
      const next = (k: number, back: boolean) =>
        marks.findIndex(
          (each, m) =>
            !chain.includes(m) &&
            match(m, k) &&
            (back ? turnsOnto(each, marks[k]!, turn) : turnsOnto(marks[k]!, each, turn))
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
      reverseBendOn(arrow, side) ?? bend ?? ARROW_BEND,
      arrow.look === 'hook' && hookLoopOf(arrow.mark.kind),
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
    bend: side * (reverseBendOn(arrow, side) ?? (Math.abs(mark.bend ?? ARROW_BEND) || ARROW_BEND)),
  };
  // Hooked, with its kind's own loop (`hookLookOf`): a fold-and-unfold arrow's over its tip, its return coming back
  // up beside it (rule 1).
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
 * lays two arrows whose ends mirror. `drawable`: whether an arrow is long
 * enough to draw, which no move of its head for a small page changes
 * (rule 11).
 */
export function laidFoldArrows(
  marks: readonly KnownDiagramAnnotation[],
  arrows: readonly StepFoldArrow[],
  picture: StepArrowPicture,
  mirrored: readonly (readonly [string, string])[] = [],
  drawable: (mark: KnownDiagramAnnotation) => boolean = () => true
): KnownDiagramAnnotation[] {
  const circles = circledPoints(marks);
  const circled = (point: PicturePoint) => isCircled(circles, point);
  const lines = picture.lines ?? [];
  const laid: Laid[] = arrows.flatMap((arrow): Laid[] => {
    const mark = marks[arrow.index];
    if (!mark || !LAID_KINDS.has(mark.kind)) return [];
    // A reverse fold's sweep, inside or outside: an arc from the tip that swings, never hooked, bent a little more
    // where that clears the model. Its tail stays on the tip, on the edge — set into the paper, it reads as a valley
    // fold's (owner, round 7) — and only its head is set in (rule 1).
    if (arrow.sweep) {
      const drawn = endsSetIn(mark, null, circles, picture.onPaper);
      const clearing = clearingBends(mark, drawn, picture.onPaper, 'tip');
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
          bends: bendsOf(clearing),
          sweeps: [
            sweepOn(mark, 1, clearing[0] !== null, picture.onPaper),
            sweepOn(mark, -1, clearing[1] !== null, picture.onPaper),
          ],
          way: null,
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
    const overTip = mountain && !onTip && arrow.tip === true;
    // A tip that lands near: a plain arc round the outside, not a loop (rule 5). Not a tuck's (`pocket`), which keeps
    // its loop (rule 7).
    const nearTip = overTip && !mark.pocket && distance(mark.from, mark.to) < SHORTEST_TIP_LOOP;
    const look: Laid['look'] = onTip
      ? 'edge'
      : overTip
        ? nearTip
          ? 'arc'
          : 'tip'
        : edge
          ? 'edge'
          : valley && mayHook(mark, arrow, circles, picture)
            ? 'hook'
            : 'arc';
    // A valley arrow that does not loop has its ends set in, before its side is chosen; so does a short tip's arc,
    // along the middle of the tip, and a mountain arc from the corner that travels farthest, unless diagrams draw it
    // plain — a squash's, say.
    const fromCorner =
      mark.kind === 'mountain-arrow' && arrow.tail?.on === 'corner' && !arrow.plain;
    const { set: drawn, way } =
      look === 'arc' && (valley || nearTip || fromCorner)
        ? setInOnItsWay(mark, arrow.tail, circles, picture.onPaper)
        : { set: mark, way: null };
    // A reverse fold's arc from the engine's grip keeps its own bend too (rule 8): the least that clears the model.
    const reverse = arrow.reverse !== undefined && look === 'arc';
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
        bends: reverse ? bendsOf(clearingBends(mark, drawn, picture.onPaper, 'grip')) : null,
        // Always drawn: never dropped for lying over the model, as a reverse fold's is.
        sweeps: nearTip
          ? [
              sweepOn(drawn, 1, true, picture.onPaper, 0),
              sweepOn(drawn, -1, true, picture.onPaper, 0),
            ]
          : null,
        way,
        creased: arrow.creased ?? null,
      },
    ];
  });
  if (laid.length === 0) return [...marks];
  const sides = chosenSides(marks, laid, picture, mirrored);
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
      !arrow.bends &&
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
  // Then a set-in tail goes on in to keep clear of the edges, and off a crease or a fold line (rule 1): its head keeps
  // the place the rules above gave it, on the arc from the tail as set in.
  const tails = [...short];
  for (const arrow of laid) {
    const mark = tails[arrow.index];
    if (!arrow.way || arrow.look !== 'arc' || !mark) continue;
    tails[arrow.index] = {
      ...mark,
      from: keptClear(mark, arrow.way, picture.onPaper, shownLines),
    };
  }
  // Last, every head kept off the lines (rule 11), on its arrow as every rule above has moved it — slid, bowed and its
  // tail kept clear — so no move of an arrow after puts its head back on a line.
  const cleared = clearedHeads(
    tails,
    ...picked(folds),
    marks,
    lines,
    circled,
    picture.onPaper,
    drawable
  );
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

/** A laid arrow's {@link ShapeTerms} on `side`, by its look. */
function shapeTerms(arrow: Laid, side: Side, picture: StepArrowPicture): ShapeTerms {
  if (arrow.sweeps) return sweepTerms(arrow.sweeps[side === 1 ? 0 : 1], side, arrow.today);
  if (arrow.look === 'tip') {
    const { from, to, behind } = arrow.mark;
    return tipTerms(from, to, side, arrow.today, picture.onPaper, (behind?.from ?? 0) > 0);
  }
  if (arrow.look === 'edge') {
    const kept = side === startingSide(arrow) ? 1 : 0;
    return { loop: 0, inSight: 0, creased: 0, paper: 0, down: 0, kept };
  }
  const { from, to, bend } = arrow.mark;
  const own = bend ?? ARROW_BEND;
  return ownTerms(
    {
      from,
      to,
      // A reverse fold's arc as it is drawn on that side, with its own bend there (rule 8).
      bend: hookSideOf(own) * (reverseBendOn(arrow, side) ?? Math.abs(own)),
      hook: arrow.look === 'hook' && hookLoopOf(arrow.mark.kind),
      ...(arrow.flap ? { flap: arrow.flap } : {}),
      ...(arrow.creased ? { creased: arrow.creased } : {}),
    },
    side,
    picture
  );
}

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
 * Every laid arrow's side: rule 2 for each, rule 3 for turns and mirrored
 * pairs — two arrows whose ends mirror, or of folds that mirror (`mirrored`,
 * by their marks' ids) — and a lone mountain arc on the side it was laid
 * with, but a short tip's, which goes round the outside (rule 5). A turn
 * starts on the side most of its arrows were laid with. Each group that turns
 * and mirrored pairs join is chosen against the others' latest sides, round
 * after round, until none changes.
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
  // A lone mountain arc keeps its side, but one round the outside (rule 5); every other arrow, and a mountain arc in a
  // pair or a turn, is chosen.
  const chosen = laid.map(
    (arrow, k) =>
      arrow.mark.kind === 'valley-arrow' ||
      arrow.sweeps !== null ||
      arrow.mark.kind === 'fold-unfold-arrow' ||
      arrow.look === 'edge' ||
      arrow.look === 'tip' ||
      turnOf[k]! >= 0 ||
      mirrors.some(([i, j]) => i === k || j === k)
  );
  // A turn's arrows are chosen together, each tied to its first.
  const tied = turns.flatMap((turn) => turn.slice(1).map((k): [number, number] => [turn[0]!, k]));
  const groups = groupsOf(laid.length, [...mirrors, ...tied]).filter((group) => chosen[group[0]!]);
  const indices = new Set(laid.map((arrow) => arrow.index));
  const fixed = marks.flatMap((mark, index) => {
    const obstacle = indices.has(index) ? null : markObstacle(mark);
    return obstacle ? [obstacle] : [];
  });
  // The lines a tail is kept off as the page shows them (rule 1): the picture's, and the step's own.
  const shown = returnLines(picture.lines ?? [], marks);
  const unfolds = laid.map((arrow) =>
    SIDES.map((side) => plainUnfoldOn(arrow, side, picture.onPaper, shown))
  );
  const own: OwnTerms[][] = laid.map((arrow, k) =>
    SIDES.map((side, s) => ({
      ...shapeTerms(arrow, side, picture),
      head: returnHeadTerm(unfolds[k]![s]!, picture, marks),
    }))
  );
  for (let round = 0; round < ROUNDS; round += 1) {
    let changed = false;
    for (const group of groups) {
      const outside = [
        ...fixed,
        ...laid.flatMap((arrow, k) => (group.includes(k) ? [] : [laidObstacle(arrow, sides[k]!)])),
      ];
      const best = bestSides(
        group,
        laid,
        sides,
        mirrors,
        turnOf,
        own,
        outside,
        picture.frame,
        unfolds
      );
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
  /** The turns, each in the order the turn takes them ({@link turnGroups}). */
  turns: number[][];
  /** Each arrow's turn among `turns`; −1 for none. */
  turnOf: number[];
  /** The mirrored pairs. */
  mirrors: [number, number][];
}

/**
 * Rule 3's turns ({@link turnGroups}) and mirrored pairs: two arrows laid
 * alike whose ends mirror each other, or of folds that mirror (`mirrored`, by
 * their marks' ids) — never two of one turn, which keeps its turn.
 */
function sideLinks(
  laid: readonly Laid[],
  mirrored: readonly (readonly [string, string])[]
): SideLinks {
  const turns = turnGroups(laid);
  const turnOf = laid.map((_, k) => turns.findIndex((turn) => turn.includes(k)));
  const folds = new Set(mirrored.map(([a, b]) => `${a} ${b}`));
  const foldsMirror = (a: Laid, b: Laid) =>
    folds.has(`${a.mark.id} ${b.mark.id}`) || folds.has(`${b.mark.id} ${a.mark.id}`);
  const mirrors: [number, number][] = [];
  for (let i = 0; i < laid.length; i += 1) {
    for (let j = i + 1; j < laid.length; j += 1) {
      const [a, b] = [laid[i]!, laid[j]!];
      if (!alike(a, b) || (turnOf[i]! >= 0 && turnOf[i] === turnOf[j])) continue;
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
 * mirrored, then rule 2's terms summed over it — but a plain fold-and-unfold
 * arc's `head` term (`unfolds`, each on each side, as {@link plainUnfoldOn}
 * lays it) where the head on its return meets another of the group as it did
 * not on the sides they were laid with ({@link headsMeetOn}). The sides it has
 * are kept where nothing is better.
 */
function bestSides(
  group: readonly number[],
  laid: readonly Laid[],
  sides: readonly Side[],
  mirrors: readonly [number, number][],
  turnOf: readonly number[],
  own: readonly (readonly OwnTerms[])[],
  outside: readonly StepObstacle[],
  frame: PictureFrame,
  unfolds: readonly (readonly (KnownDiagramAnnotation | null)[])[]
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
    // Rule 2's head term never turns a return's head onto another of the group's arrows.
    const meets = (n: number) =>
      group.some(
        (j, m) =>
          m !== n &&
          headsMeetOn(
            unfolds[group[n]!]!,
            unfolds[j]!,
            [option[n]!, option[m]!],
            [startingSide(laid[group[n]!]!), startingSide(laid[j]!)]
          )
      );
    const mirrored = pairs.filter(([n, m]) => option[n] === -option[m]!).length;
    // Rule 2's terms in their order (`SideScore`), summed over the group.
    const sums = [0, 0, 0, 0, 0, 0, 0, 0];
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
      sums[4] += terms.head > 0 && meets(n) ? 0 : terms.head;
      sums[5] += terms.paper;
      sums[6] += terms.down;
      sums[7] += terms.kept;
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
    const cubic = hookCubic(from, to, side, look === 'tip' ? 'tip' : hookLoopOf(mark.kind));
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
 * A small page's print of a picture, as a share of the 50 mm frame: 30 mm, as
 * a quarter of the pages print one at or under. A head prints at one size
 * wherever its picture is drawn, so there it covers more of the picture than
 * at the frame, and a fold-and-unfold arrow's head stands farther from its
 * tail.
 */
const SMALL_PRINT = 0.6;
/** The least gap between a head and a line that a reader sees, as a page prints it: 0.5 mm. */
const SEEN_GAP = mm(0.5);
/**
 * The pages a head is kept clear on (rules 11 and 12), as shares of the
 * frame, and how clear, in picture units: the frame itself by
 * {@link HEAD_CLEARANCE}; a small page's ({@link SMALL_PRINT}) by
 * {@link SEEN_GAP} as it prints there. Clear on both, a head is clear, near
 * enough, on the pages between and on every larger one.
 */
const HEAD_PRINTS = [
  { print: 1, clear: HEAD_CLEARANCE },
  { print: SMALL_PRINT, clear: SEEN_GAP / SMALL_PRINT },
] as const;

/**
 * How much clearer of `among` than it must be a head is on the pages it is
 * kept clear on ({@link HEAD_PRINTS}), `heads` its outline on each: the least
 * of its clearances there less what each must keep; clear where not negative.
 */
function headSlack(
  heads: readonly (readonly PicturePoint[])[],
  among: readonly PictureLine[]
): number {
  let slack = Infinity;
  for (const [k, head] of heads.entries()) {
    slack = Math.min(slack, slackOn(head, among, HEAD_PRINTS[k]?.clear ?? HEAD_CLEARANCE, k));
  }
  return slack;
}

/**
 * How much clearer of `among` than `keep` a head's outline is on `page` of
 * {@link HEAD_PRINTS}, of the lines that page draws: clear where not negative.
 */
function slackOn(
  head: readonly PicturePoint[],
  among: readonly PictureLine[],
  keep: number,
  page: number
): number {
  let slack = Infinity;
  for (const { a, b, page: only } of among) {
    if (only === undefined || only === page) {
      slack = Math.min(slack, headToSegment(head, a, b) - keep);
    }
  }
  return slack;
}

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
/**
 * How far apart an arc is read, along it, for where it crosses the model's
 * drawn edges (rule 10): two crossings this near, or one this near an end of
 * the arc, are read as one crossing, or none.
 */
const OUTLINE_STEP = mm(0.25);
/** A line this near parallel to a fold line, and this near it, lies along it: a crease the fold folds on. */
const ALONG_THE_FOLD = { angle: (2 * Math.PI) / 180, distance: mm(0.2) } as const;

/** A laid arrow's curve as drawn, tail first. */
function drawnCurve(mark: KnownDiagramAnnotation, look: Laid['look'], side: Side): Polyline {
  const { from, to } = mark;
  if (look === 'tip') return tipLoopPoints(from, to, side);
  if (look === 'hook') {
    const cubic = hookCubic(from, to, side, hookLoopOf(mark.kind));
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
 * A head's outline at the end of `curve`, its tip on the end, `length` long
 * (the frame's {@link HEAD_LENGTH}, unless drawn at another print): a filled
 * head's tip and two barbs, or a mountain fold's tip, its one barb on the
 * outside of the curve, and its notch. Null for a curve of no length.
 *
 * Its axis is the chord from its notch to the end, where a page lays a head
 * along the curve's own way at its notch (`arcArrowhead`): a page's tip
 * stands out from a bent curve's end by about the reach squared over twice
 * its radius.
 */
function headCorners(
  curve: Polyline,
  mountain: boolean,
  length = HEAD_LENGTH
): PicturePoint[] | null {
  const tip = curve[curve.length - 1];
  if (!tip) return null;
  const headReach = length * (HEAD_REACH / HEAD_LENGTH);
  const half = length * (HEAD_HALF / HEAD_LENGTH);
  const notch = pointBack(curve, headReach);
  const reach = distance(notch, tip);
  if (!(reach > 0)) return null;
  const way: PicturePoint = [(tip[0] - notch[0]) / reach, (tip[1] - notch[1]) / reach];
  const left: PicturePoint = [way[1], -way[0]];
  const base: PicturePoint = [tip[0] - way[0] * length, tip[1] - way[1] * length];
  const barb = (by: number): PicturePoint => [base[0] + left[0] * by, base[1] + left[1] * by];
  if (!mountain) return [tip, barb(half), barb(-half)];
  // The curve turns toward its centre; the one barb stands on the other side.
  const before = pointBack(curve, 2 * headReach);
  const turn = dot(way, [notch[1] - before[1], -(notch[0] - before[0])]);
  const spread = half * MOUNTAIN_BARB_SPREAD;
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
 * Rule 11's tiers, in the order a head is kept clear by them: of every line
 * on each page it is kept clear on ({@link HEAD_PRINTS}), the run-on each
 * page draws too; then of every line on each page, but of the frame's run-on
 * alone; then on the frame alone; failing those, of the edges and fold lines
 * alone, on the frame. A small page's run-on gives way before its lines do: a
 * head on a crease is wrong on every page, a run-on that stops short of it on
 * a small page only shorter there. A head that cannot keep clear of every
 * line moves no farther than the frame needs: farther, kept off the edges for
 * a small page, it runs onto the creases it is let cross. `pages`: how many
 * of {@link HEAD_PRINTS} a move must keep it clear on; `runOns`: of how many
 * of them it keeps clear of the run-on that page draws. A head the frame
 * keeps clear of a tier's lines stays.
 */
const HEAD_TIERS = [
  { every: true, pages: HEAD_PRINTS.length, runOns: HEAD_PRINTS.length },
  { every: true, pages: HEAD_PRINTS.length, runOns: 1 },
  { every: true, pages: 1, runOns: 1 },
  { every: false, pages: 1, runOns: 1 },
] as const;

/**
 * The lines rule 11 keeps a head by: those it keeps clear of (`kept`), those
 * no move of it crosses (`barriers`), the fold lines a move back along its
 * arrow does not cross either (`folds`) — nor the edges among `barriers` —
 * and its own fold lines, those its arrow crosses and the creases along them
 * (`own`), which no move takes it onto while its arrow is still drawn.
 */
interface HeadLines {
  kept: readonly PictureLine[];
  barriers: readonly PictureLine[];
  folds: readonly PictureLine[];
  own: readonly PictureLine[];
}

/**
 * What rule 11 knows of one head ({@link headRoom}): its outline wherever its
 * tip is moved to, the lines near it, the way back along its arrow, and which
 * moves it may make. {@link clearedHead} moves a head alone by it, and
 * {@link turnedHeads} a turn's heads together.
 */
interface HeadRoom {
  mark: KnownDiagramAnnotation;
  /** Its outline on each page it is kept clear on ({@link HEAD_PRINTS}), its tip at `to`; null where it has none. */
  outlineAt: (to: PicturePoint) => PicturePoint[][] | null;
  /** Its outline where it was laid. */
  head: PicturePoint[][];
  /** The lines it keeps clear of that lie near enough for a move to matter. */
  near: PictureLine[];
  /** The point 1.5 heads back along its arrow from its tip. */
  shaft: PicturePoint;
  /** The way back along its arrow, a unit step toward {@link HeadRoom.shaft}; null where the two meet. */
  back: PicturePoint | null;
  /** Whether its tip lands on the paper: in it, or on its outline. */
  startsOnPaper: boolean;
  /** The farthest a tier that keeps it clear on `pages` moves it: any way, and back along its arrow. */
  limits: (pages: number) => { most: number; mostBack: number };
  /** Whether a tier that keeps it clear on `pages` may move its tip `by` along `way` to `to`, its outline there `moved`. */
  allowed: (
    to: PicturePoint,
    by: number,
    way: PicturePoint,
    moved: PicturePoint[][],
    pages: number
  ) => boolean;
}

/** The probes, in steps of 0.1 mm, that find a tip on the paper's outline on that paper (rule 11). */
const TIP_PROBES = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/**
 * Rule 11's room for a head ({@link HeadRoom}). A move keeps its tip on the
 * paper it lands on: never off it, onto the blank page, nor across an edge
 * onto other paper; a tip that lands on the blank page stays on the blank
 * page (owner, round 7). A move crosses no line the picture draws, the fold
 * lines included, so the head still points at the piece of the picture it
 * did; pulled back along its arrow it only falls short, and may cross a
 * crease the arrow crosses, but never a fold line, nor an edge but one it
 * lands by: within {@link HEAD_CLEARANCE} of its tip, as a fold line it lands
 * on is ({@link foldsMet}), which it stops short of. A tip that near the
 * paper's outline whose arrow comes in from off the paper may stop short of
 * that edge outside, where its arrow comes from ({@link landsOnTheOutline}),
 * crossing no other line. Nor does a move take it onto its own fold line
 * where its arrow is still long enough to draw (`drawable`): there it reads
 * as stopping at the fold, short of where the paper lands. Null for a head
 * with no outline.
 */
function headRoom(
  mark: KnownDiagramAnnotation,
  look: Laid['look'],
  side: Side,
  onPaper: (point: PicturePoint) => boolean,
  { kept, barriers, folds, own }: HeadLines,
  drawable: (mark: KnownDiagramAnnotation) => boolean
): HeadRoom | null {
  const mountain = mark.kind === 'mountain-arrow';
  const reach =
    (Math.max(MOST_HEAD_MOVE, MOST_PULL_BACK) + HEAD_LENGTH) / SMALL_PRINT + HEAD_CLEARANCE * 2;
  const near = kept.filter((line) => distanceToSegment(mark.to, line.a, line.b) <= reach);
  // Its outline on each page it is kept clear on: larger where a page prints the picture smaller.
  const outlineAt = (to: PicturePoint) => {
    const curve = drawnCurve({ ...mark, to }, look, side);
    const heads = HEAD_PRINTS.map(({ print }) => headCorners(curve, mountain, HEAD_LENGTH / print));
    return heads.every((each) => each !== null) ? (heads as PicturePoint[][]) : null;
  };
  const head = outlineAt(mark.to);
  if (!head) return null;
  const shaft = pointBack(drawnCurve(mark, look, side), HEAD_LENGTH * 1.5);
  const startsOnPaper = TIP_PROBES.some(([du, dv]) =>
    onPaper([mark.to[0] + du * mm(0.1), mark.to[1] + dv * mm(0.1)])
  );
  const toShaft = distance(shaft, mark.to);
  const back: PicturePoint | null =
    toShaft > 0 ? [(shaft[0] - mark.to[0]) / toShaft, (shaft[1] - mark.to[1]) / toShaft] : null;
  // Whether a move to `to`, `by` long, crosses one of `among` past its first 0.05 mm, but where `landsBy` excuses it.
  const crosses = (
    to: PicturePoint,
    by: number,
    among: readonly PictureLine[],
    landsBy: (line: PictureLine, at: number) => boolean = () => false
  ) =>
    among.some((line) => {
      const t = crossing(mark.to, to, line.a, line.b);
      return t !== null && t * by > mm(0.05) && !landsBy(line, t * by);
    });
  const backBarriers = [...folds, ...barriers.filter((line) => line.edge)];
  // A tip by the paper's outline whose arrow comes in from off the paper — a reverse fold's, round the model — lands
  // by that edge: it may stop short of the edge outside, where its arrow comes from.
  const shaftOnPaper = onPaper(shaft);
  const mayLeave = !shaftOnPaper && landsOnTheOutline(mark.to, onPaper, HEAD_CLEARANCE);
  // The edges a tip lands by, as it lands on a fold line (foldsMet): those within its clearance of it. Pulled back
  // along its arrow, or off the paper's outline, a head may cross one to stop short of it, but no other.
  const landsBy = (line: PictureLine, at: number) => line.edge && at <= HEAD_CLEARANCE;
  const fair = (to: PicturePoint, by: number, way: PicturePoint) => {
    const backward = back !== null && dot(way, back) > 1 - 1e-9;
    const stays = onPaper(to) === startsOnPaper;
    if (!stays && !mayLeave) return false;
    const among = backward ? backBarriers : barriers;
    return backward || !stays ? !crosses(to, by, among, landsBy) : !crosses(to, by, among);
  };
  const ontoOwn = (moved: PicturePoint[][], pages: number) =>
    own.some((line) =>
      moved
        .slice(0, pages)
        .some(
          (outline, k) =>
            headToSegment(outline, line.a, line.b) === 0 &&
            headToSegment(head[k]!, line.a, line.b) > 0
        )
    );
  const drawn = drawable(mark);
  // A move a tier may make: fair; onto its own fold line only where that leaves the arrow too short to draw — a head
  // with no room but there, its arrow is left out and its line says the fold alone; for a small page, never changing
  // whether the arrow is drawn.
  const allowed = (
    to: PicturePoint,
    by: number,
    way: PicturePoint,
    moved: PicturePoint[][],
    pages: number
  ) => {
    if (!fair(to, by, way)) return false;
    const after = drawable({ ...mark, to });
    if (after && ontoOwn(moved, pages)) return false;
    return pages === 1 || after === drawn;
  };
  // Back along an arrow that comes in from off the paper it may go farther, to a quarter of the arrow's length.
  const limits = (pages: number) => {
    const print = HEAD_PRINTS[pages - 1]!.print;
    const most = MOST_HEAD_MOVE / print;
    const mostBack = shaftOnPaper
      ? most
      : Math.max(most, Math.min(MOST_PULL_BACK / print, distance(mark.from, mark.to) / 4));
    return { most, mostBack };
  };
  return { mark, outlineAt, head, near, shaft, back, startsOnPaper, limits, allowed };
}

/** One of rule 11's tiers ({@link HEAD_TIERS}). */
type HeadTier = (typeof HEAD_TIERS)[number];

/**
 * The lines a head keeps clear of on `tier` ({@link HEAD_TIERS}): every line
 * near it, or its edges and fold lines; of the stretches short fold lines run
 * on along, only those the tier's first `runOns` pages draw.
 */
function tierLines(room: HeadRoom, { every, runOns }: HeadTier): PictureLine[] {
  return room.near.filter(
    (line) => (every || line.edge) && (line.page === undefined || line.page < runOns)
  );
}

/**
 * Rule 11: where a head that comes nearer a line than it keeps at the frame
 * ({@link HEAD_CLEARANCE}) moves to, by the first of {@link HEAD_TIERS} that
 * a move clears it by — the least move: straight in from the line it is
 * nearest ({@link straightIn}) or back along its arrow; failing those, turned
 * from straight in by up to 75° — of the moves its room allows
 * ({@link headRoom}). At most {@link MOST_HEAD_MOVE} as the smallest page the
 * tier keeps it clear on prints it. Null where the frame keeps it clear, or no
 * move clears it: a head is moved only where the frame needs it, and then to
 * where a small page keeps it clear too, by no move that changes whether its
 * arrow is long enough to draw: it neither draws a fold too small for an
 * arrow, which its line alone says, nor leaves out one that was drawn.
 */
function clearedHead(room: HeadRoom): PicturePoint | null {
  for (const tier of HEAD_TIERS) {
    const among = tierLines(room, tier);
    if (headSlack(room.head.slice(0, 1), among) >= 0) return null;
    const ways = headWays(room, tier.pages);
    if (!ways) return null;
    const move = leastMove(room, among, ways, tier.pages);
    if (move) return [room.mark.to[0] + move[0], room.mark.to[1] + move[1]];
  }
  return null;
}

/**
 * The ways rule 11 moves a head, in the order it tries them on a tier that
 * keeps it clear on `pages`: straight in from the line it is nearest there
 * ({@link straightIn}), back along its arrow, then turned from straight in by
 * up to 75°. Null where no line is near it, or the one it is nearest has no
 * length.
 */
function headWays(room: HeadRoom, pages: number): PicturePoint[] | null {
  if (room.near.length === 0) return null;
  const head = room.head.slice(0, pages);
  const nearest = room.near.reduce((best, line) =>
    headSlack(head, [line]) < headSlack(head, [best]) ? line : best
  );
  const inward = straightIn(nearest, room.mark.to, room.shaft, room.startsOnPaper);
  if (!inward) return null;
  return [
    inward,
    ...(room.back ? [room.back] : []),
    ...HEAD_MOVE_TURNS.map((angle): PicturePoint => [
      inward[0] * Math.cos(angle) - inward[1] * Math.sin(angle),
      inward[0] * Math.sin(angle) + inward[1] * Math.cos(angle),
    ]),
  ];
}

/**
 * Rule 11: the least move of a head, along one of `ways` in steps of
 * {@link HEAD_MOVE_STEP} — the ways tried in order at each distance — that
 * its room allows and that keeps it clear of `among` on the first `pages` of
 * {@link HEAD_PRINTS}; at most the tier's farthest, back along its arrow or
 * any other way. Null where none does.
 */
function leastMove(
  room: HeadRoom,
  among: readonly PictureLine[],
  ways: readonly PicturePoint[],
  pages: number
): PicturePoint | null {
  const { most, mostBack } = room.limits(pages);
  for (let by = HEAD_MOVE_STEP; by <= Math.max(most, mostBack) + 1e-12; by += HEAD_MOVE_STEP) {
    for (const way of ways) {
      if (by > (way === room.back ? mostBack : most) + 1e-12) continue;
      const move: PicturePoint = [way[0] * by, way[1] * by];
      if (keepsClear(room, move, among, pages)) return move;
    }
  }
  return null;
}

/**
 * Whether a head moved by `move` is a move its room allows on a tier that
 * keeps it clear on `pages`, and keeps it clear of `among` there.
 */
function keepsClear(
  room: HeadRoom,
  move: PicturePoint,
  among: readonly PictureLine[],
  pages: number
): boolean {
  const by = Math.hypot(move[0], move[1]);
  if (!(by > 0)) return false;
  const to: PicturePoint = [room.mark.to[0] + move[0], room.mark.to[1] + move[1]];
  const moved = room.outlineAt(to);
  return (
    moved !== null &&
    headSlack(moved.slice(0, pages), among) >= 0 &&
    room.allowed(to, by, [move[0] / by, move[1] / by], moved, pages)
  );
}

/**
 * Rule 11 for the heads of a turn (rule 3), each by its room
 * ({@link headRoom}): how each moves, as turned copies of one move, so the
 * set keeps its turn (owner, round 7). Back along each one's own arrow by
 * one distance, the least that clears the most of them
 * ({@link backTogether}), by the first of {@link HEAD_TIERS} that one clears
 * any of them by, so each still points at where its corner lands; where no
 * distance back clears one on any tier, one head's own least move, made
 * alike by every head ({@link ownTogether}), by the first tier that one
 * clears any of them by. The lines round a turn's copies need not be turned
 * copies too — four corners folded to creases that all run one way — so one
 * head's move, turned onto another, can take that one along its line, off
 * where its corner lands (owner, round 6); a move back along each arrow
 * cannot. A head the move does not clear stops short with the rest. Null
 * where the frame keeps every one of them clear, a head has no way back, or
 * no move clears one.
 */
function turnedHeads(rooms: readonly HeadRoom[]): PicturePoint[] | null {
  if (rooms.some((room) => !room.back)) return null;
  const tiers = neededTiers(rooms);
  for (const { among, pages } of tiers) {
    const moves = backTogether(rooms, among, pages);
    if (moves) return moves;
  }
  for (const { among, pages } of tiers) {
    const moves = ownTogether(rooms, among, pages);
    if (moves) return moves;
  }
  return null;
}

/**
 * The tiers of {@link HEAD_TIERS} a turn's heads (`rooms`) are moved by, each
 * with every head's lines on it (`among`): those before the first whose lines
 * the frame keeps every one of them clear of, as one head stays where the
 * frame keeps it clear of a tier's lines ({@link clearedHead}).
 */
function neededTiers(rooms: readonly HeadRoom[]): { among: PictureLine[][]; pages: number }[] {
  const tiers: { among: PictureLine[][]; pages: number }[] = [];
  for (const tier of HEAD_TIERS) {
    const among = rooms.map((room) => tierLines(room, tier));
    if (rooms.every((room, n) => headSlack(room.head.slice(0, 1), among[n]!) >= 0)) break;
    tiers.push({ among, pages: tier.pages });
  }
  return tiers;
}

/**
 * A turn's heads moved back along their own arrows by one distance, in steps
 * of {@link HEAD_MOVE_STEP} up to the farthest each may move back: the least
 * that clears the most of them of their lines (`among`, each head's) on the
 * first `pages` of {@link HEAD_PRINTS}. Null where none clears one.
 */
function backTogether(
  rooms: readonly HeadRoom[],
  among: readonly (readonly PictureLine[])[],
  pages: number
): PicturePoint[] | null {
  const farthest = Math.min(...rooms.map((room) => room.limits(pages).mostBack));
  let best: { moves: PicturePoint[]; clears: number } | null = null;
  for (let by = HEAD_MOVE_STEP; by <= farthest + 1e-12; by += HEAD_MOVE_STEP) {
    const moves = rooms.map(({ back }): PicturePoint => [back![0] * by, back![1] * by]);
    const clears = clearedTogether(rooms, among, moves, pages);
    if (clears > (best?.clears ?? 0)) best = { moves, clears };
  }
  return best?.moves ?? null;
}

/**
 * A turn's heads moved alike by the least move ({@link leastMove}) one of
 * them makes alone, of those the frame finds too near their lines (`among`,
 * each head's): each by that move as it lies from that head's way back along
 * its arrow, laid on its own ({@link movedAlike}). The one that clears the
 * most of them of their lines on the first `pages` of {@link HEAD_PRINTS},
 * then the least. Null where none clears one.
 */
function ownTogether(
  rooms: readonly HeadRoom[],
  among: readonly (readonly PictureLine[])[],
  pages: number
): PicturePoint[] | null {
  let best: { moves: PicturePoint[]; clears: number; by: number } | null = null;
  for (const [n, room] of rooms.entries()) {
    if (headSlack(room.head.slice(0, 1), among[n]!) >= 0) continue;
    const ways = headWays(room, pages);
    const own = ways && leastMove(room, among[n]!, ways, pages);
    if (!own) continue;
    const moves = rooms.map((other) => movedAlike(own, room.back!, other.back!));
    const clears = clearedTogether(rooms, among, moves, pages);
    const by = Math.hypot(own[0], own[1]);
    const better =
      best === null || clears > best.clears || (clears === best.clears && by < best.by);
    if (clears > 0 && better) best = { moves, clears, by };
  }
  return best?.moves ?? null;
}

/**
 * How many of a turn's heads, each moved by its own of `moves`, keep clear of
 * their lines (`among`, each head's) on the first `pages` of
 * {@link HEAD_PRINTS}: none where one of them may not make its move.
 */
function clearedTogether(
  rooms: readonly HeadRoom[],
  among: readonly (readonly PictureLine[])[],
  moves: readonly PicturePoint[],
  pages: number
): number {
  let clears = 0;
  for (const [n, room] of rooms.entries()) {
    const move = moves[n]!;
    const by = Math.hypot(move[0], move[1]);
    const to: PicturePoint = [room.mark.to[0] + move[0], room.mark.to[1] + move[1]];
    const moved = room.outlineAt(to);
    if (!(by > 0) || !moved || !room.allowed(to, by, [move[0] / by, move[1] / by], moved, pages)) {
      return 0;
    }
    if (headSlack(moved.slice(0, pages), among[n]!) >= 0) clears += 1;
  }
  return clears;
}

/**
 * `move`, as it lies from the unit way `from`, laid on the unit way `to`: as
 * far along it and as far to its left. A turned copy's move, made from its
 * own way back along its arrow.
 */
function movedAlike(move: PicturePoint, from: PicturePoint, to: PicturePoint): PicturePoint {
  const along = dot(move, from);
  const left = from[0] * move[1] - from[1] * move[0];
  return [to[0] * along - to[1] * left, to[1] * along + to[0] * left];
}

/**
 * The way straight in from `line` a head at `to` moves (rule 11): one that
 * lands off the paper out, to the side of the line its point is on, so it
 * still shows where the paper lands; any other toward its own `shaft`. Null
 * for a line of no length.
 */
function straightIn(
  line: PictureLine,
  to: PicturePoint,
  shaft: PicturePoint,
  startsOnPaper: boolean
): PicturePoint | null {
  const normal = leftOf([line.b[0] - line.a[0], line.b[1] - line.a[1]]);
  if (!normal) return null;
  const shaftSide = dot([shaft[0] - line.a[0], shaft[1] - line.a[1]], normal);
  const pointSide = dot([to[0] - line.a[0], to[1] - line.a[1]], normal);
  const out = startsOnPaper || Math.abs(pointSide) < mm(0.05) ? null : pointSide > 0 ? 1 : -1;
  return (out ?? (shaftSide >= 0 ? 1 : -1)) === 1 ? normal : [-normal[0], -normal[1]];
}

/**
 * Rule 11: every head kept clear of the picture's lines — its tip
 * and barbs {@link HEAD_CLEARANCE} from every edge of the paper, crease and
 * fold line the picture draws, but the fold line its arrow crosses and the
 * creases along it ({@link clearedHead}). A fold line its arrow meets only
 * within {@link HEAD_CLEARANCE} of its tip it lands on rather than crosses:
 * its head keeps clear of that one too, and may move back across it to do
 * so. The stretch past a short fold line's ends that it runs on along
 * ({@link runOnStretches}) is part of the line: every head keeps clear of it,
 * as of a fold line, its own fold's too, so the line finds the room it needs
 * where the page draws it — on each page it is kept clear on, the stretch the
 * line needs at that page's print; one the frame finds clear of the frame's
 * stretch stays. Mirrored pairs move as mirror images: the one that moved
 * farther, mirrored onto the other. A turn's heads (rule 3) move together, as
 * turned copies of one move, back along their own arrows where that clears
 * one ({@link turnedHeads}). Not a U, whose head goes under its edge; not a
 * tuck's head, which goes in its pocket; not a head on a circled point,
 * which the arrow joins. `drawable`: whether an arrow is long enough to draw.
 */
function clearedHeads(
  marks: KnownDiagramAnnotation[],
  laid: readonly Laid[],
  sides: readonly Side[],
  step: readonly KnownDiagramAnnotation[],
  lines: readonly PictureLine[],
  circled: (point: PicturePoint) => boolean,
  onPaper: (point: PicturePoint) => boolean,
  drawable: (mark: KnownDiagramAnnotation) => boolean
): KnownDiagramAnnotation[] {
  const folds = step.filter(isFoldLine);
  // The stretches short fold lines run on along, each as the page of HEAD_PRINTS that draws it needs it.
  const stretches = HEAD_PRINTS.flatMap(({ print }, page) =>
    runOnStretches(step, onPaper, print).map(([a, b]): PictureLine => ({ a, b, edge: true, page }))
  );
  const rooms = new Map<number, HeadRoom>();
  for (const [k, arrow] of laid.entries()) {
    if (arrow.look === 'edge') continue;
    const mark = marks[arrow.index]!;
    if (mark.pocket || circled(mark.to)) continue;
    const room = headRoom(
      mark,
      arrow.look,
      sides[k]!,
      onPaper,
      headLines(mark, folds, lines, stretches),
      drawable
    );
    if (room) rooms.set(k, room);
  }
  const turns = turnGroups(laid);
  const inTurn = new Set(turns.flat());
  const moved = new Map<number, PicturePoint>();
  for (const [k, room] of rooms) {
    if (inTurn.has(k)) continue;
    const to = clearedHead(room);
    if (to) moved.set(k, [to[0] - room.mark.to[0], to[1] - room.mark.to[1]]);
  }
  mirroredMoves(laid, marks, moved, inTurn);
  for (const turn of turns) {
    const members = turn.flatMap((k) => {
      const room = rooms.get(k);
      return room ? [{ k, room }] : [];
    });
    const moves = turnedHeads(members.map(({ room }) => room));
    if (!moves) continue;
    for (const [n, { k }] of members.entries()) moved.set(k, moves[n]!);
  }
  const out = [...marks];
  for (const [k, d] of moved) {
    const index = laid[k]!.index;
    const mark = out[index]!;
    out[index] = { ...mark, to: [mark.to[0] + d[0], mark.to[1] + d[1]] };
  }
  return out;
}

/** Whether a mark of the step is one of its fold lines: a valley, a mountain, or a fold not yet creased. */
function isFoldLine(mark: KnownDiagramAnnotation): boolean {
  return (
    mark.kind === 'valley-line' || mark.kind === 'mountain-line' || mark.kind === 'uncreased-line'
  );
}

/**
 * The step's fold lines an arrow's chord meets (rule 11): those it crosses,
 * which it folds across, and those it meets only within
 * {@link HEAD_CLEARANCE} of its tip, which it lands on.
 */
function foldsMet(
  mark: KnownDiagramAnnotation,
  folds: readonly KnownDiagramAnnotation[]
): { crossed: KnownDiagramAnnotation[]; landsOn: KnownDiagramAnnotation[] } {
  const chord = distance(mark.from, mark.to);
  const met = folds.flatMap((fold) => {
    const t = crossing(mark.from, mark.to, fold.from, fold.to);
    return t === null ? [] : [{ fold, lands: (1 - t) * chord <= HEAD_CLEARANCE }];
  });
  return {
    crossed: met.filter(({ lands }) => !lands).map(({ fold }) => fold),
    landsOn: met.filter(({ lands }) => lands).map(({ fold }) => fold),
  };
}

/**
 * The lines rule 11 keeps `mark`'s head by ({@link HeadLines}), among the
 * picture's `lines` and the step's fold lines (`folds`): it keeps clear of
 * every line but the fold lines its arrow crosses and the creases along them,
 * which are its own; it may move back across a fold line it lands on. It
 * keeps clear of every one of `stretches` too, the stretches short fold lines
 * run on along, its own fold's included, but none of them stops a move.
 */
function headLines(
  mark: KnownDiagramAnnotation,
  folds: readonly KnownDiagramAnnotation[],
  lines: readonly PictureLine[],
  stretches: readonly PictureLine[]
): HeadLines {
  const { crossed, landsOn } = foldsMet(mark, folds);
  const along = (line: PictureLine, among: readonly KnownDiagramAnnotation[]) =>
    among.some((fold) => alongLine(line, fold.from, fold.to));
  const foldLines = folds.map((fold) => ({ a: fold.from, b: fold.to, edge: false }));
  return {
    kept: [
      ...lines.filter((line) => !along(line, crossed)),
      ...folds
        .filter((fold) => !crossed.includes(fold))
        .map((fold) => ({ a: fold.from, b: fold.to, edge: true })),
      ...stretches,
    ],
    barriers: [...lines, ...foldLines].filter((line) => !along(line, landsOn)),
    folds: foldLines.filter((line) => !along(line, landsOn)),
    own: [
      ...lines.filter((line) => along(line, crossed)),
      ...crossed.map((fold) => ({ a: fold.from, b: fold.to, edge: false })),
    ],
  };
}

/**
 * Rule 11's mirrored pairs, `moved` as they move: two laid alike whose ends
 * mirror ({@link mirroredEnds}) move as mirror images, the one that moved
 * farther mirrored onto the other, across the perpendicular bisector of their
 * tails. Not an arrow of a turn (`turned`), which moves with its turn.
 */
function mirroredMoves(
  laid: readonly Laid[],
  marks: readonly KnownDiagramAnnotation[],
  moved: Map<number, PicturePoint>,
  turned: ReadonlySet<number>
): void {
  for (const [i, a] of laid.entries()) {
    for (const [j, b] of laid.entries()) {
      if (j <= i || turned.has(i) || turned.has(j) || !alike(a, b)) continue;
      const [p, q] = [marks[a.index]!, marks[b.index]!];
      if (!mirroredEnds(p, q)) continue;
      const [u, v] = [moved.get(i), moved.get(j)];
      const [lu, lv] = [u ? Math.hypot(u[0], u[1]) : 0, v ? Math.hypot(v[0], v[1]) : 0];
      if (!(lu > 0) && !(lv > 0)) continue;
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
}

/**
 * Rule 10: whether a curve runs along an edge of the paper —
 * within `near` of it ({@link ALONG_AN_EDGE}, unless said) and
 * {@link ALONG_ANGLE} of its way — for more than `longest`
 * ({@link LONGEST_ALONG}, unless said), an edge's pieces read as one.
 */
function runsAlongAnEdge(
  curve: Polyline,
  edges: readonly PictureLine[],
  near = ALONG_AN_EDGE,
  longest = LONGEST_ALONG
): boolean {
  return longestAlong(curve, edges, near, longest) > longest;
}

/**
 * How far a curve runs along an edge of the paper at most, as rule 10 reads
 * one ({@link runsAlongAnEdge}): within `near` of it and {@link ALONG_ANGLE}
 * of its way, an edge's pieces read as one. Read no farther than past
 * `enough`, where that is all that is asked.
 */
function longestAlong(
  curve: Polyline,
  edges: readonly PictureLine[],
  near: number,
  enough = Infinity
): number {
  let run = 0;
  let longest = 0;
  for (let k = 1; k < curve.length && longest <= enough; k += 1) {
    const [p, q] = [curve[k - 1]!, curve[k]!];
    const step = distance(p, q);
    if (!(step > 0)) continue;
    const middle: PicturePoint = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const way: PicturePoint = [(q[0] - p[0]) / step, (q[1] - p[1]) / step];
    const along = edges.some(({ a, b }) => {
      const length = distance(a, b);
      if (!(length > 0) || distanceToSegment(middle, a, b) > near) return false;
      return (
        Math.abs(dot(way, [(b[0] - a[0]) / length, (b[1] - a[1]) / length])) >=
        Math.cos(ALONG_ANGLE)
      );
    });
    run = along ? run + step : 0;
    longest = Math.max(longest, run);
  }
  return longest;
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
   * turn (rule 3), not a short tip's, which goes round the outside (rule 5),
   * and not moved off a line, which it bows away from (rule 9).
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
  const plain = ks.filter((k) => laid[k]!.look === 'arc' && !laid[k]!.bends);
  const place = new Map(plain.map((k, n) => [k, n]));
  const joined = links.mirrors.flatMap(([i, j]): [number, number][] => {
    const [p, q] = [place.get(i), place.get(j)];
    return p === undefined || q === undefined ? [] : [[p, q]];
  });
  const arcs = plain.map((k): EdgeArc => ({
    index: laid[k]!.index,
    way: laid[k]!.way,
    side: sides[k]!,
    free: links.turnOf[k]! < 0 && laid[k]!.sweeps === null && !slid.has(k),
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
 * edge and crosses neither the paper's outline ({@link outlineCrossings}) nor
 * the model's drawn edges — its outline and every layer's edge
 * ({@link edgeCrossings}) — more often than its own bow does: a little more
 * bend to clear the model, never far round it, nor out over a flap's corner
 * (owner, rounds 6b and 7). Failing that it bows the other way, as much,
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
 * which an arc as drawn (`drawn`) runs along none of `edges`, and crosses
 * neither the outline of the paper `onPaper` draws ({@link outlineCrossings})
 * nor the model's drawn edges ({@link edgeCrossings}) more often than it does;
 * null where none does.
 */
function raisedBow(
  drawn: KnownDiagramAnnotation,
  edges: readonly PictureLine[],
  onPaper: (point: PicturePoint) => boolean
): number | null {
  const bend = drawn.bend ?? ARROW_BEND;
  const outline = outlineCrossings(drawn, onPaper);
  const crossings = edgeCrossings(drawn, edges);
  return (
    RAISED_BOWS.find((bow) => {
      if (!(bow > Math.abs(bend) + 1e-12)) return false;
      const raised = { ...drawn, bend: Math.sign(bend) * bow };
      return (
        !runsAlongAnEdge(arcOf(raised), edges) &&
        outlineCrossings(raised, onPaper) <= outline &&
        edgeCrossings(raised, edges) <= crossings
      );
    }) ?? null
  );
}

/** An arc as drawn, read every {@link OUTLINE_STEP} along it, tail first (rule 10). */
function readAlong({ from, to, bend }: KnownDiagramAnnotation): PicturePoint[] {
  const b = bend ?? ARROW_BEND;
  // An arc of a bend this small is at most this much longer than its chord.
  const steps = Math.max(1, Math.ceil((distance(from, to) * (1 + Math.abs(b))) / OUTLINE_STEP));
  return arcPoints(from, to, b, steps);
}

/** How many times an arc as drawn crosses the outline of the paper `onPaper` draws ({@link readAlong}). */
function outlineCrossings(
  mark: KnownDiagramAnnotation,
  onPaper: (point: PicturePoint) => boolean
): number {
  let crossings = 0;
  let was: boolean | null = null;
  for (const point of readAlong(mark)) {
    const on = onPaper(point);
    if (was !== null && on !== was) crossings += 1;
    was = on;
  }
  return crossings;
}

/**
 * How many times an arc as drawn crosses `edges`, the folded model's edges as
 * the picture draws them — its outline and every layer's edge — read every
 * {@link OUTLINE_STEP} along it ({@link readAlong}). Where it crosses within
 * that of one of its ends — its tail starting on an edge, its head landing on
 * one — it does not cross; where it crosses two pieces within that of each
 * other — the pieces of one edge where they meet, an edge drawn twice — it
 * crosses once.
 */
function edgeCrossings(mark: KnownDiagramAnnotation, edges: readonly PictureLine[]): number {
  const points = readAlong(mark);
  // How far along the arc, from its tail, each crossing lies.
  const along: number[] = [];
  let length = 0;
  for (let k = 1; k < points.length; k += 1) {
    const [p, q] = [points[k - 1]!, points[k]!];
    const step = distance(p, q);
    for (const { a, b } of edges) {
      const t = crossing(p, q, a, b);
      if (t !== null) along.push(length + t * step);
    }
    length += step;
  }
  const inside = along
    .filter((at) => at > OUTLINE_STEP && at < length - OUTLINE_STEP)
    .sort((p, q) => p - q);
  return inside.filter((at, n) => n === 0 || at - inside[n - 1]! > OUTLINE_STEP).length;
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

/**
 * How near an edge a return runs along it (rule 12): 2 mm, where rule 10's
 * arcs run along one within 1 mm. A return 1–2 mm outside an edge for 25 mm
 * read in review as running along it.
 */
const RETURN_ALONG_AN_EDGE = mm(2);
/** The farthest a fold-and-unfold arrow slides along its fold line to clear its head (rule 12). */
const MOST_RETURN_SLIDE = mm(4);
/** How clear of the lines rule 12 keeps a return's head, by page of {@link HEAD_PRINTS}, and the steps its moves go in. */
interface ReturnClearing {
  clear: readonly number[];
  step: number;
}
/** As clear as rule 11 keeps a head, and in its steps. */
const AS_ANY_HEAD: ReturnClearing = {
  clear: HEAD_PRINTS.map(({ clear }) => clear),
  step: HEAD_MOVE_STEP,
};
/**
 * On an arrow that starts on a circled point, which goes in from it only
 * inside the circle's ring: by a gap a reader sees ({@link SEEN_GAP}) as each
 * page prints it, in steps fine enough to go in no farther than that takes.
 * The ring prints at one size however large its picture does, so a tail
 * farther in than it need be leaves the ring, and its stroke starts off it,
 * on pages where a nearer one would not.
 */
const ON_ITS_CIRCLE: ReturnClearing = {
  clear: HEAD_PRINTS.map(({ print }) => SEEN_GAP / print),
  step: mm(0.05),
};
/** How far a slide may take an arrow's turn nearer the line it lands on, or farther: none, but rounding. */
const TURN_KEPT = mm(0.05);

/**
 * A fold-and-unfold arrow of the step, for rule 12: its mark's id, the line
 * its fold folds on, and the line the picture draws where it lands, if any.
 */
export interface StepUnfold {
  id: string;
  line: readonly [PicturePoint, PicturePoint];
  lands: readonly [PicturePoint, PicturePoint] | null;
  /**
   * For a precrease that creases a segment of its line, that segment
   * (`StepFoldArrow.creased`): rule 12 turns no arrow off the side where it
   * crosses it (rule 2).
   */
  creased?: readonly [PicturePoint, PicturePoint];
}

/**
 * A length a page draws by its pen, `inks` of it, at `print` of the frame:
 * at most `ofChord` of the arrow's chord, unless its head keeps its size
 * however short it is (`constantHead`), as the drawing sizes it.
 */
function printedLength(
  mark: KnownDiagramAnnotation,
  inks: number,
  ofChord: number,
  print: number
): number {
  const full = (inks * INK_UNITS) / print;
  return mark.constantHead ? full : Math.min(full, ofChord * distance(mark.from, mark.to));
}

/**
 * A plain fold-and-unfold arrow's return as a page printing its picture at
 * `print` of the frame draws it (`returnStroke`, as its drawing and its hit
 * test build it — beside the arc where it is drawn so, `tightReturn`), from
 * its turn to beside its tail, and the head on its end. Null for a looped
 * one, whose return its loop gives, and one with none.
 */
function drawnReturn(
  mark: KnownDiagramAnnotation,
  print: number
): { curve: Polyline; head: PicturePoint[] } | null {
  const shape = arrowShape(mark);
  if (shape.kind !== 'arc') return null;
  // The arc is built y up, as the drawing builds it; flipping y back is the same flip.
  const flip = ([x, y]: readonly [number, number]): PicturePoint => [x, -y];
  const apex = arrowApex(mark.from, mark.to, shape.bend);
  const out = arcThroughPoints(flip(mark.from), flip(apex), flip(mark.to));
  const opening = printedLength(
    mark,
    DIAGRAM_FOLD_RETURN_INK.offset,
    DIAGRAM_FOLD_RETURN_INK.ofChord,
    print
  );
  const back = out && returnStroke(out, opening, mark.tightReturn === true);
  if (!back) return null;
  const curve = arcPolyline(back).map(flip);
  const length = printedLength(
    mark,
    DIAGRAM_ARROWHEAD_INK.length,
    DIAGRAM_ARROWHEAD_INK.ofChord,
    print
  );
  const head = headCorners(curve, false, length);
  return head ? { curve, head } : null;
}

/**
 * How a fold-and-unfold arrow's return is drawn on the pages its head is kept
 * clear on ({@link HEAD_PRINTS}): how much clearer of `lines` than it must be
 * (`clear`) its head is on each ({@link slackOn}), and whether the return runs
 * along one of `edges` on any. Null for one with no plain return.
 */
function returnFit(
  mark: KnownDiagramAnnotation,
  lines: readonly PictureLine[],
  edges: readonly PictureLine[],
  clear: readonly number[] = AS_ANY_HEAD.clear
): { slacks: number[]; along: boolean } | null {
  const drawn = HEAD_PRINTS.map(({ print }) => drawnReturn(mark, print));
  const shown = drawn.filter((each) => each !== null);
  if (shown.length < drawn.length) return null;
  return {
    slacks: shown.map(({ head }, k) => slackOn(head, lines, clear[k]!, k)),
    along: shown.some(({ curve }) => runsAlongAnEdge(curve, edges, RETURN_ALONG_AN_EDGE)),
  };
}

/** The least of `slacks` on the first `pages` of {@link HEAD_PRINTS}: clear there where not negative. */
function slackOver(slacks: readonly number[], pages: number): number {
  return Math.min(...slacks.slice(0, pages));
}

/** Whether a return's head keeps clear of `lines` on the first `pages` of {@link HEAD_PRINTS}: so does one with none. */
function returnClear(
  mark: KnownDiagramAnnotation,
  lines: readonly PictureLine[],
  pages: number,
  clear: readonly number[] = AS_ANY_HEAD.clear
): boolean {
  const fit = returnFit(mark, lines, [], clear);
  return !fit || slackOver(fit.slacks, pages) >= 0;
}

/**
 * The lines a fold-and-unfold arrow's return keeps its head clear of (rules 2
 * and 12): every edge and crease the picture draws (`shown`) and every line
 * the step draws (`step`), its arrow's own fold line too. Where a valley
 * arrow's head lands past the fold line it crosses, a return's ends beside
 * the tail, on the flap the arrow folds: no line there is one it lands on.
 */
function returnLines(
  shown: readonly PictureLine[],
  step: readonly KnownDiagramAnnotation[]
): PictureLine[] {
  return [
    ...shown,
    ...step
      .filter((each) => each.kind.endsWith('-line'))
      .map((each): PictureLine => ({ a: each.from, b: each.to, edge: false })),
  ];
}

/**
 * A plain fold-and-unfold arc laid on `side`, as its return is drawn: bowed
 * to that side, and its tail set in and kept off the lines (`shown`, as the
 * page shows them) as rule 1's last pass keeps it — off a crease, too, on the
 * arc as it bows that way. Null for any other arrow.
 */
function plainUnfoldOn(
  arrow: Laid,
  side: Side,
  onPaper: (point: PicturePoint) => boolean,
  shown: readonly PictureLine[]
): KnownDiagramAnnotation | null {
  if (arrow.look !== 'arc' || arrow.mark.kind !== 'fold-unfold-arrow') return null;
  const bend = side * (Math.abs(arrow.mark.bend ?? ARROW_BEND) || ARROW_BEND);
  const bowed = { ...arrow.mark, bend };
  return arrow.way ? { ...bowed, from: keptClear(bowed, arrow.way, onPaper, shown) } : bowed;
}

/**
 * Rule 2's `head` term: for a plain fold-and-unfold arc laid on a side
 * ({@link plainUnfoldOn}), where its return's head (rule 12) keeps clear of
 * the lines on every page it is kept clear on ({@link HEAD_PRINTS}), 2; on
 * the frame alone, 1; else 0, as for any other arrow.
 */
function returnHeadTerm(
  mark: KnownDiagramAnnotation | null,
  picture: StepArrowPicture,
  step: readonly KnownDiagramAnnotation[]
): number {
  if (!mark || !drawnReturn(mark, 1)) return 0;
  const lines = returnLines(picture.lines ?? [], step);
  return returnClear(mark, lines, HEAD_PRINTS.length) ? 2 : returnClear(mark, lines, 1) ? 1 : 0;
}

/**
 * What a page printing its picture at `print` of the frame draws of a mark,
 * as another arrow keeps clear of it: {@link markObstacle}'s, its reach as
 * that page prints it, and a plain fold-and-unfold arrow's return and the
 * head on it ({@link drawnReturn}), kept {@link STROKE_CLEARANCE} from as that
 * page prints it.
 */
function inkOf(mark: KnownDiagramAnnotation, print: number): StepObstacle[] {
  const obstacle = markObstacle(mark);
  if (!obstacle) return [];
  const drawn = { ...obstacle, reach: obstacle.reach / print };
  const back = mark.kind === 'fold-unfold-arrow' ? drawnReturn(mark, print) : null;
  if (!back) return [drawn];
  const head = [...back.head, back.head[0]!];
  return [drawn, ...[back.curve, head].map((points) => ({ ...drawn, points }))];
}

/**
 * Whether, on a page printing its picture at `print` of the frame, the head
 * on the return of either of two marks, fold-and-unfold arrows
 * ({@link drawnReturn}), comes onto the other ({@link inkOf}), away from an
 * end they share.
 */
function headsMeet(a: KnownDiagramAnnotation, b: KnownDiagramAnnotation, print: number): boolean {
  const onto = (mark: KnownDiagramAnnotation, other: KnownDiagramAnnotation) => {
    const back = mark.kind === 'fold-unfold-arrow' ? drawnReturn(mark, print) : null;
    const head = back && [...back.head, back.head[0]!];
    return head !== null && !clearOfMarks(head, [mark.from, mark.to], inkOf(other, print));
  };
  return onto(a, b) || onto(b, a);
}

/**
 * Rule 2: whether two plain fold-and-unfold arcs, `a` and `b` on each side as
 * {@link plainUnfoldOn} lays them, meet on `sides` as they did not on the
 * sides they were laid with (`laidWith`): on a page their heads are kept
 * clear on ({@link HEAD_PRINTS}), the head on one's return comes onto the
 * other ({@link headsMeet}).
 */
function headsMeetOn(
  a: readonly (KnownDiagramAnnotation | null)[],
  b: readonly (KnownDiagramAnnotation | null)[],
  sides: readonly [Side, Side],
  laidWith: readonly [Side, Side]
): boolean {
  const meet = ([one, other]: readonly [Side, Side]) => {
    const [p, q] = [a[one === 1 ? 0 : 1], b[other === 1 ? 0 : 1]];
    return !!p && !!q && HEAD_PRINTS.some(({ print }) => headsMeet(p, q, print));
  };
  return meet(sides) && !meet(laidWith);
}

/**
 * One of rule 12's moves of a fold-and-unfold arrow, `by` picture units: slid
 * along its fold line toward the side it bows to (`bow`) or away from it
 * (`away`), or shortened from its tail (`in`) — each the same move about an
 * arrow's own bow, so a mirrored pair's two, or a turn's, moved alike stay
 * mirror images or turned copies.
 */
interface ReturnMove {
  way: 'bow' | 'away' | 'in';
  by: number;
}

/**
 * Rule 12's moves, least first, in steps of `step`: slid either way along
 * the fold line by up to {@link MOST_RETURN_SLIDE}, then shortened, at each
 * step; shortened by up to `shortest`.
 */
function returnMoves(shortest: number, step: number): ReturnMove[] {
  const moves: ReturnMove[] = [];
  const most = Math.max(shortest, MOST_RETURN_SLIDE);
  for (let by = step; by <= most + 1e-12; by += step) {
    if (by <= MOST_RETURN_SLIDE + 1e-12) moves.push({ way: 'bow', by }, { way: 'away', by });
    if (by <= shortest + 1e-12) moves.push({ way: 'in', by });
  }
  return moves;
}

/**
 * A fold-and-unfold arrow moved by `move` (rule 12), its shape kept: shorter
 * from its tail, its turn where it was, by up to a quarter of the arrow, the
 * tail taken toward the head ({@link shortenedWay}); or slid whole along its
 * fold line, as any point along it folds onto the line it lands on as far
 * from it. Null where the move is not one it may make: its tail off the
 * paper, nearer an edge than it was, or nearer one of `creases` than it was
 * where that is under {@link TAIL_CLEARANCE} — back onto a line rule 1 kept
 * it off — its turn onto the paper or off it, slid nearer the line it lands
 * on or farther, or off its ends, or, for a segment precrease's arrow that
 * crosses its segment, no longer crossing it (rule 2). An arrow with an end on
 * a circled point is never slid off it, and one that starts there is shortened
 * only inside the circle's ring ({@link isCircled}).
 */
function movedReturn(
  mark: KnownDiagramAnnotation,
  unfold: StepUnfold,
  move: ReturnMove,
  { onPaper, edges, creases, circles }: MoveKeeps
): KnownDiagramAnnotation | null {
  const chord = distance(mark.from, mark.to);
  if (!(chord > 0)) return null;
  const starts = isCircled(circles, mark.from);
  if (move.way !== 'in' && (starts || isCircled(circles, mark.to))) return null;
  const way = move.way === 'in' ? null : slideWay(mark, unfold.line, move.way);
  if (move.way === 'in' ? move.by > chord * MOST_TAIL_SET_IN + 1e-12 : !way) return null;
  const shift: PicturePoint = way ? [way[0] * move.by, way[1] * move.by] : [0, 0];
  const tailWay = way ?? shortenedWay(mark.from, mark.to, creases);
  const from: PicturePoint = [
    mark.from[0] + tailWay[0] * move.by,
    mark.from[1] + tailWay[1] * move.by,
  ];
  const to: PicturePoint = [mark.to[0] + shift[0], mark.to[1] + shift[1]];
  const offTheCreases = (point: PicturePoint) =>
    Math.min(nearestLine(point, creases), TAIL_CLEARANCE);
  const fair =
    (!starts || isCircled(circles, from)) &&
    onPaper(from) &&
    clearance(from, onPaper, edges) >= clearance(mark.from, onPaper, edges) &&
    offTheCreases(from) >= offTheCreases(mark.from) - 1e-12 &&
    onPaper(to) === onPaper(mark.to) &&
    (!way || landsAlike(mark.to, to, unfold.lands)) &&
    (!crossesSegment(mark, unfold) || crossesSegment({ ...mark, from, to }, unfold));
  return fair ? { ...mark, from, to } : null;
}

/**
 * Whether a plain fold-and-unfold arc of a segment precrease (`unfold.creased`)
 * crosses its line within that segment (rule 2's `creased`), which rule 12
 * keeps.
 */
function crossesSegment(mark: KnownDiagramAnnotation, unfold: StepUnfold): boolean {
  return (
    !!unfold.creased &&
    crossesWithin(
      arcPoints(mark.from, mark.to, mark.bend ?? ARROW_BEND, CROSSING_STEPS),
      unfold.creased
    )
  );
}

/**
 * The way rule 12 shortens a fold-and-unfold arrow from its tail, a unit step
 * toward its head: along its chord — or, where the tail lies within
 * {@link TAIL_CLEARANCE} of one of `creases` that runs within
 * {@link ALONG_A_LINE} of the chord, along the nearest such line, so a tail
 * rule 1 moved off that line goes on in no nearer it. Along the chord, which
 * meets the line at the head, it would come nearer at every step.
 */
function shortenedWay(
  from: PicturePoint,
  to: PicturePoint,
  creases: readonly PictureLine[]
): PicturePoint {
  const chord = distance(from, to);
  const ahead: PicturePoint = [(to[0] - from[0]) / chord, (to[1] - from[1]) / chord];
  let way = ahead;
  let nearest = TAIL_CLEARANCE;
  for (const { a, b } of creases) {
    const length = distance(a, b);
    const near = distanceToSegment(from, a, b);
    if (!(length > 0) || near >= nearest) continue;
    const along: PicturePoint = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    const cos = dot(along, ahead);
    if (Math.abs(cos) < Math.cos(ALONG_A_LINE)) continue;
    nearest = near;
    way = cos >= 0 ? along : [-along[0], -along[1]];
  }
  return way;
}

/**
 * The way along `line` that slides an arrow toward the side it bows to
 * (`bow`) or away from it, a unit step. Null for a line of no length.
 */
function slideWay(
  mark: KnownDiagramAnnotation,
  [a, b]: readonly [PicturePoint, PicturePoint],
  toward: 'bow' | 'away'
): PicturePoint | null {
  const length = distance(a, b);
  if (!(length > 0)) return null;
  const along: PicturePoint = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const apex = arrowApex(mark.from, mark.to, mark.bend ?? ARROW_BEND);
  const middle: PicturePoint = [(mark.from[0] + mark.to[0]) / 2, (mark.from[1] + mark.to[1]) / 2];
  const bows = dot(along, [apex[0] - middle[0], apex[1] - middle[1]]) >= 0 ? 1 : -1;
  const sign = toward === 'bow' ? bows : -bows;
  return [along[0] * sign, along[1] * sign];
}

/**
 * Whether a turn slid from `was` to `now` lands as it did on `lands`, the line
 * it lands on: as far from it, within {@link TURN_KEPT}, and beside it where it
 * was beside it, not past its ends. Any turn, where it lands on no line.
 */
function landsAlike(
  was: PicturePoint,
  now: PicturePoint,
  lands: readonly [PicturePoint, PicturePoint] | null
): boolean {
  if (!lands) return true;
  const [c, d] = lands;
  const length = distance(c, d);
  if (!(length > 0)) return true;
  const way: PicturePoint = [(d[0] - c[0]) / length, (d[1] - c[1]) / length];
  const off = (p: PicturePoint) => (p[0] - c[0]) * way[1] - (p[1] - c[1]) * way[0];
  const beside = (p: PicturePoint) => {
    const t = dot([p[0] - c[0], p[1] - c[1]], way);
    return t >= 0 && t <= length;
  };
  return Math.abs(off(now) - off(was)) <= TURN_KEPT && (beside(now) || !beside(was));
}

/**
 * Whether a fold-and-unfold arrow moved or turned from `was` to `now` (rule
 * 12) is laid along one of `lines`, as rule 9 moves no arc: on a page its
 * head is kept clear on ({@link HEAD_PRINTS}), a stretch of a stroke it draws
 * there ({@link returnStrokes}) runs along a line, as rules 9 and 10 read one
 * ({@link runsAlongAnEdge}), that no stretch of its strokes there lay along
 * before.
 */
function laysAlong(
  was: KnownDiagramAnnotation,
  now: KnownDiagramAnnotation,
  lines: readonly PictureLine[]
): boolean {
  return HEAD_PRINTS.some(({ print }) => {
    const before = returnStrokes(was, print);
    const fresh = lines.filter(
      (line) => !before.some((stroke) => runsAlongAnEdge(stroke, [line], ALONG_AN_EDGE, 0))
    );
    return returnStrokes(now, print).some((stroke) => runsAlongAnEdge(stroke, fresh));
  });
}

/**
 * The strokes a page printing its picture at `print` of the frame draws a
 * fold-and-unfold arrow with: a plain one's arc and its return
 * ({@link drawnReturn}); a looped one's loop and its return
 * ({@link loopReturn}).
 */
function returnStrokes(mark: KnownDiagramAnnotation, print: number): Polyline[] {
  const looped = loopReturn(mark, print);
  if (looped) {
    const loop = hookCubic(mark.from, mark.to, hookSideOf(mark.bend), 'unfold');
    return loop ? [cubicPoints(loop), looped] : [looped];
  }
  const arc = arcPoints(mark.from, mark.to, mark.bend ?? ARROW_BEND, 48);
  const back = drawnReturn(mark, print);
  return back ? [arc, back.curve] : [arc];
}

/**
 * Rule 12's sets of the step's plain fold-and-unfold arrows, as indices into
 * `arrows`: a turn of three or more ({@link turnChains}) and a mirrored pair
 * (`mirrored`, by id) each move as one; every other arrow alone.
 */
function returnSets(
  arrows: readonly KnownDiagramAnnotation[],
  mirrored: readonly (readonly [string, string])[]
): number[][] {
  const sets = turnChains(arrows, () => true);
  const taken = new Set(sets.flat());
  for (const pair of mirrored) {
    const [i, j] = pair.map((id) => arrows.findIndex((arrow) => arrow.id === id));
    if (i === undefined || j === undefined || i < 0 || j < 0 || taken.has(i) || taken.has(j))
      continue;
    sets.push([i, j]);
    taken.add(i).add(j);
  }
  for (const k of arrows.keys()) if (!taken.has(k)) sets.push([k]);
  return sets;
}

/**
 * Rule 12: every plain fold-and-unfold arrow's return kept off the picture's
 * lines, as rule 11 keeps a head. A return that runs along an edge — within
 * {@link RETURN_ALONG_AN_EDGE} of it and 10° of its way for more than 3 mm —
 * goes on the arrow's other side where none of its set then runs along one,
 * nor lays a stroke along a line ({@link laysAlong}), and their heads keep
 * clear there, or a move clears them. Its head — drawn
 * at the end of the return, beside the tail — keeps clear of every line
 * {@link returnLines} gives on every page it is kept clear on
 * ({@link HEAD_PRINTS}); failing that, on the frame alone
 * ({@link clearedSet}). One the frame finds clear stays, as rule 11 leaves a
 * head; one nearer is moved, its shape kept, by the least of
 * {@link returnMoves} that clears it ({@link clearingMove}) and leaves it
 * long enough to draw (`drawable`); one none clears stays. One that starts on
 * a circled point stays on it, clear by less ({@link clearingOf}). A mirrored pair
 * (`mirrored`, by id) and a turn of three or more move as one
 * ({@link returnSets}): each its own way about its bow, so they stay mirror
 * images or turned copies, and only by a move that clears them all. A set
 * whose return still runs close along an edge then has its returns drawn
 * beside its arrows ({@link tightenedSet}). A looped arrow is not moved: it
 * keeps its loop on its tip, and only its return is drawn beside its loop
 * where it would run close along an edge.
 */
export function clearedReturns(
  marks: readonly KnownDiagramAnnotation[],
  unfolds: readonly StepUnfold[],
  picture: Pick<StepArrowPicture, 'lines' | 'onPaper'>,
  mirrored: readonly (readonly [string, string])[] = [],
  drawable: (mark: KnownDiagramAnnotation) => boolean = () => true
): KnownDiagramAnnotation[] {
  const out = [...marks];
  const at = new Map(out.map((mark, k) => [mark.id, k]));
  const shown = picture.lines ?? [];
  const edges = shown.filter((line) => line.edge);
  const lines = returnLines(shown, marks);
  const creases = lines.filter((line) => !line.edge);
  const circles = circledPoints(marks);
  const plain = unfolds.flatMap((unfold) => {
    const k = at.get(unfold.id);
    return k !== undefined && drawnReturn(out[k]!, 1) ? [{ k, unfold }] : [];
  });
  const runsAlong = ({ mark }: ReturnArrow) => returnFit(mark, [], edges)?.along === true;
  // A segment precrease's arrow crosses its segment on the side rule 2 laid it on, which a turn would undo.
  const crossesItsSegment = ({ mark, unfold }: ReturnArrow) => crossesSegment(mark, unfold);
  for (const set of returnSets(
    plain.map(({ k }) => out[k]!),
    mirrored
  )) {
    const members = set.map((n) => plain[n]!);
    const laid = members.map(({ k, unfold }): ReturnArrow => ({ mark: out[k]!, unfold }));
    const others = out.filter((_, k) => !members.some((member) => member.k === k));
    const { onPaper } = picture;
    const keeps: MoveKeeps = { onPaper, edges, creases, circles, drawable, others };
    const turned = laid.map(({ mark, unfold }) => ({
      mark: { ...mark, bend: -(mark.bend ?? ARROW_BEND) },
      unfold,
    }));
    const turns =
      laid.some(runsAlong) &&
      !turned.some(runsAlong) &&
      !turned.some(({ mark }, n) => laysAlong(laid[n]!.mark, mark, lines)) &&
      laid.every((each, n) => !crossesItsSegment(each) || crossesItsSegment(turned[n]!));
    const sides = turns ? [turned, laid] : [laid];
    for (const arrows of sides) {
      const placed = clearedSet(arrows, lines, keeps);
      if (!placed) continue;
      members.forEach(({ k }, n) => (out[k] = placed[n]!));
      break;
    }
    const tight = tightenedSet(
      members.map(({ k }) => out[k]!),
      keeps,
      lines
    );
    if (tight) members.forEach(({ k }, n) => (out[k] = tight[n]!));
  }
  // A looped arrow keeps its loop on its tip; only its return is drawn beside it, its set as one.
  const looped = out.flatMap((mark, k) => (loopReturn(mark, 1) ? [k] : []));
  for (const set of returnSets(
    looped.map((k) => out[k]!),
    mirrored
  )) {
    const members = set.map((n) => looped[n]!);
    const others = out.filter((_, k) => !members.includes(k));
    const tight = tightenedSet(
      members.map((k) => out[k]!),
      { edges, circles, others },
      lines
    );
    if (tight) members.forEach((k, n) => (out[k] = tight[n]!));
  }
  return out;
}

/**
 * Rule 12, last (round 7): a set of fold-and-unfold arrows as placed, all
 * plain or all looped, their returns drawn beside them (`tightReturn`) where
 * one still runs along an edge as rule 10 reads a line along one — within
 * {@link ALONG_AN_EDGE} of it and {@link ALONG_ANGLE} of its way for more
 * than {@link LONGEST_ALONG} — on a page of {@link ALONG_PRINTS}
 * ({@link alongEdges}). Each from the same turn to the same place beside its
 * tail, its placement kept: a plain one turning as its arc does
 * (`returnStroke`), a looped one bowed less (`unfoldReturnCubic`). Taken
 * where that runs along the edges less: on no page farther, on one less;
 * every head rule 12 keeps clear stays as clear of `lines` on every page it
 * is kept clear on ({@link HEAD_PRINTS}), or clear — clear as rule 12 has it
 * for a set that starts on one of the step's `circles` ({@link clearingOf})
 * only where its returns then run along no edge at all; no stroke is laid
 * along a crease or a fold line ({@link laysAlong}); and no more heads meet
 * the step's `others` ({@link meetsMore}). Null where not.
 */
function tightenedSet(
  set: readonly KnownDiagramAnnotation[],
  { edges, circles, others }: Pick<MoveKeeps, 'edges' | 'circles' | 'others'>,
  lines: readonly PictureLine[]
): KnownDiagramAnnotation[] | null {
  const was = set.map((mark) => alongEdges(mark, edges)).flat();
  if (!was.some((run) => run > 0)) return null;
  const tight = set.map((mark): KnownDiagramAnnotation => ({ ...mark, tightReturn: true }));
  const now = tight.map((mark) => alongEdges(mark, edges)).flat();
  if (now.some((run, k) => run > was[k]!) || !now.some((run, k) => run < was[k]!)) return null;
  const creases = lines.filter((line) => !line.edge);
  // An arrow that starts on a circle gives up clearance only for a return that then runs along no edge at all.
  const { clear } = now.some((run) => run > 0) ? AS_ANY_HEAD : clearingOf(set, circles);
  const kept = tight.every((mark, n) => {
    // A plain arrow's head, which rule 12 keeps clear; a looped one's is its loop's.
    const [fit, before] = [mark, set[n]!].map((each) => returnFit(each, lines, edges, clear));
    const asClear =
      !before || (!!fit && fit.slacks.every((slack, k) => slack >= Math.min(0, before.slacks[k]!)));
    return asClear && !laysAlong(set[n]!, mark, creases);
  });
  return kept && !meetsMore(set, tight, others) ? tight : null;
}

/**
 * How far a fold-and-unfold arrow's return runs along one of `edges` on each
 * page of {@link ALONG_PRINTS}, as that page prints it, in the frame's units:
 * within {@link ALONG_AN_EDGE} of it there and {@link ALONG_ANGLE} of its way
 * for more than {@link LONGEST_ALONG} there, as rule 10 counts a line along
 * one; a shorter run nothing. A plain one's return ({@link drawnReturn}), or
 * a looped one's ({@link loopReturn}).
 */
function alongEdges(mark: KnownDiagramAnnotation, edges: readonly PictureLine[]): number[] {
  return ALONG_PRINTS.map((print) => {
    const back = drawnReturn(mark, print)?.curve ?? loopReturn(mark, print);
    const run = back ? longestAlong(back, edges, ALONG_AN_EDGE / print) * print : 0;
    return run > LONGEST_ALONG ? run : 0;
  });
}

/**
 * The pages a return's run along an edge is read on (rule 12, round 7), as
 * shares of the frame: from a small page's print ({@link SMALL_PRINT}) to 1.2
 * of it, 60 mm, by tenths; nine in ten pictures with a looped arrow print
 * between them. A return keeps its print size as its picture grows and the
 * paper's edges move out from it, so it can run along an edge on one page
 * and clear of it on the next: each is read.
 */
const ALONG_PRINTS = Array.from({ length: 7 }, (_, k) => SMALL_PRINT + k / 10);

/**
 * A looped fold-and-unfold arrow's return as a page printing its picture at
 * `print` of the frame draws it (`unfoldReturnCubic`, at that page's ink),
 * from its turn to its head's tip — beside its loop where it is drawn so
 * (`tightReturn`). Null for any other arrow.
 */
function loopReturn(mark: KnownDiagramAnnotation, print: number): Polyline | null {
  if (mark.kind !== 'fold-unfold-arrow' || mark.hook !== true || mark.path) return null;
  const back = unfoldReturnCubic(
    svg(mark.from),
    svg(mark.to),
    hookSideOf(mark.bend),
    INK_UNITS / print,
    mark.tightReturn === true
  );
  return back && cubicPoints(back);
}

/** A fold-and-unfold arrow rule 12 keeps its return clear for: its mark, and its fold as {@link StepUnfold} gives it. */
interface ReturnArrow {
  mark: KnownDiagramAnnotation;
  unfold: StepUnfold;
}

/**
 * Rule 12: a set's arrows where their return heads keep clear of `lines`: as
 * they are, where the frame finds them clear, as rule 11 leaves a head; else
 * moved where they keep clear on every page they are kept clear on
 * ({@link HEAD_PRINTS}), or failing that on the frame alone
 * ({@link clearingMove}). Null where no move does.
 */
function clearedSet(
  arrows: readonly ReturnArrow[],
  lines: readonly PictureLine[],
  keeps: MoveKeeps
): KnownDiagramAnnotation[] | null {
  const marks = arrows.map(({ mark }) => mark);
  const clearing = clearingOf(marks, keeps.circles);
  if (marks.every((mark) => returnClear(mark, lines, 1, clearing.clear))) return marks;
  for (const pages of [HEAD_PRINTS.length, 1]) {
    const moved = clearingMove(arrows, lines, pages, keeps, clearing);
    if (moved) return moved;
  }
  return null;
}

/** How rule 12 clears a set's return heads: as {@link ON_ITS_CIRCLE} where one of its arrows starts on one of `circles`. */
function clearingOf(
  set: readonly KnownDiagramAnnotation[],
  circles: readonly PicturePoint[]
): ReturnClearing {
  return set.some((mark) => isCircled(circles, mark.from)) ? ON_ITS_CIRCLE : AS_ANY_HEAD;
}

/**
 * What every move of rule 12 keeps: its tail on the paper, `onPaper`, no
 * nearer the paper's `edges` than it was, and no nearer the `creases` and
 * fold lines than it was, up to {@link TAIL_CLEARANCE} — rule 1 kept it off
 * them, and no move puts it back ({@link movedReturn}); its ends on the
 * step's `circles`, where they are on one; no return run along an edge it did
 * not run along; each arrow long enough to draw; no stroke laid along a line,
 * as rule 9 moves none ({@link laysAlong}); no more return heads on the
 * step's `others` marks or on one another than there were
 * ({@link meetsMore}); and on a page its head is not kept clear on, the head
 * no nearer the lines than it was, unless clear there.
 */
interface MoveKeeps {
  onPaper: (point: PicturePoint) => boolean;
  edges: readonly PictureLine[];
  creases: readonly PictureLine[];
  circles: readonly PicturePoint[];
  drawable: (mark: KnownDiagramAnnotation) => boolean;
  others: readonly KnownDiagramAnnotation[];
}

/**
 * Whether a set's fold-and-unfold arrows moved from `was` to `now` (rule 12)
 * meet more of the step's `others` marks, or of one another, than they did,
 * on a page their heads are kept clear on ({@link HEAD_PRINTS}): the head on
 * one's return onto the other ({@link headsMeet}).
 */
function meetsMore(
  was: readonly KnownDiagramAnnotation[],
  now: readonly KnownDiagramAnnotation[],
  others: readonly KnownDiagramAnnotation[]
): boolean {
  const met = (set: readonly KnownDiagramAnnotation[], print: number) =>
    set.reduce((count, mark, n) => {
      const rest = [...others, ...set.filter((_, m) => m !== n)];
      return count + rest.filter((other) => headsMeet(mark, other, print)).length;
    }, 0);
  return HEAD_PRINTS.some(({ print }) => met(now, print) > met(was, print));
}

/**
 * Rule 12: a set's fold-and-unfold arrows moved by the least of
 * {@link returnMoves} ({@link movedReturn}) that keeps every one's return
 * head clear of `lines` on the first `pages` of {@link HEAD_PRINTS}, as
 * {@link MoveKeeps} says. Null where none does.
 */
function clearingMove(
  set: readonly ReturnArrow[],
  lines: readonly PictureLine[],
  pages: number,
  keeps: MoveKeeps,
  { clear, step }: ReturnClearing
): KnownDiagramAnnotation[] | null {
  const { edges, drawable, others } = keeps;
  const was = set.map(({ mark }) => returnFit(mark, lines, edges, clear));
  const quarters = set.map(({ mark }) => distance(mark.from, mark.to) * MOST_TAIL_SET_IN);
  // On the pages it is not kept clear on, a head the move leaves nearer the lines than it was, and not clear, is worse.
  const harmless = (slacks: readonly number[], before: readonly number[] | undefined) =>
    slacks.every((slack, k) => k < pages || slack >= Math.min(0, before?.[k] ?? -Infinity));
  for (const move of returnMoves(Math.max(...quarters), step)) {
    const moved: KnownDiagramAnnotation[] = [];
    for (const [n, { mark, unfold }] of set.entries()) {
      const each = movedReturn(mark, unfold, move, keeps);
      const fit = each && drawable(each) && returnFit(each, lines, edges, clear);
      if (!each || !fit || slackOver(fit.slacks, pages) < 0) break;
      if ((fit.along && !was[n]?.along) || !harmless(fit.slacks, was[n]?.slacks)) break;
      if (laysAlong(mark, each, lines)) break;
      moved.push(each);
    }
    const marks = set.map(({ mark }) => mark);
    if (moved.length === set.length && !meetsMore(marks, moved, others)) return moved;
  }
  return null;
}
