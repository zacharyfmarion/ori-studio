/**
 * The crease each aux line of a folded figure belongs to.
 *
 * A picture holds a crease in pieces: cut where another crease crosses it,
 * where a triangle of the mesh ends, where a layer covers it. Each piece states
 * the stretch it was cut from (`PaperLineItem.whole`), which may be a piece
 * itself. Two rules are about the crease: erode pulls back its ends, and one
 * too short to read as a line is not drawn (`figureDrawsLine`). So the
 * stretches are put back together here, end to end.
 *
 * Where they join ({@link creaseJoins}) is the same in every pose of a figure,
 * and costs the most to find; a view that redraws a pose every frame finds it
 * once, and only measures ({@link joinedCreases}) as it draws.
 *
 * A producer whose pieces do not line up on the page, because its paper bends,
 * says what crease each is of (`PaperLineItem.run`), and nothing is put back
 * together.
 *
 * A picture is read whole, before a window or a mark over it leaves lines out
 * ({@link sceneCutTo}). And what it does not hold, it does not settle. One
 * stored with only what shows can end a crease where paper covers the rest of
 * it; unless the end is in plain view, that crease's length is not known, so it
 * counts as long and is drawn. A capture states the creases a painter would
 * misread ({@link withCreasesStated}).
 *
 * Pure.
 */
import {
  MIN_AUX_CREASE,
  coversLine,
  distanceToSegment,
  type CreaseRun,
} from '@treemaker/origami-simulator';
import { BoundsIndex } from '../boundsIndex';
import type {
  PaperItem,
  PaperLineItem,
  PaperLineWhole,
  PaperScene,
  ScenePoint,
} from './paperScene';
import { ERODE_SLIDER_RANGE } from './paperStyle';

/** What a crease is read from: an aux line, or what will be one. */
export type CreaseLine = Pick<
  PaperLineItem,
  'a' | 'b' | 'onBoundary' | 'whole' | 'run' | 'joined' | 'face'
>;

/** A stretch of a crease between two places it may go on from. */
export interface CreaseStretch extends PaperLineWhole {
  /** The layer it is drawn on. */
  layer: number | undefined;
}

/**
 * Where a figure's creases go on from one stretch into the next. Two ends per
 * stretch: `2k` is stretch `k`'s first and `2k + 1` its second.
 */
export interface CreaseJoins {
  /** Per end, the end of another stretch the crease goes on into; -1 where it ends. */
  onto: Int32Array;
  /** Per end, 1 where the crease ends and retreats under erode. */
  retreats: Uint8Array;
}

/**
 * How near two ends are to be one place in a picture, as a share of the sheet:
 * ten of the steps a stored one is rounded to (`storedSceneStep`), so rounding
 * tilts no stretch longer than this by much.
 */
const SAME_PLACE = 2.5e-4;

/** The sharpest turn a crease takes where two stretches of it meet: paper that bends bends its creases. */
const STRAIGHT_ON = Math.cos((15 * Math.PI) / 180);

/** The longest crease, as a share of the sheet, that a gap Settings offers can leave too short to draw. */
const LONGEST_LEFT_OUT = MIN_AUX_CREASE + 2 * ERODE_SLIDER_RANGE.max;

/**
 * How far off, as a share of the sheet, a picture may be about a crease's
 * length: more than the rounding of its points makes it (`storedSceneStep`),
 * and less than `shortestAuxCrease` lets pass.
 */
const UNNOTICED = 4.5e-5;

const read = new WeakMap<PaperScene, PaperScene>();

/** The scenes whose aux lines state their whole creases, which are not read again. */
const stated = new WeakSet<PaperScene>();

/**
 * A folded figure's scene with every aux line stating its whole crease, laid
 * along the line. Worked out once per scene; the scene itself when its lines
 * state them already.
 */
export function withWholeCreases(scene: PaperScene): PaperScene {
  if (stated.has(scene)) return scene;
  let whole = read.get(scene);
  if (!whole) {
    // One that keeps any hidden line keeps them all.
    const complete = scene.items.some((item) => item.kind === 'line' && item.hidden);
    const lines = scene.items.filter(isAuxLine);
    const creases = creasesOf(lines, scene.sheet, complete ? undefined : scene);
    let next = 0;
    whole = statingCreases({
      ...scene,
      items: scene.items.map((item) =>
        isAuxLine(item) ? { ...item, whole: creases[next++]!, run: undefined } : item
      ),
    });
    read.set(scene, whole);
  }
  return whole;
}

/** `scene`, built with its aux lines stating their whole creases: what no painter then reads off them again. */
export function statingCreases<Scene extends PaperScene>(scene: Scene): Scene {
  stated.add(scene);
  return scene;
}

