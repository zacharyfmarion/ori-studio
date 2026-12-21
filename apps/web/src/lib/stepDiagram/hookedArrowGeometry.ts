/**
 * The hooked fold arrows' curves, worked out from an arrow's two ends and the
 * side it loops to — and for a U standing on a tip, the tip. Nothing else is
 * stored, so dragging either end redraws the whole curve, as dragging an arc's
 * end does.
 *
 * - **A valley fold's hook** ({@link valleyHookCubic}): one cubic from the tail
 *   to the tip. It leaves the tail pointing back, away from the tip, turned a
 *   little away from its side; loops round just behind the tail on its side;
 *   crosses back beside the tail; and runs on to the tip, bowed to that side.
 *   The loop grows slowly with the arrow and the bow with its length: the tail
 *   handle is 0.85 mm + 0.138 of the length long (held at its 40 mm size past
 *   40 mm), the tip handle reaches back to 2.18 mm behind the tail and
 *   2.0 mm + 0.44 of the length out to the side.
 * - **A fold-and-unfold arrow's loop** ({@link unfoldLoopCubic}): the valley
 *   hook's one cubic, drawn as diagrams loop a fold-and-unfold arrow over the
 *   tip it starts on — a narrower loop, rising a little less far behind the
 *   tail, and a shallower bow on to the turn (round 7): the tail handle is
 *   0.15 of the length long, the tip handle reaches back to 2.18 mm behind the
 *   tail and 2.0 mm + 0.30 of the length out to the side, both held at their
 *   30 mm sizes past 30 mm. Its return ({@link unfoldReturnCubic}) is one cubic
 *   from the turn back up on the loop's side, bowed out away from the arrow
 *   0.11 of its chord, to its head's tip 5.6 mm out beside the tail and 1.8 mm
 *   back past it — on an arrow shorter than 13 mm, as much less as it is
 *   shorter — so it never comes back round over the loop.
 * - **A mountain fold's edge hook** ({@link edgeHookCubics}): a U round the
 *   edge of the paper that goes behind. The tail starts on the paper just
 *   inside its edge, the line runs out past the edge, turns, and comes back to
 *   the tip, tucked just under the edge, so the paper in front can hide the
 *   head's point. Its width is the chord; it reaches
 *   {@link EDGE_HOOK_REACH_MM} out to its side.
 * - **A mountain fold's U standing on a tip** ({@link standingHookEnds}): the
 *   same U, its tail on one edge beside a tip of the paper and its tip just
 *   under the other, drawn at its print size wherever it is drawn (owner,
 *   2026-12-20): its ends slide along the lines from the tip through them, to
 *   the depth under the tip where the arch rises above the tip as far as the
 *   ends lie apart — a right-angled tip's about 2.8 mm deep, its ends about
 *   4.6 mm apart — its far turn at least {@link HOOK_PAST_THE_PAPER_MM} past
 *   the tip, and no deeper than at the smallest print ({@link HookStand}).
 * - **A mountain fold's tip loop** ({@link tipLoopCubics}): two cubics from a
 *   tip of the paper, the tail, to where the fold lands it. The line rises
 *   just past the tip, turned a little away from its side as the valley
 *   hook's is, curls round over it to its side, and comes back beside it;
 *   then runs nearly straight across the paper to the head, coming into it
 *   along the arrow. The curl is {@link TIP_LOOP} wide whatever the length.
 *
 * Sizes are print millimetres, as an arrowhead's are: every function takes
 * `ink`, the caller's units to one ink (`project.ink` on a page, `INK_UNITS`
 * on the Annotate canvas), as `pushArrowShape` does. `side` is +1 for the left
 * of the arrow's travel as the page shows it (y down), the side a positive
 * `bend` bulges to, and −1 for the right.
 *
 * Pure.
 */

import { DEFAULT_ORISTUDIO_CP_LINE_WIDTH } from '../creasePatternViewport';
import { canvasDiagramInk } from './diagramInk';
import type { SvgPoint } from './stepDiagramGeometry';

/** Which side of its travel a hook loops to: +1 left as the page shows it, −1 right. */
export type HookSide = 1 | -1;

/** A cubic Bézier: start, its handle, the end's handle, end. */
export type HookCubic = readonly [SvgPoint, SvgPoint, SvgPoint, SvgPoint];

