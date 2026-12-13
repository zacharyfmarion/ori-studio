/**
 * Every sheet point a stored step names, with what it names — its role:
 * what Insert re-seats when a precrease goes in above the step
 * (`implementation-plans/fold-insert-step.md`, "Re-seating stored points").
 *
 * - `paper`: paper, by a point inside a face. A seed's points, `moving`,
 *   `on`, a landing's targets, a working plane's `on`, a tuck's target and
 *   additional targets, a squash's flap, a petal's petal, a `stayer`, the
 *   `heldAt` of an Import CP and of a Collapse, and a sink's pocket.
 * - `witness`: a face of a stored layer choice, by its witness. A
 *   completion's faces, an opening's upper block, a pleat leg's completion.
 * - `order`: a face of a stored layer order, by its witness: the `orderJson`
 *   of Adjust order and of Collapse.
 * - `import-order`: a face of the pattern an Import CP brings (its
 *   `orderJson`), not of its parent.
 * - `crease`: a crease, by a point inside it. Unfold's and Refold's, a
 *   petal's H, a swivel's folded crease and edge, a line `via: 'crease'`.
 * - `line`: a point that places a line, an extent or a vertex, not paper. A
 *   free line's two points, an axiom's inputs, a precrease's extent, a
 *   petal's ends, a rabbit ear's corners, a swivel's pivot, vertex and rays,
 *   a Collapse's crease ends and the ends of the new folds and marks it adds.
 *
 * A point's path is where it sits, from `op` or `choices`:
 * `op.line.through[0]`, `op.orderJson.faces[2]`, `choices.completion.faces[1]`.
 *
 * Pure: no engine, no store. Nothing given is mutated. A changed op or choice
 * is a copy that shares every part that did not change, and one with nothing
 * changed comes back as it was given.
 */
import type {
  FoldChoices,
  FoldCompletionChoice,
  FoldFaceOrder,
  FoldLanding,
  FoldLineInput,
  FoldLocatedLine,
  FoldOp,
  FoldPointRef,
  FoldPrecreaseExtent,
  FoldRef,
  FoldSeed,
  FoldSwivelTarget,
  FoldWorkingPlane,
  SheetPoint,
} from '../document/foldSequenceDocument';
import { isSwivelEdgeOp, isSwivelValleyMountainOp } from '../document/foldSequenceDocument';

export type FoldPointRole = 'paper' | 'witness' | 'order' | 'import-order' | 'crease' | 'line';

/**
 * Called with each stored point, where it sits and what it names; returns the
 * point to put there instead, or undefined to keep it.
 */
export type FoldPointVisitor = (
  point: readonly [number, number],
  path: string,
  role: FoldPointRole
) => readonly [number, number] | undefined;

/** An axiom's edge input: the line through two sheet points, an edge or a crease by its ends. */
export type FoldEdgeRef = Extract<FoldRef, { kind: 'edge' }>;

/** Called with each axiom edge input and where it sits; returns its replacement, or undefined to keep it. */
export type FoldEdgeVisitor = (edge: FoldEdgeRef, path: string) => FoldEdgeRef | undefined;

/**
 * Every stored point of `op` and `choices`, offered to `visit` with its path
 * and role. A Repeat's entries are visited only with `descendRepeat`: they
 * are its own steps, folded on intermediate states of their own.
 */
export function mapFoldOpPoints(
  op: FoldOp,
  choices: FoldChoices | undefined,
  visit: FoldPointVisitor,
  options: { descendRepeat?: boolean } = {}
): { op: FoldOp; choices: FoldChoices | undefined; changed: boolean } {
  const hooks: Hooks = {
    point: (point, path, role) => {
      const next = visit(point, path, role);
      return next && (next[0] !== point[0] || next[1] !== point[1]) ? [next[0], next[1]] : point;
    },
    edge: (edge) => edge,
    repeat: options.descendRepeat ?? false,
  };
  const nextOp = mapOp(op, 'op', hooks);
  const nextChoices = choices && mapChoices(choices, 'choices', hooks);
  return {
    op: nextOp,
    choices: nextChoices,
    changed: nextOp !== op || nextChoices !== choices,
  };
}

/**
 * Every axiom edge input of `op`, offered to `visit` whole: both ends at
 * once, as a cut of the edge needs them. Paths as `mapFoldOpPoints` has
 * them (`op.line.inputs[1]`). A Repeat's entries are never visited, and
 * nothing is mutated.
 */
