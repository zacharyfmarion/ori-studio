/**
 * The hooked fold arrows' curves, worked out from an arrow's two ends and the
 * side it loops to. Nothing else is stored, so dragging either end redraws the
 * whole curve, as dragging an arc's end does.
 *
 * - **A valley fold's hook** ({@link valleyHookCubic}): one cubic from the tail
 *   to the tip. It leaves the tail pointing back, away from the tip, turned a
 *   little away from its side; loops round just behind the tail on its side;
 *   crosses back beside the tail; and runs on to the tip, bowed to that side.
 *   The loop grows slowly with the arrow and the bow with its length: the tail
 *   handle is 0.85 mm + 0.138 of the length long (held at its 40 mm size past
 *   40 mm), the tip handle reaches back to 2.18 mm behind the tail and
 *   2.0 mm + 0.44 of the length out to the side.
 * - **A mountain fold's edge hook** ({@link edgeHookCubics}): a U round the
 *   edge of the paper that goes behind. The tail starts on the paper just
 *   inside its edge, the line runs out past the edge, turns, and comes back to
 *   the tip, tucked just under the edge, so the paper in front can hide the
 *   head's point. Its width is the chord; it reaches
 *   {@link EDGE_HOOK_REACH_MM} out to its side.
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

/** The valley hook's tail handle: 0.85 mm plus this share of the arrow's length. */
const TAIL_HANDLE = { mm: 0.85, ofLength: 0.138, heldPastMm: 40 } as const;

/** How far the tail handle turns away from the hook's side, from straight back. */
const TAIL_TURN = (12 * Math.PI) / 180;

/** The valley hook's tip handle: its end, from the tail, along the arrow and out to its side. */
const TIP_HANDLE = { backMm: 2.18, outMm: 2.0, outOfLength: 0.44 } as const;

/**
 * How far a mountain fold's edge hook reaches out to its side, mm, from the
 * chord between its ends: 6.5 mm past the paper's edge from ends laid about
 * 0.85 mm inside it.
 */
export const EDGE_HOOK_REACH_MM = 7.35;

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
  const frame = hookFrame(from, to, side, ink);
  if (!frame) return null;
  const { along, out, length, mm } = frame;
  const at = (x: number, y: number): SvgPoint => ({
    x: from.x + (along.x * x + out.x * y) * mm,
    y: from.y + (along.y * x + out.y * y) * mm,
  });
  const lengthMm = length / mm;
  const tail = TAIL_HANDLE.mm + TAIL_HANDLE.ofLength * Math.min(lengthMm, TAIL_HANDLE.heldPastMm);
  return [
    { ...from },
    at(-tail * Math.cos(TAIL_TURN), -tail * Math.sin(TAIL_TURN)),
    at(-TIP_HANDLE.backMm, TIP_HANDLE.outMm + TIP_HANDLE.outOfLength * lengthMm),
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

/** A hook's side from an arrow's `bend`: its sign, the way a positive bend bulges left. */
export function hookSideOf(bend: number | undefined): HookSide {
  return (bend ?? 1) < 0 ? -1 : 1;
}

/**
 * How a hooked arrow is drawn: a valley fold's `loop` at its tail
 * ({@link valleyHookCubic}), a mountain fold's `edge` hook, a U round the
 * edge of the paper that goes behind ({@link edgeHookCubics}), or a mountain
 * fold's `tip` loop, over the tip it folds behind ({@link tipLoopCubics}).
 */
export type HookLook = 'loop' | 'edge' | 'tip';

/**
 * A hooked arrow from `from` to `to` drawn as `look`, looping to `side`: its
 * cubics, tail first, in the units `from` and `to` are in. Null when its ends
 * meet.
 */
export function hookCubics(
  from: SvgPoint,
  to: SvgPoint,
  side: HookSide,
  look: HookLook,
  ink: number
): readonly HookCubic[] | null {
  if (look === 'edge') return edgeHookCubics(from, to, side, ink);
  if (look === 'tip') return tipLoopCubics(from, to, side, ink);
  const loop = valleyHookCubic(from, to, side, ink);
  return loop && [loop];
}
