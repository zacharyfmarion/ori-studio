/**
 * A fold line too short to read, as a drawing runs it on (`runsOn`): at the
 * size it is drawn and in its own pen, given the room the import measured
 * once for every size (`foldLineRunOn.ts`).
 *
 * It runs on until it shows two whole cycles of its dash, centred as the
 * painter centres a dash (`centredDashOffset`): a whole dash in the middle,
 * the dot (mountain) or a gap (valley) either side, half a dash at each end.
 * Half of what it lacks goes past each end, or all of it past the end it runs
 * on past alone (`first`) — unless the other end has room here for its half,
 * as it may at a size where the line lacks less than at the smallest print.
 * No end takes what the other has no room for, and no run goes into an
 * arrowhead (`runOnHeads.ts`).
 *
 * Centred on a dash, a mountain line run on to two cycles can put its dot —
 * or a gap — on one of its own ends, under the paper's edge, where the edge's
 * ink hides the dot and the line reads as a valley line. Such a line is
 * centred on its dot instead and run on to dash, dot, dash: the shortest line
 * that shows its pattern whole and starts and ends with a dash — where that
 * puts a dash on both its own ends. A head that cuts the run short leaves it
 * shorter, centred on its dot all the same where that still does. Where one
 * end's run is cut short — a head, or no room — and that leaves a gap on one
 * of its own ends, the line lacks as much more as puts dashes there, each end
 * its half of that, drawn no longer than dash, dot, dash.
 *
 * Pure: no DOM, no store.
 */
import type { DiagramLineEnd, DiagramLineRunOn } from '../document/diagramDocument';
import { PT_TO_CSS_PX } from '../../lib/paper/paperStyle';
import { dashCentreAt, dashPeriod, type DashCentre } from '../../lib/paper/paperSvg';
import type { DrawnArrowhead } from './annotationHit';
import { clearOfHeads } from './runOnHeads';

type Point = [number, number];

/** A length past each end of a line, in a drawing's px. */
type PastEnds = { from: number; to: number };

/** A pen, as far as its dash goes: its width in pt and its runs in widths. */
export interface DashPen {
  width: number;
  dash: readonly number[] | null;
}

/** A line as a drawing runs it on: its ends, and `dot` where its pattern is centred on its dot. */
export interface DrawnRunOn {
  a: Point;
  b: Point;
  dashCentre?: 'dot';
}

/**
 * The end a line that lacks `more` runs on past alone where it is drawn:
 * `first`, unless the other end has room for its half there.
 */
function aloneEnd(
  more: number,
  room: PastEnds,
  first: DiagramLineEnd | undefined
): DiagramLineEnd | undefined {
  if (!first) return undefined;
  return room[first === 'from' ? 'to' : 'from'] >= more / 2 ? undefined : first;
}

/** How far a line that lacks `more` runs on past each end, each within its `room`: half past each, or all past `alone`. */
function shares(more: number, room: PastEnds, alone: DiagramLineEnd | undefined): PastEnds {
  if (!alone) return { from: Math.min(more / 2, room.from), to: Math.min(more / 2, room.to) };
  return alone === 'from'
    ? { from: Math.min(more, room.from), to: 0 }
    : { from: 0, to: Math.min(more, room.to) };
}

/**
 * Whether the point `offset` from the middle of a line, its pattern `runs`
 * centred on `on`, falls on a dash: an on-run as long as the first.
 */
function onADash(runs: readonly number[], on: DashCentre, offset: number): boolean {
  const period = dashPeriod(runs);
  const repeated = runs.length % 2 === 1 ? [...runs, ...runs] : runs;
  let at = (((dashCentreAt(runs, on) + offset) % period) + period) % period;
  for (const [k, run] of repeated.entries()) {
    if (at < run) return k % 2 === 0 && run === runs[0];
    at -= run;
  }
  return false;
}

/**
 * Whether a line `length` long, run on `past` its ends with its pattern
 * `runs` centred on `on`, has a dash on both its own ends: read a hair inside
 * each, on the paper, where its end meets the paper's edge.
 */