export function mapFoldOpEdges(
  op: FoldOp,
  visit: FoldEdgeVisitor
): { op: FoldOp; changed: boolean } {
  const hooks: Hooks = {
    point: (point) => point,
    edge: (edge, path) => visit(edge, path) ?? edge,
    repeat: false,
  };
  const next = mapOp(op, 'op', hooks);
  return { op: next, changed: next !== op };
}

/** What a walk does at each point and edge; each returns what it was given when it keeps it. */
interface Hooks {
  point(point: SheetPoint, path: string, role: FoldPointRole): SheetPoint;
  edge(edge: FoldEdgeRef, path: string): FoldEdgeRef;
  /** Whether a Repeat's entries are walked. */
  readonly repeat: boolean;
}

function mapOp(op: FoldOp, path: string, h: Hooks): FoldOp {
  switch (op.kind) {
    case 'valley':
    case 'mountain': {
      const line = mapLine(op.line, `${path}.line`, h);
      const moving = op.moving && h.point(op.moving, `${path}.moving`, 'paper');
      const seed = mapSeed(op.seed, `${path}.seed`, h);
      const on = op.on && h.point(op.on, `${path}.on`, 'paper');
      const landing = op.landing && mapLanding(op.landing, `${path}.landing`, h);
      return withChanges(op, { line, moving, seed, on, landing });
    }
    case 'precrease': {
      const line = mapLine(op.line, `${path}.line`, h);
      const moving = op.moving && h.point(op.moving, `${path}.moving`, 'paper');
      const seed = mapSeed(op.seed, `${path}.seed`, h);
      const on = op.on && h.point(op.on, `${path}.on`, 'paper');
      const extent = op.extent && mapExtent(op.extent, `${path}.extent`, h);
      return withChanges(op, { line, moving, seed, on, extent });
    }
    case 'unfold':
    case 'refold': {
      const crease = h.point(op.crease, `${path}.crease`, 'crease');
      const moving = op.moving && h.point(op.moving, `${path}.moving`, 'paper');
      const seed = mapSeed(op.seed, `${path}.seed`, h);
      return withChanges(op, { crease, moving, seed });
    }
    case 'inside-reverse':
    case 'outside-reverse':
    case 'open-sink':
    case 'closed-sink':
    case 'unsink': {
      const line = mapLine(op.line, `${path}.line`, h);
      const moving = op.moving && h.point(op.moving, `${path}.moving`, 'paper');
      const seed = mapSeed(op.seed, `${path}.seed`, h);
      const plane = mapPlane(op.plane, `${path}.plane`, h);
      return withChanges(op, { line, moving, seed, plane });
    }
    case 'pleat': {
      const line = mapLine(op.line, `${path}.line`, h);
      const second = mapLine(op.second, `${path}.second`, h);
      const moving = op.moving && h.point(op.moving, `${path}.moving`, 'paper');
      const seed = mapSeed(op.seed, `${path}.seed`, h);
      const plane = mapPlane(op.plane, `${path}.plane`, h);
      const resolved =
        op.resolved &&
        mapEach(op.resolved, (leg, i) => {
          const at = `${path}.resolved[${i}]`;
          const landing = mapLanding(leg.landing, `${at}.landing`, h);
          const completion = leg.completion && mapCompletion(leg.completion, `${at}.completion`, h);
          return withChanges(leg, { landing, completion });
        });
      return withChanges(op, { line, second, moving, seed, plane, resolved });
    }
    case 'crimp': {
      const line = mapLine(op.line, `${path}.line`, h);
      const second = mapLine(op.second, `${path}.second`, h);
      const moving = op.moving && h.point(op.moving, `${path}.moving`, 'paper');
      const seed = mapSeed(op.seed, `${path}.seed`, h);
      const plane = mapPlane(op.plane, `${path}.plane`, h);
      return withChanges(op, { line, second, moving, seed, plane });
    }
    case 'tuck': {
      const line = mapLine(op.line, `${path}.line`, h);
      const moving = op.moving && h.point(op.moving, `${path}.moving`, 'paper');
      const seed = mapSeed(op.seed, `${path}.seed`, h);
      const target = h.point(op.target, `${path}.target`, 'paper');
      const additionalTargets =
        op.additionalTargets &&
        mapPoints(op.additionalTargets, `${path}.additionalTargets`, 'paper', h);
      const plane = mapPlane(op.plane, `${path}.plane`, h);
      return withChanges(op, { line, moving, seed, target, additionalTargets, plane });
    }
    case 'squash': {
      const flap = h.point(op.flap, `${path}.flap`, 'paper');
      const plane = mapPlane(op.plane, `${path}.plane`, h);
      const hinge = op.hinge && mapLocated(op.hinge, `${path}.hinge`, h);
      return withChanges(op, { flap, plane, hinge });
    }
    case 'petal': {
      if ('ends' in op) {
        const ends = mapPoints(op.ends, `${path}.ends`, 'line', h);
        const petal = h.point(op.petal, `${path}.petal`, 'paper');
        const plane = mapPlane(op.plane, `${path}.plane`, h);
        return withChanges(op, { ends, petal, plane });
      }
      const crease = h.point(op.crease, `${path}.crease`, 'crease');
      const petal = h.point(op.petal, `${path}.petal`, 'paper');
      const plane = mapPlane(op.plane, `${path}.plane`, h);
      return withChanges(op, { crease, petal, plane });
    }
    case 'rabbit-ear': {
      const corners = mapPoints(op.corners, `${path}.corners`, 'line', h);
      const seed = mapSeed(op.seed, `${path}.seed`, h);
      const stayer = h.point(op.stayer, `${path}.stayer`, 'paper');
      const plane = mapPlane(op.plane, `${path}.plane`, h);
      return withChanges(op, { corners, seed, stayer, plane });
    }
    case 'swivel': {
      if (isSwivelValleyMountainOp(op)) {
        const valley = mapLocated(op.valley, `${path}.valley`, h);
        const mountain = mapLocated(op.mountain, `${path}.mountain`, h);
        const otherEnd =
          op.otherEnd &&
          withChanges(op.otherEnd, {
            valley: mapLocated(op.otherEnd.valley, `${path}.otherEnd.valley`, h),
            mountain: mapLocated(op.otherEnd.mountain, `${path}.otherEnd.mountain`, h),
          });
        const plane = mapPlane(op.plane, `${path}.plane`, h);
        return withChanges(op, { valley, mountain, otherEnd, plane });
      }
      if (isSwivelEdgeOp(op)) {
        if ('fold' in op) {
          const fold = h.point(op.fold, `${path}.fold`, 'crease');
          const edge = h.point(op.edge, `${path}.edge`, 'crease');
          const target = mapLine(op.target, `${path}.target`, h);
          const plane = mapPlane(op.plane, `${path}.plane`, h);
          return withChanges(op, { fold, edge, target, plane });
        }
        const pivot = h.point(op.pivot, `${path}.pivot`, 'line');
        const seed = mapSeed(op.seed, `${path}.seed`, h);
        const edge = h.point(op.edge, `${path}.edge`, 'crease');
        const target = mapLine(op.target, `${path}.target`, h);
        const plane = mapPlane(op.plane, `${path}.plane`, h);
        return withChanges(op, { pivot, seed, edge, target, plane });
      }
      const vertex = h.point(op.vertex, `${path}.vertex`, 'line');
      const toward = mapPoints(op.toward, `${path}.toward`, 'line', h);
      const seed = mapSeed(op.seed, `${path}.seed`, h);
      const stayer = h.point(op.stayer, `${path}.stayer`, 'paper');
      const plane = mapPlane(op.plane, `${path}.plane`, h);
      return withChanges(op, { vertex, toward, seed, stayer, plane });
    }
    case 'cp-jump': {
      const heldAt = op.heldAt && h.point(op.heldAt, `${path}.heldAt`, 'paper');
      const orderJson = mapOrderJson(op.orderJson, `${path}.orderJson`, 'import-order', h);
      return withChanges(op, { heldAt, orderJson });
    }
    case 'adjust-order':
      return withChanges(op, {
        orderJson: mapOrderJson(op.orderJson, `${path}.orderJson`, 'order', h),
      });
    case 'collapse': {
      // Every stretch it names, a crease of the parent's or a new fold or mark, by its two
      // sheet ends: the engine draws each as a line, never looks one up by face.
      const ends = (stretch: { a: SheetPoint; b: SheetPoint }, at: string) => ({
        a: h.point(stretch.a, `${at}.a`, 'line'),
        b: h.point(stretch.b, `${at}.b`, 'line'),
      });
      const creases = mapEach(op.creases, (crease, i) =>
        withChanges(crease, ends(crease, `${path}.creases[${i}]`))
      );
      const newCreases =
        op.newCreases &&
        mapEach(op.newCreases, (crease, i) =>
          withChanges(crease, ends(crease, `${path}.newCreases[${i}]`))
        );
      const newMarks =
        op.newMarks &&
        mapEach(op.newMarks, (mark, i) => withChanges(mark, ends(mark, `${path}.newMarks[${i}]`)));
      const heldAt = op.heldAt && h.point(op.heldAt, `${path}.heldAt`, 'paper');
      const orderJson = mapOrderJson(op.orderJson, `${path}.orderJson`, 'order', h);
      return withChanges(op, { creases, newCreases, newMarks, heldAt, orderJson });
    }
    case 'repeat':
      if (!h.repeat) return op;
      return withChanges(op, {
        steps: mapEach(op.steps, (entry, i) =>
          withChanges(entry, {
            op: mapOp(entry.op, `${path}.steps[${i}].op`, h),
            choices: entry.choices && mapChoices(entry.choices, `${path}.steps[${i}].choices`, h),
          })
        ),
      });
    case 'turn':
    case 'rotate':
    case 'rotate-3d':
    case 'unfold-to':
      return op;
    default: {
      // Every kind is above: a kind added to `FoldOp` fails to compile here.
      const unknown: never = op;
      return unknown;
    }
  }
}