/** CSS px to a millimetre (96 to the inch). */
const CSS_PX_PER_MM = 96 / 25.4;

/**
 * One ink in mm as a mark prints: 1.25 CSS px, 0.331 mm — the canvas's
 * `ANNOTATION_INK_MM`, which the test holds equal.
 */
export const HOOK_INK_MM = canvasDiagramInk(DEFAULT_ORISTUDIO_CP_LINE_WIDTH) / CSS_PX_PER_MM;

/**
 * A loop drawn as one cubic from the tail to the tip ({@link loopCubic}), mm:
 * its tail handle, `mm` plus `ofLength` of the arrow's length long, and the end
 * of its tip handle, from the tail, `backMm` behind it and `outMm` plus
 * `outOfLength` of the length out to its side — each held at its size for an
 * arrow `heldPastMm` long on any longer one.
 */
interface LoopShape {
  tail: { mm: number; ofLength: number; heldPastMm: number };
  tip: { backMm: number; outMm: number; outOfLength: number; heldPastMm: number };
}

/** A valley fold's hook ({@link valleyHookCubic}). */
const VALLEY_HOOK: LoopShape = {
  tail: { mm: 0.85, ofLength: 0.138, heldPastMm: 40 },
  tip: { backMm: 2.18, outMm: 2.0, outOfLength: 0.44, heldPastMm: Infinity },
};

/**
 * A fold-and-unfold arrow's loop ({@link unfoldLoopCubic}): fitted to the
 * looped fold-and-unfold arrows of published diagrams (round 7), whose loop
 * is narrower than a valley fold's hook and whose stroke bows less — about
 * 3.4 mm of it turning 133° at the tail, and bowed 0.19 of the chord out about
 * a quarter of the way along, on a typical 18 mm arrow. They bow less of their
 * length the longer they are, and none is longer than 31 mm: a longer arrow
 * keeps a 30 mm arrow's handles, its stroke run on flatter, rather than
 * swinging out farther than any diagram draws one.
 */
const UNFOLD_LOOP: LoopShape = {
  tail: { mm: 0, ofLength: 0.15, heldPastMm: 30 },
  tip: { backMm: 2.18, outMm: 2.0, outOfLength: 0.3, heldPastMm: 30 },
};

/** How far a loop's tail handle turns away from its side, from straight back. */
const TAIL_TURN = (12 * Math.PI) / 180;

/**
 * How far a mountain fold's edge hook reaches out to its side, mm, from the
 * chord between its ends: 6.5 mm past the paper's edge from ends laid about
 * 0.85 mm inside it.
 */
export const EDGE_HOOK_REACH_MM = 7.35;

/**
 * How far past the paper's edge, or past the tip it stands on, a mountain
 * fold's U turns at least, mm: one laid deep inside the paper still reaches
 * out past it.
 */
export const HOOK_PAST_THE_PAPER_MM = 3;

/**
 * The edge hook's corners, mm: how far its first handle swings back past the
 * tail and the second out past the tip, so each leg bows a little outward and
 * the top turns round, as a hand draws the hook.
 */
const EDGE_HOOK_FLARE = { tail: 1.1, top: 0.13, overTop: 0.2, tip: 0.33 } as const;

/** Where the edge hook's legs hand over to its top, as a share of its reach. */
const EDGE_HOOK_LEGS = { tail: 0.55, tip: 0.45 } as const;

/**
 * A mountain fold's tip loop: how far across its curl is, mm — it comes back
 * that far beside the tail, and reaches about half of it past the tail — and
 * where its body's handles reach, as shares of the arrow's length: the first
 * on along the arrow from beside the tail, the second back from the head,
 * held a share of the curl to the side, so the body runs nearly straight and
 * comes into the head nearly along the arrow.
 */
export const TIP_LOOP = { curlMm: 4.4, body: 0.3, head: 0.4, headSide: 0.25 } as const;

/**
 * The frame a hook is drawn in: along the arrow from its tail, and out to its
 * side, each a unit long; the length between the ends; and the caller's
 * units in one mm. Null when the ends meet or the ink is not a size.
 */