/** `scene` cut down to `items`, some of its own or parts of them, which keep the creases they state. */
export function sceneCutTo(scene: PaperScene, items: PaperItem[]): PaperScene {
  const cut = { ...scene, items };
  return stated.has(scene) ? statingCreases(cut) : cut;
}

/** The whole crease of each of `lines`: every aux line of a figure on a sheet `sheet` across, none left out. */
export function wholeCreases(lines: readonly CreaseLine[], sheet: number): PaperLineWhole[] {
  return creasesOf(lines, sheet);
}

/**
 * `picture`, kept of a figure with only what shows of it, its aux lines stating
 * the crease each is of where a painter would misread it: one that paper covers
 * in part, or takes out of sight round a bend. `creases` are theirs, in their
 * order, and `asKept` one as the picture keeps it.
 */
export function withCreasesStated(
  picture: PaperScene,
  creases: readonly PaperLineWhole[],
  asKept: (crease: PaperLineWhole) => PaperLineWhole = (crease) => crease
): PaperScene {
  const { items, sheet } = picture;
  const lines = items.filter(isAuxLine);
  const stating = lines.map((line, k) => ({ ...line, whole: asKept(creases[k]!) }));
  const saying = (said: readonly PaperLineItem[]): PaperScene => {
    let next = 0;
    return { ...picture, items: items.map((item) => (isAuxLine(item) ? said[next++]! : item)) };
  };
  const read = (said: readonly PaperLineItem[]) => creasesOf(said, sheet, saying(said));
  const right = (reading: readonly PaperLineWhole[]) =>
    reading.map((crease, k) => drawnAlike(crease, creases[k]!, sheet));
  // An end out of plain view stays so though its crease is stated, and has it taken for a longer one all the same.
  const settles = right(read(stating));
  let said = lines;
  // A line that states its crease may have been what said where another's ends, so they are read again.
  for (;;) {
    const reading = read(said);
    const known = right(reading);
    const next = said.map((line, k) =>
      known[k] || !(settles[k] || lengthOf(reading[k]!) < lengthOf(creases[k]!))
        ? line
        : stating[k]!
    );
    if (next.every((line, k) => line === said[k])) return saying(said);
    said = next;
  }
}

/**
 * Whether a figure on a sheet `sheet` across draws two creases alike whatever
 * its gap: as long as each other and ending alike, or both longer than any
 * left out for its length.
 */
function drawnAlike(one: PaperLineWhole, other: PaperLineWhole, sheet: number): boolean {
  const lengths = [lengthOf(one), lengthOf(other)] as const;
  if (Math.min(...lengths) > sheet * LONGEST_LEFT_OUT) return true;
  return (
    Math.abs(lengths[0] - lengths[1]) <= sheet * UNNOTICED &&
    one.onBoundary[0] === other.onBoundary[0] &&
    one.onBoundary[1] === other.onBoundary[1]
  );
}

/**
 * Where the creases `stretches` make up join. A crease goes on from an end into
 * the stretch on its layer that starts within `near` of it and carries on
 * straightest; it ends where the layer does, or where none does. `elsewhere`
 * lets one that finds none on its layer go on on another: for a picture, which
 * says which face a line is on and not which faces lie side by side.
 */
export function creaseJoins(
  stretches: readonly CreaseStretch[],
  near: number,
  { elsewhere = false } = {}
): CreaseJoins {
  const onto = new Int32Array(2 * stretches.length).fill(-1);
  const retreats = new Uint8Array(2 * stretches.length);
  const onOutline = (end: number) => stretches[end >> 1]!.onBoundary[end & 1]!;
  const ends = endsOf(stretches, near);
  // Out along each stretch, `null` for one too short to have a direction.
  const along = stretches.map(({ a, b }): ScenePoint | null => {
    const length = distance(a, b);
    return length > near ? [(b[0] - a[0]) / length, (b[1] - a[1]) / length] : null;
  });
  const straightest = (end: number, others: readonly number[]): number => {
    const out = along[end >> 1];
    let best = -1;
    let most = STRAIGHT_ON;
    for (const other of others) {
      const on = along[other >> 1];
      if (!out || !on || onOutline(other)) continue;
      // Out of the one at its `end`, and into the other from its own.
      const turn = (out[0] * on[0] + out[1] * on[1]) * ((end & 1) === (other & 1) ? -1 : 1);
      if (turn < most) continue;
      best = other;
      most = turn;
    }
    return best;
  };
  for (let end = 0; end < onto.length; end += 1) {
    const layer = onOutline(end) ? [] : ends.onLayer(end);
    // A stretch too short to have a direction may be the one that says the outline is here.
    if (onOutline(end) || layer.some((other) => !along[other >> 1] && onOutline(other))) {
      retreats[end] = 1;
      continue;
    }
    onto[end] = straightest(end, layer);
    if (elsewhere && onto[end]! < 0) onto[end] = straightest(end, ends.anywhere(end));
  }
  return { onto, retreats };
}