function mapChoices(choices: FoldChoices, path: string, h: Hooks): FoldChoices {
  const completion =
    choices.completion && mapCompletion(choices.completion, `${path}.completion`, h);
  const opening =
    choices.opening &&
    mapEach(choices.opening, (block, i) =>
      withChanges(block, {
        upper: mapPoints(block.upper, `${path}.opening[${i}].upper`, 'witness', h),
      })
    );
  const pocket = choices.pocket && mapPoints(choices.pocket, `${path}.pocket`, 'paper', h);
  return withChanges(choices, { completion, opening, pocket });
}

function mapCompletion(
  completion: FoldCompletionChoice,
  path: string,
  h: Hooks
): FoldCompletionChoice {
  return withChanges(completion, {
    faces: mapPoints(completion.faces, `${path}.faces`, 'witness', h),
  });
}

function mapLine(line: FoldSwivelTarget, path: string, h: Hooks): FoldSwivelTarget;
function mapLine(line: FoldLineInput, path: string, h: Hooks): FoldLineInput;
function mapLine(line: FoldLineInput, path: string, h: Hooks): FoldLineInput {
  switch (line.via) {
    case 'crease':
      return withChanges(line, { at: h.point(line.at, `${path}.at`, 'crease') });
    case 'free':
      return withChanges(line, { through: mapPoints(line.through, `${path}.through`, 'line', h) });
    case 'axiom':
      return withChanges(line, {
        inputs: mapEach(line.inputs, (input, i) => mapRef(input, `${path}.inputs[${i}]`, h)),
      });
  }
}