function hookFrame(
  from: SvgPoint,
  to: SvgPoint,
  side: HookSide,
  ink: number
): { along: SvgPoint; out: SvgPoint; length: number; mm: number } | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  const mm = ink / HOOK_INK_MM;
  if (!(length > 1e-12) || !(mm > 0) || !Number.isFinite(mm)) return null;
  const along = { x: dx / length, y: dy / length };
  // Left of the travel as the page shows it, y down: (dy, −dx).
  const out = { x: along.y * side, y: -along.x * side };
  return { along, out, length, mm };
}

/**
 * A valley fold's hooked arrow from `from` to `to`, looping to `side`: one
 * cubic, in the units `from` and `to` are in. Null when its ends meet.
 */
export function valleyHookCubic(
  from: SvgPoint,
  to: SvgPoint,
  side: HookSide,
  ink: number
): HookCubic | null {
  return loopCubic(from, to, side, ink, VALLEY_HOOK);
}

/**
 * A fold-and-unfold arrow's loop from `from`, the tip it starts on, to `to`,
 * its turn, looping to `side`: one cubic, as a valley fold's hook is drawn, in
 * the units `from` and `to` are in. Null when its ends meet.
 */
export function unfoldLoopCubic(
  from: SvgPoint,
  to: SvgPoint,
  side: HookSide,
  ink: number
): HookCubic | null {
  return loopCubic(from, to, side, ink, UNFOLD_LOOP);
}

/**
 * A loop from `from` to `to` as one cubic of `shape`: it leaves the tail
 * pointing back, away from the tip, turned {@link TAIL_TURN} away from `side`;
 * loops round just behind the tail on that side; crosses back beside it; and
 * runs on to the tip, bowed to that side. Null when its ends meet.
 */
function loopCubic(
  from: SvgPoint,
  to: SvgPoint,
  side: HookSide,
  ink: number,
  { tail, tip }: LoopShape
): HookCubic | null {
  const frame = hookFrame(from, to, side, ink);
  if (!frame) return null;
  const { along, out, length, mm } = frame;
  const at = (x: number, y: number): SvgPoint => ({
    x: from.x + (along.x * x + out.x * y) * mm,
    y: from.y + (along.y * x + out.y * y) * mm,
  });
  const lengthMm = length / mm;
  const handle = tail.mm + tail.ofLength * Math.min(lengthMm, tail.heldPastMm);
  const reach = tip.outMm + tip.outOfLength * Math.min(lengthMm, tip.heldPastMm);
  return [
    { ...from },
    at(-handle * Math.cos(TAIL_TURN), -handle * Math.sin(TAIL_TURN)),
    at(-tip.backMm, reach),
    { ...to },
  ];
}

/**
 * A mountain fold's edge hook from `from`, its tail on the paper, to `to`,
 * its tip tucked under the edge, reaching out to `side`: two cubics, out to
 * its top and back down, in the units `from` and `to` are in. Its width is the
 * chord; its reach is {@link EDGE_HOOK_REACH_MM}. Null when its ends meet.
 */
export function edgeHookCubics(
  from: SvgPoint,
  to: SvgPoint,
  side: HookSide,
  ink: number
): readonly [HookCubic, HookCubic] | null {
  const frame = hookFrame(from, to, side, ink);
  if (!frame) return null;
  const { along, out, length, mm } = frame;
  const width = length / mm;
  const reach = EDGE_HOOK_REACH_MM;
  const at = (x: number, y: number): SvgPoint => ({
    x: from.x + (along.x * x + out.x * y) * mm,
    y: from.y + (along.y * x + out.y * y) * mm,
  });
  const top = at(width / 2, reach);
  return [
    [
      { ...from },
      at(-EDGE_HOOK_FLARE.tail, EDGE_HOOK_LEGS.tail * reach),
      at(-EDGE_HOOK_FLARE.top, reach),
      top,
    ],
    [
      top,
      at(width + EDGE_HOOK_FLARE.overTop, reach),
      at(width + EDGE_HOOK_FLARE.tip, EDGE_HOOK_LEGS.tip * reach),
      { ...to },
    ],
  ];
}

/**
 * What a mountain fold's U standing on a tip stands on: the tip, in the units
 * its ends are in, and the caller's units to one ink at the smallest a page
 * prints its picture, past which its ends slide no deeper — as deep as the
 * tip's edges were found to run straight.
 */
export interface HookStand {
  at: SvgPoint;
  deepestInk: number;
}