/**
 * The whole crease of each of `stretches`, which join as `joins` says: as long
 * as its stretches are drawn, laid along this one. Past an end that is neither
 * joined nor on the outline, it goes as much farther as `past` says.
 */
export function joinedCreases(
  stretches: readonly Pick<CreaseStretch, 'a' | 'b'>[],
  { onto, retreats }: CreaseJoins,
  past: (end: number) => number = () => 0
): PaperLineWhole[] {
  const lengths = stretches.map(lengthOf);
  // Per end, how much farther its crease goes past it, and whether it retreats there.
  const beyond = new Float64Array(onto.length).fill(-1);
  const pulled = new Uint8Array(onto.length);
  const passed: number[] = [];
  for (let start = 0; start < onto.length; start += 1) {
    let end = start;
    while (beyond[end]! < 0) {
      const next = onto[end]!;
      if (next < 0) {
        pulled[end] = retreats[end]!;
        beyond[end] = retreats[end] ? 0 : past(end);
        break;
      }
      // Until its rest is known: a crease that comes back round to itself goes no farther.
      beyond[end] = 0;
      passed.push(end);
      end = next ^ 1;
    }
    while (passed.length > 0) {
      const before = passed.pop()!;
      const next = onto[before]!;
      beyond[before] = lengths[next >> 1]! + beyond[next ^ 1]!;
      pulled[before] = pulled[next ^ 1]!;
    }
  }
  return stretches.map(({ a, b }, k) => {
    const length = lengths[k]!;
    const onBoundary: [boolean, boolean] = [pulled[2 * k] === 1, pulled[2 * k + 1] === 1];
    if (!(length > 0)) return { a, b, onBoundary };
    const [ux, uy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    const move = ([x, y]: ScenePoint, by: number): ScenePoint => [x + ux * by, y + uy * by];
    return { a: move(a, -beyond[2 * k]!), b: move(b, beyond[2 * k + 1]!), onBoundary };
  });
}

/**
 * `crease`, which lies along `stretch`, seen from it: what a line cut from
 * `stretch` carries (`PaperLineItem.run`) for a painter to read the crease off.
 */
export function runAlong(
  stretch: Pick<PaperLineWhole, 'a' | 'b'>,
  crease: PaperLineWhole
): CreaseRun {
  const { a, b } = stretch;
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length2 = dx * dx + dy * dy;
  const { onBoundary } = crease;
  if (!(length2 > 0)) return { before: 0, after: 0, onBoundary };
  const along = ([x, y]: ScenePoint) => ((x - a[0]) * dx + (y - a[1]) * dy) / length2;
  return { before: -along(crease.a), after: along(crease.b) - 1, onBoundary };
}

/** The crease `run` says a stretch is of, laid along the stretch. */
function laidAlong({ a, b }: Pick<PaperLineWhole, 'a' | 'b'>, run: CreaseRun): PaperLineWhole {
  const at = (t: number): ScenePoint => [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  return { a: at(-run.before), b: at(1 + run.after), onBoundary: run.onBoundary };
}

/**
 * Each line's whole crease: the one the line says it is of, or as the lines
 * make it up. `picture` is the one they are the aux lines of, when it leaves
 * out what paper covers: a crease that may go on out of sight there goes on a
 * sheet's length, farther than any that is left out for its length. One already
 * longer than those is not asked about.
 */
function creasesOf(
  lines: readonly CreaseLine[],
  sheet: number,
  picture?: PaperScene
): PaperLineWhole[] {
  const known = lines.map((line) => line.run && laidAlong(line.whole ?? line, line.run));
  if (known.every((crease) => crease !== undefined)) return known;
  const near = sheet * SAME_PLACE;
  const { stretches, pieces } = stretchesOf(lines);
  const joins = creaseJoins(stretches, near, { elsewhere: true });
  let creases = joinedCreases(stretches, joins);
  const short = creases.map((crease) => lengthOf(crease) <= sheet * LONGEST_LEFT_OUT);
  const unsaid = joins.onto.some(
    (next, end) => next < 0 && !joins.retreats[end] && short[end >> 1]
  );
  if (picture && unsaid) {
    const goesUnder = coverIn(picture);
    creases = joinedCreases(stretches, joins, (end) => {
      const k = end >> 1;
      const at = stretches[k]![end & 1 ? 'b' : 'a'];
      const inView = () =>
        pieces[k]!.some((line) => endsAt(line, at, near) && !goesUnder(line, at));
      return !short[k] || inView() ? 0 : sheet;
    });
  }
  return creases.flatMap((crease, k) => pieces[k]!.map(() => crease));
}

/**
 * Whether a line of a picture that goes no farther than `at` ends its crease
 * there. Not where it joins another line, unless it states its crease: paper
 * that bends can turn a crease there, or take the rest of it out of sight.
 */
function endsAt({ a, b, joined, whole }: CreaseLine, at: ScenePoint, near: number): boolean {
  return [a, b].some((end, k) => distance(end, at) <= near && !(joined?.[k] && !whole));
}

/**
 * The stretches `lines` were cut from, each with the lines that are pieces of
 * it. The pieces of a stretch mostly follow one another, and are then of the
 * same one.
 */
function stretchesOf(lines: readonly CreaseLine[]): {
  stretches: CreaseStretch[];
  pieces: CreaseLine[][];
} {
  const stretches: CreaseStretch[] = [];
  const pieces: CreaseLine[][] = [];
  for (const line of lines) {
    const { a, b, onBoundary } = line.whole ?? line;
    const last = stretches[stretches.length - 1];
    if (last && last.layer === line.face && samePoint(last.a, a) && samePoint(last.b, b)) {
      pieces[pieces.length - 1]!.push(line);
    } else {
      stretches.push({ a, b, onBoundary, layer: line.face });
      pieces.push([line]);
    }
  }
  return { stretches, pieces };
}

/** Finds the other ends `near` an end: those on its own layer, or on any. */
function endsOf(stretches: readonly CreaseStretch[], near: number) {
  const point = (end: number) => stretches[end >> 1]![end & 1 ? 'b' : 'a'];
  const finder = (ends: readonly number[]) => {
    const index = new BoundsIndex(ends.map((end) => pointBounds(point(end))));
    return (end: number): number[] =>
      index.at(...point(end), near).flatMap((i) => (ends[i] === end ? [] : [ends[i]!]));
  };
  const layers = new Map<number | undefined, number[]>();
  stretches.forEach(({ layer }, k) => {
    const ends = layers.get(layer);
    if (ends) ends.push(2 * k, 2 * k + 1);
    else layers.set(layer, [2 * k, 2 * k + 1]);
  });
  const onLayer = new Map([...layers].map(([layer, ends]) => [layer, finder(ends)]));
  let all: ((end: number) => number[]) | undefined;
  return {
    onLayer: (end: number) => onLayer.get(stretches[end >> 1]!.layer)!(end),
    anywhere: (end: number) => {
      all ??= finder(stretches.flatMap((_, k) => [2 * k, 2 * k + 1]));
      return all(end);
    },
  };
}

/**
 * Whether a crease of a picture may go on under paper from `at`, an end of a
 * line of it. Paper takes a crease in at its rim, an edge or a fold the picture
 * draws there; or is painted over the line, and what lies under it left out.
 */
function coverIn({ items, sheet }: PaperScene): (line: CreaseLine, at: ScenePoint) => boolean {
  const near = sheet * SAME_PLACE;
  const rims = items.flatMap((item) =>
    item.kind === 'line' && item.role !== 'aux' ? [[item.a, item.b] as const] : []
  );
  const faces = items.flatMap((item, order) =>
    item.kind === 'face' && !item.hidden ? [{ rings: item.rings, order }] : []
  );
  const rimsNear = new BoundsIndex(rims.map(pointsBounds));
  const facesNear = new BoundsIndex(faces.map(({ rings }) => pointsBounds(rings.flat())));
  const orderOf = new Map<unknown, number>(items.map((item, order) => [item, order]));
  return (line, at) =>
    rimsNear.at(...at, near).some((i) => distanceToSegment(at, ...rims[i]!) <= near) ||
    facesNear.at(...at).some((i) => {
      const { rings, order } = faces[i]!;
      return order > orderOf.get(line)! && coversLine(rings, line.a, line.b);
    });
}

/** Whether an item of a picture is a line of an aux crease. */
export function isAuxLine(item: PaperItem): item is PaperLineItem {
  return item.kind === 'line' && item.role === 'aux';
}

function samePoint(a: ScenePoint, b: ScenePoint): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

function pointBounds([x, y]: ScenePoint) {
  return { minX: x, minY: y, maxX: x, maxY: y };
}

function pointsBounds(points: readonly ScenePoint[]) {
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const [x, y] of points) {
    bounds.minX = Math.min(bounds.minX, x);
    bounds.minY = Math.min(bounds.minY, y);
    bounds.maxX = Math.max(bounds.maxX, x);
    bounds.maxY = Math.max(bounds.maxY, y);
  }
  return bounds;
}

function lengthOf({ a, b }: Pick<PaperLineWhole, 'a' | 'b'>): number {
  return distance(a, b);
}

function distance(a: ScenePoint, b: ScenePoint): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}