function mapRef(ref: FoldRef, path: string, h: Hooks): FoldRef {
  if (ref.kind !== 'edge') return mapPointRef(ref, path, h);
  const edge = h.edge(ref, path);
  return withChanges(edge, {
    a: h.point(edge.a, `${path}.a`, 'line'),
    b: h.point(edge.b, `${path}.b`, 'line'),
  });
}

function mapPointRef(ref: FoldPointRef, path: string, h: Hooks): FoldPointRef {
  return withChanges(ref, { at: h.point(ref.at, `${path}.at`, 'line') });
}

function mapLocated(located: FoldLocatedLine, path: string, h: Hooks): FoldLocatedLine {
  return withChanges(located, { line: mapLine(located.line, `${path}.line`, h) });
}

function mapExtent(extent: FoldPrecreaseExtent, path: string, h: Hooks): FoldPrecreaseExtent {
  if (extent.kind === 'pinch')
    return withChanges(extent, { at: mapPointRef(extent.at, `${path}.at`, h) });
  const from = mapPointRef(extent.from, `${path}.from`, h);
  const to = mapPointRef(extent.to, `${path}.to`, h);
  return withChanges(extent, { from, to });
}

function mapSeed(seed: FoldSeed, path: string, h: Hooks): FoldSeed {
  switch (seed.scope) {
    case 'all':
      return seed;
    case 'depth':
      return withChanges(seed, { at: h.point(seed.at, `${path}.at`, 'paper') });
    case 'flaps':
      return withChanges(seed, { at: mapPoints(seed.at, `${path}.at`, 'paper', h) });
  }
}