/**
 * A U standing on a tip, its ends at `ink`: each slid along the line from the
 * tip through it — the tail's along its edge, the tip's along the line just
 * inside the other edge — to the depth under the tip where the U's arch rises
 * above the tip as far as its ends lie apart, but never so deep that its far
 * turn is less than {@link HOOK_PAST_THE_PAPER_MM} past the tip, nor deeper
 * than at the stand's deepest ink. Slid toward the tip or away from it, its
 * chord keeps its way, square to the walk out to the tip, and each end its
 * share of its depth inside its edge: a U laid at its print depth on the
 * canvas is drawn the same in print at any size. Its ends as they are where it
 * does not stand on the tip: where the tip is not out on its side of the
 * chord, between its ends — flipped to the other side, say.
 */
export function standingHookEnds(
  from: SvgPoint,
  to: SvgPoint,
  side: HookSide,
  stand: HookStand,
  ink: number
): { from: SvgPoint; to: SvgPoint } {
  const frame = hookFrame(from, to, side, Math.min(ink, stand.deepestInk));
  if (!frame) return { from, to };
  const { along, out, length, mm } = frame;
  const { at } = stand;
  // How far the tip stands out from the chord on its side, and where along the chord each end lies from it.
  const depth = (at.x - from.x) * out.x + (at.y - from.y) * out.y;
  const tailAlong = (from.x - at.x) * along.x + (from.y - at.y) * along.y;
  const tipAlong = (to.x - at.x) * along.x + (to.y - at.y) * along.y;
  if (!(depth > 0 && tailAlong < 0 && tipAlong > 0)) return { from, to };
  // The arch's top is its reach above the chord: the reach less the depth is
  // how far it rises above the tip, which the ends' spread times the depth is.
  const printDepth = Math.min(
    EDGE_HOOK_REACH_MM / (1 + length / depth),
    EDGE_HOOK_REACH_MM - HOOK_PAST_THE_PAPER_MM
  );
  const by = (printDepth * mm) / depth;
  const slid = (point: SvgPoint): SvgPoint => ({
    x: at.x + (point.x - at.x) * by,
    y: at.y + (point.y - at.y) * by,
  });
  return { from: slid(from), to: slid(to) };
}

/**
 * A mountain fold's tip loop from `from`, the tip of the paper, to `to`,
 * where the fold lands it, curling to `side`: two cubics, the curl over the
 * tip and the body on to the head, in the units `from` and `to` are in. Null
 * when its ends meet.
 */
export function tipLoopCubics(
  from: SvgPoint,
  to: SvgPoint,
  side: HookSide,
  ink: number
): readonly [HookCubic, HookCubic] | null {
  const frame = hookFrame(from, to, side, ink);
  if (!frame) return null;
  const { along, out, length, mm } = frame;
  const at = (x: number, y: number): SvgPoint => ({
    x: from.x + (along.x * x + out.x * y) * mm,
    y: from.y + (along.y * x + out.y * y) * mm,
  });
  const lengthMm = length / mm;
  const across = TIP_LOOP.curlMm;
  // A half circle's handles, 4/3 of its radius: round over the tip and back beside it, heading on.
  const handle = (2 / 3) * across;
  const beside = at(0, across);
  return [
    [
      { ...from },
      at(-handle * Math.cos(TAIL_TURN), -handle * Math.sin(TAIL_TURN)),
      at(-handle, across),
      beside,
    ],
    [
      beside,
      at(TIP_LOOP.body * lengthMm, across),
      at((1 - TIP_LOOP.head) * lengthMm, TIP_LOOP.headSide * across),
      { ...to },
    ],
  ];
}

/**
 * A looped fold-and-unfold arrow's return ({@link unfoldReturnCubic}), mm and
 * shares: where its head's tip ends, from the tail — `acrossMm` out to the
 * loop's side and `pastMm` back past the tail, away from the turn — on an
 * arrow `fullFromMm` long or longer, and on a shorter one that much less in
 * proportion to its length; and its `bow`, its sagitta as a share of its
 * chord. The looped fold-and-unfold arrows of published diagrams, round 7:
 * their median head 5.6 mm across and 1.8 mm past, bowed 0.11; their shorter
 * arrows' heads about 0.43 of the arrow across, as 5.6 mm is of 13 mm.
 * `tightBow`, a return drawn beside its loop (`tightReturn`): bowed as their
 * tightest tenth are, 0.073.
 */