export function dashesOnOwnEnds(
  runs: readonly number[],
  length: number,
  past: PastEnds,
  on: DashCentre
): boolean {
  const middle = (past.from + length + past.to) / 2;
  const hair = length * 1e-9;
  return (
    onADash(runs, on, past.from + hair - middle) &&
    onADash(runs, on, past.from + length - hair - middle)
  );
}

/**
 * Dash, dot, dash: the shortest a line centred on its pen's dot shows its
 * pattern whole, a whole dash at each end — twice where the dot's middle lies
 * along the pattern (21 widths of a mountain pen's 8:2:1:2). Null for a pen
 * with no dot.
 */
export function dashDotDash(runs: readonly number[]): number | null {
  const dot = dashCentreAt(runs, 'dot');
  return dot === dashCentreAt(runs, 'dash') ? null : 2 * dot;
}

/**
 * How far past each end a line `length` long runs on centred on its dot,
 * where that puts a dash on both its own ends: as far as `ranTo` runs it to
 * the shortest it may lack, from dash, dot, dash (`shortest`) on, sought every
 * `step`, drawn no longer than dash, dot, dash. Past that, even one end's half
 * alone draws it longer. Null where no such run does.
 */
function runOnItsDot(
  runs: readonly number[],
  length: number,
  shortest: number,
  step: number,
  ranTo: (least: number) => PastEnds
): PastEnds | null {
  const hair = shortest * 1e-9;
  for (let least = shortest; least <= 2 * shortest - length + hair; least += step) {
    const past = ranTo(least);
    if (past.from + length + past.to > shortest + hair) return null;
    if (dashesOnOwnEnds(runs, length, past, 'dot')) return past;
  }
  return null;
}

/**
 * A fold line from `a` to `b`, in a drawing's px, run on (`runsOn`) in `pen`
 * as far as it lacks two whole cycles of its dash at this size, each end
 * within its room, in lengths of the line, and clear of every one of `heads`,
 * the step's arrowheads as this drawing draws them. Where centred on a dash
 * its dot or a gap would fall on one of its own ends, centred on its dot and
 * run on to dash, dot, dash — as far as the heads let it, or further where one
 * end runs short (`runOnItsDot`) — where that puts dashes there. One that long
 * already, or drawn solid, as it is.
 */
export function drawnRunOn(
  a: Point,
  b: Point,
  runsOn: DiagramLineRunOn,
  pen: DashPen | null,
  heads: () => readonly DrawnArrowhead[]
): DrawnRunOn {
  const runs = (pen?.dash ?? []).map((run) => run * (pen?.width ?? 0) * PT_TO_CSS_PX);
  const period = dashPeriod(runs);
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!(length > 0) || !(2 * period > length)) return { a, b };
  const way: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const room = { from: runsOn.from * length, to: runsOn.to * length };
  const alone = aloneEnd(2 * period - length, room, runsOn.first);
  // How far it runs on to `least` long, each end as far as it has room and keeps clear of the heads.
  const ranTo = (least: number): PastEnds => {
    const share = shares(least - length, room, alone);
    return {
      from: clearOfHeads(a, [-way[0], -way[1]], share.from, heads()),
      to: clearOfHeads(b, way, share.to, heads()),
    };
  };
  const drawn = (past: PastEnds, dashCentre?: 'dot'): DrawnRunOn => ({
    a: [a[0] - way[0] * past.from, a[1] - way[1] * past.from],
    b: [b[0] + way[0] * past.to, b[1] + way[1] * past.to],
    ...(dashCentre ? { dashCentre } : {}),
  });
  const twoCycles = ranTo(2 * period);
  const shortest = dashDotDash(runs);
  if (shortest === null || !(shortest > length)) return drawn(twoCycles);
  if (dashesOnOwnEnds(runs, length, twoCycles, 'dash')) return drawn(twoCycles);
  const halfAWidth = ((pen?.width ?? 0) * PT_TO_CSS_PX) / 2;
  const onItsDot = runOnItsDot(runs, length, shortest, halfAWidth, ranTo);
  return onItsDot ? drawn(onItsDot, 'dot') : drawn(twoCycles);
}