function mapLanding(landing: FoldLanding, path: string, h: Hooks): FoldLanding {
  if (landing.kind === 'outer') return landing;
  return withChanges(landing, {
    targets: mapPoints(landing.targets, `${path}.targets`, 'paper', h),
  });
}

function mapPlane(
  plane: FoldWorkingPlane | undefined,
  path: string,
  h: Hooks
): FoldWorkingPlane | undefined {
  return plane && withChanges(plane, { on: h.point(plane.on, `${path}.on`, 'paper') });
}

/**
 * A stored order's witnesses, each offered as a point of `role`. An order
 * that is not one (`readWitnessOrder`) is left as it is: replay refuses it
 * whatever is done here.
 */
function mapOrderJson(
  orderJson: string,
  path: string,
  role: 'order' | 'import-order',
  h: Hooks
): string {
  const read = readWitnessOrder(orderJson);
  if (!read) return orderJson;
  const { faces } = read.order;
  const next = mapPoints(faces, `${path}.faces`, role, h);
  return next === faces ? orderJson : JSON.stringify({ ...read.json, faces: next });
}

/**
 * A stored layer order as the engine reads one (its `WitnessOrder`): each
 * face named by an interior sheet point, and the pairs over them as FOLD
 * triples `[f, g, side]` — the shape of Import CP's, Adjust order's and
 * Collapse's `orderJson`, and of a completion.
 */
export interface FoldWitnessOrder {
  faces: readonly SheetPoint[];
  orders: readonly FoldFaceOrder[];
}

/**
 * `orderJson` read as a witness order, with the whole object it was read
 * from (`json`), so a copy can keep any other key; null when it does not
 * parse or is not one: faces that are not all points, or pairs that are not
 * all triples of two indices and a sign.
 */
export function readWitnessOrder(
  orderJson: string
): { order: FoldWitnessOrder; json: Record<string, unknown> } | null {
  let json: unknown;
  try {
    json = JSON.parse(orderJson) as unknown;
  } catch {
    return null;
  }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return null;
  const { faces, orders } = json as Record<string, unknown>;
  if (!Array.isArray(faces) || !faces.every(isSheetPoint)) return null;
  if (!Array.isArray(orders) || !orders.every(isFaceOrder)) return null;
  return { order: { faces, orders }, json: json as Record<string, unknown> };
}

function isSheetPoint(value: unknown): value is SheetPoint {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === 'number' &&
    typeof value[1] === 'number'
  );
}

function isFaceOrder(value: unknown): value is FoldFaceOrder {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    Number.isInteger(value[0]) &&
    Number.isInteger(value[1]) &&
    (value[2] === 1 || value[2] === -1)
  );
}

/** Each point of a list (or a tuple) at `path[i]`. */
function mapPoints<T extends readonly SheetPoint[]>(
  points: T,
  path: string,
  role: FoldPointRole,
  h: Hooks
): T {
  return mapEach(points, (point, i) => h.point(point, `${path}[${i}]`, role));
}

/** `items` with each item through `f`: a copy when any item changed, else `items` itself. */
function mapEach<T extends readonly unknown[]>(
  items: T,
  f: (item: T[number], index: number) => T[number]
): T {
  let copy: T[number][] | undefined;
  items.forEach((item, i) => {
    const next = f(item, i);
    if (next === item) return;
    copy ??= [...items];
    copy[i] = next;
  });
  // Mapped item for item, so a tuple keeps its length and its type.
  return copy ? (copy as unknown as T) : items;
}

/**
 * `original` with the fields of `next` that differ from it, as a copy; when
 * none does, `original` itself. A field `next` leaves undefined is one the
 * original lacks, so it is never added.
 */
function withChanges<T extends object>(original: T, next: Partial<T>): T {
  let copy: T | undefined;
  for (const key of Object.keys(next) as (keyof T)[]) {
    const value = next[key];
    if (value === undefined || value === original[key]) continue;
    copy ??= { ...original };
    copy[key] = value as T[keyof T];
  }
  return copy ?? original;
}