const UNFOLD_RETURN = {
  acrossMm: 5.6,
  pastMm: 1.8,
  fullFromMm: 13,
  bow: 0.11,
  tightBow: 0.073,
} as const;

/**
 * A looped fold-and-unfold arrow's return from `to`, its turn, where it
 * turns in a sharp V, for the arrow from `from` looping to `side`: one cubic,
 * in the units `from` and `to` are in, back up beside the way it came on the
 * loop's side, bowed out away from the arrow as a circle's arc of
 * {@link UNFOLD_RETURN}'s bow is — its tight bow, `tight` — to its head's tip
 * beside the tail, never farther back round past the tail than that. Its head
 * is drawn at its end. Null when the arrow's ends meet.
 */
export function unfoldReturnCubic(
  from: SvgPoint,
  to: SvgPoint,
  side: HookSide,
  ink: number,
  tight = false
): HookCubic | null {
  const frame = hookFrame(from, to, side, ink);
  if (!frame) return null;
  const { along, out, length, mm } = frame;
  const at = (x: number, y: number): SvgPoint => ({
    x: from.x + (along.x * x + out.x * y) * mm,
    y: from.y + (along.y * x + out.y * y) * mm,
  });
  const lengthMm = length / mm;
  const share = Math.min(1, lengthMm / UNFOLD_RETURN.fullFromMm);
  const end = { x: -UNFOLD_RETURN.pastMm * share, y: UNFOLD_RETURN.acrossMm * share };
  // Its chord, from the turn to the head's tip, and square to it out away from the arrow.
  const span = Math.hypot(end.x - lengthMm, end.y);
  const way = { x: (end.x - lengthMm) / span, y: end.y / span };
  const away = { x: way.y, y: -way.x };
  // A circle's arc leaves its chord and meets it again turned twice atan(2·bow) from it; handles that way this long
  // bow a cubic as far out at its middle.
  const bow = tight ? UNFOLD_RETURN.tightBow : UNFOLD_RETURN.bow;
  const turn = 2 * Math.atan(2 * bow);
  const handle = (bow * span) / (0.75 * Math.sin(turn));
  const [onward, outward] = [handle * Math.cos(turn), handle * Math.sin(turn)];
  return [
    { ...to },
    at(lengthMm + onward * way.x + outward * away.x, onward * way.y + outward * away.y),
    at(end.x - onward * way.x + outward * away.x, end.y - onward * way.y + outward * away.y),
    at(end.x, end.y),
  ];
}

/** A hook's side from an arrow's `bend`: its sign, the way a positive bend bulges left. */
export function hookSideOf(bend: number | undefined): HookSide {
  return (bend ?? 1) < 0 ? -1 : 1;
}

/**
 * How a hooked arrow is drawn: a valley fold's `loop` at its tail
 * ({@link valleyHookCubic}), a fold-and-unfold arrow's `unfold` loop over the
 * tip it starts on ({@link unfoldLoopCubic}), a mountain fold's `edge` hook, a
 * U round the edge of the paper that goes behind ({@link edgeHookCubics}), or
 * a mountain fold's `tip` loop, over the tip it folds behind
 * ({@link tipLoopCubics}).
 */
export type HookLook = 'loop' | 'unfold' | 'edge' | 'tip';

/**
 * A hooked arrow from `from` to `to` drawn as `look`, looping to `side`: its
 * cubics, tail first, in the units `from` and `to` are in — a U standing on
 * the tip `stand` says between its ends slid to their print depth
 * ({@link standingHookEnds}). Null when its ends meet.
 */
export function hookCubics(
  from: SvgPoint,
  to: SvgPoint,
  side: HookSide,
  look: HookLook,
  ink: number,
  stand?: HookStand
): readonly HookCubic[] | null {
  if (look === 'edge') {
    const ends = stand ? standingHookEnds(from, to, side, stand, ink) : { from, to };
    return edgeHookCubics(ends.from, ends.to, side, ink);
  }
  if (look === 'tip') return tipLoopCubics(from, to, side, ink);
  const loop = (look === 'unfold' ? unfoldLoopCubic : valleyHookCubic)(from, to, side, ink);
  return loop && [loop];
}
